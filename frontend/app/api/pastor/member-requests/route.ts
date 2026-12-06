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
    const statusParam = (searchParams.get('status') || 'ALL').trim();
    const typeParam = (searchParams.get('type') || '').trim();
    const cursor = searchParams.get('cursor') || undefined;
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '20', 10) || 20, 1), 50);

    const where: any = {};
    if (statusParam && statusParam.toUpperCase() !== 'ALL') {
      where.status = { equals: statusParam, mode: 'insensitive' };
    }
    if (typeParam && typeParam.toUpperCase() !== 'ALL') {
      where.type = { equals: typeParam, mode: 'insensitive' };
    }
    if (q.length > 0) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { type: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [rows, pendingCount] = await prisma.$transaction([
      prisma.memberRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      prisma.memberRequest.count({
        where: { status: { in: ['New', 'Pending', 'PENDING'] } },
      }),
    ]);

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? items[items.length - 1]?.id : null;

    return NextResponse.json(
      {
        success: true,
        requests: items,
        pendingCount,
        nextCursor,
        hasMore,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[PASTOR/MEMBER-REQUESTS/GET] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load member requests' },
      { status: 500 }
    );
  }
}
