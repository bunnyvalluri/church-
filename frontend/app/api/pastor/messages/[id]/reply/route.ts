import { NextResponse } from 'next/server';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

const replySchema = z.object({
  body: z.string().min(1).max(4000),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'ARCHIVED']).optional(),
});

const stripHtml = (input: string) =>
  sanitizeHtml(input, { allowedTags: [], allowedAttributes: {} }).trim();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const rawBody = await req.json();
    const parsed = replySchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid reply' },
        { status: 400 }
      );
    }

    const cleanBody = stripHtml(parsed.data.body);

    const result = await prisma.$transaction(
      async (tx) => {
        const reply = await tx.pastoralReply.create({
          data: {
            inquiryId: id,
            senderRole: 'PASTOR',
            body: cleanBody,
          },
        });

        await tx.pastoralInquiry.update({
          where: { id },
          data: {
            unreadByPastor: false,
            lastMessageAt: new Date(),
            ...(parsed.data.status ? { status: parsed.data.status } : {}),
          },
        });

        // Metadata-only audit log (never logs confidential counseling body)
        await tx.securityEvent.create({
          data: {
            userId: auth.uid,
            eventType: 'SECURITY_ALERT',
            ipAddress: auth.ip,
            idempotencyKey: crypto.randomUUID(),
          },
        });

        return reply;
      },
      { isolationLevel: 'Serializable' }
    );

    return NextResponse.json(
      { success: true, reply: result },
      { status: 201, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[PASTOR/MESSAGES/REPLY] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to send pastoral reply' },
      { status: 500 }
    );
  }
}
