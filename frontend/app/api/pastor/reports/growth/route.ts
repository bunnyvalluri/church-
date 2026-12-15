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

const createCohortSchema = z.object({
  cohortName: z.string().min(2).max(140),
  campusOrZone: z.string().min(2).max(80),
  enrolledCount: z.number().int().min(1).max(50000),
  completedOrActiveCount: z.number().int().min(0).max(50000),
  mentorName: z.string().min(2).max(100),
  status: z.enum(['ON_TRACK', 'COMPLETED', 'NEEDS_FOLLOWUP']).default('ON_TRACK'),
  startDate: z.string().optional(),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const [cohorts, metrics, totalMembers, baptizedMembers, activeCells] = await Promise.all([
      prisma.discipleshipCohort.findMany({ orderBy: { startDate: 'desc' }, take: 100 }),
      prisma.churchGrowthMetric.findMany({ orderBy: [{ year: 'desc' }, { quarterOrMonth: 'desc' }], take: 100 }),
      prisma.churchMember.count(),
      prisma.churchMember.count({ where: { baptismStatus: 'BAPTIZED' } }),
      prisma.cellGroup.count({ where: { isActive: true } }),
    ]);

    return NextResponse.json(
      {
        success: true,
        cohorts,
        metrics,
        rollups: {
          totalMembers,
          baptizedMembers,
          activeCells,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[GROWTH_REPORT_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load growth analytics' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createCohortSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const retentionPct = Number(
      ((parsed.data.completedOrActiveCount / parsed.data.enrolledCount) * 100).toFixed(1)
    );

    const created = await prisma.$transaction(async (tx) => {
      const cohort = await tx.discipleshipCohort.create({
        data: {
          cohortName: stripHtml(parsed.data.cohortName),
          campusOrZone: stripHtml(parsed.data.campusOrZone),
          enrolledCount: parsed.data.enrolledCount,
          completedOrActiveCount: parsed.data.completedOrActiveCount,
          retentionPct,
          mentorName: stripHtml(parsed.data.mentorName),
          status: parsed.data.status,
          startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : new Date(),
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `growth-create-${cohort.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'GROWTH_COHORT_CREATED',
            cohortId: cohort.id,
            cohortName: cohort.cohortName,
            retentionPct: cohort.retentionPct,
          }),
        },
      });

      return cohort;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'GROWTH_COHORT_CREATED',
      resource: 'discipleship_cohort',
      resourceId: created.id,
      metadata: { cohortName: created.cohortName, retentionPct: created.retentionPct },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, cohort: created }, { status: 201 });
  } catch (err: any) {
    console.error('[GROWTH_REPORT_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to log growth milestone' },
      { status: 500 }
    );
  }
}
