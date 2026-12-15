import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    if (id === auth.sessionId) {
      return NextResponse.json(
        { success: false, error: 'Cannot revoke your current active session here.' },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.session.deleteMany({
        where: { id, userId: auth.uid },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `sess-rev-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({ action: 'SESSION_REVOKED', revokedSessionId: id }),
        },
      });
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'SESSION_REVOKED',
      resource: 'session',
      resourceId: id,
      metadata: {},
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[SESSION_REVOKE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to revoke session' }, { status: 500 });
  }
}
