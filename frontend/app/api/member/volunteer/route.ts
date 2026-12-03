export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import {
  VolunteerCreateSchema,
  normalizeBranchName,
} from '@/lib/validators/member';

function normalizeStatusLabel(status: string): 'PENDING' | 'APPROVED' | 'ACTIVE' | 'REJECTED' {
  const s = (status || 'PENDING').toUpperCase();
  if (s === 'APPROVED') return 'APPROVED';
  if (s === 'ACTIVE') return 'ACTIVE';
  if (s === 'REJECTED') return 'REJECTED';
  return 'PENDING';
}

/**
 * GET /api/member/volunteer
 * Lists all Church Ministry & NGO Volunteer applications scoped to the authenticated member.
 */
export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const branchFilter = normalizeBranchName(searchParams.get('branch'));

    const ownershipFilter = {
      OR: [
        { memberId: auth.uid },
        ...(auth.email ? [{ email: auth.email }] : []),
      ],
    };

    const [ministryApps, ngoApps] = await Promise.all([
      prisma.volunteer.findMany({
        where: {
          ...ownershipFilter,
          ...(branchFilter && branchFilter !== 'ALL' ? { branch: branchFilter } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.ngoVolunteer.findMany({
        where: {
          ...ownershipFilter,
          ...(branchFilter && branchFilter !== 'ALL' ? { branch: branchFilter } : {}),
        },
        include: {
          project: { select: { id: true, title: true, category: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const applications = [
      ...ministryApps.map((v) => ({
        id: v.id,
        type: (v.applicationType === 'NGO' ? 'NGO' : 'MINISTRY') as 'MINISTRY' | 'NGO',
        memberId: v.memberId,
        name: v.name,
        email: v.email,
        phone: v.phone || '',
        ministry: v.ministry,
        branch: v.branch || 'Subhash Nagar',
        availability: v.availability || [],
        skills: v.skills || '',
        experience: v.experience || '',
        contactMethod: (v.contactMethod as 'WhatsApp' | 'Call' | 'Email') || 'WhatsApp',
        reviewNotes: v.reviewNotes || null,
        status: normalizeStatusLabel(v.status),
        rawStatus: v.status,
        appliedAt: v.appliedAt,
        createdAt: v.createdAt.toISOString(),
        updatedAt: v.updatedAt.toISOString(),
      })),
      ...ngoApps.map((v) => ({
        id: v.id,
        type: 'NGO' as const,
        memberId: v.memberId,
        name: v.name,
        email: v.email,
        phone: v.phone || '',
        ministry: v.ministry || v.project?.title || 'KCM Relief & NGO Outreach',
        branch: v.branch || 'Subhash Nagar',
        availability: v.availability || [],
        skills: v.skills || '',
        experience: '',
        contactMethod: (v.contactMethod as 'WhatsApp' | 'Call' | 'Email') || 'WhatsApp',
        reviewNotes: v.reviewNotes || null,
        status: normalizeStatusLabel(v.status),
        rawStatus: v.status,
        appliedAt: v.createdAt.toISOString().slice(0, 10),
        createdAt: v.createdAt.toISOString(),
        updatedAt: v.updatedAt.toISOString(),
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return ok({ applications });
  } catch (error) {
    console.error('[MEMBER/VOLUNTEER/GET] Error:', error);
    return handleApiError(error, 'Failed to fetch volunteer applications');
  }
}

/**
 * POST /api/member/volunteer
 * Submits a church ministry or NGO volunteer application inside an atomic transaction
 * with idempotency protection and branch linkage.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = VolunteerCreateSchema.parse(rawBody);

    const txResult = await prisma.$transaction(async (tx) => {
      if (data.idempotencyKey) {
        if (data.type === 'NGO') {
          const existingNgo = await tx.ngoVolunteer.findUnique({
            where: { idempotencyKey: data.idempotencyKey },
          });
          if (existingNgo && existingNgo.memberId === auth.uid) {
            return { record: existingNgo, type: 'NGO' as const, deduplicated: true };
          }
        } else {
          const existingVol = await tx.volunteer.findUnique({
            where: { idempotencyKey: data.idempotencyKey },
          });
          if (existingVol && existingVol.memberId === auth.uid) {
            return { record: existingVol, type: 'MINISTRY' as const, deduplicated: true };
          }
        }
      }

      const member = await tx.user.findUnique({
        where: { id: auth.uid },
        select: { id: true, name: true, email: true, phone: true },
      });

      const branchRow =
        data.branch && data.branch !== 'ALL'
          ? await tx.branch.findUnique({
              where: { name: data.branch },
              select: { id: true },
            })
          : null;

      const memberName = member?.name || auth.name || 'KCM Member';
      const memberEmail = member?.email || auth.email;

      if (data.type === 'NGO') {
        const duplicatePending = await tx.ngoVolunteer.findFirst({
          where: {
            OR: [{ memberId: auth.uid }, { email: memberEmail }],
            ministry: data.ministry,
            status: { in: ['PENDING', 'APPROVED'] },
          },
        });
        if (duplicatePending) {
          return { error: 'duplicate' as const };
        }

        const created = await tx.ngoVolunteer.create({
          data: {
            memberId: auth.uid,
            name: memberName,
            email: memberEmail,
            phone: data.phone,
            ministry: data.ministry,
            branch: data.branch,
            branchId: branchRow?.id ?? null,
            availability: data.availability,
            contactMethod: data.contactMethod,
            skills: [data.skills, data.experience].filter(Boolean).join('\n\n') || null,
            projectId: data.projectId || null,
            status: 'PENDING',
            idempotencyKey: data.idempotencyKey ?? null,
          },
        });

        await tx.auditLog
          .create({
            data: {
              userId: auth.uid,
              action: 'NGO_VOLUNTEER_APPLIED',
              details: JSON.stringify({ volunteerId: created.id, ministry: data.ministry, branch: data.branch }),
            },
          })
          .catch(() => {});

        return { record: created, type: 'NGO' as const, deduplicated: false };
      } else {
        const duplicatePending = await tx.volunteer.findFirst({
          where: {
            OR: [{ memberId: auth.uid }, { email: memberEmail }],
            ministry: data.ministry,
            status: { in: ['Pending', 'Approved', 'Active', 'PENDING', 'APPROVED'] },
          },
        });
        if (duplicatePending) {
          return { error: 'duplicate' as const };
        }

        const created = await tx.volunteer.create({
          data: {
            memberId: auth.uid,
            name: memberName,
            email: memberEmail,
            phone: data.phone,
            ministry: data.ministry,
            branch: data.branch,
            branchId: branchRow?.id ?? null,
            availability: data.availability,
            skills: data.skills || null,
            experience: data.experience || null,
            contactMethod: data.contactMethod,
            applicationType: 'MINISTRY',
            status: 'Pending',
            appliedAt: new Date().toISOString().slice(0, 10),
            idempotencyKey: data.idempotencyKey ?? null,
          },
        });

        await tx.auditLog
          .create({
            data: {
              userId: auth.uid,
              action: 'VOLUNTEER_APPLIED',
              details: JSON.stringify({ volunteerId: created.id, ministry: data.ministry, branch: data.branch }),
            },
          })
          .catch(() => {});

        return { record: created, type: 'MINISTRY' as const, deduplicated: false };
      }
    });

    if ('error' in txResult) {
      return err('You already have an active application for this ministry team.', 409);
    }

    if (!txResult.deduplicated) {
      try {
        const { createNotification } = await import('@/lib/notification');
        await createNotification({
          type: 'CONTACT_MESSAGE',
          title: `New ${data.type === 'NGO' ? 'NGO ' : ''}Volunteer Application`,
          content: `${auth.name || 'Member'} applied for ${data.ministry} (${data.branch})`,
          link: data.type === 'NGO' ? 'admin' : 'pastor/main/volunteers',
        });
      } catch {
        // Non-blocking notification failure
      }
    }

    const r = txResult.record;
    const application = {
      id: r.id,
      type: txResult.type,
      memberId: r.memberId,
      name: r.name,
      email: r.email,
      phone: r.phone || '',
      ministry: r.ministry || data.ministry,
      branch: r.branch || data.branch,
      availability: r.availability || [],
      skills: r.skills || '',
      experience: 'experience' in r ? r.experience || '' : '',
      contactMethod: (r.contactMethod as 'WhatsApp' | 'Call' | 'Email') || data.contactMethod,
      reviewNotes: r.reviewNotes || null,
      status: normalizeStatusLabel(r.status),
      rawStatus: r.status,
      appliedAt: 'appliedAt' in r ? r.appliedAt : r.createdAt.toISOString().slice(0, 10),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };

    return ok({ application, deduplicated: txResult.deduplicated }, txResult.deduplicated ? 200 : 201);
  } catch (error) {
    console.error('[MEMBER/VOLUNTEER/POST] Error:', error);
    return handleApiError(error, 'Failed to submit volunteer application');
  }
}

/**
 * DELETE /api/member/volunteer?id=...&type=MINISTRY|NGO
 * Allows an authenticated member to withdraw their own volunteer application.
 */
export async function DELETE(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();
    const appType = searchParams.get('type')?.toUpperCase();

    if (!id) {
      return err('Application ID is required', 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      if (appType === 'NGO') {
        const existing = await tx.ngoVolunteer.findUnique({ where: { id } });
        if (!existing) return 'not_found' as const;
        if (existing.memberId !== auth.uid && existing.email !== auth.email) return 'forbidden' as const;
        await tx.ngoVolunteer.delete({ where: { id } });
        return 'deleted' as const;
      }

      const existing = await tx.volunteer.findUnique({ where: { id } });
      if (existing) {
        if (existing.memberId !== auth.uid && existing.email !== auth.email) return 'forbidden' as const;
        await tx.volunteer.delete({ where: { id } });
        return 'deleted' as const;
      }

      const ngoFallback = await tx.ngoVolunteer.findUnique({ where: { id } });
      if (!ngoFallback) return 'not_found' as const;
      if (ngoFallback.memberId !== auth.uid && ngoFallback.email !== auth.email) return 'forbidden' as const;
      await tx.ngoVolunteer.delete({ where: { id } });
      return 'deleted' as const;
    });

    if (result === 'not_found') return err('Volunteer application not found', 404);
    if (result === 'forbidden') return err('Forbidden: You can only withdraw your own application', 403);

    return ok({ id });
  } catch (error) {
    console.error('[MEMBER/VOLUNTEER/DELETE] Error:', error);
    return handleApiError(error, 'Failed to withdraw volunteer application');
  }
}
