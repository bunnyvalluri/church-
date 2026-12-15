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

const updateGroupSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  leader: z.string().min(2).max(100).optional(),
  meetingDay: z.string().min(3).max(30).optional(),
  meetingTime: z.string().min(2).max(30).optional(),
  location: z.string().max(120).optional(),
  membersCount: z.number().int().min(0).max(5000).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required for optimistic concurrency control' }),
});

const deleteGroupSchema = z.object({
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required for optimistic concurrency control' }),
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
    const parsed = updateGroupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.bibleStudyGroup.findUnique({
        where: { id },
      });

      if (!existing || existing.isDeleted) {
        return { notFound: true };
      }

      // Optimistic concurrency check
      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This group was modified by another user. Please refresh and try again.',
        };
      }

      const nextName = parsed.data.name ? stripHtml(parsed.data.name) : existing.name;
      const nextLeader = parsed.data.leader ? stripHtml(parsed.data.leader) : existing.leader;
      const nextDay = parsed.data.meetingDay ? stripHtml(parsed.data.meetingDay) : existing.meetingDay;
      const nextTime = parsed.data.meetingTime ? stripHtml(parsed.data.meetingTime) : existing.meetingTime;
      const nextLocation = parsed.data.location ? stripHtml(parsed.data.location) : existing.location;
      const nextMembers = parsed.data.membersCount ?? existing.membersCount;

      // Schedule conflict check excluding current group
      const conflict = await tx.bibleStudyGroup.findFirst({
        where: {
          id: { not: id },
          branch: existing.branch,
          isDeleted: false,
          meetingDay: { equals: nextDay, mode: 'insensitive' },
          meetingTime: { equals: nextTime, mode: 'insensitive' },
          location: { equals: nextLocation, mode: 'insensitive' },
        },
        select: { id: true, name: true },
      });

      if (conflict) {
        return {
          conflictError: `Schedule conflict: "${conflict.name}" already meets on ${nextDay} at ${nextTime} (${nextLocation}).`,
        };
      }

      const updated = await tx.bibleStudyGroup.update({
        where: { id },
        data: {
          name: nextName,
          leader: nextLeader,
          meetingDay: nextDay,
          meetingTime: nextTime,
          location: nextLocation,
          membersCount: nextMembers,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `bsg-update-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'BIBLE_STUDY_GROUP_UPDATED',
            groupId: id,
            name: updated.name,
            meetingDay: updated.meetingDay,
            meetingTime: updated.meetingTime,
          }),
        },
      });

      return { group: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Group not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }
    if ('conflictError' in result) {
      return NextResponse.json({ success: false, error: result.conflictError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'BIBLE_STUDY_GROUP_UPDATED',
      resource: 'bible_study_group',
      resourceId: result.group.id,
      metadata: {
        name: result.group.name,
        leader: result.group.leader,
        meetingDay: result.group.meetingDay,
        meetingTime: result.group.meetingTime,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, group: result.group });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'A Bible study group with this name already exists in this branch.' },
        { status: 409 }
      );
    }
    console.error('[BIBLE_STUDY_GROUPS_PATCH_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update Bible study group' },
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
    const parsed = deleteGroupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.bibleStudyGroup.findUnique({ where: { id } });
      if (!existing || existing.isDeleted) {
        return { notFound: true };
      }

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This group was modified by another user. Please refresh and try again.',
        };
      }

      const deleted = await tx.bibleStudyGroup.update({
        where: { id },
        data: { isDeleted: true },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `bsg-delete-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'BIBLE_STUDY_GROUP_DELETED',
            groupId: id,
            name: deleted.name,
          }),
        },
      });

      return { group: deleted };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Group not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'BIBLE_STUDY_GROUP_DELETED',
      resource: 'bible_study_group',
      resourceId: result.group.id,
      metadata: { name: result.group.name },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id: result.group.id });
  } catch (err: any) {
    console.error('[BIBLE_STUDY_GROUPS_DELETE_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to delete Bible study group' },
      { status: 500 }
    );
  }
}
