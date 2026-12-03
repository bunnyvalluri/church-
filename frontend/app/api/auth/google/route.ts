export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { OAuth2Client } from 'google-auth-library';
import crypto from 'crypto';
import { attachSessionCookie, hashIp } from '@/lib/session';
import { getClientIp } from '@/lib/apiResponse';
import {
  checkAuthRateLimit,
  buildRateLimitHeaders,
  createRateLimitExceededResponse,
} from '@/lib/rateLimit';
import { googleAuthPayloadSchema } from '@/lib/validators/auth';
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
import { logger } from '@/lib/logger';

class OAuthRejectedError extends Error {
  public readonly status: number;
  public readonly code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'OAuthRejectedError';
    this.status = status;
    this.code = code;
  }
}

function getGoogleClientIds(): string[] {
  const ids = [process.env.GOOGLE_CLIENT_ID, process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID].filter(
    Boolean
  ) as string[];
  return Array.from(new Set(ids.map((id) => id.trim()))).filter((id) => id.length > 0);
}

let oauth2Client: OAuth2Client | null = null;
function getOAuth2Client(): OAuth2Client {
  if (!oauth2Client) {
    oauth2Client = new OAuth2Client();
  }
  return oauth2Client;
}

function getAuthorizedRedirectForRole(role: string): string {
  switch ((role || 'MEMBER').toUpperCase()) {
    case 'ADMIN':
    case 'SUPER_ADMIN':
      return '/admin/dashboard';
    case 'PASTOR':
      return '/pastor/main/dashboard';
    case 'EVENT_MANAGER':
    case 'FIELD_VOLUNTEER':
      return '/event-manager';
    default:
      return '/member';
  }
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const ipHash = hashIp(ip);
  const userAgent = req.headers.get('user-agent') || 'Web Browser';
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();

  // 1. Distributed Token-Bucket + Sliding-Window Rate Limiting (10 attempts/min/IP)
  const rlResult = await checkAuthRateLimit(req, 'google');
  const rlHeaders = buildRateLimitHeaders(rlResult);

  if (!rlResult.allowed) {
    return createRateLimitExceededResponse(
      rlResult,
      `Too many Google Sign-In attempts. Please wait ${rlResult.retryAfterSeconds} seconds before trying again.`
    );
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid request body', code: 'INVALID_PAYLOAD' },
        { status: 400, headers: rlHeaders }
      );
    }

    // 2. Shared Zod Input Validation
    const parseResult = googleAuthPayloadSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid Google authentication parameters',
          code: 'INVALID_GOOGLE_PARAMS',
        },
        { status: 400, headers: rlHeaders }
      );
    }

    const { credential, accessToken, idToken } = parseResult.data;
    const clientIds = getGoogleClientIds();

    // 3. Circuit-Breaker Protected Google OAuth Verification
    const verifiedGoogle = await executeWithCircuitBreaker(
      'oauth:google',
      async () => {
        if (accessToken) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          try {
            const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${accessToken}` },
              signal: controller.signal,
            });

            if (userInfoRes.status === 401 || userInfoRes.status === 403) {
              throw new OAuthRejectedError(
                'Failed to verify Google access token. Please try signing in again.',
                401,
                'auth/invalid-credential'
              );
            }
            if (!userInfoRes.ok) {
              throw new Error(`Google UserInfo HTTP ${userInfoRes.status}`);
            }

            const userInfo = await userInfoRes.json();
            if (!userInfo.sub || !userInfo.email) {
              throw new OAuthRejectedError(
                'Incomplete profile returned from Google.',
                401,
                'auth/invalid-credential'
              );
            }
            if (userInfo.email_verified === false) {
              throw new OAuthRejectedError(
                'Google account email is unverified. Please verify your email with Google first.',
                403,
                'auth/unverified-email'
              );
            }

            return {
              sub: sanitizePlainText(String(userInfo.sub)),
              email: sanitizePlainText(String(userInfo.email)).toLowerCase(),
              name: userInfo.name
                ? sanitizePlainText(String(userInfo.name))
                : sanitizePlainText(String(userInfo.email)).split('@')[0],
              picture: sanitizeOptionalPlainText(
                userInfo.picture ? String(userInfo.picture) : null
              ),
            };
          } finally {
            clearTimeout(timer);
          }
        }

        const token = (credential || idToken) as string;
        if (clientIds.length === 0) {
          throw new OAuthRejectedError(
            'Google Sign-In is temporarily unavailable. Please try again later.',
            500,
            'AUTH_MISCONFIGURED'
          );
        }

        const client = getOAuth2Client();
        let ticket;
        try {
          ticket = await client.verifyIdToken({ idToken: token, audience: clientIds });
        } catch {
          throw new OAuthRejectedError(
            'Invalid or expired Google authentication credential. Please try signing in again.',
            401,
            'auth/invalid-credential'
          );
        }

        const payload = ticket.getPayload();
        if (!payload) {
          throw new OAuthRejectedError(
            'Failed to extract Google user profile from credential.',
            401,
            'auth/invalid-credential'
          );
        }

        const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
        if (!payload.iss || !validIssuers.includes(payload.iss)) {
          throw new OAuthRejectedError('Invalid Google token issuer', 401, 'auth/invalid-credential');
        }
        if (!payload.aud || !clientIds.includes(payload.aud as string)) {
          throw new OAuthRejectedError(
            'Token audience does not match this application',
            401,
            'auth/invalid-credential'
          );
        }

        const nowSeconds = Math.floor(Date.now() / 1000);
        if (!payload.exp || payload.exp < nowSeconds) {
          throw new OAuthRejectedError(
            'Google session token has expired. Please sign in again.',
            401,
            'auth/token-expired'
          );
        }
        if (!payload.email || payload.email_verified !== true) {
          throw new OAuthRejectedError(
            'Google account email is unverified. Please verify your email with Google first.',
            403,
            'auth/unverified-email'
          );
        }

        return {
          sub: sanitizePlainText(payload.sub),
          email: sanitizePlainText(payload.email).toLowerCase(),
          name: payload.name
            ? sanitizePlainText(payload.name)
            : sanitizePlainText(payload.email).split('@')[0],
          picture: sanitizeOptionalPlainText(payload.picture || null),
        };
      },
      {
        failureThreshold: 4,
        cooldownMs: 25_000,
        timeoutMs: 6_000,
        // Never trip Google circuit breaker for user-supplied bad/expired/unverified tokens
        isFailure: (err) => !(err instanceof OAuthRejectedError),
      }
    );

    if (!verifiedGoogle.sub || !verifiedGoogle.email) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid user details received from Google.',
          code: 'auth/invalid-credential',
        },
        { status: 400, headers: rlHeaders }
      );
    }

    // 4. Atomic ACID Serializable User Sync / Migration + Session Creation
    const isHttps =
      req.headers.get('x-forwarded-proto') === 'https' || req.url.startsWith('https:');
    const isProd = process.env.NODE_ENV === 'production' || isHttps;

    const { user, isNewUser, token, secEventId } = await syncOAuthUserAndCreateSession({
      targetId: verifiedGoogle.sub,
      email: verifiedGoogle.email,
      name: verifiedGoogle.name,
      image: verifiedGoogle.picture,
      providerLabel: 'Google Sign-In',
      placeholderPassword: 'google-authenticated',
      ip,
      userAgent,
      isProd,
      correlationId,
    });

    const redirectTo = getAuthorizedRedirectForRole(user.role);

    // 5. Circuit-Breaker Protected Non-Blocking Emails
    const loginDateTime =
      new Date().toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }) + ' IST';

    const emailJobs: Promise<unknown>[] = [];
    if (isNewUser) {
      emailJobs.push(
        executeWithCircuitBreaker(
          'email:transactional',
          () =>
            emailService.sendWelcomeEmail(
              user.email,
              user.name ? user.name.split(' ')[0] : 'Member',
              undefined,
              user.id,
              secEventId
            ),
          { failureThreshold: 5, cooldownMs: 30_000, timeoutMs: 4_000 }
        )
      );
    }
    emailJobs.push(
      executeWithCircuitBreaker(
        'email:transactional',
        () =>
          emailService.sendLoginNotification(
            user.email,
            user.name,
            {
              loginDateTime,
              loginMethod: 'Google Sign-In',
              device: userAgent.includes('Mobile') ? 'Mobile Device' : 'Desktop Browser',
              browser: userAgent.slice(0, 60),
              ipAddress: ip,
            },
            user.id,
            secEventId
          ),
        { failureThreshold: 5, cooldownMs: 30_000, timeoutMs: 4_000 }
      )
    );
    Promise.allSettled(emailJobs).catch(() => {});

    const response = NextResponse.json(
      {
        success: true,
        user,
        redirectTo,
      },
      { headers: rlHeaders }
    );
    attachSessionCookie(response, token, isProd);

    logger.info('[AUTH/GOOGLE] Authenticated via Google Sign-In', {
      component: 'GoogleAuthRoute',
      action: 'AUTH_SUCCESS',
      correlationId,
      userId: user.id,
      role: user.role,
      isNewUser,
    });

    return response;
  } catch (err: any) {
    if (err instanceof OAuthRejectedError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.status, headers: rlHeaders }
      );
    }

    await reportDependencyFailure(err, {
      component: 'GoogleAuthRoute',
      action: 'GOOGLE_AUTH_FAILED',
      dependency: isConnectionClosedError(err) ? 'db:postgres' : 'oauth:google',
      correlationId,
      path: '/api/auth/google',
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
          ? 'Google Sign-In is temporarily unavailable. Please try again in a moment.'
          : 'An unexpected authentication error occurred on the server. Please try again.',
        code: isUnavailable ? 'OAUTH_SERVICE_UNAVAILABLE' : 'social-generic-failed',
      },
      { status: isUnavailable ? 503 : 502, headers: rlHeaders }
    );
  }
}
