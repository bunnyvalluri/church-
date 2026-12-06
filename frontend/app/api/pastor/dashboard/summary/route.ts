import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [
      sermonsTotal,
      sermonsPublished,
      memberRequestsTotal,
      memberRequestsPending,
      prayerRequestsTotal,
      prayerRequestsUrgent,
      eventsUpcoming,
      recentSermonsRaw,
    ] = await prisma.$transaction([
      prisma.sermon.count({ where: { isDeleted: false } }),
      prisma.sermon.count({ where: { isDeleted: false, status: 'PUBLISHED' } }),
      prisma.memberRequest.count(),
      prisma.memberRequest.count({ where: { status: { in: ['New', 'Pending'] } } }),
      prisma.prayerRequest.count(),
      prisma.prayerRequest.count({
        where: {
          OR: [{ category: 'HEALTH' }, { status: 'PENDING' }],
        },
      }),
      prisma.event.count({
        where: {
          date: { gte: now, lte: thirtyDaysFromNow },
        },
      }),
      prisma.sermon.findMany({
        where: { isDeleted: false },
        select: {
          id: true,
          title: true,
          bibleVerse: true,
          category: true,
          duration: true,
          status: true,
          videoUrl: true,
          audioUrl: true,
          thumbnail: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
    ]);

    const recentSermons = recentSermonsRaw.map((s) => ({
      id: s.id,
      title: s.title,
      scripture: s.bibleVerse,
      category: s.category,
      duration: s.duration || '40:00',
      status: s.status || 'Published',
      mediaUrl: s.videoUrl || s.audioUrl || s.thumbnail || null,
      createdAt: s.createdAt.toISOString(),
    }));

    return NextResponse.json(
      {
        success: true,
        metrics: {
          sermons: { total: sermonsTotal, published: sermonsPublished },
          memberRequests: { total: memberRequestsTotal, pending: memberRequestsPending },
          prayerRequests: { total: prayerRequestsTotal, urgent: prayerRequestsUrgent },
          events: { upcoming: eventsUpcoming },
        },
        recentSermons,
        syncedAt: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err) {
    console.error('[PASTOR/DASHBOARD/SUMMARY] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load dashboard summary' },
      { status: 500 }
    );
  }
}
