export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { attachSessionCookie, hashIp } from '@/lib/session';
import { getClientIp } from '@/lib/apiResponse';
import {
  checkAuthRateLimit,
  buildRateLimitHeaders,
  createRateLimitExceededResponse,
} from '@/lib/rateLimit';
import { syncPayloadSchema } from '@/lib/validators/auth';
import { sanitizePlainText, sanitizeOptionalPlainText } from '@/lib/sanitize';
import {
  executeWithCircuitBreaker,
  CircuitOpenError,
  CircuitTimeoutError,
} from '@/lib/circuitBreaker';
import { reportDependencyFailure } from '@/lib/monitoring';
import { syncOAuthUserAndCreateSession } from '@/lib/oauthSync';
import { isConnectionClosedError } from '@/lib/prisma';
import { emailService } from '@/lib/email';
import { verifyFirebaseToken, isAdminReady } from '@/lib/firebaseAdmin';

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const ipHash = hashIp(ip);
  const userAgent = req.headers.get('user-agent') || 'Unknown';
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();

  // 1. Distributed Token-Bucket + Sliding-Window Rate Limiting (10 attempts/min/IP)
  const rlResult = await checkAuthRateLimit(req, 'sync');
  const rlHeaders = buildRateLimitHeaders(rlResult);

  if (!rlResult.allowed) {
    return createRateLimitExceededResponse(rlResult);
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON payload', code: 'INVALID_PAYLOAD' },
        { status: 400, headers: rlHeaders }
      );
    }

    // 2. Shared Zod Input Validation
    const parsed = syncPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid request data', code: 'INVALID_PAYLOAD' },
        { status: 400, headers: rlHeaders }
      );
    }

    const { uid, email, name, photoURL, phoneNumber, idToken } = parsed.data;

    // 3. Cryptographic Firebase Token Verification guarded by Circuit Breaker
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : idToken || null;

    const devRole =
      process.env.NODE_ENV !== 'production'
        ? process.env.NEXT_PUBLIC_DEV_AUTO_LOGIN?.toLowerCase() ?? ''
        : '';
    const isDevBypass = ['admin', 'super_admin', 'pastor', 'member'].includes(devRole);

    if (!isDevBypass) {
      if (!bearerToken) {
        return NextResponse.json(
          {
            success: false,
            error: 'Authentication token is required for account synchronization.',
            code: 'AUTH_TOKEN_REQUIRED',
          },
          { status: 401, headers: rlHeaders }
        );
      }

      if (isAdminReady()) {
        const decoded = await executeWithCircuitBreaker(
          'oauth:firebase',
          () => verifyFirebaseToken(bearerToken),
          { failureThreshold: 4, cooldownMs: 25_000, timeoutMs: 6_000 }
        );

        if (
          !decoded ||
          (decoded.uid !== uid && decoded.email?.toLowerCase() !== email.toLowerCase())
        ) {
          return NextResponse.json(
            {
              success: false,
              error: 'Invalid or forged authentication token provided',
              code: 'auth/invalid-credential',
            },
            { status: 401, headers: rlHeaders }
          );
        }
      } else if (process.env.NODE_ENV === 'production') {
        return NextResponse.json(
          {
            success: false,
            error: 'Authentication service unavailable for verification.',
            code: 'AUTH_SERVICE_UNAVAILABLE',
          },
          { status: 503, headers: rlHeaders }
        );
      }
    }

    // 4. Server-Side XSS Sanitization
    const sanitizedUid = sanitizePlainText(uid);
    const sanitizedEmail = sanitizePlainText(email).toLowerCase();
    const sanitizedName = sanitizeOptionalPlainText(name);
    const sanitizedPhotoURL = sanitizeOptionalPlainText(photoURL);
    const sanitizedPhone = sanitizeOptionalPlainText(phoneNumber);

    // 5. Atomic Serializable Sync / Migration + Session Creation
    const isHttps =
      req.headers.get('x-forwarded-proto') === 'https' || req.url.startsWith('https:');
    const isProd = process.env.NODE_ENV === 'production' || isHttps;

    const { user, isNewUser, token, secEventId } = await syncOAuthUserAndCreateSession({
      targetId: sanitizedUid,
      email: sanitizedEmail,
      name: sanitizedName,
      image: sanitizedPhotoURL,
      phone: sanitizedPhone,
      providerLabel: 'Firebase Auth',
      placeholderPassword: 'firebase-authenticated',
      ip,
      userAgent,
      isProd,
      correlationId,
    });

    if (isNewUser) {
      executeWithCircuitBreaker(
        'email:transactional',
        () =>
          emailService.sendWelcomeEmail(
            sanitizedEmail,
            sanitizedName ? sanitizedName.split(' ')[0] : 'Member',
            undefined,
            user.id,
            secEventId
          ),
        { failureThreshold: 5, cooldownMs: 30_000, timeoutMs: 4_000 }
      ).catch((emailErr) => {
        reportDependencyFailure(emailErr, {
          component: 'SyncRoute',
          action: 'WELCOME_EMAIL_DEGRADED',
          dependency: 'email:transactional',
          correlationId,
          userId: user.id,
        }).catch(() => {});
      });
    }

    const res = NextResponse.json({ success: true, user }, { headers: rlHeaders });
    attachSessionCookie(res, token, isProd);
    return res;
  } catch (err: any) {
    await reportDependencyFailure(err, {
      component: 'SyncRoute',
      action: 'SYNC_EXCEPTION',
      dependency: isConnectionClosedError(err) ? 'db:postgres' : 'oauth:firebase',
      correlationId,
      path: '/api/auth/sync',
      ipHash,
    });

    const isUnavailable =
      err instanceof CircuitOpenError ||
      err instanceof CircuitTimeoutError ||
      isConnectionClosedError(err);

    return NextResponse.json(
      {
        success: false,
        error: isUnavailable
          ? 'Authentication synchronization service is temporarily unavailable.'
          : 'An error occurred during synchronization',
        code: isUnavailable ? 'AUTH_SERVICE_UNAVAILABLE' : 'SYNC_ERROR',
      },
      { status: isUnavailable ? 503 : 500, headers: rlHeaders }
    );
  }
}
