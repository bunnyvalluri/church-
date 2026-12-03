/**
 * frontend/lib/oauthSync.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared Atomic OAuth / External IdP User Synchronization & Migration Helper.
 * Used by both `/api/auth/google` and `/api/auth/sync` inside `Serializable`
 * Prisma transactions to guarantee ACID consistency under concurrent logins.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import crypto from 'crypto';
import type { Prisma, UserRole } from '@/prisma/generated/client';
import { runSerializableTransaction } from '@/lib/prisma';
import { createServerSession, hashIp } from '@/lib/session';

export interface OAuthSyncParams {
  targetId: string;
  email: string;
  name: string | null;
  image: string | null;
  phone?: string | null;
  providerLabel: 'Google Sign-In' | 'Firebase Auth';
  placeholderPassword: 'google-authenticated' | 'firebase-authenticated';
  ip: string;
  userAgent: string;
  isProd: boolean;
  correlationId: string;
  createSessionNotification?: boolean;
}

export interface OAuthSyncResult {
  user: {
    id: string;
    email: string;
    name: string;
    image: string | null;
    role: UserRole;
  };
  isNewUser: boolean;
  token: string;
  secEventId?: string;
}

const DEFAULT_ROLE: UserRole = 'MEMBER';

async function relinkUserRelations(
  tx: Prisma.TransactionClient,
  oldUserId: string,
  newUserId: string
): Promise<void> {
  await tx.eventRegistration.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.prayerRequest.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.testimonial.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.donation.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.session.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.securityEvent.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.auditLog.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.emailEvent.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.deviceToken.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.issueReport.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.sermonView.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.sermonLike.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.sermonComment.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.sermonDownload.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.sermonBookmark.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.churchFeedback.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
  await tx.memberNotificationPreference.updateMany({
    where: { userId: oldUserId },
    data: { userId: newUserId },
  });
}

export async function syncOAuthUserAndCreateSession(
  params: OAuthSyncParams
): Promise<OAuthSyncResult> {
  const {
    targetId,
    email,
    name,
    image,
    phone,
    providerLabel,
    placeholderPassword,
    ip,
    userAgent,
    isProd,
    correlationId,
  } = params;

  const ipHash = hashIp(ip);

  return runSerializableTransaction(
    async (tx) => {
      const [userByUid, userByEmail] = await Promise.all([
        tx.user.findUnique({ where: { id: targetId } }),
        tx.user.findUnique({ where: { email } }),
      ]);

      let user;
      let isNewUser = false;

      if (userByUid) {
        const needsUpdate =
          userByUid.email !== email ||
          (name && userByUid.name !== name) ||
          (image && userByUid.image !== image) ||
          (phone && userByUid.phone !== phone);

        user = needsUpdate
          ? await tx.user.update({
              where: { id: targetId },
              data: {
                email,
                name: name || userByUid.name,
                image: image || userByUid.image,
                ...(phone ? { phone } : {}),
              },
            })
          : userByUid;
      } else if (userByEmail) {
        const oldUser = userByEmail;
        const tempEmail = `${oldUser.email}_migrated_${Date.now()}`;
        await tx.user.update({
          where: { id: oldUser.id },
          data: { email: tempEmail },
        });

        const migratedUser = await tx.user.create({
          data: {
            id: targetId,
            email,
            name: name || oldUser.name || 'Member',
            password: placeholderPassword,
            role: oldUser.role || DEFAULT_ROLE,
            phone: phone || oldUser.phone || null,
            address: oldUser.address || null,
            branch: oldUser.branch || null,
            branchId: oldUser.branchId || null,
            image: image || oldUser.image || null,
          },
        });

        await relinkUserRelations(tx, oldUser.id, targetId);

        await tx.user.delete({
          where: { id: oldUser.id },
        });

        user = migratedUser;
      } else {
        isNewUser = true;
        user = await tx.user.create({
          data: {
            id: targetId,
            email,
            name: name || email.split('@')[0] || 'Member',
            password: placeholderPassword,
            role: DEFAULT_ROLE,
            image: image || null,
            phone: phone || null,
          },
        });
      }

      const sessionResult = await createServerSession(user.id, user.role, {
        ip,
        userAgent,
        isHttps: isProd,
        tx,
      });

      const deterministicKey = crypto
        .createHash('sha256')
        .update(`${user.id}:${providerLabel}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`)
        .digest('hex');

      const secEvent = await tx.securityEvent
        .create({
          data: {
            userId: user.id,
            eventType: isNewUser ? 'USER_REGISTERED' : 'USER_LOGIN_SUCCESS',
            idempotencyKey: deterministicKey,
            ipAddress: ip,
            ipHash: ipHash || crypto.createHash('sha256').update(ip).digest('hex'),
            userAgent: userAgent.slice(0, 200),
            deviceInfo: userAgent.includes('Mobile') ? 'Mobile Device' : 'Desktop Browser',
            metadata: JSON.stringify({ method: providerLabel, isNewUser, correlationId }),
          },
          select: { id: true },
        })
        .catch(() => null);

      if (isNewUser) {
        await tx.notification
          .create({
            data: {
              type: 'NEW_MEMBER',
              title: `New Member via ${providerLabel}`,
              content: `${user.name} (${user.email}) joined via ${providerLabel}.`,
              link: '/admin/members',
            },
          })
          .catch(() => null);
      }

      return {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          role: user.role,
        },
        isNewUser,
        token: sessionResult.token,
        secEventId: secEvent?.id,
      };
    },
    { maxWait: 5000, timeout: 15000 }
  );
}
