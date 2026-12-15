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

const updatePhotoSchema = z.object({
  caption: z.string().max(300).optional(),
  setAsCover: z.boolean().optional(),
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
    const parsed = updatePhotoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.galleryPhoto.findUnique({ where: { id } });
      if (!existing) return null;

      const photo = await tx.galleryPhoto.update({
        where: { id },
        data: {
          caption:
            parsed.data.caption !== undefined
              ? stripHtml(parsed.data.caption) || null
              : existing.caption,
        },
      });

      if (parsed.data.setAsCover) {
        await tx.photoAlbum.update({
          where: { id: existing.albumId },
          data: { coverR2Url: existing.publicR2Url },
        });
      }

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `gal-photo-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'GALLERY_PHOTO_UPDATED',
            photoId: id,
            setAsCover: !!parsed.data.setAsCover,
          }),
        },
      });

      return photo;
    });

    if (!updated) {
      return NextResponse.json({ success: false, error: 'Photo not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, photo: updated });
  } catch (err: any) {
    console.error('[GALLERY_PHOTO_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update photo' }, { status: 500 });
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
      const existing = await tx.galleryPhoto.findUnique({ where: { id } });
      if (!existing) return null;

      await tx.galleryPhoto.delete({ where: { id } });
      await tx.photoAlbum.update({
        where: { id: existing.albumId },
        data: { photoCount: { decrement: 1 } },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `gal-photo-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'GALLERY_PHOTO_DELETED',
            photoId: id,
            r2ObjectKey: existing.r2ObjectKey,
          }),
        },
      });

      return existing;
    });

    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Photo not found' }, { status: 404 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'GALLERY_PHOTO_DELETED',
      resource: 'gallery_photo',
      resourceId: id,
      metadata: { r2ObjectKey: deleted.r2ObjectKey },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[GALLERY_PHOTO_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete photo' }, { status: 500 });
  }
}
