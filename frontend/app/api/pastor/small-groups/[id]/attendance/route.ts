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

const logAttendanceSchema = z.object({
  believersCount: z.number().int().min(0).max(5000),
  notes: z.string().max(500).optional().default(''),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = logAttendanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid attendance count' },
        { status: 400 }
      );
    }

    const notes = stripHtml(parsed.data.notes || '');

    const result = await prisma.$transaction(async (tx) => {
      const group = await tx.cellGroup.findUnique({ where: { id } });
      if (!group || !group.isActive) {
        return { notFound: true };
      }

      const log = await tx.cellAttendanceLog.create({
        data: {
          cellGroupId: id,
          believersCount: parsed.data.believersCount,
          notes: notes || null,
          recordedBy: auth.name || auth.email,
        },
      });

      // Automatically recalculate and persist avgAttendance
      const agg = await tx.cellAttendanceLog.aggregate({
        where: { cellGroupId: id },
        _avg: { believersCount: true },
      });

      const nextAvg = Math.round(agg._avg.believersCount ?? parsed.data.believersCount);

      const updatedGroup = await tx.cellGroup.update({
        where: { id },
        data: { avgAttendance: nextAvg },
        include: {
          members: { orderBy: { joinedAt: 'desc' } },
          attendanceLogs: { orderBy: { attendanceDate: 'desc' }, take: 10 },
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cell-att-${log.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CELL_ATTENDANCE_LOGGED',
            cellGroupId: id,
            believersCount: parsed.data.believersCount,
            newAvgAttendance: nextAvg,
          }),
        },
      });

      return { group: updatedGroup, log };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Cell group not found' }, { status: 404 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CELL_ATTENDANCE_LOGGED',
      resource: 'cell_group',
      resourceId: id,
      metadata: {
        believersCount: parsed.data.believersCount,
        avgAttendance: result.group.avgAttendance,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, group: result.group, log: result.log }, { status: 201 });
  } catch (err: any) {
    console.error('[SMALL_GROUPS_ATTENDANCE_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to log attendance' },
      { status: 500 }
    );
  }
}
