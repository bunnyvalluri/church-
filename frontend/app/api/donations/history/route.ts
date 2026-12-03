import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, isStaffRole } from '@/lib/authMiddleware';
import { isRateLimited } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ip = req.headers.get('x-forwarded-for') || '127.0.0.1';

  // Rate Limiting: Max 60 queries per 15 minutes per IP
  if (isRateLimited(ip, { windowMs: 15 * 60 * 1000, maxRequests: 60 })) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please try again later.' },
      { status: 429 }
    );
  }

  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get('userId')?.trim();
    const status = searchParams.get('status')?.trim();
    const purpose = searchParams.get('purpose')?.trim();
    const limitParam = parseInt(searchParams.get('limit') || '20', 10);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 100) : 20;
    const cursor = searchParams.get('cursor')?.trim();

    const canInspectOthers = isStaffRole(authUser.role) || authUser.role === 'BRANCH_MANAGER';
    if (requestedUserId && requestedUserId !== authUser.uid && !canInspectOthers) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: You can only view your own donation history.' },
        { status: 403 }
      );
    }

    const userId = canInspectOthers && requestedUserId ? requestedUserId : authUser.uid;

    const whereClause: Record<string, unknown> = { userId };
    if (status) whereClause.status = status;
    if (purpose) whereClause.purpose = purpose;

    const donations = await prisma.donation.findMany({
      where: whereClause,
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { createdAt: 'desc' },
      include: {
        purposeRelation: true,
        branch: true,
        receipt: {
          select: {
            id: true,
            receiptNumber: true,
            verificationCode: true,
            pdfUrl: true,
            issuedAt: true,
          },
        },
      },
    });

    let nextCursor: string | null = null;
    if (donations.length > limit) {
      const nextItem = donations[limit];
      nextCursor = nextItem.id;
      donations.pop();
    }

    return NextResponse.json({
      success: true,
      data: { donations, nextCursor },
      donations,
      nextCursor,
    });
  } catch (err: unknown) {
    console.error('[API/DONATIONS/HISTORY] Error:', err);
    return NextResponse.json(
      { success: false, error: (err as Error)?.message || 'Database error occurred.' },
      { status: 500 }
    );
  }
}
