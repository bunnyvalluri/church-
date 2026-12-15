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

const createMemberSchema = z.object({
  fullName: z.string().min(2).max(120),
  gender: z.enum(['MALE', 'FEMALE']),
  ageGroup: z.enum([
    'CHILDREN_0_12',
    'YOUTH_13_24',
    'YOUNG_ADULTS_25_39',
    'MIDDLE_AGED_40_59',
    'SENIORS_60_PLUS',
  ]),
  phone: z.string().min(7).max(25),
  email: z.string().email().optional().or(z.literal('')),
  locality: z.string().min(2).max(80),
  branch: z.enum(['MAIN_BRANCH', 'SUBHASH_NAGAR', 'MEDCHAL']),
  familyCode: z.string().max(40).optional().default(''),
  baptismStatus: z.enum(['BAPTIZED', 'PREPARING', 'NOT_BAPTIZED']),
  baptismDate: z.string().optional().nullable(),
  baptizedBy: z.string().max(100).optional().default(''),
  membershipStatus: z.enum(['ACTIVE', 'NEW_CONVERT', 'VISITOR', 'INACTIVE']).default('ACTIVE'),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const [members, households] = await Promise.all([
      prisma.churchMember.findMany({
        include: {
          family: { select: { id: true, familyCode: true, headOfFamilyName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      prisma.familyHousehold.findMany({
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return NextResponse.json(
      { success: true, members, households },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[MEMBERS_REPORT_GET_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load membership reports' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const fullName = stripHtml(parsed.data.fullName);
    const phone = stripHtml(parsed.data.phone);
    const email = parsed.data.email ? stripHtml(parsed.data.email).toLowerCase() : null;
    const locality = stripHtml(parsed.data.locality);
    const familyCode = stripHtml(parsed.data.familyCode || '');
    const baptizedBy = stripHtml(parsed.data.baptizedBy || '');

    const created = await prisma.$transaction(async (tx) => {
      let familyId: string | null = null;
      if (familyCode) {
        const existingFam = await tx.familyHousehold.findUnique({
          where: { familyCode },
        });
        if (existingFam) {
          familyId = existingFam.id;
        } else {
          const newFam = await tx.familyHousehold.create({
            data: {
              familyCode,
              headOfFamilyName: fullName,
              locality,
              branch: parsed.data.branch,
              memberCount: 0,
            },
          });
          familyId = newFam.id;
        }
      }

      const member = await tx.churchMember.create({
        data: {
          fullName,
          gender: parsed.data.gender,
          ageGroup: parsed.data.ageGroup,
          phone,
          email,
          locality,
          branch: parsed.data.branch,
          familyId,
          baptismStatus: parsed.data.baptismStatus,
          baptismDate: parsed.data.baptismDate ? new Date(parsed.data.baptismDate) : null,
          baptizedBy: baptizedBy || null,
          membershipStatus: parsed.data.membershipStatus,
        },
        include: {
          family: { select: { id: true, familyCode: true, headOfFamilyName: true } },
        },
      });

      if (familyId) {
        const count = await tx.churchMember.count({ where: { familyId } });
        await tx.familyHousehold.update({
          where: { id: familyId },
          data: { memberCount: count },
        });
      }

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `mem-rep-create-${member.id}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CHURCH_MEMBER_CREATED',
            memberId: member.id,
            fullName: member.fullName,
            baptismStatus: member.baptismStatus,
          }),
        },
      });

      return member;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CHURCH_MEMBER_CREATED',
      resource: 'church_member',
      resourceId: created.id,
      metadata: { fullName: created.fullName, locality: created.locality },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, member: created }, { status: 201 });
  } catch (err: any) {
    console.error('[MEMBERS_REPORT_POST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to register member' },
      { status: 500 }
    );
  }
}
