import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import { MemberPrayerUpdateSchema } from '@/lib/validators/member';
import { emailService } from '@/lib/email';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireStaff(req);
    if (auth instanceof NextResponse) return auth;

    const prayers = await prisma.prayerRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
          },
        },
      },
    });
    return ok({ prayers }, 200, { prayers });
  } catch (error) {
    console.error('[PASTOR/PRAYER-REQUESTS/GET] Error:', error);
    return handleApiError(error, 'Database error occurred while fetching prayer requests');
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireStaff(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = MemberPrayerUpdateSchema.parse(rawBody);
    if (!data.status) {
      return err('Prayer status is required', 400);
    }

    const prayer = await prisma.$transaction(async (tx) => {
      const existing = await tx.prayerRequest.findUnique({ where: { id: data.id } });
      if (!existing) return null;

      const updated = await tx.prayerRequest.update({
        where: { id: data.id },
        data: {
          status: data.status,
          ...(data.pastoralNote !== undefined ? { pastoralNote: data.pastoralNote } : {}),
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
            action: 'PASTOR_PRAYER_STATUS_UPDATED',
            details: JSON.stringify({ prayerId: updated.id, status: data.status }),
          },
        })
        .catch(() => {});

      return updated;
    });

    if (!prayer) {
      return err('Prayer request not found', 404);
    }

    if (prayer.user?.email && !prayer.isAnonymous) {
      emailService
        .sendPrayerStatusUpdate(
          prayer.user.email,
          {
            prayerRequestId: prayer.id,
            title: prayer.title,
            status: data.status,
            pastoralNote: data.pastoralNote ?? undefined,
            firstName: prayer.user.name ? prayer.user.name.split(' ')[0] : 'Member',
          },
          prayer.user.id
        )
        .catch((e) => console.warn('[PASTOR/PRAYER/EMAIL] Status notification notice:', e?.message));
    }

    return ok({ prayer }, 200, { prayer });
  } catch (error) {
    console.error('[PASTOR/PRAYER-REQUESTS/PATCH] Error:', error);
    return handleApiError(error, 'Failed to update prayer request status');
  }
}
