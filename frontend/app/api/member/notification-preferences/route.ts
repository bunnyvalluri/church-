export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import { MemberNotificationPreferencesSchema } from '@/lib/validators/member';

// GET /api/member/notification-preferences
export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const userId = auth.uid;
    let pref = await prisma.memberNotificationPreference.findUnique({ where: { userId } });

    if (!pref) {
      pref = await prisma.memberNotificationPreference.create({
        data: {
          userId,
          smsEnabled: true,
          emailEnabled: true,
          pushEnabled: true,
          events: true,
          sundayService: true,
          prayerMeetings: true,
          sermons: true,
          specialPrograms: true,
          donations: true,
          emergencyAlerts: true,
          youthPrograms: true,
        },
      });
    }

    return ok({ preferences: pref });
  } catch (error) {
    console.error('[MEMBER/NOTIF_PREF/GET] Error:', error);
    return handleApiError(error, 'Failed to load notification preferences');
  }
}

async function handlePreferencesUpdate(req: Request) {
  const auth = await requireAuth(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const validated = MemberNotificationPreferencesSchema.parse(rawBody);
    const pref = await prisma.memberNotificationPreference.upsert({
      where: { userId: auth.uid },
      create: { userId: auth.uid, ...validated },
      update: validated,
    });

    return ok({ preferences: pref });
  } catch (error) {
    console.error('[MEMBER/NOTIF_PREF/UPDATE] Error:', error);
    return handleApiError(error, 'Failed to save notification preferences');
  }
}

// POST /api/member/notification-preferences
export async function POST(req: Request) {
  return handlePreferencesUpdate(req);
}

// PATCH /api/member/notification-preferences
export async function PATCH(req: Request) {
  return handlePreferencesUpdate(req);
}
