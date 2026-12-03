export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import {
  VolunteerStatusUpdateSchema,
  normalizeBranchName,
} from '@/lib/validators/member';
import { z } from 'zod';

const PastorVolunteerCreateSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(120),
  email: z.string().trim().email('Valid email is required').or(z.literal('')).default(''),
  phone: z.string().trim().max(24).optional().nullable(),
  ministry: z.string().trim().min(2, 'Ministry area is required').max(120),
  branch: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((v) => (v ? normalizeBranchName(v) : null)),
  status: z.string().trim().max(32).optional().default('Pending'),
  appliedAt: z.string().trim().max(40).optional(),
});

// ─── GET: Fetch Volunteers (Staff Only) ───────────────────────────────────────
export async function GET(req: Request) {
  try {
    const auth = await requireStaff(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const ministry = searchParams.get('ministry');
    const status = searchParams.get('status');
    const branch = normalizeBranchName(searchParams.get('branch'));
    const search = searchParams.get('search');

    const where: Record<string, unknown> = {};
    if (ministry && ministry !== 'ALL') where.ministry = ministry;
    if (status && status !== 'ALL') where.status = status;
    if (branch && branch !== 'ALL') where.branch = branch;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { ministry: { contains: search, mode: 'insensitive' } },
      ];
    }

    const volunteers = await prisma.volunteer.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    return ok({ volunteers, count: volunteers.length }, 200, {
      volunteers,
      count: volunteers.length,
    });
  } catch (error) {
    console.error('[PASTOR/VOLUNTEERS/GET] Error:', error);
    return handleApiError(error, 'Database error occurred while fetching volunteers');
  }
}

// ─── POST: Create / Register OR Approve a Volunteer (Staff Only) ──────────────
export async function POST(req: Request) {
  try {
    const auth = await requireStaff(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson<Record<string, unknown>>(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    // Back-compat: PastorDashboard calls POST { id, status: "Approved" }
    if (typeof rawBody.id === 'string' && rawBody.id.trim() && rawBody.status) {
      const updateData = VolunteerStatusUpdateSchema.parse(rawBody);
      const updated = await prisma.volunteer.update({
        where: { id: updateData.id },
        data: {
          status: updateData.status,
          ...(updateData.reviewNotes !== undefined
            ? { reviewNotes: updateData.reviewNotes }
            : {}),
        },
      });
      return ok({ volunteer: updated }, 200, { volunteer: updated });
    }

    const data = PastorVolunteerCreateSchema.parse(rawBody);

    const volunteer = await prisma.volunteer.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone || null,
        ministry: data.ministry,
        branch: data.branch || null,
        status: data.status || 'Pending',
        appliedAt: data.appliedAt || new Date().toISOString().slice(0, 10),
      },
    });

    return ok({ volunteer }, 201, { volunteer });
  } catch (error) {
    console.error('[PASTOR/VOLUNTEERS/POST] Error:', error);
    return handleApiError(error, 'Database error occurred while creating volunteer');
  }
}

// ─── PATCH: Update Volunteer Status (Staff Only) ──────────────────────────────
export async function PATCH(req: Request) {
  try {
    const auth = await requireStaff(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = VolunteerStatusUpdateSchema.parse(rawBody);

    const volunteer = await prisma.$transaction(async (tx) => {
      const updated = await tx.volunteer.update({
        where: { id: data.id },
        data: {
          status: data.status,
          ...(data.reviewNotes !== undefined ? { reviewNotes: data.reviewNotes } : {}),
        },
      });

      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'VOLUNTEER_STATUS_UPDATED',
            details: JSON.stringify({ volunteerId: updated.id, status: data.status }),
          },
        })
        .catch(() => {});

      return updated;
    });

    return ok({ volunteer }, 200, { volunteer });
  } catch (error) {
    console.error('[PASTOR/VOLUNTEERS/PATCH] Error:', error);
    return handleApiError(error, 'Database error occurred while updating volunteer');
  }
}

// ─── DELETE: Remove volunteer or purge fake records (Staff Only) ──────────────
export async function DELETE(req: Request) {
  try {
    const auth = await requireStaff(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();
    const cleanAllFake =
      searchParams.get('cleanAllFake') === 'true' || searchParams.get('purge') === 'true';

    if (cleanAllFake) {
      const fakeNames = [
        'Vijaya Lakshmi',
        'Kiran Reddy',
        'Anitha Rao',
        'Suresh Babu',
        'Preethi Naidu',
        'Ravi Kumar',
        'Fake User',
        'Test Volunteer',
      ];

      const deleted = await prisma.volunteer.deleteMany({
        where: {
          OR: [
            { id: { startsWith: 'vol_' } },
            { name: { in: fakeNames } },
            {
              email: {
                in: [
                  'vijaya.l@gmail.com',
                  'kiran.reddy@gmail.com',
                  'anitha.rao@gmail.com',
                  'suresh.babu@gmail.com',
                  'preethi.naidu@gmail.com',
                  'ravi.kumar@gmail.com',
                ],
              },
            },
          ],
        },
      });

      return ok(
        { deletedCount: deleted.count },
        200,
        {
          message: `Purged ${deleted.count} fake volunteer records.`,
          deletedCount: deleted.count,
        }
      );
    }

    if (!id) {
      return err('Volunteer ID is required', 400);
    }

    await prisma.volunteer.delete({ where: { id } });
    return ok({ id }, 200, { message: 'Volunteer removed successfully' });
  } catch (error) {
    console.error('[PASTOR/VOLUNTEERS/DELETE] Error:', error);
    return handleApiError(error, 'Database error occurred while deleting volunteer');
  }
}
