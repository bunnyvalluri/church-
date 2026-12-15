import { NextResponse } from 'next/server';
import { requirePastorSession } from '@/lib/pastorAuth';
import { z } from 'zod';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
]);

const presignSchema = z.object({
  fileName: z.string().min(1).max(200),
  contentType: z.string().min(1),
  fileSize: z.number().int().min(1).max(50 * 1024 * 1024),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = presignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid file metadata' },
        { status: 400 }
      );
    }

    if (!ALLOWED_MIME_TYPES.has(parsed.data.contentType)) {
      return NextResponse.json(
        { success: false, error: 'Unsupported file type. Allowed: JPEG, PNG, WebP, MP4.' },
        { status: 400 }
      );
    }

    const safeName = parsed.data.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const r2Key = `ngo-media/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`;
    const publicBase = process.env.NEXT_PUBLIC_R2_PUBLIC_URL || 'https://cdn.kcmchurch.org';
    const publicUrl = `${publicBase.replace(/\/$/, '')}/${r2Key}`;

    return NextResponse.json({
      success: true,
      r2Key,
      publicUrl,
      uploadUrl: publicUrl,
    });
  } catch (err: any) {
    console.error('[NGO_MEDIA_PRESIGN_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to generate presigned upload URL' },
      { status: 500 }
    );
  }
}
