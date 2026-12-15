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

const createVideoSchema = z.object({
  title: z.string().min(2).max(160),
  category: z.enum([
    'SUNDAY_LIVE_STREAM',
    'SERMON_HIGHLIGHT',
    'TESTIMONY_DOCUMENTARY',
    'YOUTH_WORSHIP',
    'CONFERENCE_BROADCAST',
  ]),
  sourceType: z.enum(['CLOUDFLARE_R2', 'YOUTUBE']),
  playbackUrl: z.string().url(),
  youtubeVideoId: z.string().max(30).optional().nullable(),
  r2ObjectKey: z.string().max(500).optional().nullable(),
  thumbnailR2Url: z.string().url(),
  speakerName: z.string().max(100).optional().default('Pastor Kristhuraju'),
  durationLabel: z.string().max(20).optional().default(''),
  isPublic: z.boolean().optional().default(true),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const videos = await prisma.videoArchiveItem.findMany({
      orderBy: { recordedDate: 'desc' },
      take: 200,
    });

    return NextResponse.json(
      { success: true, videos },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[VIDEOS_GET_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to load video archives' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createVideoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const video = await tx.videoArchiveItem.create({
        data: {
          title: stripHtml(parsed.data.title),
          category: parsed.data.category,
          sourceType: parsed.data.sourceType,
          playbackUrl: parsed.data.playbackUrl,
          youtubeVideoId: parsed.data.youtubeVideoId || null,
          r2ObjectKey: parsed.data.r2ObjectKey || null,
          thumbnailR2Url: parsed.data.thumbnailR2Url,
          speakerName: stripHtml(parsed.data.speakerName || 'Pastor Kristhuraju'),
          durationLabel: stripHtml(parsed.data.durationLabel || '') || null,
          isPublic: parsed.data.isPublic,
          uploadedById: auth.uid,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `vid-create-${video.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'VIDEO_ARCHIVE_CREATED',
            videoId: video.id,
            title: video.title,
            sourceType: video.sourceType,
          }),
        },
      });

      return video;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'VIDEO_ARCHIVE_CREATED',
      resource: 'video_archive_item',
      resourceId: created.id,
      metadata: { title: created.title, sourceType: created.sourceType },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, video: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'This video is already archived.' },
        { status: 409 }
      );
    }
    console.error('[VIDEOS_POST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to archive video' }, { status: 500 });
  }
}
