import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();

    if (q.length < 2) {
      return NextResponse.json({ success: true, results: [] });
    }

    const [sermons, memberRequests, prayerRequests, events] = await prisma.$transaction([
      prisma.sermon.findMany({
        where: {
          isDeleted: false,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { bibleVerse: { contains: q, mode: 'insensitive' } },
            { category: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, title: true, category: true, status: true },
        take: 4,
      }),
      prisma.memberRequest.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { type: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, type: true, status: true },
        take: 4,
      }),
      prisma.prayerRequest.findMany({
        where: {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, title: true, category: true, status: true },
        take: 4,
      }),
      prisma.event.findMany({
        where: {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { location: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, title: true, location: true, date: true },
        take: 4,
      }),
    ]);

    const results = [
      ...sermons.map((s) => ({
        id: s.id,
        type: 'sermon' as const,
        title: s.title,
        subtitle: `${s.category} • ${s.status}`,
        href: '/pastor/main/sermons',
      })),
      ...memberRequests.map((m) => ({
        id: m.id,
        type: 'member_request' as const,
        title: m.name,
        subtitle: `${m.type} • ${m.status}`,
        href: '/pastor/main/member-requests',
      })),
      ...prayerRequests.map((p) => ({
        id: p.id,
        type: 'prayer_request' as const,
        title: p.title,
        subtitle: `${p.category} • ${p.status}`,
        href: '/pastor/main/prayer-requests',
      })),
      ...events.map((e) => ({
        id: e.id,
        type: 'event' as const,
        title: e.title,
        subtitle: e.location,
        href: '/pastor/main/events',
      })),
    ];

    return NextResponse.json({ success: true, results });
  } catch (err) {
    console.error('[PASTOR/SEARCH] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Search failed' },
      { status: 500 }
    );
  }
}
