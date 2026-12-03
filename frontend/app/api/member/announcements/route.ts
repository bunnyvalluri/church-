export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/authMiddleware';
import { ok, handleApiError } from '@/lib/apiResponse';
import { normalizeBranchName, extractBranchFromProfile } from '@/lib/validators/member';

/**
 * GET /api/member/announcements
 * Authenticated, branch-filtered announcements feed for members.
 * Includes global ("ALL") announcements plus announcements matching the member's
 * selected branch ("Shapur Nagar", "Subhash Nagar", "Bahadurpally").
 */
export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const requestedBranch = normalizeBranchName(searchParams.get('branch'));

    let effectiveBranch = requestedBranch;
    if (!effectiveBranch) {
      const user = await prisma.user.findUnique({
        where: { id: auth.uid },
        select: { branch: true, address: true },
      });
      if (user) {
        effectiveBranch = extractBranchFromProfile(user.branch, user.address).branch;
      }
    }

    const now = new Date();
    const branchClause =
      effectiveBranch && effectiveBranch !== 'ALL'
        ? {
            OR: [
              { branch: 'ALL' },
              { branch: effectiveBranch },
              { branchRef: { name: { equals: effectiveBranch, mode: 'insensitive' as const } } },
            ],
          }
        : {};

    const announcements = await prisma.announcement.findMany({
      where: {
        isActive: true,
        AND: [
          {
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          branchClause,
        ],
      },
      include: {
        branchRef: { select: { id: true, name: true } },
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      take: 40,
    });

    return ok({
      announcements,
      branch: effectiveBranch || 'ALL',
    });
  } catch (error) {
    console.error('[MEMBER/ANNOUNCEMENTS/GET] Error:', error);
    return handleApiError(error, 'Failed to fetch branch announcements');
  }
}
