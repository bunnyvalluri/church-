import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import { z } from 'zod';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const updatePolicySchema = z.object({
  twoFactorEnabled: z.boolean(),
  twoFactorChannel: z.enum(['EMAIL_OTP', 'AUTHENTICATOR_TOTP']),
  autoSessionTimeoutEnabled: z.boolean(),
  auditLoggingEnabled: z.boolean(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const [policy, sessions, auditEvents] = await Promise.all([
      prisma.$transaction(async (tx) => {
        let p = await tx.pastorSecurityPolicy.findUnique({ where: { userId: auth.uid } });
        if (!p) {
          p = await tx.pastorSecurityPolicy.create({ data: { userId: auth.uid } });
        }
        return p;
      }),
      prisma.session.findMany({
        where: { userId: auth.uid, expiresAt: { gt: new Date() } },
        select: {
          id: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          expiresAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      prisma.securityEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        policy,
        currentSessionId: auth.sessionId,
        sessions,
        auditEvents,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[SECURITY_GET_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to load security center' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = updatePolicySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.pastorSecurityPolicy.findUnique({ where: { userId: auth.uid } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return { concurrencyError: 'Security policy was modified in another session. Please refresh.' };
      }

      const policy = await tx.pastorSecurityPolicy.update({
        where: { userId: auth.uid },
        data: {
          twoFactorEnabled: parsed.data.twoFactorEnabled,
          twoFactorChannel: parsed.data.twoFactorChannel,
          autoSessionTimeoutEnabled: parsed.data.autoSessionTimeoutEnabled,
          auditLoggingEnabled: parsed.data.auditLoggingEnabled,
        },
      });

      // Sync with PastorPreference
      await tx.pastorPreference.upsert({
        where: { userId: auth.uid },
        create: { userId: auth.uid, twoFactorEnabled: parsed.data.twoFactorEnabled },
        update: { twoFactorEnabled: parsed.data.twoFactorEnabled },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `sec-pol-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'SECURITY_POLICY_UPDATED',
            twoFactorEnabled: policy.twoFactorEnabled,
            autoSessionTimeoutEnabled: policy.autoSessionTimeoutEnabled,
            auditLoggingEnabled: policy.auditLoggingEnabled,
          }),
        },
      });

      return { policy };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Security policy not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'SECURITY_POLICY_UPDATED',
      resource: 'pastor_security_policy',
      resourceId: result.policy.id,
      metadata: { twoFactorEnabled: result.policy.twoFactorEnabled },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, policy: result.policy });
  } catch (err: any) {
    console.error('[SECURITY_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update security policy' }, { status: 500 });
  }
}
