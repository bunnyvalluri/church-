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

const updateProfileSchema = z.object({
  fullName: z.string().min(2, 'Pastor name must be at least 2 characters').max(120),
  designation: z.string().min(2, 'Designation is required').max(80),
  email: z.string().email('Valid email address is required').max(160),
  phone: z.string().min(7, 'Valid contact phone is required').max(25),
  biography: z.string().max(1000, 'Biography cannot exceed 1000 characters'),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const profile = await prisma.$transaction(async (tx) => {
      let existing = await tx.pastorProfile.findUnique({
        where: { userId: auth.uid },
      });

      if (!existing) {
        existing = await tx.pastorProfile.create({
          data: {
            userId: auth.uid,
            email: auth.email,
            fullName: auth.name || 'Kurra Kristhu Raju',
          },
        });
      }
      return existing;
    });

    return NextResponse.json(
      { success: true, profile },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[PASTOR_PROFILE_GET_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to load profile' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();
    const fullName = stripHtml(parsed.data.fullName);
    const designation = stripHtml(parsed.data.designation);
    const email = stripHtml(parsed.data.email).toLowerCase();
    const phone = stripHtml(parsed.data.phone);
    const biography = stripHtml(parsed.data.biography);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.pastorProfile.findUnique({
        where: { userId: auth.uid },
      });

      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'Profile was modified in another session. Please refresh.',
        };
      }

      const updated = await tx.pastorProfile.update({
        where: { userId: auth.uid },
        data: {
          fullName,
          designation,
          email,
          phone,
          biography,
        },
      });

      // Sync User name/email if changed
      if (existing.email !== email || existing.fullName !== fullName) {
        await tx.user.update({
          where: { id: auth.uid },
          data: { name: fullName, email },
        });
      }

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `prof-upd-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'PASTOR_PROFILE_UPDATED',
            before: { fullName: existing.fullName, designation: existing.designation, email: existing.email },
            after: { fullName: updated.fullName, designation: updated.designation, email: updated.email },
          }),
        },
      });

      return { profile: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Profile not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'PASTOR_PROFILE_UPDATED',
      resource: 'pastor_profile',
      resourceId: result.profile.id,
      metadata: { fullName: result.profile.fullName, designation: result.profile.designation },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, profile: result.profile });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'This email address is already in use.' },
        { status: 409 }
      );
    }
    console.error('[PASTOR_PROFILE_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update profile' }, { status: 500 });
  }
}
