import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, isStaffRole } from '@/lib/authMiddleware';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: { sessionId: string } }) {
  const sessionId = params.sessionId;

  try {
    if (!sessionId) {
      return NextResponse.json({ success: false, error: 'Session ID is required.' }, { status: 400 });
    }

    const session = await prisma.donationSession.findUnique({
      where: { id: sessionId },
      include: {
        donations: {
          select: { id: true },
        },
      },
    });

    if (!session) {
      return NextResponse.json({ success: false, error: 'Donation session not found.' }, { status: 404 });
    }

    // Strict ownership verification when donation session belongs to an authenticated member
    if (session.memberId) {
      const authUser = await getAuthenticatedUser(req);
      if (!authUser || (authUser.uid !== session.memberId && !isStaffRole(authUser.role))) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: You do not have access to this donation session.' },
          { status: 403 }
        );
      }
    }

    const completedDonation = session.donations?.[0] || null;
    let receiptNumber: string | null = null;
    if (completedDonation) {
      const receipt = await prisma.receipt.findUnique({
        where: { donationId: completedDonation.id },
        select: { receiptNumber: true },
      });
      receiptNumber = receipt?.receiptNumber || null;
    }

    return NextResponse.json({
      success: true,
      status: session.status,
      sessionId: session.id,
      referenceNumber: session.referenceNumber,
      donationId: completedDonation ? completedDonation.id : null,
      receiptNumber,
      expiresAt: session.expiresAt,
    });
  } catch (err: unknown) {
    console.error('[API/DONATIONS/STATUS] Error:', err);
    return NextResponse.json(
      { success: false, error: (err as Error)?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
