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

const createCellGroupSchema = z.object({
  name: z.string().min(2, 'Group name must be at least 2 characters').max(120),
  leaderName: z.string().min(2, 'Leader name must be at least 2 characters').max(100),
  locationAddress: z.string().min(2, 'Location address is required').max(200),
  meetingDay: z.string().max(30).optional().default('Friday'),
  meetingTime: z.string().min(2, 'Meeting time is required').max(50),
  avgAttendance: z.number().int().min(0).max(5000).optional().default(10),
  branchId: z.string().max(60).optional().default('MAIN'),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const branchId = stripHtml(searchParams.get('branchId') || 'MAIN') || 'MAIN';

    const groups = await prisma.cellGroup.findMany({
      where: {
        branchId,
        isActive: true,
      },
      include: {
        members: {
          orderBy: { joinedAt: 'desc' },
        },
        attendanceLogs: {
          orderBy: { attendanceDate: 'desc' },
          take: 10,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(
      { success: true, groups },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[SMALL_GROUPS_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load cell groups' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createCellGroupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const name = stripHtml(parsed.data.name);
    const leaderName = stripHtml(parsed.data.leaderName);
    const locationAddress = stripHtml(parsed.data.locationAddress);
    const meetingDay = stripHtml(parsed.data.meetingDay || 'Friday') || 'Friday';
    const meetingTime = stripHtml(parsed.data.meetingTime);
    const branchId = stripHtml(parsed.data.branchId || 'MAIN') || 'MAIN';
    const avgAttendance = parsed.data.avgAttendance ?? 10;

    if (!name || !leaderName || !locationAddress || !meetingTime) {
      return NextResponse.json(
        { success: false, error: 'All required fields must be non-empty after sanitization' },
        { status: 400 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const group = await tx.cellGroup.create({
        data: {
          name,
          leaderName,
          locationAddress,
          meetingDay,
          meetingTime,
          avgAttendance,
          branchId,
        },
        include: {
          members: true,
          attendanceLogs: true,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cell-create-${group.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CELL_GROUP_CREATED',
            cellGroupId: group.id,
            name: group.name,
            leaderName: group.leaderName,
            locationAddress: group.locationAddress,
            meetingTime: group.meetingTime,
            avgAttendance: group.avgAttendance,
          }),
        },
      });

      return group;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CELL_GROUP_CREATED',
      resource: 'cell_group',
      resourceId: created.id,
      metadata: {
        name: created.name,
        leaderName: created.leaderName,
        locationAddress: created.locationAddress,
        meetingTime: created.meetingTime,
        avgAttendance: created.avgAttendance,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, group: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'A cell group with this name already exists in this branch.' },
        { status: 409 }
      );
    }
    console.error('[SMALL_GROUPS_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to create cell group' },
      { status: 500 }
    );
  }
}
