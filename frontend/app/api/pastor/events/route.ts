import { NextResponse } from 'next/server';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

export const dynamic = 'force-dynamic';

const createEventSchema = z.object({
  title: z.string().min(2).max(200),
  category: z.string().min(1).max(100).default('SPECIAL_SERVICE'),
  date: z.string().min(1),
  time: z.string().min(1).max(50).default('10:00 AM'),
  location: z.string().min(2).max(200),
  description: z.string().max(5000).optional().default(''),
  image: z.string().url().optional().nullable(),
  coverImagePublicId: z.string().max(500).optional().nullable(),
  confirmConflict: z.boolean().optional().default(false),
});

const stripHtml = (input: string) =>
  sanitizeHtml(input, { allowedTags: [], allowedAttributes: {} }).trim();

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const filter = (searchParams.get('filter') || 'UPCOMING').toUpperCase();
    const now = new Date();

    const where: any = {};
    if (filter === 'UPCOMING') {
      where.date = { gte: now };
    } else if (filter === 'PAST') {
      where.date = { lt: now };
    }
    if (q.length > 0) {
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { location: { contains: q, mode: 'insensitive' } },
        { category: { contains: q, mode: 'insensitive' } },
      ];
    }

    const events = await prisma.event.findMany({
      where,
      orderBy: { date: filter === 'PAST' ? 'desc' : 'asc' },
      take: 100,
      select: {
        id: true,
        title: true,
        date: true,
        time: true,
        location: true,
        category: true,
        description: true,
        image: true,
        registrationLimit: true,
        remainingSeats: true,
        _count: { select: { registrations: true } },
      },
    });

    return NextResponse.json(
      {
        success: true,
        events: events.map((e) => ({
          id: e.id,
          title: e.title,
          date: e.date.toISOString(),
          time: e.time,
          location: e.location,
          category: e.category,
          description: e.description,
          image: e.image,
          attending: e._count.registrations,
          maxCapacity: e.registrationLimit,
        })),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[PASTOR/EVENTS/GET] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to load events' }, { status: 500 });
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
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid event data' },
        { status: 400 }
      );
    }

    const cleanTitle = stripHtml(parsed.data.title);
    const cleanLocation = stripHtml(parsed.data.location);
    const cleanCategory = stripHtml(parsed.data.category);
    const cleanDescription = stripHtml(parsed.data.description || cleanTitle);
    const eventDate = new Date(parsed.data.date);

    if (isNaN(eventDate.getTime())) {
      return NextResponse.json({ success: false, error: 'Invalid event date' }, { status: 400 });
    }

    const created = await prisma.$transaction(async (tx) => {
      if (!parsed.data.confirmConflict) {
        const dayStart = new Date(eventDate);
        dayStart.setHours(0, 0, 0, 0);
        const dayEnd = new Date(eventDate);
        dayEnd.setHours(23, 59, 59, 999);

        const conflict = await tx.event.findFirst({
          where: {
            location: { equals: cleanLocation, mode: 'insensitive' },
            date: { gte: dayStart, lte: dayEnd },
          },
          select: { id: true, title: true, time: true },
        });

        if (conflict) {
          throw new Error(`CONFLICT:${conflict.title} (${conflict.time})`);
        }
      }

      const slug = `${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${crypto.randomUUID().slice(0, 6)}`;
      const ev = await tx.event.create({
        data: {
          title: cleanTitle,
          slug,
          description: cleanDescription,
          date: eventDate,
          time: stripHtml(parsed.data.time),
          location: cleanLocation,
          category: cleanCategory,
          image: parsed.data.image || null,
          coverImagePublicId: parsed.data.coverImagePublicId || null,
          status: 'PUBLISHED',
          visibility: 'PUBLIC',
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          ipAddress: auth.ip,
          idempotencyKey: crypto.randomUUID(),
        },
      });

      return ev;
    });

    return NextResponse.json(
      {
        success: true,
        event: {
          id: created.id,
          title: created.title,
          date: created.date.toISOString(),
          time: created.time,
          location: created.location,
          category: created.category,
          description: created.description,
          image: created.image,
          attending: 0,
        },
      },
      { status: 201 }
    );
  } catch (err: any) {
    if (err?.message?.startsWith('CONFLICT:')) {
      return NextResponse.json(
        {
          success: false,
          conflict: true,
          error: `Venue conflict detected with "${err.message.slice(9)}".`,
        },
        { status: 409 }
      );
    }
    console.error('[PASTOR/EVENTS/POST] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to schedule event' }, { status: 500 });
  }
}
