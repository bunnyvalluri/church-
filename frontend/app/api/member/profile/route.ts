export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, isAdminRole } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import {
  MemberProfileUpdateSchema,
  extractBranchFromProfile,
  normalizeBranchName,
} from '@/lib/validators/member';

function sanitizeUser(user: Record<string, unknown>) {
  const { password: _password, ...rest } = user;
  const { branch, cleanAddress } = extractBranchFromProfile(
    rest.branch as string | null | undefined,
    rest.address as string | null | undefined
  );
  return {
    ...rest,
    branch,
    cleanAddress,
  };
}

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const paramUserId = searchParams.get('userId');
    const paramEmail = searchParams.get('email');

    const isAdmin = isAdminRole(auth.role);
    let targetUserId = auth.uid;
    let targetEmail: string | null = null;

    // IDOR Protection: Non-admin users can ONLY read their own profile
    if (isAdmin) {
      if (paramUserId) targetUserId = paramUserId;
      if (paramEmail) targetEmail = paramEmail;
    }

    let user = targetUserId
      ? await prisma.user.findUnique({ where: { id: targetUserId } })
      : null;

    if (!user && targetEmail) {
      user = await prisma.user.findUnique({ where: { email: targetEmail } });
    }

    if (!user) {
      return err('Member profile not found', 404);
    }

    const sanitized = sanitizeUser(user as unknown as Record<string, unknown>);
    return ok({ user: sanitized, authenticated: true });
  } catch (error) {
    console.error('[PROFILE/GET] Error:', error);
    return handleApiError(error, 'Database error occurred while fetching profile');
  }
}

async function handleProfileUpdate(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson<Record<string, unknown>>(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const parsed = MemberProfileUpdateSchema.parse(rawBody);

    const isAdmin = isAdminRole(auth.role);
    const requestedUserId =
      typeof rawBody.userId === 'string' && rawBody.userId.trim()
        ? rawBody.userId.trim()
        : null;

    // IDOR Protection: Only admins can update another member's profile
    if (requestedUserId && requestedUserId !== auth.uid && !isAdmin) {
      return err('Forbidden: You can only update your own profile', 403);
    }

    const effectiveUserId = isAdmin && requestedUserId ? requestedUserId : auth.uid;

    const updatedUser = await prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({
        where: { id: effectiveUserId },
      });
      if (!existingUser) {
        return null;
      }

      const normalizedBranch = parsed.branch
        ? normalizeBranchName(parsed.branch)
        : undefined;

      let resolvedBranchId: string | undefined | null = parsed.branchId ?? undefined;
      if (normalizedBranch && normalizedBranch !== 'ALL') {
        const branchRow = await tx.branch.findUnique({
          where: { name: normalizedBranch },
          select: { id: true },
        });
        if (branchRow) {
          resolvedBranchId = branchRow.id;
        }
      }

      const updateData: {
        name?: string;
        phone?: string | null;
        address?: string | null;
        branch?: string | null;
        branchId?: string | null;
        image?: string | null;
      } = {};

      if (parsed.name !== undefined) updateData.name = parsed.name;
      if (parsed.phone !== undefined) {
        updateData.phone = parsed.phone ? parsed.phone : null;
      }
      if (parsed.address !== undefined) {
        // Strip redundant branch tag if caller sent one, keep address clean
        const cleanAddr = parsed.address
          ? parsed.address.replace(/^\[[^\]]+\]\s*/, '').trim()
          : '';
        updateData.address = cleanAddr || null;
      }
      if (normalizedBranch && normalizedBranch !== 'ALL') {
        updateData.branch = normalizedBranch;
      }
      if (resolvedBranchId !== undefined) {
        updateData.branchId = resolvedBranchId;
      }
      if (parsed.image !== undefined) {
        updateData.image = parsed.image || null;
      }

      const saved = await tx.user.update({
        where: { id: existingUser.id },
        data: updateData,
      });

      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'PROFILE_UPDATED',
            details: JSON.stringify({
              memberId: saved.id,
              updatedFields: Object.keys(updateData),
              branch: saved.branch,
            }),
          },
        })
        .catch(() => {});

      return saved;
    });

    if (!updatedUser) {
      return err('Member profile not found', 404);
    }

    const sanitized = sanitizeUser(updatedUser as unknown as Record<string, unknown>);
    return ok({ user: sanitized });
  } catch (error) {
    console.error('[PROFILE/UPDATE] Error:', error);
    return handleApiError(error, 'Failed to update profile in database');
  }
}

export async function POST(req: Request) {
  return handleProfileUpdate(req);
}

export async function PATCH(req: Request) {
  return handleProfileUpdate(req);
}
