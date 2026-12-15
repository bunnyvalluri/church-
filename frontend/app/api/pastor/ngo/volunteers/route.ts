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

const createVolunteerReqSchema = z.object({
  fullName: z.string().min(2, 'Volunteer name is required').max(120),
  phone: z.string().min(7, 'Valid phone number is required').max(25),
  email: z.string().email('Valid email is required').max(160),
  projectId: z.string().optional().nullable(),
  skills: z.string().max(500).optional().default(''),
  availability: z.string().max(120).optional().default('Weekends'),
  status: z.enum(['PENDING', 'APPROVED', 'DEPLOYED', 'REJECTED']).optional().default('PENDING'),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const [volunteerRequests, projects, totalCampaigns, activeCampaigns, totalMedia, totalVolunteers, pendingVolunteers] =
      await Promise.all([
        prisma.ngoVolunteerRequest.findMany({
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.ngoProject.findMany({
          select: { id: true, title: true },
          orderBy: { title: 'asc' },
        }),
        prisma.ngoProject.count(),
        prisma.ngoProject.count({ where: { status: 'ACTIVE' } }),
        prisma.ngoFieldMedia.count(),
        prisma.ngoVolunteerRequest.count(),
        prisma.ngoVolunteerRequest.count({ where: { status: 'PENDING' } }),
      ]);

    return NextResponse.json(
      {
        success: true,
        volunteerRequests,
        projects,
        kpis: {
          totalCampaigns,
          activeCampaigns,
          totalMedia,
          totalVolunteers,
          pendingVolunteers,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[NGO_VOLUNTEERS_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load NGO volunteer requests' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createVolunteerReqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const fullName = stripHtml(parsed.data.fullName);
    const phone = stripHtml(parsed.data.phone);
    const email = stripHtml(parsed.data.email).toLowerCase();
    const skills = stripHtml(parsed.data.skills || '');
    const availability = stripHtml(parsed.data.availability || 'Weekends') || 'Weekends';
    const projectId = parsed.data.projectId || null;

    const result = await prisma.$transaction(async (tx) => {
      const duplicate = await tx.ngoVolunteerRequest.findFirst({
        where: {
          projectId,
          OR: [{ phone }, { email }],
        },
        select: { id: true },
      });

      if (duplicate) {
        return {
          duplicateError: 'This volunteer is already registered for the selected initiative.',
        };
      }

      const created = await tx.ngoVolunteerRequest.create({
        data: {
          fullName,
          phone,
          email,
          projectId,
          skills: skills || null,
          availability,
          status: parsed.data.status,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-vol-create-${created.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_VOLUNTEER_REGISTERED',
            requestId: created.id,
            fullName: created.fullName,
            status: created.status,
          }),
        },
      });

      return { request: created };
    });

    if ('duplicateError' in result) {
      return NextResponse.json({ success: false, error: result.duplicateError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_VOLUNTEER_REGISTERED',
      resource: 'ngo_volunteer_request',
      resourceId: result.request.id,
      metadata: { fullName: result.request.fullName, status: result.request.status },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, request: result.request }, { status: 201 });
  } catch (err: any) {
    console.error('[NGO_VOLUNTEERS_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to register NGO volunteer' },
      { status: 500 }
    );
  }
}
