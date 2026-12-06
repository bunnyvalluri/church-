import { NextResponse } from 'next/server';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

const patchSermonSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  bibleVerse: z.string().max(200).optional().nullable(),
  category: z.string().min(1).max(100).optional(),
  duration: z.string().max(30).optional(),
  description: z.string().max(5000).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'Draft', 'Published']).optional(),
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
    const parsed = patchSermonSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid update payload' },
        { status: 400 }
      );
    }

    const updateData: any = {};
    if (parsed.data.title !== undefined) updateData.title = stripHtml(parsed.data.title);
    if (parsed.data.bibleVerse !== undefined) {
      updateData.bibleVerse = parsed.data.bibleVerse ? stripHtml(parsed.data.bibleVerse) : null;
    }
    if (parsed.data.category !== undefined) updateData.category = stripHtml(parsed.data.category);
    if (parsed.data.duration !== undefined) updateData.duration = stripHtml(parsed.data.duration);
    if (parsed.data.description !== undefined) {
      updateData.description = stripHtml(parsed.data.description);
    }
    if (parsed.data.status !== undefined) {
      updateData.status = parsed.data.status.toUpperCase() === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
    }

    const updated = await prisma.$transaction(async (tx) => {
      const sermon = await tx.sermon.update({
        where: { id },
        data: updateData,
        select: {
          id: true,
          title: true,
          bibleVerse: true,
          category: true,
          duration: true,
          status: true,
          videoUrl: true,
          audioUrl: true,
          thumbnail: true,
          createdAt: true,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          ipAddress: auth.ip,
          idempotencyKey: crypto.randomUUID(),
        },
      });

      return sermon;
    });

    return NextResponse.json({ success: true, sermon: updated });
  } catch (err) {
    console.error('[PASTOR/SERMON/PATCH] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update sermon' },
      { status: 500 }
    );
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
      await tx.sermon.update({
        where: { id },
        data: { isDeleted: true },
      });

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
    console.error('[PASTOR/SERMON/DELETE] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to delete sermon' },
      { status: 500 }
    );
  }
}
