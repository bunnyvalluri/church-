import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminOrDev } from '@/lib/authMiddleware';

export const dynamic = 'force-dynamic';

// POST /api/admin/notifications/email/retry-failed — Batch retry failed emails (max 10 per batch)
export async function POST(req: Request) {
  const auth = await requireAdminOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const emailLogModel = (prisma as any).emailLog || (prisma as any).notificationLog;
    if (!emailLogModel) {
      return NextResponse.json({ success: true, retriedCount: 0, message: 'No email log model configured' });
    }

    const failedLogs = await emailLogModel.findMany({
      where: { status: 'FAILED', channel: 'EMAIL' },
      orderBy: { sent_at: 'desc' },
      take: 10,
      select: { id: true, retryCount: true },
    });

    if (failedLogs.length === 0) {
      return NextResponse.json({ success: true, retriedCount: 0 });
    }

    const ids = failedLogs.map((l: any) => l.id);
    await emailLogModel.updateMany({
      where: { id: { in: ids } },
      data: {
        status: 'PENDING',
        errorMessage: null,
        retryCount: { increment: 1 },
      },
    });

    return NextResponse.json({
      success: true,
      retriedCount: ids.length,
      ids,
    });
  } catch (err: any) {
    console.error('[ADMIN/EMAIL/RETRY-FAILED] Error:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
