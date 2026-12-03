export const dynamic = 'force-dynamic';
export const revalidate = 0;

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, isStaffRole } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import {
  MemberPrayerCreateSchema,
  MemberPrayerUpdateSchema,
  normalizeBranchName,
} from '@/lib/validators/member';
import { emailService } from '@/lib/email';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get('userId');
    const branchParam = normalizeBranchName(searchParams.get('branch'));
    const statusParam = searchParams.get('status');

    const staff = isStaffRole(auth.role);

    const where: Record<string, unknown> = {};
    if (staff) {
      const isAll =
        !requestedUserId ||
        requestedUserId === 'all' ||
        requestedUserId === 'all_admin_peek' ||
        requestedUserId === 'admin';
      if (!isAll) {
        where.userId = requestedUserId;
      }
    } else {
      // Strict IDOR protection: members ONLY see their own prayer requests
      where.userId = auth.uid;
    }

    if (branchParam && branchParam !== 'ALL') {
      where.branch = branchParam;
    }
    if (statusParam && ['PENDING', 'PRAYING', 'ANSWERED'].includes(statusParam)) {
      where.status = statusParam;
    }

    const prayers = await prisma.prayerRequest.findMany({
      where,
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    return ok({ prayers });
  } catch (error) {
    console.error('[PRAYERS/GET] Error:', error);
    return handleApiError(error, 'Database error occurred while fetching prayer requests');
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = MemberPrayerCreateSchema.parse(rawBody);

    const { prayer: newPrayer, deduplicated } = await prisma.$transaction(async (tx) => {
      if (data.idempotencyKey) {
        const existing = await tx.prayerRequest.findUnique({
          where: { idempotencyKey: data.idempotencyKey },
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
        });
        if (existing && existing.userId === auth.uid) {
          return { prayer: existing, deduplicated: true };
        }
      }

      const memberRow = await tx.user.findUnique({
        where: { id: auth.uid },
        select: { branch: true },
      });

      const resolvedBranch =
        data.branch && data.branch !== 'ALL'
          ? data.branch
          : memberRow?.branch || null;

      const created = await tx.prayerRequest.create({
        data: {
          userId: auth.uid,
          title: data.title,
          description: data.description,
          category: data.category,
          branch: resolvedBranch,
          isAnonymous: data.isAnonymous,
          status: 'PENDING',
          idempotencyKey: data.idempotencyKey ?? null,
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'PRAYER_REQUEST_CREATED',
            details: JSON.stringify({
              prayerId: created.id,
              category: created.category,
              branch: created.branch,
              isAnonymous: created.isAnonymous,
            }),
          },
        })
        .catch(() => {});

      return { prayer: created, deduplicated: false };
    });

    if (!deduplicated) {
      try {
        const { createNotification } = await import('@/lib/notification');
        await createNotification({
          type: 'PRAYER_REQUEST',
          title: 'New Prayer Request',
          content: `${data.isAnonymous ? 'Anonymous' : auth.name || 'A member'} requested prayers: "${data.title.substring(0, 40)}"`,
          link: 'prayers',
        });
      } catch (notifErr) {
        console.warn('[PRAYERS/CREATE] Notification creation failed:', notifErr);
      }

      const recipientEmail = newPrayer.user?.email || auth.email;
      if (recipientEmail && !data.isAnonymous) {
        emailService
          .sendPrayerConfirmation(
            recipientEmail,
            {
              prayerRequestId: newPrayer.id,
              title: newPrayer.title,
              category: newPrayer.category,
              submittedAt: new Date(newPrayer.createdAt).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }),
              firstName: (newPrayer.user?.name || auth.name)?.split(' ')[0] || 'Member',
            },
            auth.uid
          )
          .catch((e) => console.warn('[PRAYERS/CREATE] Email dispatch warning:', e?.message));
      }
    }

    return ok({ prayer: newPrayer, deduplicated }, deduplicated ? 200 : 201);
  } catch (error) {
    console.error('[PRAYERS/CREATE] Error:', error);
    return handleApiError(error, 'Database error occurred while submitting prayer request');
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = MemberPrayerUpdateSchema.parse(rawBody);
    const staff = isStaffRole(auth.role);

    if ((data.status !== undefined || data.pastoralNote !== undefined) && !staff) {
      return err('Forbidden: Only pastors or admins can update pastoral prayer status', 403);
    }

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.prayerRequest.findUnique({ where: { id: data.id } });
      if (!existing) {
        return { error: 'not_found' as const };
      }

      if (!staff && existing.userId !== auth.uid) {
        return { error: 'forbidden' as const };
      }

      const updateData: {
        status?: 'PENDING' | 'PRAYING' | 'ANSWERED';
        pastoralNote?: string | null;
        category?: 'HEALTH' | 'FAMILY' | 'FINANCIAL' | 'SPIRITUAL' | 'GUIDANCE' | 'THANKSGIVING' | 'OTHER';
        title?: string;
        description?: string;
        isAnonymous?: boolean;
      } = {};

      if (staff && data.status !== undefined) updateData.status = data.status;
      if (staff && data.pastoralNote !== undefined) updateData.pastoralNote = data.pastoralNote;
      if (data.category !== undefined) updateData.category = data.category;
      if (data.title !== undefined) updateData.title = data.title;
      if (data.description !== undefined) updateData.description = data.description;
      if (data.isAnonymous !== undefined) updateData.isAnonymous = data.isAnonymous;

      if (Object.keys(updateData).length === 0) {
        return { error: 'empty' as const };
      }

      const updated = await tx.prayerRequest.update({
        where: { id: data.id },
        data: updateData,
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      });

      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'PRAYER_REQUEST_UPDATED',
            details: JSON.stringify({
              prayerId: updated.id,
              status: updated.status,
              updatedByRole: auth.role,
            }),
          },
        })
        .catch(() => {});

      return { prayer: updated, previousStatus: existing.status };
    });

    if ('error' in result) {
      if (result.error === 'not_found') return err('Prayer request not found', 404);
      if (result.error === 'forbidden') return err('Forbidden: You can only edit your own prayer request', 403);
      return err('No valid fields provided for update', 400);
    }

    if (
      staff &&
      data.status &&
      data.status !== result.previousStatus &&
      result.prayer.user?.email &&
      !result.prayer.isAnonymous
    ) {
      emailService
        .sendPrayerStatusUpdate(
          result.prayer.user.email,
          {
            prayerRequestId: result.prayer.id,
            title: result.prayer.title,
            status: data.status,
            pastoralNote: data.pastoralNote ?? undefined,
            firstName: result.prayer.user.name ? result.prayer.user.name.split(' ')[0] : 'Member',
          },
          result.prayer.user.id
        )
        .catch(() => {});
    }

    return ok({ prayer: result.prayer });
  } catch (error) {
    console.error('[PRAYERS/PATCH] Error:', error);
    return handleApiError(error, 'Failed to update prayer request');
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    let id = searchParams.get('id')?.trim();
    if (!id) {
      const body = await safeJson<{ id?: string }>(req);
      id = body?.id?.trim();
    }

    if (!id) {
      return err('Prayer ID is required', 400);
    }

    const staff = isStaffRole(auth.role);

    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.prayerRequest.findUnique({ where: { id } });
      if (!existing) return 'not_found' as const;
      if (!staff && existing.userId !== auth.uid) return 'forbidden' as const;

      await tx.prayerRequest.delete({ where: { id } });
      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'PRAYER_REQUEST_DELETED',
            details: `Deleted prayer request ${id}`,
          },
        })
        .catch(() => {});
      return 'deleted' as const;
    });

    if (outcome === 'not_found') return err('Prayer request not found', 404);
    if (outcome === 'forbidden') return err('Forbidden: You can only delete your own prayer request', 403);

    return ok({ id });
  } catch (error) {
    console.error('[PRAYERS/DELETE] Error:', error);
    return handleApiError(error, 'Failed to delete prayer request');
  }
}
