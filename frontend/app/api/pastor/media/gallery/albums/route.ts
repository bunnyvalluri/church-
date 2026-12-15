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

const createAlbumSchema = z.object({
  title: z.string().min(2, 'Album title is required').max(140),
  category: z.enum([
    'SUNDAY_WORSHIP',
    'YOUTH_VBS',
    'BAPTISM_SERVICE',
    'NGO_OUTREACH',
    'SPECIAL_CONVENTION',
  ]),
  eventDate: z.string().optional(),
  branch: z.enum(['MAIN_BRANCH', 'SUBHASH_NAGAR', 'MEDCHAL', 'ALL_CAMPUSES']).default('MAIN_BRANCH'),
  isPublic: z.boolean().optional().default(true),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const [albums, photos] = await Promise.all([
      prisma.photoAlbum.findMany({
        orderBy: { eventDate: 'desc' },
        take: 100,
      }),
      prisma.galleryPhoto.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);

    return NextResponse.json(
      { success: true, albums, photos },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[GALLERY_ALBUMS_GET_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to load photo gallery' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createAlbumSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const title = stripHtml(parsed.data.title);

    const album = await prisma.$transaction(async (tx) => {
      const created = await tx.photoAlbum.create({
        data: {
          title,
          category: parsed.data.category,
          eventDate: parsed.data.eventDate ? new Date(parsed.data.eventDate) : new Date(),
          branch: parsed.data.branch,
          isPublic: parsed.data.isPublic,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `gal-alb-create-${created.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'PHOTO_ALBUM_CREATED',
            albumId: created.id,
            title: created.title,
          }),
        },
      });

      return created;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'PHOTO_ALBUM_CREATED',
      resource: 'photo_album',
      resourceId: album.id,
      metadata: { title: album.title, category: album.category },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, album }, { status: 201 });
  } catch (err: any) {
    console.error('[GALLERY_ALBUMS_POST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to create album' }, { status: 500 });
  }
}
