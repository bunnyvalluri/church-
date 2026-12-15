import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const stripHtml = (input: string) =>
  sanitizeHtml(input, { allowedTags: [], allowedAttributes: {} }).trim();

const addMemberSchema = z.object({
  fullName: z.string().min(2, 'Member name must be at least 2 characters').max(100),
  phone: z.string().max(30).optional().default(''),
});

const removeMemberSchema = z.object({
  memberId: z.string().min(1),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = addMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid member data' },
        { status: 400 }
      );
    }

    const fullName = stripHtml(parsed.data.fullName);
    const phone = stripHtml(parsed.data.phone || '');

    const result = await prisma.$transaction(async (tx) => {
      const group = await tx.cellGroup.findUnique({ where: { id } });
      if (!group || !group.isActive) {
        return { notFound: true };
      }

      const member = await tx.cellGroupMember.create({
        data: {
          cellGroupId: id,
          fullName,
          phone: phone || null,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cell-mem-add-${member.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CELL_MEMBER_ADDED',
            cellGroupId: id,
            memberId: member.id,
            fullName,
          }),
        },
      });

      return { member };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Cell group not found' }, { status: 404 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CELL_MEMBER_ADDED',
      resource: 'cell_group_member',
      resourceId: result.member.id,
      metadata: { cellGroupId: id, fullName },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, member: result.member }, { status: 201 });
  } catch (err: any) {
    console.error('[SMALL_GROUPS_MEMBER_ADD_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to add member' }, { status: 500 });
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
    const body = await req.json();
    const parsed = removeMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Valid memberId is required' }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.cellGroupMember.delete({
        where: { id: parsed.data.memberId, cellGroupId: id },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `cell-mem-del-${parsed.data.memberId}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CELL_MEMBER_REMOVED',
            cellGroupId: id,
            memberId: parsed.data.memberId,
          }),
        },
      });
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CELL_MEMBER_REMOVED',
      resource: 'cell_group_member',
      resourceId: parsed.data.memberId,
      metadata: { cellGroupId: id },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, memberId: parsed.data.memberId });
  } catch (err: any) {
    console.error('[SMALL_GROUPS_MEMBER_DEL_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to remove member' }, { status: 500 });
  }
}
