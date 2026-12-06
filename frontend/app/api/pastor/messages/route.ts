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
    if (statusParam !== 'ALL') {
      where.status = statusParam;
    }
    if (q.length > 0) {
      where.OR = [
        { senderName: { contains: q, mode: 'insensitive' } },
        { ticketCode: { contains: q, mode: 'insensitive' } },
        { subject: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [inquiries, unreadCount] = await prisma.$transaction([
      prisma.pastoralInquiry.findMany({
        where,
        orderBy: { lastMessageAt: 'desc' },
        take: 100,
        include: {
          replies: {
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
      prisma.pastoralInquiry.count({ where: { unreadByPastor: true } }),
    ]);

    return NextResponse.json(
      { success: true, inquiries, unreadCount },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[PASTOR/MESSAGES/GET] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load pastoral messages' },
      { status: 500 }
    );
  }
}
