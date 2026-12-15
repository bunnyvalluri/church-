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

const createDocumentSchema = z.object({
  title: z.string().min(2).max(160),
  category: z.enum([
    'BIBLE_STUDY_GUIDE',
    'CERTIFICATE_TEMPLATE',
    'ADMIN_POLICY',
    'SERMON_OUTLINE',
    'YOUTH_SUNDAY_SCHOOL',
    'NGO_REPORT_DOC',
  ]),
  fileFormat: z.enum(['PDF', 'DOCX', 'XLSX', 'PPTX']),
  mimeType: z.string().min(1).max(120),
  fileSizeBytes: z.number().int().min(1).max(25 * 1024 * 1024),
  languageCode: z.enum(['EN', 'TE', 'HI', 'MULTI']).default('EN'),
  r2ObjectKey: z.string().min(1).max(500),
  publicR2Url: z.string().url(),
  accessLevel: z
    .enum(['PUBLIC_CONGREGATION', 'CELL_LEADERS_ONLY', 'PASTOR_ADMIN_ONLY'])
    .default('PUBLIC_CONGREGATION'),
  versionLabel: z.string().max(30).optional().default('v1.0'),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const documents = await prisma.churchDocument.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });

    return NextResponse.json(
      { success: true, documents },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[DOCUMENTS_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load document library' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createDocumentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const doc = await tx.churchDocument.create({
        data: {
          title: stripHtml(parsed.data.title),
          category: parsed.data.category,
          fileFormat: parsed.data.fileFormat,
          mimeType: stripHtml(parsed.data.mimeType),
          fileSizeBytes: parsed.data.fileSizeBytes,
          languageCode: parsed.data.languageCode,
          r2ObjectKey: stripHtml(parsed.data.r2ObjectKey),
          publicR2Url: parsed.data.publicR2Url,
          accessLevel: parsed.data.accessLevel,
          versionLabel: stripHtml(parsed.data.versionLabel || 'v1.0') || 'v1.0',
          uploadedById: auth.uid,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `doc-create-${doc.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CHURCH_DOCUMENT_UPLOADED',
            documentId: doc.id,
            title: doc.title,
            accessLevel: doc.accessLevel,
          }),
        },
      });

      return doc;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CHURCH_DOCUMENT_UPLOADED',
      resource: 'church_document',
      resourceId: created.id,
      metadata: { title: created.title, fileFormat: created.fileFormat },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, document: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        {
          success: false,
          error: 'A document with this title, version, and language already exists.',
        },
        { status: 409 }
      );
    }
    console.error('[DOCUMENTS_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to register document' },
      { status: 500 }
    );
  }
}
