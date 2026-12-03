export const dynamic = 'force-dynamic';
export const revalidate = 0;

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaffOrDev } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import {
  PrayerCategorySchema,
  MemberPrayerUpdateSchema,
} from '@/lib/validators/member';
import { emailService } from '@/lib/email';
import { z } from 'zod';

const AdminPrayerCreateSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(180),
  description: z.string().trim().max(4000).optional(),
  category: PrayerCategorySchema.default('HEALTH'),
  isAnonymous: z.boolean().optional().default(false),
  userId: z.string().trim().optional(),
  userName: z.string().trim().max(120).optional(),
  userEmail: z.string().trim().email().optional().or(z.literal('')),
});

// GET all prayer requests for admin / pastoral oversight
export async function GET(req: Request) {
  try {
    const auth = await requireStaffOrDev(req);
    if (auth instanceof NextResponse) return auth;

    const prayers = await prisma.prayerRequest.findMany({
      take: 200,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
            phone: true,
          },
        },
      },
    });

    return NextResponse.json(
      { success: true, data: { prayers }, prayers },
      { headers: { 'Cache-Control': 'private, no-cache, no-transform' } }
    );
  } catch (error) {
    console.error('[ADMIN/PRAYERS/GET] Error:', error);
    return handleApiError(error, 'Database error occurred while fetching prayer requests');
  }
}

// POST create a prayer request from admin
export async function POST(req: Request) {
  try {
    const auth = await requireStaffOrDev(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = AdminPrayerCreateSchema.parse(rawBody);

    const prayer = await prisma.$transaction(async (tx) => {
      let targetUserId = data.userId;
      if (!targetUserId) {
        const existingUser = await tx.user.findFirst({
          where: data.userEmail ? { email: data.userEmail } : {},
          select: { id: true },
        });

        if (existingUser) {
          targetUserId = existingUser.id;
        } else {
          const anyUser = await tx.user.findFirst({ select: { id: true } });
          if (anyUser) {
            targetUserId = anyUser.id;
          } else {
            const createdUser = await tx.user.create({
              data: {
                email: data.userEmail || `believer_${Date.now()}@kcm.org`,
                name: data.userName || (data.isAnonymous ? 'Anonymous Believer' : 'Congregation Believer'),
                password: 'kcm_believer_prayer_guest',
                role: 'MEMBER',
              },
              select: { id: true },
            });
            targetUserId = createdUser.id;
          }
        }
      }

      return tx.prayerRequest.create({
        data: {
          title: data.title,
          description: (data.description || 'Believer prayer intercession request.').trim(),
          category: data.category,
          isAnonymous: data.isAnonymous,
          status: 'PENDING',
          userId: targetUserId,
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              image: true,
              phone: true,
            },
          },
        },
      });
    });

    return ok({ prayer }, 201, { prayer });
  } catch (error) {
    console.error('[ADMIN/PRAYERS/POST] Error:', error);
    return handleApiError(error, 'Failed to create prayer request');
  }
}

// PATCH update prayer request status, category, title, description
export async function PATCH(req: Request) {
  try {
    const auth = await requireStaffOrDev(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = MemberPrayerUpdateSchema.parse(rawBody);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.prayerRequest.findUnique({ where: { id: data.id } });
      if (!existing) return null;

      const updated = await tx.prayerRequest.update({
        where: { id: data.id },
        data: {
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.category !== undefined ? { category: data.category } : {}),
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.pastoralNote !== undefined ? { pastoralNote: data.pastoralNote } : {}),
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              image: true,
              phone: true,
            },
          },
        },
      });

      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'ADMIN_PRAYER_UPDATED',
            details: JSON.stringify({ prayerId: updated.id, status: updated.status }),
          },
        })
        .catch(() => {});

      return { updated, prevStatus: existing.status };
    });

    if (!result) {
      return err('Prayer request not found', 404);
    }

    if (
      data.status &&
      data.status !== result.prevStatus &&
      result.updated.user?.email &&
      !result.updated.isAnonymous
    ) {
      emailService
        .sendPrayerStatusUpdate(
          result.updated.user.email,
          {
            prayerRequestId: result.updated.id,
            title: result.updated.title,
            status: data.status,
            pastoralNote: data.pastoralNote ?? undefined,
            firstName: result.updated.user.name ? result.updated.user.name.split(' ')[0] : 'Member',
          },
          result.updated.user.id
        )
        .catch(() => {});
    }

    return ok({ prayer: result.updated }, 200, { prayer: result.updated });
  } catch (error) {
    console.error('[ADMIN/PRAYERS/PATCH] Error:', error);
    return handleApiError(error, 'Failed to update prayer request');
  }
}

// DELETE prayer request permanently
export async function DELETE(req: Request) {
  try {
    const auth = await requireStaffOrDev(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();

    if (!id) {
      return err('Prayer ID is required', 400);
    }

    try {
      await prisma.prayerRequest.delete({ where: { id } });
    } catch (delErr: unknown) {
      if ((delErr as { code?: string })?.code !== 'P2025') {
        throw delErr;
      }
    }

    return ok({ id }, 200, { message: 'Prayer request deleted permanently' });
  } catch (error) {
    console.error('[ADMIN/PRAYERS/DELETE] Error:', error);
    return handleApiError(error, 'Failed to delete prayer request');
  }
}
