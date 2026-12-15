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

const updateEntrySchema = z.object({
  amountInr: z.number().int().positive().optional(),
  partyName: z.string().min(2).max(120).optional(),
  is80GEligible: z.boolean().optional(),
  notes: z.string().max(1000).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteEntrySchema = z.object({
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = updateEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.financialLedgerEntry.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This ledger entry was modified by another user. Please refresh.',
        };
      }

      const updated = await tx.financialLedgerEntry.update({
        where: { id },
        data: {
          amountInr: parsed.data.amountInr ?? existing.amountInr,
          partyName: parsed.data.partyName ? stripHtml(parsed.data.partyName) : existing.partyName,
          is80GEligible: parsed.data.is80GEligible ?? existing.is80GEligible,
          notes:
            parsed.data.notes !== undefined
              ? stripHtml(parsed.data.notes) || null
              : existing.notes,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `fin-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'FINANCIAL_ENTRY_UPDATED',
            entryId: id,
            before: { amountInr: existing.amountInr },
            after: { amountInr: updated.amountInr },
          }),
        },
      });

      return { entry: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Ledger entry not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'FINANCIAL_ENTRY_UPDATED',
      resource: 'financial_ledger_entry',
      resourceId: id,
      metadata: { amountInr: result.entry.amountInr },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, entry: result.entry });
  } catch (err: any) {
    console.error('[FINANCE_REPORT_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update ledger entry' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = deleteEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.financialLedgerEntry.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This ledger entry was modified by another user. Please refresh.',
        };
      }

      await tx.financialLedgerEntry.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `fin-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'FINANCIAL_ENTRY_DELETED',
            entryId: id,
            amountInr: existing.amountInr,
          }),
        },
      });

      return { id };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Ledger entry not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'FINANCIAL_ENTRY_DELETED',
      resource: 'financial_ledger_entry',
      resourceId: id,
      metadata: {},
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[FINANCE_REPORT_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete ledger entry' }, { status: 500 });
  }
}
