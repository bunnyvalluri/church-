import { NextResponse } from 'next/server';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

const patchEventSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  category: z.string().min(1).max(100).optional(),
  date: z.string().optional(),
  time: z.string().max(50).optional(),
  location: z.string().min(2).max(200).optional(),
  description: z.string().max(5000).optional(),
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
    const parsed = patchEventSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid event update' },
        { status: 400 }
      );
    }

    const updateData: any = {};
    if (parsed.data.title !== undefined) updateData.title = stripHtml(parsed.data.title);
    if (parsed.data.category !== undefined) updateData.category = stripHtml(parsed.data.category);
    if (parsed.data.date !== undefined) updateData.date = new Date(parsed.data.date);
    if (parsed.data.time !== undefined) updateData.time = stripHtml(parsed.data.time);
    if (parsed.data.location !== undefined) updateData.location = stripHtml(parsed.data.location);
    if (parsed.data.description !== undefined) updateData.description = stripHtml(parsed.data.description);

    const updated = await prisma.$transaction(async (tx) => {
      const ev = await tx.event.update({ where: { id }, data: updateData });
      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          ipAddress: auth.ip,
          idempotencyKey: crypto.randomUUID(),
        },
      });
      return ev;
    });

    return NextResponse.json({ success: true, event: updated });
  } catch (err) {
    console.error('[PASTOR/EVENTS/PATCH] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to update event' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;

    await prisma.$transaction(async (tx) => {
      await tx.event.delete({ where: { id } });
      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          ipAddress: auth.ip,
          idempotencyKey: crypto.randomUUID(),
        },
      });
    });

    return NextResponse.json({ success: true, deletedId: id });
  } catch (err) {
    console.error('[PASTOR/EVENTS/DELETE] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to delete event' }, { status: 500 });
  }
}
