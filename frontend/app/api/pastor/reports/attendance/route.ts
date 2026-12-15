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

const createAttendanceSchema = z.object({
  serviceDate: z.string().min(4),
  branch: z.enum(['MAIN_BRANCH', 'SUBHASH_NAGAR', 'MEDCHAL', 'ALL_CAMPUSES']),
  serviceType: z.enum([
    'SUNDAY_FIRST_SERVICE',
    'SUNDAY_SECOND_SERVICE',
    'FRIDAY_FASTING_PRAYER',
    'YOUTH_FELLOWSHIP',
    'SPECIAL_REVIVAL',
  ]),
  adultsCount: z.number().int().min(0).max(50000),
  youthCount: z.number().int().min(0).max(50000),
  childrenCount: z.number().int().min(0).max(50000),
  firstTimeVisitors: z.number().int().min(0).max(50000),
  usherLeaderName: z.string().min(2).max(100),
  notes: z.string().max(1000).optional().default(''),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const logs = await prisma.worshipAttendanceLog.findMany({
      orderBy: { serviceDate: 'desc' },
      take: 200,
    });

    return NextResponse.json(
      { success: true, logs },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[ATTENDANCE_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load attendance logs' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createAttendanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const totalHeadcount =
      parsed.data.adultsCount + parsed.data.youthCount + parsed.data.childrenCount;
    const usherLeaderName = stripHtml(parsed.data.usherLeaderName);
    const notes = stripHtml(parsed.data.notes || '');
    const serviceDate = new Date(parsed.data.serviceDate);

    const created = await prisma.$transaction(async (tx) => {
      const log = await tx.worshipAttendanceLog.create({
        data: {
          serviceDate,
          branch: parsed.data.branch,
          serviceType: parsed.data.serviceType,
          adultsCount: parsed.data.adultsCount,
          youthCount: parsed.data.youthCount,
          childrenCount: parsed.data.childrenCount,
          firstTimeVisitors: parsed.data.firstTimeVisitors,
          totalHeadcount,
          usherLeaderName,
          notes: notes || null,
          recordedById: auth.uid,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `att-create-${log.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'ATTENDANCE_LOG_CREATED',
            logId: log.id,
            branch: log.branch,
            serviceType: log.serviceType,
            totalHeadcount: log.totalHeadcount,
          }),
        },
      });

      return log;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'ATTENDANCE_LOG_CREATED',
      resource: 'worship_attendance_log',
      resourceId: created.id,
      metadata: {
        branch: created.branch,
        serviceType: created.serviceType,
        totalHeadcount: created.totalHeadcount,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, log: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        {
          success: false,
          error: 'An attendance record for this date, branch, and service type already exists.',
        },
        { status: 409 }
      );
    }
    console.error('[ATTENDANCE_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to log attendance' },
      { status: 500 }
    );
  }
}
