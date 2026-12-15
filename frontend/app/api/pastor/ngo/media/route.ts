import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const [mediaLogs, totalCampaigns, activeCampaigns, totalMedia, totalVolunteers] =
      await Promise.all([
        prisma.ngoFieldMedia.findMany({
          orderBy: { capturedAt: 'desc' },
          take: 100,
        }),
        prisma.ngoProject.count(),
        prisma.ngoProject.count({ where: { status: 'ACTIVE' } }),
        prisma.ngoFieldMedia.count(),
        prisma.ngoVolunteerRequest.count(),
      ]);

    return NextResponse.json(
      {
        success: true,
        mediaLogs,
        kpis: {
          totalCampaigns,
          activeCampaigns,
          totalMedia,
          totalVolunteers,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[NGO_MEDIA_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load NGO field media' },
      { status: 500 }
    );
  }
}

const stripHtml = (input: string) =>
  sanitizeHtml(input, { allowedTags: [], allowedAttributes: {} }).trim();

const createMediaSchema = z.object({
  projectId: z.string().min(1),
  mediaType: z.enum(['IMAGE', 'VIDEO']).default('IMAGE'),
  r2Key: z.string().min(1).max(500),
  publicUrl: z.string().url(),
  caption: z.string().max(300).optional().default(''),
  locationTag: z.string().max(120).optional().default(''),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createMediaSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid media payload' },
        { status: 400 }
      );
    }

    const media = await prisma.$transaction(async (tx) => {
      const created = await tx.ngoFieldMedia.create({
        data: {
          projectId: parsed.data.projectId,
          mediaType: parsed.data.mediaType,
          r2Key: stripHtml(parsed.data.r2Key),
          publicUrl: parsed.data.publicUrl,
          caption: stripHtml(parsed.data.caption || '') || null,
          locationTag: stripHtml(parsed.data.locationTag || '') || null,
          uploadedById: auth.uid,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-media-${created.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_FIELD_MEDIA_UPLOADED',
            mediaId: created.id,
            projectId: created.projectId,
            r2Key: created.r2Key,
          }),
        },
      });

      return created;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_FIELD_MEDIA_UPLOADED',
      resource: 'ngo_field_media',
      resourceId: media.id,
      metadata: { projectId: media.projectId, mediaType: media.mediaType },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, media }, { status: 201 });
  } catch (err: any) {
    console.error('[NGO_MEDIA_POST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to register field media' }, { status: 500 });
  }
}
