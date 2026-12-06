import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const registrations = await prisma.eventRegistration.findMany({
      where: { eventId: id },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      attendees: registrations.map((r) => ({
        id: r.id,
        name: r.name || 'Guest',
        email: r.email || '',
        status: r.status,
        registeredAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('[PASTOR/EVENTS/ATTENDEES] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to load attendees' }, { status: 500 });
  }
}
