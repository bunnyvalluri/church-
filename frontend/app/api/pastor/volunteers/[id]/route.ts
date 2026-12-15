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

const updateVolunteerSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  email: z.string().email().max(160).optional(),
  phone: z.string().min(7).max(25).optional(),
  department: z.enum(['USHERING', 'CHOIR', 'SOUND_AV', 'SUNDAY_SCHOOL', 'COMMUNITY_OUTREACH']).optional(),
  status: z.enum(['PENDING', 'ACTIVE', 'INACTIVE', 'REJECTED']).optional(),
  availability: z.string().max(120).optional(),
  skillsNotes: z.string().max(1000).optional(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

const deleteVolunteerSchema = z.object({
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
    const parsed = updateVolunteerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.volunteerApplication.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This volunteer record was modified by another user. Please refresh and try again.',
        };
      }

      const updated = await tx.volunteerApplication.update({
        where: { id },
        data: {
          fullName: parsed.data.fullName ? stripHtml(parsed.data.fullName) : existing.fullName,
          email: parsed.data.email ? stripHtml(parsed.data.email).toLowerCase() : existing.email,
          phone: parsed.data.phone ? stripHtml(parsed.data.phone) : existing.phone,
          department: parsed.data.department ?? existing.department,
          status: parsed.data.status ?? existing.status,
          availability: parsed.data.availability ? stripHtml(parsed.data.availability) : existing.availability,
          skillsNotes:
            parsed.data.skillsNotes !== undefined
              ? stripHtml(parsed.data.skillsNotes) || null
              : existing.skillsNotes,
          reviewedById: auth.uid,
        },
        include: { shifts: true },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `vol-update-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'VOLUNTEER_UPDATED',
            volunteerId: id,
            before: { status: existing.status, department: existing.department },
            after: { status: updated.status, department: updated.department },
          }),
        },
      });

      return { volunteer: updated };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Volunteer not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'VOLUNTEER_UPDATED',
      resource: 'volunteer_application',
      resourceId: result.volunteer.id,
      metadata: { status: result.volunteer.status, department: result.volunteer.department },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, volunteer: result.volunteer });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'Duplicate email or phone for this department.' },
        { status: 409 }
      );
    }
    console.error('[VOLUNTEERS_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to update volunteer' }, { status: 500 });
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
    const parsed = deleteVolunteerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.volunteerApplication.findUnique({ where: { id } });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'This volunteer record was modified by another user. Please refresh and try again.',
        };
      }

      await tx.volunteerApplication.delete({ where: { id } });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `vol-delete-${id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'VOLUNTEER_DELETED',
            volunteerId: id,
            fullName: existing.fullName,
          }),
        },
      });

      return { fullName: existing.fullName };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Volunteer not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'VOLUNTEER_DELETED',
      resource: 'volunteer_application',
      resourceId: id,
      metadata: { fullName: result.fullName },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[VOLUNTEERS_DELETE_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete volunteer' }, { status: 500 });
  }
}
