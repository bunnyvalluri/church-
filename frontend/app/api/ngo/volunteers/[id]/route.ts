export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminOrDev } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import { z } from 'zod';

const NgoVolunteerStatusSchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  reviewNotes: z.string().trim().max(1000).optional().nullable(),
});

/**
 * PUT /api/ngo/volunteers/[id]
 * Updates a volunteer application's status. Admin only.
 */
export async function PUT(
  req: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireAdminOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const parsed = NgoVolunteerStatusSchema.parse(rawBody);

    const volunteer = await prisma.$transaction(async (tx) => {
      const updated = await tx.ngoVolunteer.update({
        where: { id: params.id },
        data: {
          status: parsed.status,
          ...(parsed.reviewNotes !== undefined ? { reviewNotes: parsed.reviewNotes } : {}),
        },
        include: {
          project: { select: { title: true } },
        },
      });

      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'NGO_VOLUNTEER_STATUS_UPDATED',
            details: JSON.stringify({ ngoVolunteerId: updated.id, status: parsed.status }),
          },
        })
        .catch(() => {});

      return updated;
    });

    if (parsed.status === 'APPROVED' && volunteer.email) {
      try {
        const { emailService } = await import('@/lib/email');
        emailService
          .send({
            template: 'VOLUNTEER_APPROVAL',
            to: volunteer.email,
            data: {
              email: volunteer.email,
              firstName: volunteer.name.split(' ')[0],
              ministry: volunteer.project?.title || volunteer.ministry || 'Community & NGO Outreach',
              orientationDate: 'Next Sunday Fellowship',
            },
          })
          .catch((e) => console.warn('[NGO/VOLUNTEER/APPROVAL] Email notice:', e?.message));
      } catch {
        /* ignore */
      }
    }

    return ok({ volunteer }, 200, { volunteer });
  } catch (error) {
    console.error('[API/NGO/VOLUNTEERS/ID/PUT] Error:', error);
    return handleApiError(error, 'Failed to update NGO volunteer status');
  }
}

/**
 * DELETE /api/ngo/volunteers/[id]
 * Deletes a volunteer application. Admin only.
 */
export async function DELETE(
  req: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireAdminOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    await prisma.ngoVolunteer.delete({
      where: { id: params.id },
    });

    return ok({ id: params.id }, 200, { message: 'Volunteer record deleted' });
  } catch (error) {
    console.error('[API/NGO/VOLUNTEERS/ID/DELETE] Error:', error);
    return handleApiError(error, 'Failed to delete NGO volunteer record');
  }
}
