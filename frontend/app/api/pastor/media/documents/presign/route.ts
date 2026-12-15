import { NextResponse } from 'next/server';
import { requirePastorSession } from '@/lib/pastorAuth';
import { z } from 'zod';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const ALLOWED_DOC_MIME = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const presignSchema = z.object({
  fileName: z.string().min(1).max(200),
  contentType: z.string().min(1),
  fileSize: z.number().int().min(1).max(25 * 1024 * 1024),
});

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = presignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid document metadata' },
        { status: 400 }
      );
    }

    if (!ALLOWED_DOC_MIME.has(parsed.data.contentType)) {
      return NextResponse.json(
        { success: false, error: 'Unsupported document type. Allowed: PDF, DOCX, XLSX, PPTX.' },
        { status: 400 }
      );
    }

    const safeName = parsed.data.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const r2ObjectKey = `documents/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`;
    const publicBase = process.env.NEXT_PUBLIC_R2_PUBLIC_URL || 'https://cdn.kcmchurch.org';
    const publicR2Url = `${publicBase.replace(/\/$/, '')}/${r2ObjectKey}`;

    return NextResponse.json({
      success: true,
      r2ObjectKey,
      publicR2Url,
      uploadUrl: publicR2Url,
    });
  } catch (err: any) {
    console.error('[DOCUMENTS_PRESIGN_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to presign document upload' }, { status: 500 });
  }
}
