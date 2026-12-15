import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const stripHtml = (input: string) =>
  sanitizeHtml(input, { allowedTags: [], allowedAttributes: {} }).trim();

const createEntrySchema = z.object({
  transactionDate: z.string().min(4),
  entryType: z.enum([
    'TITHE_OFFERING',
    'PROJECT_DONATION',
    'MINISTRY_EXPENSE',
    'NGO_DISBURSEMENT',
    'UTILITY_OPERATIONS',
  ]),
  direction: z.enum(['CREDIT', 'DEBIT']),
  fundCategory: z.enum([
    'GENERAL_TITHES',
    'BUILDING_FUND',
    'NGO_OUTREACH',
    'MISSIONS_EVANGELISM',
    'YOUTH_SUNDAY_SCHOOL',
    'ADMIN_UTILITIES',
  ]),
  amountInr: z.number().int().positive('Amount must be strictly positive'),
  paymentMethod: z.enum(['UPI', 'RAZORPAY', 'BANK_TRANSFER', 'CASH', 'CHEQUE']),
  upiRefOrTxId: z.string().max(120).optional().default(''),
  partyName: z.string().min(2).max(120),
  panNumber: z.string().max(20).optional().default(''),
  is80GEligible: z.boolean().optional().default(false),
  notes: z.string().max(1000).optional().default(''),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const entries = await prisma.financialLedgerEntry.findMany({
      orderBy: { transactionDate: 'desc' },
      take: 300,
    });

    return NextResponse.json(
      { success: true, entries },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[FINANCE_REPORT_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load financial ledger' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const partyName = stripHtml(parsed.data.partyName);
    const upiRefOrTxId = stripHtml(parsed.data.upiRefOrTxId || '') || null;
    const panNumber = stripHtml(parsed.data.panNumber || '').toUpperCase() || null;
    const notes = stripHtml(parsed.data.notes || '') || null;
    const receiptNumber = parsed.data.is80GEligible
      ? `KCM-80G-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
      : null;

    const created = await prisma.$transaction(async (tx) => {
      const entry = await tx.financialLedgerEntry.create({
        data: {
          transactionDate: new Date(parsed.data.transactionDate),
          entryType: parsed.data.entryType,
          direction: parsed.data.direction,
          fundCategory: parsed.data.fundCategory,
          amountInr: parsed.data.amountInr,
          paymentMethod: parsed.data.paymentMethod,
          upiRefOrTxId,
          partyName,
          panNumber,
          is80GEligible: parsed.data.is80GEligible,
          receiptNumber,
          notes,
          recordedById: auth.uid,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `fin-create-${entry.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'FINANCIAL_ENTRY_CREATED',
            entryId: entry.id,
            direction: entry.direction,
            amountInr: entry.amountInr,
            upiRefOrTxId: entry.upiRefOrTxId,
          }),
        },
      });

      return entry;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'FINANCIAL_ENTRY_CREATED',
      resource: 'financial_ledger_entry',
      resourceId: created.id,
      metadata: {
        direction: created.direction,
        amountInr: created.amountInr,
        fundCategory: created.fundCategory,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, entry: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'Duplicate UPI/Transaction Reference ID detected.' },
        { status: 409 }
      );
    }
    console.error('[FINANCE_REPORT_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to record financial entry' },
      { status: 500 }
    );
  }
}
