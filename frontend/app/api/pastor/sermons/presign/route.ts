import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { createR2PresignedPutUrl } from '@/lib/r2Presign';
import crypto from 'crypto';

const ALLOWED_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB

const presignSchema = z.object({
  fileName: z.string().min(1).max(200),
  contentType: z.string().refine((v) => ALLOWED_MIME_TYPES.has(v), {
    message: 'Unsupported media MIME type',
  }),
  fileSize: z.number().int().positive().max(MAX_FILE_SIZE_BYTES, {
    message: 'File exceeds maximum allowed size of 500MB',
  }),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = presignSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid upload parameters',
        },
        { status: 400 }
      );
    }

    const { fileName, contentType, fileSize } = parsed.data;
    const safeExt = fileName.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'bin';
    const objectKey = `sermons/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${safeExt}`;

    const presigned = createR2PresignedPutUrl({
      objectKey,
      contentType,
      expiresInSeconds: 300,
    });

    await prisma.securityEvent.create({
      data: {
        userId: auth.uid,
        eventType: 'SECURITY_ALERT',
        ipAddress: auth.ip,
        idempotencyKey: crypto.randomUUID(),
      },
    });

    return NextResponse.json({
      success: true,
      ...presigned,
    });
  } catch (err) {
    console.error('[PASTOR/SERMONS/PRESIGN] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to generate upload URL' },
      { status: 500 }
    );
  }
}
