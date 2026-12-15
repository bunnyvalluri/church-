import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const logs = await prisma.$transaction(async (tx) => {
      const pref = await tx.pastorNotificationPreference.findUnique({
        where: { userId: auth.uid },
      });

      const channels: Array<'WHATSAPP' | 'SMS' | 'EMAIL' | 'IN_APP'> = [];
      if (!pref || pref.whatsappEnabled) channels.push('WHATSAPP');
      if (!pref || pref.smsEnabled) channels.push('SMS');
      if (!pref || pref.emailEnabled) channels.push('EMAIL');
      if (!pref || pref.inAppBellEnabled) channels.push('IN_APP');

      const createdLogs = await Promise.all(
        channels.map((ch) =>
          tx.pastoralAlertLog.create({
            data: {
              userId: auth.uid,
              alertType: 'TEST_ALERT',
              channel: ch,
              title: 'Test Pastoral Alert',
              message: `Sample alert dispatched via ${ch} to verify delivery.`,
              deliveryStatus: 'DELIVERED',
              isRead: false,
            },
          })
        )
      );

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `notif-test-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'TEST_ALERT_DISPATCHED',
            channels,
          }),
        },
      });

      return createdLogs;
    });

    return NextResponse.json({ success: true, dispatchedCount: logs.length, logs }, { status: 201 });
  } catch (err: any) {
    console.error('[NOTIFICATIONS_TEST_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to dispatch test alert' }, { status: 500 });
  }
}
