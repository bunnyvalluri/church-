import { NextResponse } from 'next/server';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

const patchPrayerSchema = z.object({
  status: z.enum(['PENDING', 'PRAYING', 'ANSWERED']).optional(),
  pastoralNote: z.string().max(2000).optional(),
});

const stripHtml = (input: string) =>
  sanitizeHtml(input, { allowedTags: [], allowedAttributes: {} }).trim();

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchPrayerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid update payload' },
        { status: 400 }
      );
    }

    const updateData: any = {};
    if (parsed.data.status !== undefined) updateData.status = parsed.data.status;
    if (parsed.data.pastoralNote !== undefined) {
      updateData.pastoralNote = stripHtml(parsed.data.pastoralNote);
    }

    const updated = await prisma.$transaction(
      async (tx) => {
        const prayer = await tx.prayerRequest.update({
          where: { id },
          data: updateData,
        });

        await tx.securityEvent.create({
          data: {
            userId: auth.uid,
            eventType: 'SECURITY_ALERT',
            ipAddress: auth.ip,
            idempotencyKey: crypto.randomUUID(),
          },
        });

        return prayer;
      },
      { isolationLevel: 'Serializable' }
    );

    return NextResponse.json({ success: true, prayer: updated });
  } catch (err) {
    console.error('[PASTOR/PRAYER-REQUESTS/PATCH] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update prayer request' },
      { status: 500 }
    );
  }
}
