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

const createEventSchema = z.object({
  title: z.string().min(2, 'Title is required').max(140),
  category: z.enum([
    'SUNDAY_SERVICE',
    'MIDWEEK_MEETING',
    'PASTORAL_COUNSELING',
    'CHURCH_EVENT',
    'CELL_VISITATION',
  ]),
  branchOrLocation: z.enum([
    'MAIN_BRANCH',
    'SUBHASH_NAGAR',
    'MEDCHAL',
    'PASTOR_OFFICE',
    'ONLINE_CALL',
    'HOME_VISIT',
  ]),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  isRecurringWeekly: z.boolean().optional().default(false),
  attendeeName: z.string().max(120).optional().default(''),
  attendeePhone: z.string().max(30).optional().default(''),
  pastorNotes: z.string().max(1500).optional().default(''),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const events = await prisma.pastoralScheduleEvent.findMany({
      where: { status: { not: 'CANCELLED' } },
      orderBy: { startAt: 'asc' },
      take: 300,
    });

    return NextResponse.json(
      { success: true, events },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[CALENDAR_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load calendar events' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const startAt = new Date(parsed.data.startAt);
    const endAt = new Date(parsed.data.endAt);
    if (endAt <= startAt) {
      return NextResponse.json(
        { success: false, error: 'End time must be after start time.' },
        { status: 400 }
      );
    }

    const title = stripHtml(parsed.data.title);
    const attendeeName = stripHtml(parsed.data.attendeeName || '') || null;
    const attendeePhone = stripHtml(parsed.data.attendeePhone || '') || null;
    const pastorNotes = stripHtml(parsed.data.pastorNotes || '') || null;

    const result = await prisma.$transaction(async (tx) => {
      // Atomic Overlap Guard
      const overlap = await tx.pastoralScheduleEvent.findFirst({
        where: {
          status: { not: 'CANCELLED' },
          branchOrLocation: parsed.data.branchOrLocation,
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        select: { id: true, title: true, startAt: true, endAt: true },
      });

      if (overlap) {
        return {
          conflictError: `Time conflict with "${overlap.title}" (${new Date(
            overlap.startAt
          ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} – ${new Date(
            overlap.endAt
          ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).`,
        };
      }

      const event = await tx.pastoralScheduleEvent.create({
        data: {
          title,
          category: parsed.data.category,
          branchOrLocation: parsed.data.branchOrLocation,
          startAt,
          endAt,
          isRecurringWeekly: parsed.data.isRecurringWeekly,
          attendeeName,
          attendeePhone,
          pastorNotes,
          status: 'CONFIRMED',
          createdById: auth.uid,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cal-create-${event.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'PASTORAL_EVENT_CREATED',
            eventId: event.id,
            title: event.title,
            category: event.category,
          }),
        },
      });

      return { event };
    });

    if ('conflictError' in result) {
      return NextResponse.json({ success: false, error: result.conflictError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'PASTORAL_EVENT_CREATED',
      resource: 'pastoral_schedule_event',
      resourceId: result.event.id,
      metadata: { title: result.event.title, category: result.event.category },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, event: result.event }, { status: 201 });
  } catch (err: any) {
    console.error('[CALENDAR_POST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to create appointment' }, { status: 500 });
  }
}
