import { NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { createR2PresignedPutUrl } from '@/lib/r2Presign';

const presignSchema = z.object({
  fileName: z.string().min(1).max(200),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileSize: z.number().int().positive().max(15 * 1024 * 1024),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = presignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid poster file' },
        { status: 400 }
      );
    }

    const ext = parsed.data.fileName.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
    const objectKey = `events/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${ext}`;
    const presigned = createR2PresignedPutUrl({
      objectKey,
      contentType: parsed.data.contentType,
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

    return NextResponse.json({ success: true, ...presigned });
  } catch (err) {
    console.error('[PASTOR/EVENTS/PRESIGN] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to generate upload URL' }, { status: 500 });
  }
}
