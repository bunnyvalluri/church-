import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { safeTriggerCompanionEvent } from '@/lib/socketTrigger';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const STATUS_RANK: Record<string, number> = {
  QUEUED: 1,
  PROCESSING: 2,
  RETRYING: 2,
  SENT: 3,
  DELIVERED: 4,
  FAILED: 4,
  EXPIRED: 4,
  CANCELLED: 4,
};

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// POST /api/webhooks/httpsms — Receive delivery updates from httpSMS
export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    let body: any = {};
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
    }

    // 1. Strict signature / secret verification
    const webhookSecret = process.env.HTTPSMS_WEBHOOK_SECRET;
    const apiKey = process.env.HTTPSMS_API_KEY;
    const signature = req.headers.get('x-webhook-signature') || req.headers.get('x-signature-sha256');
    const authHeader = req.headers.get('authorization');
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    const headerApiKey = req.headers.get('x-api-key');

    if (webhookSecret) {
      if (signature) {
        const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
        if (!safeCompare(signature, expected)) {
          return NextResponse.json({ success: false, error: 'Invalid webhook signature' }, { status: 401 });
        }
      } else if (bearerToken) {
        if (!safeCompare(bearerToken, webhookSecret)) {
          return NextResponse.json({ success: false, error: 'Invalid webhook token' }, { status: 401 });
        }
      } else {
        return NextResponse.json({ success: false, error: 'Missing webhook signature' }, { status: 401 });
      }
    } else if (apiKey) {
      if (!headerApiKey || !safeCompare(headerApiKey, apiKey)) {
        return NextResponse.json({ success: false, error: 'Invalid API key' }, { status: 401 });
      }
    }

    // 2. Extract provider message ID and status
    const data = body.data || body;
    const providerMessageId = data.id || data.messageId;
    const rawStatus = (data.status || body.type || '').toLowerCase();

    if (!providerMessageId) {
      return NextResponse.json({ success: true, message: 'Ignored payload without providerMessageId' });
    }

    let status = 'PROCESSING';
    if (rawStatus.includes('delivered')) status = 'DELIVERED';
    else if (rawStatus.includes('sent')) status = 'SENT';
    else if (rawStatus.includes('failed')) status = 'FAILED';
    else if (rawStatus.includes('expired')) status = 'EXPIRED';

    // 3. Monotonic, idempotent PostgreSQL update via Prisma
    const smsModel = (prisma as any).smsMessage;
    if (smsModel) {
      const existing = await smsModel.findUnique({ where: { providerMessageId } });
      if (existing) {
        const currentRank = STATUS_RANK[existing.status] ?? 0;
        const nextRank = STATUS_RANK[status] ?? 0;

        // Prevent out-of-order webhooks from regressing terminal/later states
        if (nextRank < currentRank || (existing.status === 'DELIVERED' && status !== 'DELIVERED')) {
          return NextResponse.json({
            success: true,
            ignored: true,
            reason: `Monotonic guard: cannot transition ${existing.status} -> ${status}`,
          });
        }

        const now = new Date();
        const existingMeta = (existing.metadata && typeof existing.metadata === 'object') ? existing.metadata : {};
        const auditLog = Array.isArray(existingMeta.auditLog) ? existingMeta.auditLog : [];
        auditLog.push({
          status,
          timestamp: now.toISOString(),
          errorCode: data.errorCode || data.code || null,
          reason: data.failureReason || data.error || null,
        });

        const updateData: any = {
          status,
          updatedAt: now,
          metadata: { ...existingMeta, auditLog },
        };
        if (status === 'SENT' && !existing.sentAt) updateData.sentAt = now;
        if (status === 'DELIVERED') updateData.deliveredAt = now;
        if (status === 'FAILED') {
          updateData.failedAt = now;
          if (data.failureReason || data.error) updateData.failureReason = data.failureReason || data.error;
          if (data.errorCode || data.code) updateData.errorCode = String(data.errorCode || data.code);
        }

        await smsModel.update({
          where: { id: existing.id },
          data: updateData,
        });

        // 4. Notify companion socket server
        safeTriggerCompanionEvent('sms.updated', { id: existing.id, status, providerMessageId }).catch(() => {});
      }
    }

    return NextResponse.json({ success: true, received: true, status });
  } catch (err: any) {
    console.error('[WEBHOOK/HTTPSMS] Error:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
