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

const updateCellGroupSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  leaderName: z.string().min(2).max(100).optional(),
  locationAddress: z.string().min(2).max(200).optional(),
  meetingDay: z.string().max(30).optional(),
  meetingTime: z.string().min(2).max(50).optional(),
  avgAttendance: z.number().int().min(0).max(5000).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteCellGroupSchema = z.object({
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
    const parsed = updateCellGroupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.cellGroup.findUnique({ where: { id } });
      if (!existing || !existing.isActive) {
        return { notFound: true };
      }

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This cell group was modified by another user. Please refresh and try again.',
        };
      }

      const updated = await tx.cellGroup.update({
        where: { id },
        data: {
          name: parsed.data.name ? stripHtml(parsed.data.name) : existing.name,
          leaderName: parsed.data.leaderName ? stripHtml(parsed.data.leaderName) : existing.leaderName,
          locationAddress: parsed.data.locationAddress ? stripHtml(parsed.data.locationAddress) : existing.locationAddress,
          meetingDay: parsed.data.meetingDay ? stripHtml(parsed.data.meetingDay) : existing.meetingDay,
          meetingTime: parsed.data.meetingTime ? stripHtml(parsed.data.meetingTime) : existing.meetingTime,
          avgAttendance: parsed.data.avgAttendance ?? existing.avgAttendance,
        },
        include: {
          members: { orderBy: { joinedAt: 'desc' } },
          attendanceLogs: { orderBy: { attendanceDate: 'desc' }, take: 10 },
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cell-update-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CELL_GROUP_UPDATED',
            cellGroupId: id,
            before: {
              name: existing.name,
              leaderName: existing.leaderName,
              locationAddress: existing.locationAddress,
              meetingTime: existing.meetingTime,
            },
            after: {
              name: updated.name,
              leaderName: updated.leaderName,
              locationAddress: updated.locationAddress,
              meetingTime: updated.meetingTime,
            },
          }),
        },
      });

      return { group: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Cell group not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CELL_GROUP_UPDATED',
      resource: 'cell_group',
      resourceId: result.group.id,
      metadata: { name: result.group.name, leaderName: result.group.leaderName },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, group: result.group });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'A cell group with this name already exists in this branch.' },
        { status: 409 }
      );
    }
    console.error('[SMALL_GROUPS_PATCH_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update cell group' },
      { status: 500 }
    );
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
    const parsed = deleteCellGroupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.cellGroup.findUnique({ where: { id } });
      if (!existing || !existing.isActive) {
        return { notFound: true };
      }

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This cell group was modified by another user. Please refresh and try again.',
        };
      }

      const archived = await tx.cellGroup.update({
        where: { id },
        data: { isActive: false },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cell-delete-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CELL_GROUP_DELETED',
            cellGroupId: id,
            name: archived.name,
          }),
        },
      });

      return { group: archived };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Cell group not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CELL_GROUP_DELETED',
      resource: 'cell_group',
      resourceId: result.group.id,
      metadata: { name: result.group.name },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id: result.group.id });
  } catch (err: any) {
    console.error('[SMALL_GROUPS_DELETE_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to delete cell group' },
      { status: 500 }
    );
  }
}
