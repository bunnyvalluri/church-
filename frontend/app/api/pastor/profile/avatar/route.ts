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

const avatarSchema = z.object({
  avatarR2Key: z.string().min(1).max(500),
  avatarR2Url: z.string().url(),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = avatarSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid avatar payload' },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const profile = await tx.pastorProfile.update({
        where: { userId: auth.uid },
        data: {
          avatarR2Key: stripHtml(parsed.data.avatarR2Key),
          avatarR2Url: parsed.data.avatarR2Url,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `prof-avatar-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'PASTOR_AVATAR_UPDATED',
            avatarR2Key: profile.avatarR2Key,
          }),
        },
      });

      return profile;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'PASTOR_AVATAR_UPDATED',
      resource: 'pastor_profile',
      resourceId: updated.id,
      metadata: { avatarR2Key: updated.avatarR2Key },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, profile: updated });
  } catch (err: any) {
    console.error('[PASTOR_AVATAR_POST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update avatar' }, { status: 500 });
  }
}
