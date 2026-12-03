export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff, requireAdminOrDev } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import { AnnouncementCreateSchema, normalizeBranchName } from '@/lib/validators/member';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const branchParam = normalizeBranchName(searchParams.get('branch'));
    const includeExpired = searchParams.get('includeExpired') === 'true';
    const now = new Date();

    const where: Record<string, unknown> = {
      isActive: true,
    };

    if (!includeExpired) {
      where.OR = [{ expiresAt: null }, { expiresAt: { gt: now } }];
    }

    if (branchParam && branchParam !== 'ALL') {
      where.AND = [
        {
          OR: [
            { branch: 'ALL' },
            { branch: branchParam },
            { branchRef: { name: { equals: branchParam, mode: 'insensitive' } } },
          ],
        },
      ];
    }

    const dbAnnouncements = await prisma.announcement.findMany({
      where,
      include: { branchRef: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    return ok({ announcements: dbAnnouncements }, 200, { announcements: dbAnnouncements });
  } catch (error) {
    console.error('[PASTOR/ANNOUNCEMENT/GET] Error:', error);
    return handleApiError(error, 'Database error occurred while fetching announcements');
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireStaff(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = AnnouncementCreateSchema.parse(rawBody);

    const newAnnouncement = await prisma.$transaction(async (tx) => {
      let branchId: string | null = null;
      if (data.branch && data.branch !== 'ALL') {
        const branchRow = await tx.branch.findUnique({
          where: { name: data.branch },
          select: { id: true },
        });
        branchId = branchRow?.id ?? null;
      }

      return tx.announcement.create({
        data: {
          title: data.title,
          content: data.content,
          priority: data.priority,
          branch: data.branch || 'ALL',
          branchId,
          authorId: auth.uid,
          expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        },
        include: { branchRef: { select: { id: true, name: true } } },
      });
    });

    return ok({ announcement: newAnnouncement }, 201, { announcement: newAnnouncement });
  } catch (error) {
    console.error('[PASTOR/ANNOUNCEMENT/POST] Error:', error);
    return handleApiError(error, 'Database error occurred while creating announcement');
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAdminOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const announcementId = searchParams.get('id')?.trim();

    if (!announcementId) {
      return err('Announcement ID is required', 400);
    }

    await prisma.announcement.delete({
      where: { id: announcementId },
    });

    return ok({ id: announcementId }, 200, { message: 'Announcement deleted successfully' });
  } catch (error) {
    console.error('[PASTOR/ANNOUNCEMENT/DELETE] Error:', error);
    return handleApiError(error, 'Database error occurred while deleting announcement');
  }
}
