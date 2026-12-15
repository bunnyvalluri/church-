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

const createProjectSchema = z.object({
  title: z.string().min(2, 'Project title is required').max(140),
  category: z.string().min(2).max(80),
  location: z.string().min(2).max(160),
  description: z.string().min(5, 'Description is required').max(4000),
  status: z.enum(['ACTIVE', 'PLANNED', 'COMPLETED', 'PAUSED']).optional().default('ACTIVE'),
  goalAmount: z.number().int().min(0).default(0),
  raisedAmount: z.number().int().min(0).default(0),
  beneficiariesCount: z.number().int().min(0).default(0),
  coverImageUrl: z.string().url().optional().nullable(),
  branchId: z.string().max(60).optional().default('MAIN'),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const branchId = stripHtml(searchParams.get('branchId') || 'MAIN') || 'MAIN';

    const [projects, mediaLogs, volunteerRequests, totalCampaigns, activeCampaigns, totalMedia, totalVolunteers] =
      await Promise.all([
        prisma.ngoProject.findMany({
          orderBy: { createdAt: 'desc' },
        }),
        prisma.ngoFieldMedia.findMany({
          orderBy: { capturedAt: 'desc' },
          take: 50,
        }),
        prisma.ngoVolunteerRequest.findMany({
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.ngoProject.count(),
        prisma.ngoProject.count({ where: { status: 'ACTIVE' } }),
        prisma.ngoFieldMedia.count(),
        prisma.ngoVolunteerRequest.count(),
      ]);

    return NextResponse.json(
      {
        success: true,
        projects,
        mediaLogs,
        volunteerRequests,
        kpis: {
          totalCampaigns,
          activeCampaigns,
          totalMedia,
          totalVolunteers,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[NGO_PROJECTS_GET_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to load NGO projects' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const title = stripHtml(parsed.data.title);
    const category = stripHtml(parsed.data.category);
    const location = stripHtml(parsed.data.location);
    const description = stripHtml(parsed.data.description);
    const branchId = stripHtml(parsed.data.branchId || 'MAIN') || 'MAIN';
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${crypto
      .randomBytes(3)
      .toString('hex')}`;

    const created = await prisma.$transaction(async (tx) => {
      const project = await tx.ngoProject.create({
        data: {
          title,
          description,
          details: `${category} • ${location} • Beneficiaries: ${parsed.data.beneficiariesCount}`,
          status: parsed.data.status,
          targetAmount: parsed.data.goalAmount,
          raisedAmount: parsed.data.raisedAmount,
          imageUrl: parsed.data.coverImageUrl || null,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `ngo-proj-create-${project.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NGO_PROJECT_CREATED',
            projectId: project.id,
            title: project.title,
            targetAmount: project.targetAmount,
          }),
        },
      });

      return project;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NGO_PROJECT_CREATED',
      resource: 'ngo_project',
      resourceId: created.id,
      metadata: { title: created.title, targetAmount: created.targetAmount },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, project: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'An NGO project with this title already exists in this branch.' },
        { status: 409 }
      );
    }
    console.error('[NGO_PROJECTS_POST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to create NGO project' }, { status: 500 });
  }
}
