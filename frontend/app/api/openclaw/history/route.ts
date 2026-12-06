import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const events = await prisma.securityEvent.findMany({
      where: { userId: auth.uid },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        eventType: true,
        ipAddress: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      history: events.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        ipAddress: e.ipAddress,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('[OPENCLAW/HISTORY] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load execution history' },
      { status: 500 }
    );
  }
}
