import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { uploadBufferToCloudinary } from '@/lib/cloudinary';
import { validateFileSecurity } from '@/lib/uploadSecurity';
import { sendPushNotification } from '@/lib/firebaseAdmin';
import { safeTriggerCompanionEvent } from '@/lib/socketTrigger';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';

const createSermonJsonSchema = z.object({
  title: z.string().min(2).max(200),
  scripture: z.string().max(200).optional().default(''),
  category: z.string().min(1).max(100).default('Sunday Worship'),
  duration: z.string().max(30).optional().default('40:00'),
  status: z.enum(['Draft', 'Published']).default('Published'),
  description: z.string().max(5000).optional().default(''),
  mediaUrl: z.string().url().optional().nullable(),
  mediaKey: z.string().max(500).optional().nullable(),
  mediaType: z.enum(['audio', 'video', 'image']).optional().nullable(),
});

const stripHtml = (input: string) =>
  sanitizeHtml(input, { allowedTags: [], allowedAttributes: {} }).trim();

export const dynamic = 'force-dynamic';



export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const statusParam = (searchParams.get('status') || 'ALL').toUpperCase();
    const categoryParam = (searchParams.get('category') || '').trim();
    const cursor = searchParams.get('cursor') || undefined;
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '20', 10) || 20, 1), 50);

    const where: any = { isDeleted: false };
    if (statusParam === 'PUBLISHED' || statusParam === 'DRAFT') {
      where.status = statusParam;
    }
    if (categoryParam && categoryParam !== 'ALL') {
      where.category = categoryParam;
    }
    if (q.length > 0) {
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { bibleVerse: { contains: q, mode: 'insensitive' } },
        { category: { contains: q, mode: 'insensitive' } },
      ];
    }

    const dbSermons = await prisma.sermon.findMany({
      where,
      select: {
        id: true,
        title: true,
        slug: true,
        speaker: true,
        pastor: true,
        category: true,
        date: true,
        duration: true,
        thumbnail: true,
        videoUrl: true,
        audioUrl: true,
        status: true,
        tags: true,
        views: true,
        bibleVerse: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = dbSermons.length > limit;
    const items = hasMore ? dbSermons.slice(0, limit) : dbSermons;
    const nextCursor = hasMore ? items[items.length - 1]?.id : null;

    return NextResponse.json(
      {
        success: true,
        sermons: items,
        nextCursor,
        hasMore,
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err: any) {
    console.error('[PASTOR/SERMON/GET] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Database error occurred while fetching sermons' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const rawBody = await req.json();
      const parsed = createSermonJsonSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || 'Invalid sermon data' },
          { status: 400 }
        );
      }

      const cleanTitle = stripHtml(parsed.data.title);
      const cleanScripture = stripHtml(parsed.data.scripture);
      const cleanCategory = stripHtml(parsed.data.category);
      const cleanDuration = stripHtml(parsed.data.duration);
      const cleanDescription = stripHtml(parsed.data.description || cleanTitle);
      const slug = `${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${crypto.randomUUID().slice(0, 6)}`;

      const isVideo = parsed.data.mediaType === 'video';
      const isAudio = parsed.data.mediaType === 'audio';
      const isImage = parsed.data.mediaType === 'image';

      const createdSermon = await prisma.$transaction(async (tx) => {
        const sermon = await tx.sermon.create({
          data: {
            title: cleanTitle,
            slug,
            description: cleanDescription,
            bibleVerse: cleanScripture || null,
            speaker: auth.name || auth.email,
            pastor: auth.name || auth.email,
            category: cleanCategory,
            duration: cleanDuration,
            status: parsed.data.status === 'Published' ? 'PUBLISHED' : 'DRAFT',
            date: new Date(),
            videoUrl: isVideo ? parsed.data.mediaUrl || null : null,
            videoPublicId: isVideo ? parsed.data.mediaKey || null : null,
            audioUrl: isAudio ? parsed.data.mediaUrl || null : null,
            audioPublicId: isAudio ? parsed.data.mediaKey || null : null,
            thumbnail: isImage ? parsed.data.mediaUrl || '/sermons/default.jpg' : '/sermons/default.jpg',
            thumbnailPublicId: isImage ? parsed.data.mediaKey || null : null,
          },
          select: {
            id: true,
            title: true,
            bibleVerse: true,
            category: true,
            duration: true,
            status: true,
            videoUrl: true,
            audioUrl: true,
            thumbnail: true,
            createdAt: true,
          },
        });

        await tx.securityEvent.create({
          data: {
            userId: auth.uid,
            eventType: 'SECURITY_ALERT',
            ipAddress: auth.ip,
            idempotencyKey: crypto.randomUUID(),
          },
        });

        return sermon;
      });

      return NextResponse.json(
        {
          success: true,
          sermon: {
            id: createdSermon.id,
            title: createdSermon.title,
            scripture: createdSermon.bibleVerse,
            category: createdSermon.category,
            duration: createdSermon.duration || '40:00',
            status: createdSermon.status,
            mediaUrl: createdSermon.videoUrl || createdSermon.audioUrl || createdSermon.thumbnail,
            createdAt: createdSermon.createdAt.toISOString(),
          },
        },
        { status: 201 }
      );
    }

    let title = "";
    let pastor = "";
    let scripture = "";
    let category = "";
    let description = "";
    let dateStr = "";
    let videoUrl = "";
    let thumbnailFile: File | null = null;
    let videoFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      title = (formData.get("title") as string) || "";
      pastor = (formData.get("pastor") as string) || "";
      scripture = (formData.get("scripture") as string) || "";
      category = (formData.get("category") as string) || "";
      description = (formData.get("description") as string) || "";
      dateStr = (formData.get("date") as string) || (formData.get("sermonDate") as string) || "";
      videoUrl = (formData.get("videoUrl") as string) || "";

      thumbnailFile = formData.get("thumbnailFile") as File | null;
      videoFile = formData.get("videoFile") as File | null;
    } else {
      const body = await req.json();
      title = body.title || "";
      pastor = body.pastor || "";
      scripture = body.scripture || "";
      category = body.category || "";
      description = body.description || "";
      dateStr = body.date || body.sermonDate || "";
      videoUrl = body.videoUrl || "";
    }

    if (!title || !pastor || !category) {
      return NextResponse.json({ error: 'Title, pastor name and category are required' }, { status: 400 });
    }

    let thumbnail = "/sermons/default.jpg";
    let thumbnailPublicId: string | null = null;
    let videoUrlFinal = videoUrl || null;
    let videoPublicId: string | null = null;

    // 1. Handle Cloudinary Upload for Thumbnail
    if (thumbnailFile && thumbnailFile.size > 0) {
      const buffer = Buffer.from(await thumbnailFile.arrayBuffer());
      const validation = validateFileSecurity(buffer, thumbnailFile.name, thumbnailFile.type);
      if (!validation.isValid) {
        return NextResponse.json({ error: `Thumbnail validation failed: ${validation.error}` }, { status: 422 });
      }
      const uploadResult = await uploadBufferToCloudinary(buffer, "sermons", "image");
      thumbnail = uploadResult.secure_url;
      thumbnailPublicId = uploadResult.public_id;
    }

    // 2. Handle Cloudinary Upload for Video
    if (videoFile && videoFile.size > 0) {
      const buffer = Buffer.from(await videoFile.arrayBuffer());
      const validation = validateFileSecurity(buffer, videoFile.name, videoFile.type);
      if (!validation.isValid) {
        return NextResponse.json({ error: `Video validation failed: ${validation.error}` }, { status: 422 });
      }
      const uploadResult = await uploadBufferToCloudinary(buffer, "sermons", "video");
      videoUrlFinal = uploadResult.secure_url;
      videoPublicId = uploadResult.public_id;
    }

    const tags = scripture ? [scripture] : [];
    const date = dateStr ? new Date(dateStr) : new Date();

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now();
    const sermonData = {
      title,
      slug,
      speaker: pastor,
      description: description || `Sermon by ${pastor} — ${scripture || category}`,
      pastor,
      date,
      videoUrl: videoUrlFinal,
      videoPublicId,
      thumbnail,
      thumbnailPublicId,
      category,
      tags,
    };

    const newSermon = await prisma.sermon.create({
      data: sermonData,
    });

    // Non-blocking real-time broadcast and notifications (10x faster response)
    Promise.allSettled([
      safeTriggerCompanionEvent("sermon:uploaded", {
        id: newSermon.id,
        title: newSermon.title,
        pastor: newSermon.pastor,
        category: newSermon.category,
        description: newSermon.description,
        videoUrl: newSermon.videoUrl,
        thumbnail: newSermon.thumbnail,
        date: newSermon.date,
        views: newSermon.views,
        popupType: "sermon-uploaded",
        timestamp: new Date(),
      }),
      safeTriggerCompanionEvent("notification:popup", {
        title: "📖 New Sermon Uploaded",
        description: `"${newSermon.title}" by ${newSermon.pastor}`,
        popupType: "sermon-uploaded",
        link: "/pastor",
        icon: "play",
        timestamp: new Date(),
      }),
      (async () => {
        try {
          const deviceTokenModel = (prisma as any).deviceToken;
          const deviceRecords = deviceTokenModel
            ? await deviceTokenModel.findMany({ select: { token: true }, take: 500 })
            : [];
          const tokens = deviceRecords.map((d: any) => d.token);

          if (tokens.length > 0) {
            await sendPushNotification(
              tokens,
              "📖 New Sermon Available",
              `"${newSermon.title}" by ${newSermon.pastor}`,
              { link: "/pastor" }
            );
          }
        } catch (pushErr) {
          console.warn("[API/PASTOR/SERMONS] FCM Push notifications skipped/failed:", pushErr);
        }
      })(),
      prisma.notification.create({
        data: {
          type: "sermon-uploaded",
          title: "New Sermon Uploaded",
          content: `"${newSermon.title}" by ${newSermon.pastor}`,
          link: "/pastor",
        },
      }).catch((dbNotifErr) => {
        console.warn("[API/PASTOR/SERMONS] Notification log creation failed:", dbNotifErr);
      }),
    ]).catch((err) => console.warn("[API/PASTOR/SERMONS] Background notifications error:", err));

    return NextResponse.json({ success: true, sermon: newSermon });
  } catch (err: any) {
    console.error('[PASTOR/SERMON/POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Database error occurred while creating sermon' },
      { status: 500 }
    );
  }
}


export async function PATCH(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const sermonId = searchParams.get('id');

    if (!sermonId) {
      return NextResponse.json({ error: 'Sermon ID is required' }, { status: 400 });
    }

    const existingSermon = await prisma.sermon.findUnique({
      where: { id: sermonId },
    });

    if (!existingSermon) {
      return NextResponse.json({ error: 'Sermon not found' }, { status: 404 });
    }

    let title = "";
    let pastor = "";
    let scripture = "";
    let category = "";
    let description = "";
    let dateStr = "";
    let videoUrl = "";
    let thumbnailFile: File | null = null;
    let videoFile: File | null = null;

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      title = (formData.get("title") as string) || "";
      pastor = (formData.get("pastor") as string) || "";
      scripture = (formData.get("scripture") as string) || "";
      category = (formData.get("category") as string) || "";
      description = (formData.get("description") as string) || "";
      dateStr = (formData.get("date") as string) || (formData.get("sermonDate") as string) || "";
      videoUrl = (formData.get("videoUrl") as string) || "";

      thumbnailFile = formData.get("thumbnailFile") as File | null;
      videoFile = formData.get("videoFile") as File | null;
    } else {
      const body = await req.json();
      title = body.title || "";
      pastor = body.pastor || "";
      scripture = body.scripture || "";
      category = body.category || "";
      description = body.description || "";
      dateStr = body.date || body.sermonDate || "";
      videoUrl = body.videoUrl || "";
    }

    const updateData: any = {};
    if (title) updateData.title = title;
    if (pastor) updateData.pastor = pastor;
    if (category) updateData.category = category;
    if (description) updateData.description = description;
    if (dateStr) updateData.date = new Date(dateStr);
    
    if (scripture !== undefined) {
      updateData.tags = scripture ? [scripture] : [];
    }

    if (thumbnailFile && thumbnailFile.size > 0) {
      const buffer = Buffer.from(await thumbnailFile.arrayBuffer());
      const validation = validateFileSecurity(buffer, thumbnailFile.name, thumbnailFile.type);
      if (!validation.isValid) {
        return NextResponse.json({ error: `Thumbnail validation failed: ${validation.error}` }, { status: 422 });
      }
      const uploadResult = await uploadBufferToCloudinary(buffer, "sermons", "image");
      updateData.thumbnail = uploadResult.secure_url;
      updateData.thumbnailPublicId = uploadResult.public_id;
    }

    if (videoFile && videoFile.size > 0) {
      const buffer = Buffer.from(await videoFile.arrayBuffer());
      const validation = validateFileSecurity(buffer, videoFile.name, videoFile.type);
      if (!validation.isValid) {
        return NextResponse.json({ error: `Video validation failed: ${validation.error}` }, { status: 422 });
      }
      const uploadResult = await uploadBufferToCloudinary(buffer, "sermons", "video");
      updateData.videoUrl = uploadResult.secure_url;
      updateData.videoPublicId = uploadResult.public_id;
    } else if (videoUrl !== undefined) {
      updateData.videoUrl = videoUrl || null;
    }

    const updatedSermon = await prisma.sermon.update({
      where: { id: sermonId },
      data: updateData,
    });

    await safeTriggerCompanionEvent("sermon:uploaded", {
      id: updatedSermon.id,
      title: updatedSermon.title,
      pastor: updatedSermon.pastor,
      category: updatedSermon.category,
      description: updatedSermon.description,
      videoUrl: updatedSermon.videoUrl,
      thumbnail: updatedSermon.thumbnail,
      date: updatedSermon.date,
      views: updatedSermon.views,
      action: "updated",
      timestamp: new Date(),
    });

    return NextResponse.json({ success: true, sermon: updatedSermon });
  } catch (err: any) {
    console.error('[PASTOR/SERMON/PATCH] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Database error occurred while updating sermon' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  // Protect route using requireEventManagerOrDev (allows PASTOR, EVENT_MANAGER, ADMIN, SUPER_ADMIN)
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const sermonId = searchParams.get('id');

    if (!sermonId) {
      return NextResponse.json({ error: 'Sermon ID is required' }, { status: 400 });
    }

    const deletedSermon = await prisma.sermon.delete({
      where: { id: sermonId },
    });

    // Broadcast Socket.io companion update so landing page updates instantly
    await safeTriggerCompanionEvent("sermon:uploaded", {
      id: deletedSermon.id,
      action: "deleted",
    });

    return NextResponse.json({ success: true, message: 'Sermon deleted successfully' });
  } catch (err: any) {
    console.error('[PASTOR/SERMON/DELETE] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Database error occurred while deleting sermon' },
      { status: 500 }
    );
  }
}


