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

const updateSettingsSchema = z.object({
  twoFactorEnabled: z.boolean(),
  emailDigestEnabled: z.boolean(),
  defaultLanguage: z.enum(['EN', 'TE', 'HI']),
  churchName: z.string().min(2).max(140),
  mainSanctuaryAddress: z.string().min(2).max(200),
  branchCampusesJson: z.string().max(1000),
  whatsappHelpline: z.string().min(7).max(30),
  upiMerchantId: z.string().max(100).optional().default(''),
  razorpayEnabled: z.boolean(),
  section80GRegNumber: z.string().max(80).optional().default(''),
  receiptPrefix: z.string().min(2).max(30),
  autoApprovePrayers: z.boolean(),
  maintenanceMode: z.boolean(),
  updatedAt: z.string().datetime({ message: 'Valid updatedAt ISO timestamp is required' }),
});

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const data = await prisma.$transaction(async (tx) => {
      let preference = await tx.pastorPreference.findUnique({
        where: { userId: auth.uid },
      });
      if (!preference) {
        preference = await tx.pastorPreference.create({
          data: { userId: auth.uid },
        });
      }

      let churchSettings = await tx.portalChurchSettings.findUnique({
        where: { id: 'kcm-primary' },
      });
      if (!churchSettings) {
        churchSettings = await tx.portalChurchSettings.create({
          data: { id: 'kcm-primary' },
        });
      }

      return { preference, churchSettings };
    });

    return NextResponse.json(
      { success: true, ...data },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    console.error('[PASTOR_SETTINGS_GET_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to load settings' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      );
    }

    const clientUpdatedAt = new Date(parsed.data.updatedAt).getTime();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.portalChurchSettings.findUnique({
        where: { id: 'kcm-primary' },
      });
      if (!existing) return { notFound: true };

      if (existing.updatedAt.getTime() !== clientUpdatedAt) {
        return {
          concurrencyError: 'Settings were updated by another admin. Please refresh.',
        };
      }

      const preference = await tx.pastorPreference.upsert({
        where: { userId: auth.uid },
        create: {
          userId: auth.uid,
          twoFactorEnabled: parsed.data.twoFactorEnabled,
          emailDigestEnabled: parsed.data.emailDigestEnabled,
          defaultLanguage: parsed.data.defaultLanguage,
        },
        update: {
          twoFactorEnabled: parsed.data.twoFactorEnabled,
          emailDigestEnabled: parsed.data.emailDigestEnabled,
          defaultLanguage: parsed.data.defaultLanguage,
        },
      });

      const churchSettings = await tx.portalChurchSettings.update({
        where: { id: 'kcm-primary' },
        data: {
          churchName: stripHtml(parsed.data.churchName),
          mainSanctuaryAddress: stripHtml(parsed.data.mainSanctuaryAddress),
          branchCampusesJson: stripHtml(parsed.data.branchCampusesJson),
          whatsappHelpline: stripHtml(parsed.data.whatsappHelpline),
          upiMerchantId: stripHtml(parsed.data.upiMerchantId || '') || null,
          razorpayEnabled: parsed.data.razorpayEnabled,
          section80GRegNumber: stripHtml(parsed.data.section80GRegNumber || '') || null,
          receiptPrefix: stripHtml(parsed.data.receiptPrefix),
          autoApprovePrayers: parsed.data.autoApprovePrayers,
          maintenanceMode: parsed.data.maintenanceMode,
        },
      });

      await tx.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          idempotencyKey: `settings-upd-${auth.uid}-${crypto.randomUUID()}`,
          ipAddress: auth.ip,
          userAgent: req.headers.get('user-agent') || undefined,
          metadata: JSON.stringify({
            action: 'CHURCH_SETTINGS_UPDATED',
            twoFactorEnabled: preference.twoFactorEnabled,
            maintenanceMode: churchSettings.maintenanceMode,
          }),
        },
      });

      return { preference, churchSettings };
    });

    if ('notFound' in result) {
      return NextResponse.json({ success: false, error: 'Settings not found' }, { status: 404 });
    }
    if ('concurrencyError' in result) {
      return NextResponse.json({ success: false, error: result.concurrencyError }, { status: 409 });
    }

    recordAuditEvent({
      actorId: auth.uid,
      actorRole: auth.role,
      action: 'CHURCH_SETTINGS_UPDATED',
      resource: 'church_settings',
      resourceId: 'kcm-primary',
      metadata: {
        twoFactorEnabled: result.preference.twoFactorEnabled,
        maintenanceMode: result.churchSettings.maintenanceMode,
      },
      ipAddress: auth.ip,
    }).catch((e) => console.warn('[AUDIT_MONGO_WARN]', e?.message));

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[PASTOR_SETTINGS_PATCH_ERROR]', err);
    return NextResponse.json({ success: false, error: 'Failed to save settings' }, { status: 500 });
  }
}
