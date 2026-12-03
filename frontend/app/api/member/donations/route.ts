export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, isAdminRole } from '@/lib/authMiddleware';
import { ok, handleApiError } from '@/lib/apiResponse';
import { normalizeBranchName } from '@/lib/validators/member';

/**
 * GET /api/member/donations
 * Authenticated endpoint returning the member's completed/pending donations,
 * instant 80G Receipt links, and aggregate totals.
 * Strictly scoped to auth.uid (admins may pass ?userId=... for support lookup).
 */
export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get('userId')?.trim();
    const limitParam = parseInt(searchParams.get('limit') || '30', 10);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 100) : 30;
    const statusFilter = searchParams.get('status')?.toUpperCase();
    const branchFilter = normalizeBranchName(searchParams.get('branch'));

    const effectiveUserId =
      isAdminRole(auth.role) && requestedUserId ? requestedUserId : auth.uid;

    const where: Record<string, unknown> = {
      userId: effectiveUserId,
    };

    if (
      statusFilter &&
      ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED', 'REFUNDED'].includes(statusFilter)
    ) {
      where.status = statusFilter;
    }

    if (branchFilter && branchFilter !== 'ALL') {
      where.OR = [
        { branchName: branchFilter },
        { branch: { name: { equals: branchFilter, mode: 'insensitive' } } },
      ];
    }

    const [donations, completedAgg] = await Promise.all([
      prisma.donation.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: {
          purposeRelation: { select: { id: true, name: true } },
          branch: { select: { id: true, name: true } },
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
      }),
      prisma.donation.aggregate({
        where: {
          userId: effectiveUserId,
          status: 'COMPLETED',
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    const normalizedDonations = donations.map((d) => ({
      id: d.id,
      amount: d.amount,
      currency: d.currency,
      purpose: d.purposeRelation?.name || d.purpose,
      purposeId: d.purposeId,
      branch: d.branch?.name || d.branchName || 'Subhash Nagar',
      paymentMethod: d.paymentMethod,
      upiApp: d.upiApp,
      razorpayOrderId: d.razorpayOrderId,
      razorpayPaymentId: d.razorpayPaymentId,
      status: d.status,
      donorName: d.donorName,
      donorEmail: d.donorEmail,
      isAnonymous: d.isAnonymous,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
      receipt: d.receipt
        ? {
            id: d.receipt.id,
            receiptNumber: d.receipt.receiptNumber,
            verificationCode: d.receipt.verificationCode,
            issuedAt: d.receipt.issuedAt.toISOString(),
            htmlUrl: `/api/donations/receipt/${d.id}?format=html`,
            downloadUrl: `/api/donations/receipt/${d.id}?format=download`,
            pdfUrl: `/api/receipts/${d.receipt.id}/pdf`,
          }
        : null,
    }));

    return ok({
      donations: normalizedDonations,
      summary: {
        totalGiven: completedAgg._sum.amount || 0,
        completedCount: completedAgg._count.id || 0,
        totalRecords: donations.length,
      },
    });
  } catch (error) {
    console.error('[MEMBER/DONATIONS/GET] Error:', error);
    return handleApiError(error, 'Failed to fetch member donations');
  }
}
