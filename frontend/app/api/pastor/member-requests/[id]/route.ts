import { NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

const patchSchema = z.object({
  status: z.enum(['Approved', 'Rejected', 'APPROVED', 'REJECTED']),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid status' },
        { status: 400 }
      );
    }

    const nextStatus = parsed.data.status.toUpperCase() === 'APPROVED' ? 'Approved' : 'Rejected';

    const updated = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.memberRequest.findUnique({ where: { id } });
        if (!existing) {
          throw new Error('NOT_FOUND');
        }
        if (existing.status === 'Approved' || existing.status === 'Rejected') {
          throw new Error('ALREADY_PROCESSED');
        }

        const reqRecord = await tx.memberRequest.update({
          where: { id },
          data: { status: nextStatus },
        });

        // Ensure linked User has at least MEMBER role if Membership Application is approved
        if (nextStatus === 'Approved' && existing.email) {
          await tx.user.updateMany({
            where: { email: existing.email },
            data: { role: 'MEMBER' },
          });
        }

        await tx.securityEvent.create({
          data: {
            userId: auth.uid,
            eventType: 'SECURITY_ALERT',
            ipAddress: auth.ip,
            idempotencyKey: crypto.randomUUID(),
          },
        });

        return reqRecord;
      },
      { isolationLevel: 'Serializable' }
    );

    return NextResponse.json({ success: true, request: updated });
  } catch (err: any) {
    if (err?.message === 'NOT_FOUND') {
      return NextResponse.json({ success: false, error: 'Request not found' }, { status: 404 });
    }
    if (err?.message === 'ALREADY_PROCESSED') {
      return NextResponse.json(
        { success: false, error: 'Request has already been processed' },
        { status: 409 }
      );
    }
    console.error('[PASTOR/MEMBER-REQUESTS/PATCH] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update member request' },
      { status: 500 }
    );
  }
}
