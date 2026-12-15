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

const updateMemberSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  baptismStatus: z.enum(['BAPTIZED', 'PREPARING', 'NOT_BAPTIZED']).optional(),
  baptismDate: z.string().optional().nullable(),
  baptizedBy: z.string().max(100).optional(),
  membershipStatus: z.enum(['ACTIVE', 'NEW_CONVERT', 'VISITOR', 'INACTIVE']).optional(),
  locality: z.string().min(2).max(80).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteMemberSchema = z.object({
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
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
    const parsed = updateMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.churchMember.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This member record was modified by another user. Please refresh.',
        };
      }

      const updated = await tx.churchMember.update({
        where: { id },
        data: {
          fullName: parsed.data.fullName ? stripHtml(parsed.data.fullName) : existing.fullName,
          baptismStatus: parsed.data.baptismStatus ?? existing.baptismStatus,
          baptismDate:
            parsed.data.baptismDate !== undefined
              ? parsed.data.baptismDate
                ? new Date(parsed.data.baptismDate)
                : null
              : existing.baptismDate,
          baptizedBy:
            parsed.data.baptizedBy !== undefined
              ? stripHtml(parsed.data.baptizedBy) || null
              : existing.baptizedBy,
          membershipStatus: parsed.data.membershipStatus ?? existing.membershipStatus,
          locality: parsed.data.locality ? stripHtml(parsed.data.locality) : existing.locality,
        },
        include: {
          family: { select: { id: true, familyCode: true, headOfFamilyName: true } },
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `mem-rep-upd-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CHURCH_MEMBER_UPDATED',
            memberId: id,
            before: { baptismStatus: existing.baptismStatus },
            after: { baptismStatus: updated.baptismStatus },
          }),
        },
      });

      return { member: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Member not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CHURCH_MEMBER_UPDATED',
      resource: 'church_member',
      resourceId: id,
      metadata: { baptismStatus: result.member.baptismStatus },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, member: result.member });
  } catch (err: any) {
    console.error('[MEMBERS_REPORT_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update member' }, { status: 500 });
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
    const parsed = deleteMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.churchMember.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This member record was modified by another user. Please refresh.',
        };
      }

      await tx.churchMember.delete({ where: { id } });

      if (existing.familyId) {
        const count = await tx.churchMember.count({ where: { familyId: existing.familyId } });
        await tx.familyHousehold.update({
          where: { id: existing.familyId },
          data: { memberCount: count },
        });
      }

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `mem-rep-del-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CHURCH_MEMBER_DELETED',
            memberId: id,
            fullName: existing.fullName,
          }),
        },
      });

      return { id };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Member not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CHURCH_MEMBER_DELETED',
      resource: 'church_member',
      resourceId: id,
      metadata: {},
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[MEMBERS_REPORT_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete member' }, { status: 500 });
  }
}
