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

const updateDocumentSchema = z.object({
  title: z.string().min(2).max(160).optional(),
  accessLevel: z.enum(['PUBLIC_CONGREGATION', 'CELL_LEADERS_ONLY', 'PASTOR_ADMIN_ONLY']).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteDocumentSchema = z.object({
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = updateDocumentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.churchDocument.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return { concurrencyError: 'This document was modified by another user. Please refresh.' };
      }

      const updated = await tx.churchDocument.update({
        where: { id },
        data: {
          title: parsed.data.title ? stripHtml(parsed.data.title) : existing.title,
          accessLevel: parsed.data.accessLevel ?? existing.accessLevel,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `doc-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CHURCH_DOCUMENT_UPDATED',
            documentId: id,
          }),
        },
      });

      return { document: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Document not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    return NextResponse.json({ success: true, document: result.document });
  } catch (err: any) {
    console.error('[DOCUMENTS_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update document' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = deleteDocumentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.churchDocument.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return { concurrencyError: 'This document was modified by another user. Please refresh.' };
      }

      await tx.churchDocument.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `doc-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CHURCH_DOCUMENT_DELETED',
            documentId: id,
            r2ObjectKey: existing.r2ObjectKey,
          }),
        },
      });

      return { id, r2ObjectKey: existing.r2ObjectKey };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Document not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CHURCH_DOCUMENT_DELETED',
      resource: 'church_document',
      resourceId: id,
      metadata: { r2ObjectKey: result.r2ObjectKey },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[DOCUMENTS_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete document' }, { status: 500 });
  }
}
