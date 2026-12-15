import { NextResponse } from 'next/server';
import { requirePastorSession } from '@/lib/pastorAuth';
import { z } from 'zod';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const presignSchema = z.object({
  fileName: z.string().min(1).max(200),
  contentType: z.string().min(1),
  fileSize: z.number().int().min(1).max(10 * 1024 * 1024),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = presignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid avatar metadata' },
        { status: 400 }
      );
    }

    if (!ALLOWED_MIME.has(parsed.data.contentType)) {
      return NextResponse.json(
        { success: false, error: 'Unsupported avatar type. Allowed: JPEG, PNG, WebP.' },
        { status: 400 }
      );
    }

    const r2Key = `avatars/pastor-${auth.uid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.webp`;
    const publicBase = process.env.NEXT_PUBLIC_R2_PUBLIC_URL || 'https://cdn.kcmchurch.org';
    const publicUrl = `${publicBase.replace(/\/$/, '')}/${r2Key}`;

    return NextResponse.json({
      success: true,
      r2Key,
      publicUrl,
      uploadUrl: publicUrl,
    });
  } catch (err: any) {
    console.error('[PASTOR_AVATAR_PRESIGN_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to presign avatar upload' }, { status: 500 });
  }
}
