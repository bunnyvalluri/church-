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

const updateNotificationsSchema = z.object({
  markAllRead: z.boolean().optional(),
  urgentPrayerAlertsEnabled: z.boolean().optional(),
  donationTitheAlertsEnabled: z.boolean().optional(),
  eventServiceRemindersEnabled: z.boolean().optional(),
  highValueDonationThresholdInr: z.number().int().min(100).max(1000000).optional(),
  reminderLeadHours: z.number().int().min(1).max(168).optional(),
  whatsappEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  inAppBellEnabled: z.boolean().optional(),
  targetPhone: z.string().min(7).max(30).optional(),
  targetEmail: z.string().email().max(160).optional(),
  quietHoursStart: z.string().max(10).optional().nullable(),
  quietHoursEnd: z.string().max(10).optional().nullable(),
  urgentBypassQuietHours: z.boolean().optional(),
  updatedAt: z.string().datetime().optional(),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const [preference, logs] = await Promise.all([
      prisma.$transaction(async (tx) => {
        let pref = await tx.pastorNotificationPreference.findUnique({
          where: { userId: auth.uid },
        });
        if (!pref) {
          pref = await tx.pastorNotificationPreference.create({
            data: { userId: auth.uid },
          });
        }
        return pref;
      }),
      prisma.pastoralAlertLog.findMany({
        where: { userId: auth.uid },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    return NextResponse.json(
      { success: true, preference, logs },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[NOTIFICATIONS_GET_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to load alert preferences' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = updateNotificationsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    if (parsed.data.markAllRead) {
      await prisma.pastoralAlertLog.updateMany({
        where: { userId: auth.uid, isRead: false },
        data: { isRead: true },
      });
      return NextResponse.json({ success: true });
    }

    if (!parsed.data.updatedAt) {
      return NextResponse.json(
        { success: false, error: 'Valid updatedAt ISO timestamp is required' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.pastorNotificationPreference.findUnique({
        where: { userId: auth.uid },
      });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'Preferences were modified in another session. Please refresh.',
        };
      }

      const preference = await tx.pastorNotificationPreference.update({
        where: { userId: auth.uid },
        data: {
          urgentPrayerAlertsEnabled:
            parsed.data.urgentPrayerAlertsEnabled ?? existing.urgentPrayerAlertsEnabled,
          donationTitheAlertsEnabled:
            parsed.data.donationTitheAlertsEnabled ?? existing.donationTitheAlertsEnabled,
          eventServiceRemindersEnabled:
            parsed.data.eventServiceRemindersEnabled ?? existing.eventServiceRemindersEnabled,
          highValueDonationThresholdInr:
            parsed.data.highValueDonationThresholdInr ?? existing.highValueDonationThresholdInr,
          reminderLeadHours: parsed.data.reminderLeadHours ?? existing.reminderLeadHours,
          whatsappEnabled: parsed.data.whatsappEnabled ?? existing.whatsappEnabled,
          smsEnabled: parsed.data.smsEnabled ?? existing.smsEnabled,
          emailEnabled: parsed.data.emailEnabled ?? existing.emailEnabled,
          inAppBellEnabled: parsed.data.inAppBellEnabled ?? existing.inAppBellEnabled,
          targetPhone: parsed.data.targetPhone
            ? stripHtml(parsed.data.targetPhone)
            : existing.targetPhone,
          targetEmail: parsed.data.targetEmail
            ? stripHtml(parsed.data.targetEmail).toLowerCase()
            : existing.targetEmail,
          quietHoursStart:
            parsed.data.quietHoursStart !== undefined
              ? parsed.data.quietHoursStart
              : existing.quietHoursStart,
          quietHoursEnd:
            parsed.data.quietHoursEnd !== undefined
              ? parsed.data.quietHoursEnd
              : existing.quietHoursEnd,
          urgentBypassQuietHours:
            parsed.data.urgentBypassQuietHours ?? existing.urgentBypassQuietHours,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `notif-upd-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'NOTIFICATION_PREFERENCES_UPDATED',
            highValueDonationThresholdInr: preference.highValueDonationThresholdInr,
          }),
        },
      });

      return { preference };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Preferences not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'NOTIFICATION_PREFERENCES_UPDATED',
      resource: 'pastor_notification_preference',
      resourceId: result.preference.id,
      metadata: { threshold: result.preference.highValueDonationThresholdInr },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, preference: result.preference });
  } catch (err: any) {
    console.error('[NOTIFICATIONS_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to save preferences' }, { status: 500 });
  }
}
