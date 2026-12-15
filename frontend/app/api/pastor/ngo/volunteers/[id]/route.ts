import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import { z } from 'zod';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const updateVolunteerRequestSchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'DEPLOYED', 'REJECTED']),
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
    const parsed = updateVolunteerRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.ngoVolunteerRequest.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This volunteer request was modified by another user. Please refresh.',
        };
      }

      const updated = await tx.ngoVolunteerRequest.update({
        where: { id },
        data: { status: parsed.data.status },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-vol-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_VOLUNTEER_STATUS_UPDATED',
            requestId: id,
            before: existing.status,
            after: updated.status,
          }),
        },
      });

      return { request: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Volunteer request not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_VOLUNTEER_STATUS_UPDATED',
      resource: 'ngo_volunteer_request',
      resourceId: id,
      metadata: { status: result.request.status },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, request: result.request });
  } catch (err: any) {
    console.error('[NGO_VOLUNTEER_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update volunteer request' }, { status: 500 });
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
    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await tx.ngoVolunteerRequest.findUnique({ where: { id } });
      if (!existing) return null;

      await tx.ngoVolunteerRequest.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-vol-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_VOLUNTEER_DELETED',
            requestId: id,
            fullName: existing.fullName,
          }),
        },
      });

      return existing;
    });

    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Volunteer request not found' }, { status: 404 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_VOLUNTEER_DELETED',
      resource: 'ngo_volunteer_request',
      resourceId: id,
      metadata: { fullName: deleted.fullName },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[NGO_VOLUNTEER_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete volunteer request' }, { status: 500 });
  }
}
