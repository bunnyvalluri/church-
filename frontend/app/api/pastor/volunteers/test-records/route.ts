import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';
import { recordAuditEvent } from '@/lib/mongodb/services/auditService';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

export async function DELETE(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const deletedCount = await prisma.$transaction(async (tx) => {
      const res = await tx.volunteerApplication.deleteMany({
        where: { isTestRecord: true },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `vol-purge-test-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'VOLUNTEER_TEST_RECORDS_PURGED',
            deletedCount: res.count,
          }),
        },
      });

      return res.count;
    });

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'VOLUNTEER_TEST_RECORDS_PURGED',
      resource: 'volunteer_application',
      resourceId: 'BULK_TEST_RECORDS',
      metadata: { deletedCount },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, deletedCount });
  } catch (err: any) {
    console.error('[VOLUNTEERS_PURGE_TEST_ERROR]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to clear test records' },
      { status: 500 }
    );
  }
}
