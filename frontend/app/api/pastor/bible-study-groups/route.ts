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

const createGroupSchema = z.object({
  name: z.string().min(2, 'Group name must be at least 2 characters').max(120),
  leader: z.string().min(2, 'Leader name must be at least 2 characters').max(100),
  meetingDay: z.string().min(3).max(30),
  meetingTime: z.string().min(2).max(30),
  location: z.string().max(120).optional().default('Main Sanctuary'),
  branch: z.string().max(60).optional().default('MAIN'),
  membersCount: z.number().int().min(0).max(5000).optional().default(0),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const branch = stripHtml(searchParams.get('branch') || 'MAIN') || 'MAIN';

    const groups = await prisma.bibleStudyGroup.findMany({
      where: {
        branch,
        isDeleted: false,
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(
      { success: true, groups },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err: any) {
    console.error('[BIBLE_STUDY_GROUPS_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load Bible study groups' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createGroupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const name = stripHtml(parsed.data.name);
    const leader = stripHtml(parsed.data.leader);
    const meetingDay = stripHtml(parsed.data.meetingDay);
    const meetingTime = stripHtml(parsed.data.meetingTime);
    const location = stripHtml(parsed.data.location || 'Main Sanctuary') || 'Main Sanctuary';
    const branch = stripHtml(parsed.data.branch || 'MAIN') || 'MAIN';
    const membersCount = parsed.data.membersCount ?? 0;

    if (!name || !leader || !meetingDay || !meetingTime) {
      return NextResponse.json(
        { success: false, error: 'All required fields must be non-empty after sanitization' },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      // 1. Schedule conflict detection (same branch, day, time, location)
      const conflict = await tx.bibleStudyGroup.findFirst({
        where: {
          branch,
          isDeleted: false,
          meetingDay: { equals: meetingDay, mode: 'insensitive' },
          meetingTime: { equals: meetingTime, mode: 'insensitive' },
          location: { equals: location, mode: 'insensitive' },
        },
        select: { id: true, name: true },
      });

      if (conflict) {
        return { conflictError: `Schedule conflict: "${conflict.name}" already meets on ${meetingDay} at ${meetingTime} (${location}).` };
      }

      // 2. Create group
      const created = await tx.bibleStudyGroup.create({
        data: {
          name,
          leader,
          meetingDay,
          meetingTime,
          location,
          branch,
          membersCount,
        },
      });

      // 3. Atomic SecurityEvent audit log
      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `bsg-create-${created.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'BIBLE_STUDY_GROUP_CREATED',
            groupId: created.id,
            name: created.name,
            leader: created.leader,
            meetingDay: created.meetingDay,
            meetingTime: created.meetingTime,
            location: created.location,
            branch: created.branch,
          }),
        },
      });

      return { group: created };
    });

    if ('conflictError' in result) {
      return NextResponse.json(
        { success: false, error: result.conflictError },
        { status: 409 }
      );
    }

    // 4. Mirror to MongoDB audit_events
    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'BIBLE_STUDY_GROUP_CREATED',
      resource: 'bible_study_group',
      resourceId: result.group.id,
      metadata: {
        name: result.group.name,
        leader: result.group.leader,
        meetingDay: result.group.meetingDay,
        meetingTime: result.group.meetingTime,
        location: result.group.location,
        branch: result.group.branch,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json(
      { success: true, group: result.group },
      { status: 201 }
    );
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'A Bible study group with this name already exists in this branch.' },
        { status: 409 }
      );
    }
    console.error('[BIBLE_STUDY_GROUPS_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to create Bible study group' },
      { status: 500 }
    );
  }
}
