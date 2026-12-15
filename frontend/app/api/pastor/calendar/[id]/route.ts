import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import { z } from 'zod';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const updateEventSchema = z.object({
  status: z.enum(['CONFIRMED', 'PENDING', 'COMPLETED', 'CANCELLED']).optional(),
  startAt: z.string().datetime().optional(),
  endAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteEventSchema = z.object({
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
    const parsed = updateEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.pastoralScheduleEvent.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This appointment was modified by another user. Please refresh.',
        };
      }

      const updated = await tx.pastoralScheduleEvent.update({
        where: { id },
        data: {
          status: parsed.data.status ?? existing.status,
          startAt: parsed.data.startAt ? new Date(parsed.data.startAt) : existing.startAt,
          endAt: parsed.data.endAt ? new Date(parsed.data.endAt) : existing.endAt,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cal-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'PASTORAL_EVENT_UPDATED',
            eventId: id,
            before: { status: existing.status },
            after: { status: updated.status },
          }),
        },
      });

      return { event: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Appointment not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'PASTORAL_EVENT_UPDATED',
      resource: 'pastoral_schedule_event',
      resourceId: id,
      metadata: { status: result.event.status },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, event: result.event });
  } catch (err: any) {
    console.error('[CALENDAR_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update appointment' }, { status: 500 });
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
    const parsed = deleteEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.pastoralScheduleEvent.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This appointment was modified by another user. Please refresh.',
        };
      }

      await tx.pastoralScheduleEvent.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cal-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'PASTORAL_EVENT_DELETED',
            eventId: id,
            title: existing.title,
          }),
        },
      });

      return { id };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Appointment not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'PASTORAL_EVENT_DELETED',
      resource: 'pastoral_schedule_event',
      resourceId: id,
      metadata: {},
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[CALENDAR_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete appointment' }, { status: 500 });
  }
}
