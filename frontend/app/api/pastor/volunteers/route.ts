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

const createVolunteerSchema = z.object({
  fullName: z.string().min(2, 'Full name is required').max(120),
  email: z.string().email('Valid email is required').max(160),
  phone: z.string().min(7, 'Valid phone number is required').max(25),
  department: z.enum(['USHERING', 'CHOIR', 'SOUND_AV', 'SUNDAY_SCHOOL', 'COMMUNITY_OUTREACH']),
  status: z.enum(['PENDING', 'ACTIVE', 'INACTIVE', 'REJECTED']).optional().default('PENDING'),
  availability: z.string().max(120).optional().default('Sunday Morning'),
  skillsNotes: z.string().max(1000).optional().default(''),
  isTestRecord: z.boolean().optional().default(false),
  branchId: z.string().max(60).optional().default('MAIN'),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const branchId = stripHtml(searchParams.get('branchId') || 'MAIN') || 'MAIN';

    const [volunteers, totalApplications, activeServing, pendingReview] = await Promise.all([
      prisma.volunteerApplication.findMany({
        where: { branchId },
        include: {
          shifts: {
            orderBy: { serviceDate: 'asc' },
            take: 5,
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.volunteerApplication.count({ where: { branchId } }),
      prisma.volunteerApplication.count({ where: { branchId, status: 'ACTIVE' } }),
      prisma.volunteerApplication.count({ where: { branchId, status: 'PENDING' } }),
    ]);

    return NextResponse.json(
      {
        success: true,
        volunteers,
        kpis: {
          totalApplications,
          activeServing,
          pendingReview,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[VOLUNTEERS_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load volunteer applications' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createVolunteerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const fullName = stripHtml(parsed.data.fullName);
    const email = stripHtml(parsed.data.email).toLowerCase();
    const phone = stripHtml(parsed.data.phone);
    const availability = stripHtml(parsed.data.availability || 'Sunday Morning') || 'Sunday Morning';
    const skillsNotes = stripHtml(parsed.data.skillsNotes || '');
    const branchId = stripHtml(parsed.data.branchId || 'MAIN') || 'MAIN';

    const created = await prisma.$transaction(async (tx) => {
      const volunteer = await tx.volunteerApplication.create({
        data: {
          fullName,
          email,
          phone,
          department: parsed.data.department,
          status: parsed.data.status,
          availability,
          skillsNotes: skillsNotes || null,
          isTestRecord: parsed.data.isTestRecord,
          branchId,
          reviewedById: auth.uid,
        },
        include: { shifts: true },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `vol-create-${volunteer.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'VOLUNTEER_CREATED',
            volunteerId: volunteer.id,
            fullName: volunteer.fullName,
            department: volunteer.department,
            status: volunteer.status,
          }),
        },
      });

      return volunteer;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'VOLUNTEER_CREATED',
      resource: 'volunteer_application',
      resourceId: created.id,
      metadata: {
        fullName: created.fullName,
        department: created.department,
        status: created.status,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, volunteer: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        {
          success: false,
          error: 'A volunteer with this email or phone is already registered in this department.',
        },
        { status: 409 }
      );
    }
    console.error('[VOLUNTEERS_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to create volunteer application' },
      { status: 500 }
    );
  }
}
