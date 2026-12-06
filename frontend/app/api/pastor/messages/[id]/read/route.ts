import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    await prisma.pastoralInquiry.update({
      where: { id },
      data: { unreadByPastor: false },
    });

    return NextResponse.json(
      { success: true },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[PASTOR/MESSAGES/READ] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to mark message as read' },
      { status: 500 }
    );
  }
}
