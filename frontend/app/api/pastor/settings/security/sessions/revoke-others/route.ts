import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const revokedCount = await prisma.$transaction(async (tx) => {
      const res = await tx.session.deleteMany({
        where: { userId: auth.uid, id: { not: auth.sessionId } },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `sess-rev-all-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'ALL_OTHER_SESSIONS_REVOKED',
            revokedCount: res.count,
          }),
        },
      });

      return res.count;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'ALL_OTHER_SESSIONS_REVOKED',
      resource: 'session',
      resourceId: auth.uid,
      metadata: { revokedCount },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, revokedCount });
  } catch (err: any) {
    console.error('[SESSION_REVOKE_OTHERS_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to revoke other sessions' }, { status: 500 });
  }
}
