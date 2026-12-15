import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import { z } from 'zod';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const passwordSchema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = passwordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid password payload' },
        { status: 400 }
      );
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(parsed.data.newPassword, salt, 64).toString('hex');
    const passwordHash = `${salt}:${derived}`;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: auth.uid },
        data: { password: passwordHash },
      });

      await tx.pastorSecurityPolicy.upsert({
        where: { userId: auth.uid },
        create: { userId: auth.uid, passwordUpdatedAt: new Date() },
        update: { passwordUpdatedAt: new Date() },
      });

      // Revoke all other active sessions
      await tx.session.deleteMany({
        where: { userId: auth.uid, id: { not: auth.sessionId } },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'PASSWORD_CHANGED',
          idempotencyKey: `pwd-chg-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({ action: 'PASSWORD_CHANGED' }),
        },
      });
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'PASSWORD_CHANGED',
      resource: 'user',
      resourceId: auth.uid,
      metadata: {},
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('[SECURITY_PASSWORD_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update password' }, { status: 500 });
  }
}
