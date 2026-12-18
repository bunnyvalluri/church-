import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminOrDev } from '@/lib/authMiddleware';

export const dynamic = 'force-dynamic';

const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  image: true,
  role: true,
  createdAt: true,
} as const;

function calcDeltaPercent(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

export async function GET(req: Request) {
  const startTime = Date.now();
  const auth = await requireAdminOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [
      totalMembers,
      newMembersThisWeek,
      newMembersPrevWeek,
      totalDonationsAgg,
      donationsThisMonthAgg,
      donationsPrevMonthAgg,
      attendanceThisWeekAgg,
      attendancePrevWeekAgg,
      activeEventsCount,
      users,
      donations,
      sermons,
      announcements,
      events,
      attendanceRecords,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
      prisma.user.count({ where: { createdAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
      prisma.donation.aggregate({
        where: { status: 'COMPLETED' },
        _sum: { amount: true },
      }).catch(() => ({ _sum: { amount: 0 } })),
      prisma.donation.aggregate({
        where: { status: 'COMPLETED', createdAt: { gte: startOfThisMonth } },
        _sum: { amount: true },
      }).catch(() => ({ _sum: { amount: 0 } })),
      prisma.donation.aggregate({
        where: { status: 'COMPLETED', createdAt: { gte: startOfLastMonth, lt: startOfThisMonth } },
        _sum: { amount: true },
      }).catch(() => ({ _sum: { amount: 0 } })),
      prisma.attendanceRecord.aggregate({
        where: { date: { gte: sevenDaysAgo } },
        _sum: { headcount: true },
      }).catch(() => ({ _sum: { headcount: 0 } })),
      prisma.attendanceRecord.aggregate({
        where: { date: { gte: fourteenDaysAgo, lt: sevenDaysAgo } },
        _sum: { headcount: true },
      }).catch(() => ({ _sum: { headcount: 0 } })),
      prisma.event.count({ where: { date: { gte: now } } }).catch(() => 0),
      prisma.user.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: USER_SELECT,
      }),
      prisma.donation.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          amount: true,
          currency: true,
          status: true,
          donorName: true,
          category: true,
          paymentMethod: true,
          createdAt: true,
          user: { select: { name: true, email: true } },
        },
      }),
      prisma.sermon.findMany({
        orderBy: { date: 'desc' },
        take: 5,
        select: {
          id: true,
          title: true,
          speaker: true,
          pastor: true,
          category: true,
          date: true,
          views: true,
        },
      }),
      prisma.announcement.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          title: true,
          content: true,
          priority: true,
          createdAt: true,
        },
      }),
      prisma.event.findMany({
        orderBy: { date: 'asc' },
        take: 5,
        select: {
          id: true,
          title: true,
          date: true,
          time: true,
          location: true,
          category: true,
        },
      }),
      prisma.attendanceRecord.findMany({
        orderBy: { date: 'desc' },
        take: 30,
        select: {
          id: true,
          serviceType: true,
          headcount: true,
          newVisitors: true,
          date: true,
        },
      }),
    ]);

    const totalDonationAmount = Number(totalDonationsAgg._sum.amount || 0);
    const donationsThisMonth = Number(donationsThisMonthAgg._sum.amount || 0);
    const donationsPrevMonth = Number(donationsPrevMonthAgg._sum.amount || 0);

    const attendanceThisWeek = Number(attendanceThisWeekAgg._sum.headcount || 0);
    const attendancePrevWeek = Number(attendancePrevWeekAgg._sum.headcount || 0);

    const latencyMs = Date.now() - startTime;

    return NextResponse.json(
      {
        success: true,
        health: {
          status: latencyMs > 2000 ? 'degraded' : 'normal',
          latencyMs,
          checkedAt: new Date().toISOString(),
        },
        metrics: {
          totalMembers,
          newMembersThisWeek,
          membersDeltaPct: calcDeltaPercent(newMembersThisWeek, newMembersPrevWeek),
          totalDonations: totalDonationAmount,
          donationsThisMonth,
          donationsDeltaPct: calcDeltaPercent(donationsThisMonth, donationsPrevMonth),
          attendanceThisWeek,
          attendanceDeltaPct: calcDeltaPercent(attendanceThisWeek, attendancePrevWeek),
          activeEventsCount,
        },
        users,
        donations,
        sermons,
        announcements,
        events,
        records: attendanceRecords,
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err: any) {
    console.error('[ADMIN/DASHBOARD-DATA/GET] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Database error occurred' },
      { status: 500 }
    );
  }
}
