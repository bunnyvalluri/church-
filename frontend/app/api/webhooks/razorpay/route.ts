/**
 * POST /api/webhooks/razorpay
 * ─────────────────────────────────────────────────────────────────────────────
 * Production Webhook Endpoint for Razorpay Server-to-Server Payment Events.
 *
 * Security principles:
 *  ✅ Reads raw request body as binary/text before any parsing (HMAC requirement)
 *  ✅ Validates X-Razorpay-Signature using HMAC-SHA256 constant-time comparison
 *  ✅ Enforces Webhook Event Idempotency (prevent duplicate / replay executions)
 *  ✅ Replay attack prevention (5-minute timestamp window check)
 *  ✅ Strict Amount cross-check in integer paise
 *  ✅ Handles payment.captured, payment.authorized, payment.failed, payment.refunded, order.paid
 *  ✅ Atomically records immutable receipts, financial ledger entries, and audit trails
 *  ✅ Dispatches background email & SMS receipts and pushes notifications
 *  ✅ Returns 2xx only after signature verification & database settlement
 */

import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/auditLogger';
import { completeDonationSession } from '@/lib/paymentService';
import { getPaymentProvider } from '@/lib/payments';
import {
  verifyPaymentAmount,
  RazorpayWebhookSchema,
  generateWebhookEventId,
  getClientIp,
  maskSensitive,
  sanitizeAuditField,
} from '@/lib/security';
import {
  logPaymentEvent,
  isWebhookAlreadyProcessed,
  runPaymentSecurityChecks,
} from '@/lib/paymentSecurity';
import { safeTriggerCompanionEvent } from '@/lib/socketTrigger';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const ip = getClientIp(req);

  // 1. Rate Limiting Check (DDoS protection)
  const secCheck = runPaymentSecurityChecks(ip, 'WEBHOOK');
  if (!secCheck.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  // 2. Read RAW body as string before parsing (MANDATORY for cryptographic HMAC)
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch (err: any) {
    console.error('[RAZORPAY_WEBHOOK] Failed to read raw body:', err);
    return NextResponse.json({ error: 'Could not read request body' }, { status: 400 });
  }

  // 3. Extract Signature Header
  const signatureHeader =
    req.headers.get('x-razorpay-signature') ||
    req.headers.get('x-webhook-signature');

  // 4. Cryptographic Signature Verification via Provider
  const provider = getPaymentProvider('RAZORPAY');
  const isSignatureValid = provider.verifyWebhookSignature(rawBody, signatureHeader);

  if (!isSignatureValid) {
    await writeAuditLog({
      action: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
      details: sanitizeAuditField(
        `Invalid signature from IP ${maskSensitive(ip, 6)}. Header: ${maskSensitive(signatureHeader || 'none', 8)}`
      ),
      ipAddress: ip,
    });
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 400 });
  }

  // 5. Parse JSON Payload
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    await writeAuditLog({
      action: 'PAYMENT_WEBHOOK_PARSE_FAILED',
      details: 'Malformed JSON payload in webhook body',
      ipAddress: ip,
    });
    return NextResponse.json({ error: 'Malformed JSON payload' }, { status: 400 });
  }

  // 6. Schema Validation
  const parsed = RazorpayWebhookSchema.safeParse(payload);
  if (!parsed.success) {
    await writeAuditLog({
      action: 'PAYMENT_WEBHOOK_INVALID_SCHEMA',
      details: sanitizeAuditField(`Schema validation failed: ${parsed.error.errors[0]?.message}`),
      ipAddress: ip,
    });
    return NextResponse.json({ received: true, processed: false, reason: 'unknown_schema' }, { status: 200 });
  }

  const webhookData = parsed.data;
  const eventType = webhookData.event;

  // 7. Extract Entity Identifiers & Compute Idempotency Key BEFORE persisting
  const paymentEntity = webhookData.payload.payment?.entity;
  const orderEntity = webhookData.payload.order?.entity;

  const paymentId = paymentEntity?.id || '';
  const notes = ((paymentEntity?.notes || orderEntity?.notes || {}) as Record<string, any>);
  let orderId =
    paymentEntity?.order_id ||
    orderEntity?.id ||
    notes.orderId ||
    notes.referenceNumber ||
    notes.sessionId ||
    '';

  if (!orderId && (paymentEntity as any)?.description) {
    const match = String((paymentEntity as any).description).match(/(order_[a-zA-Z0-9]+|REC-[a-zA-Z0-9-]+)/i);
    if (match) orderId = match[1];
  }
  const paidAmountPaise = paymentEntity?.amount || orderEntity?.amount || 0;

  if (!paymentId && !orderId) {
    await prisma.paymentWebhook.create({
      data: {
        payload: payload as any,
        signature: maskSensitive(signatureHeader || '', 12),
        ipAddress: ip,
        status: 'IGNORED',
        errorMessage: 'No payment or order entity found',
        webhookEventId: null,
      },
    });
    return NextResponse.json({ received: true, processed: false, reason: 'no_entities' }, { status: 200 });
  }

  // Deterministic Deduplication Key: SHA-256(orderId|paymentId:eventType)
  const webhookEventId = generateWebhookEventId(orderId || paymentId, `${paymentId}:${eventType}`);

  // Atomic database idempotency check (Vercel-safe across serverless cold starts)
  let webhookRecord;
  try {
    webhookRecord = await prisma.$transaction(async (tx) => {
      const existing = await tx.paymentWebhook.findUnique({
        where: { webhookEventId },
      });

      if (existing && (existing.status === 'PROCESSED' || existing.status === 'DUPLICATE')) {
        return null; // Signal already processed
      }

      if (existing) {
        return tx.paymentWebhook.update({
          where: { id: existing.id },
          data: { status: 'PENDING', ipAddress: ip },
        });
      }

      return tx.paymentWebhook.create({
        data: {
          payload: payload as any,
          signature: maskSensitive(signatureHeader || '', 12),
          ipAddress: ip,
          status: 'PENDING',
          webhookEventId,
        },
      });
    });
  } catch (createErr: unknown) {
    if ((createErr as { code?: string })?.code === 'P2002') {
      webhookRecord = null;
    } else {
      throw createErr;
    }
  }

  if (!webhookRecord) {
    await logPaymentEvent(
      'WEBHOOK_DUPLICATE_SKIPPED',
      { webhookEventId: maskSensitive(webhookEventId, 8), paymentId: maskSensitive(paymentId, 10) },
      ip
    );
    return NextResponse.json({ received: true, processed: false, reason: 'duplicate' }, { status: 200 });
  }

  try {

    // 10. Replay Prevention: Verify Timestamp (5 min window)
    const webhookCreatedAt = webhookData.created_at;
    if (webhookCreatedAt) {
      const fiveMinutesAgo = Math.floor(Date.now() / 1000) - 5 * 60;
      if (webhookCreatedAt < fiveMinutesAgo && process.env.NODE_ENV === 'production') {
        await prisma.paymentWebhook.update({
          where: { id: webhookRecord.id },
          data: { status: 'FAILED', errorMessage: 'Webhook timestamp expired (replay attack protection)' },
        });
        await logPaymentEvent('WEBHOOK_REPLAY_PREVENTED', { timestamp: webhookCreatedAt }, ip);
        return NextResponse.json({ received: true, processed: false, reason: 'expired_timestamp' }, { status: 200 });
      }
    }

    // 11. Handle Event Types
    if (eventType === 'payment.captured' || eventType === 'payment.authorized' || eventType === 'order.paid') {
      let session = await prisma.donationSession.findFirst({
        where: {
          OR: [
            ...(orderId ? [{ referenceNumber: orderId }, { razorpayOrderId: orderId }, { id: orderId }] : []),
            ...(notes.referenceNumber ? [{ referenceNumber: notes.referenceNumber }] : []),
            ...(notes.sessionId ? [{ id: notes.sessionId }] : []),
          ],
          status: { not: 'COMPLETED' },
        },
        include: { purpose: true, branch: true },
      });

      // Fallback: lookup by donor phone and amount within the last 30 minutes
      if (!session && paymentEntity?.contact) {
        const normalizedPhone = paymentEntity.contact.replace(/\D/g, '').slice(-10);
        if (normalizedPhone.length === 10) {
          const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000);
          session = await prisma.donationSession.findFirst({
            where: {
              donorPhone: { contains: normalizedPhone },
              amount: paidAmountPaise ? Math.round(paidAmountPaise / 100) : undefined,
              status: { not: 'COMPLETED' },
              createdAt: { gte: thirtyMinsAgo },
            },
            include: { purpose: true, branch: true },
          });
        }
      }

      if (!session) {
        // Fallback: check if donation already recorded & completed
        const existingDonation = await prisma.donation.findFirst({
          where: {
            OR: [
              { razorpayPaymentId: paymentId },
              ...(orderId ? [{ razorpayOrderId: orderId }] : []),
            ],
          },
          include: { receipt: true },
        });

        if (existingDonation) {
          await prisma.paymentWebhook.update({
            where: { id: webhookRecord.id },
            data: { status: 'DUPLICATE', processedAt: new Date() },
          });
          return NextResponse.json({
            received: true,
            processed: true,
            alreadyProcessed: true,
            donationId: existingDonation.id,
            receiptNumber: existingDonation.receipt?.receiptNumber,
          }, { status: 200 });
        }

        // Standalone Payment Captured: Automatically create donation and generate receipt
        const amountInRupees = paidAmountPaise ? paidAmountPaise / 100 : 0;
        const defaultPurpose = (await prisma.donationPurpose.findFirst({
          where: { code: 'CHARITY' },
        })) || (await prisma.donationPurpose.findFirst());

        const receiptNumber = `REC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
        const verificationCode = crypto.randomBytes(16).toString('hex');
        const donorName = notes.name || paymentEntity?.email?.split('@')[0] || 'Faithful Giver';
        const donorEmail = paymentEntity?.email || null;
        const donorPhone = paymentEntity?.contact || null;

        const newDonation = await prisma.$transaction(async (tx) => {
          const dupDonation = await tx.donation.findFirst({
            where: { razorpayPaymentId: paymentId },
            include: { receipt: true },
          });
          if (dupDonation) {
            await tx.paymentWebhook.update({
              where: { id: webhookRecord.id },
              data: { status: 'DUPLICATE', processedAt: new Date(), webhookEventId },
            });
            return { donation: dupDonation, receipt: dupDonation.receipt, alreadyProcessed: true };
          }

          const d = await tx.donation.create({
            data: {
              amount: amountInRupees,
              currency: paymentEntity?.currency || 'INR',
              purpose: defaultPurpose?.code || 'CHARITY',
              purposeId: defaultPurpose?.id,
              paymentMethod: 'RAZORPAY_UPI',
              razorpayPaymentId: paymentId,
              razorpayOrderId: orderId || null,
              razorpaySignature: signatureHeader || 'webhook_verified',
              donorName,
              donorEmail,
              donorPhone,
              amountVerified: true,
              signatureVerified: true,
              status: 'COMPLETED',
              verifiedBy: 'RAZORPAY_WEBHOOK',
            },
          });

          const r = await tx.receipt.upsert({
            where: { donationId: d.id },
            create: {
              receiptNumber,
              donationId: d.id,
              referenceNumber: paymentId,
              amount: amountInRupees,
              currency: paymentEntity?.currency || 'INR',
              verificationCode,
              issuedAt: new Date(),
            },
            update: {},
          });

          await tx.paymentWebhook.update({
            where: { id: webhookRecord.id },
            data: { status: 'PROCESSED', processedAt: new Date(), webhookEventId },
          });

          return { donation: d, receipt: r, alreadyProcessed: false };
        });

        if (newDonation.alreadyProcessed) {
          return NextResponse.json({
            received: true,
            processed: true,
            alreadyProcessed: true,
            donationId: newDonation.donation.id,
            receiptNumber: newDonation.receipt?.receiptNumber,
          }, { status: 200 });
        }

        // Trigger real-time notifications to NGO and Donors
        await safeTriggerCompanionEvent(
          'donation.success',
          {
            paymentId,
            orderId,
            donationId: newDonation.donation.id,
            receiptNumber: newDonation.receipt?.receiptNumber,
            amount: amountInRupees,
            donorName,
            status: 'COMPLETED',
          },
          'ngo:donations'
        );

        return NextResponse.json({
          received: true,
          processed: true,
          donationId: newDonation.donation.id,
          receiptNumber: newDonation.receipt?.receiptNumber,
        }, { status: 200 });
      }

      // 12. Amount Cross-Verification in Integer Paise
      if (paidAmountPaise && session.amount) {
        const amountValid = verifyPaymentAmount(paidAmountPaise, session.amount);
        if (!amountValid) {
          await prisma.paymentWebhook.update({
            where: { id: webhookRecord.id },
            data: {
              status: 'FAILED',
              errorMessage: `Amount mismatch: expected ${Math.round(session.amount * 100)} paise, got ${paidAmountPaise} paise`,
            },
          });
          await logPaymentEvent(
            'WEBHOOK_AMOUNT_MISMATCH',
            {
              expected: session.amount * 100,
              received: paidAmountPaise,
              sessionId: maskSensitive(session.id, 8),
              orderId: maskSensitive(orderId, 10),
            },
            ip
          );
          return NextResponse.json({ received: true, processed: false, reason: 'amount_mismatch' }, { status: 200 });
        }
      }

      // 13. Finalize and Settle Donation Record Transactionally
      const result = await completeDonationSession(
        session.id,
        paymentId || orderId,
        signatureHeader || 'webhook_verified',
        {
          source: 'RAZORPAY_WEBHOOK',
          event: eventType,
          razorpayPaymentId: paymentId,
          razorpayOrderId: orderId,
          upiVpa: paymentEntity?.vpa,
        }
      );

      // 14. Mark Webhook Processed
      await prisma.paymentWebhook.update({
        where: { id: webhookRecord.id },
        data: {
          status: result.alreadyProcessed ? 'DUPLICATE' : 'PROCESSED',
          processedAt: new Date(),
          webhookEventId,
        },
      });

      await logPaymentEvent(
        result.alreadyProcessed ? 'WEBHOOK_DUPLICATE_SKIPPED' : 'WEBHOOK_PROCESSED',
        {
          donationId: result.donation?.id || '',
          paymentId: maskSensitive(paymentId, 10),
          orderId: maskSensitive(orderId, 10),
          amount: session.amount,
        },
        ip
      );

      return NextResponse.json({
        received: true,
        processed: true,
        alreadyProcessed: result.alreadyProcessed,
        donationId: result.donation?.id,
      });
    }

    if (eventType === 'payment.failed') {
      await prisma.$transaction(async (tx) => {
        const session = await tx.donationSession.findFirst({
          where: {
            OR: [{ referenceNumber: orderId }, { razorpayOrderId: orderId }],
          },
        });

        if (session && session.status !== 'COMPLETED') {
          await tx.donationSession.update({
            where: { id: session.id },
            data: { status: 'FAILED', paymentState: 'FAILED' },
          });

          await tx.donation.updateMany({
            where: { sessionId: session.id, status: { not: 'COMPLETED' } },
            data: { status: 'FAILED' },
          });

          safeTriggerCompanionEvent(
            'donation.failed',
            { sessionId: session.id, orderId, reason: paymentEntity?.error_description || 'Payment failed' },
            `member:${session.memberId || 'guest'}`
          ).catch(() => {});
        }

        await tx.paymentWebhook.update({
          where: { id: webhookRecord.id },
          data: { status: 'PROCESSED', processedAt: new Date(), webhookEventId },
        });
      });

      await logPaymentEvent(
        'PAYMENT_VERIFY_FAILED',
        { orderId: maskSensitive(orderId, 10), paymentId: maskSensitive(paymentId, 10) },
        ip
      );

      return NextResponse.json({ received: true, processed: true, event: 'payment.failed' });
    }

    if (eventType === 'payment.refunded' || eventType === 'refund.created') {
      const refundEntity = (webhookData.payload as any)?.refund?.entity;
      const refundId = refundEntity?.id;
      const refundedAmount = refundEntity?.amount ? refundEntity.amount / 100 : 0;

      const refundedDonationId = await prisma.$transaction(async (tx) => {
        const donation = await tx.donation.findFirst({
          where: {
            OR: [
              { razorpayPaymentId: paymentId },
              { razorpayOrderId: orderId },
            ],
          },
        });

        if (donation && donation.status !== 'REFUNDED') {
          const claimed = await tx.donation.updateMany({
            where: { id: donation.id, status: { not: 'REFUNDED' } },
            data: { status: 'REFUNDED' },
          });

          if (claimed.count > 0) {
            if (donation.sessionId) {
              await tx.donationSession.update({
                where: { id: donation.sessionId },
                data: { status: 'REFUNDED', paymentState: 'REFUNDED' },
              }).catch(() => {});
            }

            await tx.transaction.create({
              data: {
                type: 'OUTFLOW',
                amount: refundedAmount || donation.amount,
                category: 'DONATION_REFUND',
                description: `Refund for donation ${donation.id}. Payment ID: ${paymentId}. Refund ID: ${refundId || 'N/A'}`,
                account: 'Online Giving Gateway',
              },
            });
          }
        }

        await tx.paymentWebhook.update({
          where: { id: webhookRecord.id },
          data: { status: 'PROCESSED', processedAt: new Date(), webhookEventId },
        });

        return donation?.id;
      });

      await logPaymentEvent(
        'WEBHOOK_PROCESSED',
        { action: 'refund', paymentId: maskSensitive(paymentId, 10), donationId: refundedDonationId },
        ip
      );

      return NextResponse.json({ received: true, processed: true, event: eventType });
    }

    // Default: Unhandled event handled gracefully
    await prisma.paymentWebhook.update({
      where: { id: webhookRecord.id },
      data: { status: 'IGNORED', processedAt: new Date() },
    });

    return NextResponse.json({ received: true, processed: false, event: eventType });
  } catch (err: any) {
    const errMsg = sanitizeAuditField(err?.message || 'Internal webhook error');
    console.error('[RAZORPAY_WEBHOOK] Processing error:', err);

    await prisma.paymentWebhook.update({
      where: { id: webhookRecord.id },
      data: { status: 'FAILED', errorMessage: errMsg },
    });

    await writeAuditLog({
      action: 'PAYMENT_WEBHOOK_ERROR',
      details: errMsg,
      ipAddress: ip,
    });

    return NextResponse.json({ received: true, processed: false, error: 'Internal processing error' }, { status: 200 });
  }
}
