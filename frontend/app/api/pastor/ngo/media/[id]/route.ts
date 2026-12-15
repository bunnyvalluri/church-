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

const updateMediaSchema = z.object({
  caption: z.string().max(300).optional(),
  locationTag: z.string().max(120).optional(),
  publicUrl: z.string().url().optional(),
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
    const parsed = updateMediaSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.ngoFieldMedia.findUnique({ where: { id } });
      if (!existing) return null;

      const media = await tx.ngoFieldMedia.update({
        where: { id },
        data: {
          caption: parsed.data.caption !== undefined ? stripHtml(parsed.data.caption) || null : existing.caption,
          locationTag: parsed.data.locationTag !== undefined ? stripHtml(parsed.data.locationTag) || null : existing.locationTag,
          publicUrl: parsed.data.publicUrl ?? existing.publicUrl,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-media-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_FIELD_MEDIA_UPDATED',
            mediaId: id,
          }),
        },
      });

      return media;
    });

    if (!updated) {
      return NextResponse.json({ success: false, error: 'Media log not found' }, { status: 404 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_FIELD_MEDIA_UPDATED',
      resource: 'ngo_field_media',
      resourceId: id,
      metadata: { caption: updated.caption },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, media: updated });
  } catch (err: any) {
    console.error('[NGO_MEDIA_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update media log' }, { status: 500 });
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
      const existing = await tx.ngoFieldMedia.findUnique({ where: { id } });
      if (!existing) return null;

      await tx.ngoFieldMedia.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-media-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_FIELD_MEDIA_DELETED',
            mediaId: id,
            r2Key: existing.r2Key,
          }),
        },
      });

      return existing;
    });

    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Media log not found' }, { status: 404 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_FIELD_MEDIA_DELETED',
      resource: 'ngo_field_media',
      resourceId: id,
      metadata: { r2Key: deleted.r2Key },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[NGO_MEDIA_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete media log' }, { status: 500 });
  }
}
