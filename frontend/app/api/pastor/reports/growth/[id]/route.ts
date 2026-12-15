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

const updateCohortSchema = z.object({
  cohortName: z.string().min(2).max(140).optional(),
  enrolledCount: z.number().int().min(1).max(50000).optional(),
  completedOrActiveCount: z.number().int().min(0).max(50000).optional(),
  mentorName: z.string().min(2).max(100).optional(),
  status: z.enum(['ON_TRACK', 'COMPLETED', 'NEEDS_FOLLOWUP']).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteCohortSchema = z.object({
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
    const parsed = updateCohortSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.discipleshipCohort.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This cohort was modified by another user. Please refresh.',
        };
      }

      const enrolled = parsed.data.enrolledCount ?? existing.enrolledCount;
      const retained = parsed.data.completedOrActiveCount ?? existing.completedOrActiveCount;
      const retentionPct = Number(((retained / Math.max(1, enrolled)) * 100).toFixed(1));

      const updated = await tx.discipleshipCohort.update({
        where: { id },
        data: {
          cohortName: parsed.data.cohortName ? stripHtml(parsed.data.cohortName) : existing.cohortName,
          enrolledCount: enrolled,
          completedOrActiveCount: retained,
          retentionPct,
          mentorName: parsed.data.mentorName ? stripHtml(parsed.data.mentorName) : existing.mentorName,
          status: parsed.data.status ?? existing.status,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `growth-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'GROWTH_COHORT_UPDATED',
            cohortId: id,
            before: { retentionPct: existing.retentionPct },
            after: { retentionPct: updated.retentionPct },
          }),
        },
      });

      return { cohort: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Cohort not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'GROWTH_COHORT_UPDATED',
      resource: 'discipleship_cohort',
      resourceId: id,
      metadata: { retentionPct: result.cohort.retentionPct },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, cohort: result.cohort });
  } catch (err: any) {
    console.error('[GROWTH_REPORT_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update cohort' }, { status: 500 });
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
    const parsed = deleteCohortSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.discipleshipCohort.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This cohort was modified by another user. Please refresh.',
        };
      }

      await tx.discipleshipCohort.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `growth-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'GROWTH_COHORT_DELETED',
            cohortId: id,
            cohortName: existing.cohortName,
          }),
        },
      });

      return { id };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Cohort not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'GROWTH_COHORT_DELETED',
      resource: 'discipleship_cohort',
      resourceId: id,
      metadata: {},
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[GROWTH_REPORT_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete cohort' }, { status: 500 });
  }
}
