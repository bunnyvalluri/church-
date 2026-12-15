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

const createPhotoSchema = z.object({
  albumId: z.string().min(1),
  caption: z.string().max(300).optional().default(''),
  r2ObjectKey: z.string().min(1).max(500),
  publicR2Url: z.string().url(),
  width: z.number().int().min(1).default(1920),
  height: z.number().int().min(1).default(1080),
  fileSizeBytes: z.number().int().min(0).default(0),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createPhotoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid photo payload' },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const album = await tx.photoAlbum.findUnique({ where: { id: parsed.data.albumId } });
      if (!album) return { notFound: true };

      const photo = await tx.galleryPhoto.create({
        data: {
          albumId: parsed.data.albumId,
          caption: stripHtml(parsed.data.caption || '') || null,
          r2ObjectKey: stripHtml(parsed.data.r2ObjectKey),
          publicR2Url: parsed.data.publicR2Url,
          width: parsed.data.width,
          height: parsed.data.height,
          fileSizeBytes: parsed.data.fileSizeBytes,
          uploadedById: auth.uid,
        },
      });

      await tx.photoAlbum.update({
        where: { id: album.id },
        data: {
          photoCount: { increment: 1 },
          coverR2Url: album.coverR2Url || photo.publicR2Url,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `gal-photo-add-${photo.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'GALLERY_PHOTO_UPLOADED',
            photoId: photo.id,
            albumId: album.id,
            r2ObjectKey: photo.r2ObjectKey,
          }),
        },
      });

      return { photo };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Album not found' }, { status: 404 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'GALLERY_PHOTO_UPLOADED',
      resource: 'gallery_photo',
      resourceId: result.photo.id,
      metadata: { albumId: result.photo.albumId },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, photo: result.photo }, { status: 201 });
  } catch (err: any) {
    console.error('[GALLERY_PHOTOS_POST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to save photo' }, { status: 500 });
  }
}
