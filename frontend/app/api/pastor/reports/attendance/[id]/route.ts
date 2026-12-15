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

const updateAttendanceSchema = z.object({
  adultsCount: z.number().int().min(0).max(50000).optional(),
  youthCount: z.number().int().min(0).max(50000).optional(),
  childrenCount: z.number().int().min(0).max(50000).optional(),
  firstTimeVisitors: z.number().int().min(0).max(50000).optional(),
  usherLeaderName: z.string().min(2).max(100).optional(),
  notes: z.string().max(1000).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteAttendanceSchema = z.object({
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
    const parsed = updateAttendanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.worshipAttendanceLog.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This attendance record was modified by another user. Please refresh.',
        };
      }

      const adults = parsed.data.adultsCount ?? existing.adultsCount;
      const youth = parsed.data.youthCount ?? existing.youthCount;
      const children = parsed.data.childrenCount ?? existing.childrenCount;
      const totalHeadcount = adults + youth + children;

      const updated = await tx.worshipAttendanceLog.update({
        where: { id },
        data: {
          adultsCount: adults,
          youthCount: youth,
          childrenCount: children,
          firstTimeVisitors: parsed.data.firstTimeVisitors ?? existing.firstTimeVisitors,
          totalHeadcount,
          usherLeaderName: parsed.data.usherLeaderName
            ? stripHtml(parsed.data.usherLeaderName)
            : existing.usherLeaderName,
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
          idempotencyKey: `att-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'ATTENDANCE_LOG_UPDATED',
            logId: id,
            before: existing.totalHeadcount,
            after: updated.totalHeadcount,
          }),
        },
      });

      return { log: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Attendance record not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'ATTENDANCE_LOG_UPDATED',
      resource: 'worship_attendance_log',
      resourceId: id,
      metadata: { totalHeadcount: result.log.totalHeadcount },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, log: result.log });
  } catch (err: any) {
    console.error('[ATTENDANCE_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update attendance log' }, { status: 500 });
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
    const parsed = deleteAttendanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.worshipAttendanceLog.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This attendance record was modified by another user. Please refresh.',
        };
      }

      await tx.worshipAttendanceLog.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `att-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'ATTENDANCE_LOG_DELETED',
            logId: id,
          }),
        },
      });

      return { id };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Attendance record not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'ATTENDANCE_LOG_DELETED',
      resource: 'worship_attendance_log',
      resourceId: id,
      metadata: {},
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[ATTENDANCE_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete attendance log' }, { status: 500 });
  }
}
