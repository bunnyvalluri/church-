export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import { MemberFeedbackCreateSchema } from '@/lib/validators/member';

/* ──────────────────────────────────────────────────────────────────────────────
   GET /api/member/feedback
   Returns: live stats (avg rating, per-category breakdown, total count, recent 8)
   Protected by server-side session verification.
────────────────────────────────────────────────────────────────────────────── */
export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const [all, recent] = await Promise.all([
      prisma.churchFeedback.findMany({
        select: {
          rating: true,
          category: true,
          comment: true,
          userName: true,
          isAnonymous: true,
          createdAt: true,
          emoji: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.churchFeedback.findMany({
        where: { comment: { not: null } },
        select: {
          id: true,
          rating: true,
          category: true,
          comment: true,
          userName: true,
          isAnonymous: true,
          createdAt: true,
          emoji: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
    ]);

    if (all.length === 0) {
      return ok({
        stats: { total: 0, avgRating: 0, breakdown: {}, distribution: [0, 0, 0, 0, 0] },
        recent: [],
      });
    }

    const avgRating = all.reduce((s, f) => s + f.rating, 0) / all.length;

    const catMap: Record<string, { sum: number; count: number }> = {};
    for (const f of all) {
      if (!catMap[f.category]) catMap[f.category] = { sum: 0, count: 0 };
      catMap[f.category].sum += f.rating;
      catMap[f.category].count += 1;
    }
    const breakdown: Record<string, { avg: number; count: number }> = {};
    for (const [cat, { sum, count }] of Object.entries(catMap)) {
      breakdown[cat] = { avg: Math.round((sum / count) * 10) / 10, count };
    }

    const distribution = [1, 2, 3, 4, 5].map(
      (s) => all.filter((f) => f.rating === s).length
    );

    return ok({
      stats: {
        total: all.length,
        avgRating: Math.round(avgRating * 10) / 10,
        breakdown,
        distribution,
      },
      recent,
    });
  } catch (error) {
    console.error('[FEEDBACK/GET]', error);
    return handleApiError(error, 'Failed to fetch church feedback');
  }
}

/* ──────────────────────────────────────────────────────────────────────────────
   POST /api/member/feedback
   Strictly scoped to authenticated user on server (no client userId spoofing).
────────────────────────────────────────────────────────────────────────────── */
export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const data = MemberFeedbackCreateSchema.parse(rawBody);

    const feedback = await prisma.churchFeedback.create({
      data: {
        userId: data.isAnonymous ? null : auth.uid,
        userName: data.isAnonymous ? null : auth.name || 'KCM Member',
        rating: data.rating,
        category: data.category,
        comment: data.comment?.trim() || null,
        isAnonymous: data.isAnonymous,
        emoji: data.emoji ?? null,
      },
    });

    try {
      const { createNotification } = await import('@/lib/notification');
      await createNotification({
        type: 'CONTACT_MESSAGE',
        title: 'New Church Feedback',
        content: `A member rated ${data.category} ${data.rating}★${data.comment ? ` — "${data.comment.substring(0, 60)}"` : ''}`,
        link: 'admin',
      });
    } catch {
      /* non-critical */
    }

    return ok({ feedback }, 201);
  } catch (error) {
    console.error('[FEEDBACK/POST]', error);
    return handleApiError(error, 'Failed to submit church feedback');
  }
}
