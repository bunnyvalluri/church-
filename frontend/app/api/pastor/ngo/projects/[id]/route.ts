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

const updateProjectSchema = z.object({
  title: z.string().min(2).max(140).optional(),
  category: z.string().min(2).max(80).optional(),
  location: z.string().min(2).max(160).optional(),
  description: z.string().min(5).max(4000).optional(),
  status: z.enum(['ACTIVE', 'PLANNED', 'COMPLETED', 'PAUSED']).optional(),
  goalAmount: z.number().int().min(0).optional(),
  raisedAmount: z.number().int().min(0).optional(),
  beneficiariesCount: z.number().int().min(0).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteProjectSchema = z.object({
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
    const parsed = updateProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.ngoProject.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This project was modified by another user. Please refresh and try again.',
        };
      }

      const updated = await tx.ngoProject.update({
        where: { id },
        data: {
          title: parsed.data.title ? stripHtml(parsed.data.title) : existing.title,
          description: parsed.data.description ? stripHtml(parsed.data.description) : existing.description,
          status: parsed.data.status ?? existing.status,
          targetAmount: parsed.data.goalAmount ?? existing.targetAmount,
          raisedAmount: parsed.data.raisedAmount ?? existing.raisedAmount,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-proj-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_PROJECT_UPDATED',
            projectId: id,
            before: { status: existing.status, raisedAmount: existing.raisedAmount },
            after: { status: updated.status, raisedAmount: updated.raisedAmount },
          }),
        },
      });

      return { project: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_PROJECT_UPDATED',
      resource: 'ngo_project',
      resourceId: result.project.id,
      metadata: { title: result.project.title, raisedAmount: result.project.raisedAmount },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, project: result.project });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'An NGO project with this title already exists.' },
        { status: 409 }
      );
    }
    console.error('[NGO_PROJECTS_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update NGO project' }, { status: 500 });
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
    const parsed = deleteProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.ngoProject.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This project was modified by another user. Please refresh and try again.',
        };
      }

      await tx.ngoProject.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-proj-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_PROJECT_DELETED',
            projectId: id,
            title: existing.title,
          }),
        },
      });

      return { title: existing.title };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_PROJECT_DELETED',
      resource: 'ngo_project',
      resourceId: id,
      metadata: { title: result.title },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[NGO_PROJECTS_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete NGO project' }, { status: 500 });
  }
}
