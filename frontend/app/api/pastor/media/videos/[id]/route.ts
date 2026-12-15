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

const updateVideoSchema = z.object({
  title: z.string().min(2).max(160).optional(),
  isPublic: z.boolean().optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteVideoSchema = z.object({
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
    const parsed = updateVideoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.videoArchiveItem.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return { concurrencyError: 'This video was modified by another user. Please refresh.' };
      }

      const updated = await tx.videoArchiveItem.update({
        where: { id },
        data: {
          title: parsed.data.title ? stripHtml(parsed.data.title) : existing.title,
          isPublic: parsed.data.isPublic ?? existing.isPublic,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `vid-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'VIDEO_ARCHIVE_UPDATED',
            videoId: id,
          }),
        },
      });

      return { video: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Video not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    return NextResponse.json({ success: true, video: result.video });
  } catch (err: any) {
    console.error('[VIDEOS_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update video' }, { status: 500 });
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
    const parsed = deleteVideoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.videoArchiveItem.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return { concurrencyError: 'This video was modified by another user. Please refresh.' };
      }

      await tx.videoArchiveItem.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `vid-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'VIDEO_ARCHIVE_DELETED',
            videoId: id,
            r2ObjectKey: existing.r2ObjectKey,
          }),
        },
      });

      return { id, r2ObjectKey: existing.r2ObjectKey };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Video not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'VIDEO_ARCHIVE_DELETED',
      resource: 'video_archive_item',
      resourceId: id,
      metadata: { r2ObjectKey: result.r2ObjectKey },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[VIDEOS_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete video' }, { status: 500 });
  }
}
