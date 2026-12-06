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
    const statusParam = (searchParams.get('status') || 'ALL').toUpperCase();

    const where: any = {};
    if (statusParam === 'PENDING' || statusParam === 'PRAYING' || statusParam === 'ANSWERED') {
      where.status = statusParam;
    }
    if (q.length > 0) {
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }

    const rows = await prisma.prayerRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        user: {
          select: { id: true, name: true, email: true, image: true },
        },
      },
    });

    // Server-side anonymity redaction (zero PII leak)
    const redacted = rows.map((r) => {
      if (r.isAnonymous) {
        return {
          ...r,
          userId: 'anonymous',
          user: {
            id: 'anonymous',
            name: 'Anonymous Believer',
            email: null,
            image: null,
          },
        };
      }
      return r;
    });

    // Prioritize HEALTH / PENDING at the top
    redacted.sort((a, b) => {
      const aUrgent = a.status === 'PENDING' && a.category === 'HEALTH' ? 1 : 0;
      const bUrgent = b.status === 'PENDING' && b.category === 'HEALTH' ? 1 : 0;
      return bUrgent - aUrgent;
    });

    return NextResponse.json(
      { success: true, prayers: redacted },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[PASTOR/PRAYER-REQUESTS/GET] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load prayer requests' },
      { status: 500 }
    );
  }
}
