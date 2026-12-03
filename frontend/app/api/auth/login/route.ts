export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma, runSerializableTransaction, isConnectionClosedError } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { createServerSession, attachSessionCookie, hashIp } from '@/lib/session';
import { getClientIp } from '@/lib/apiResponse';
import {
  checkAuthRateLimit,
  buildRateLimitHeaders,
  createRateLimitExceededResponse,
} from '@/lib/rateLimit';
import { loginPayloadSchema } from '@/lib/validators/auth';
import { sanitizePlainText } from '@/lib/sanitize';
import { executeWithCircuitBreaker, CircuitOpenError, CircuitTimeoutError } from '@/lib/circuitBreaker';
import { reportDependencyFailure } from '@/lib/monitoring';
import { emailService } from '@/lib/email';
import { logger } from '@/lib/logger';

// Dummy hash for constant-time comparison when email does not exist (prevents timing side-channel attacks)
const DUMMY_BCRYPT_HASH = '$2a$12$e8Y9nZvZJ27Z6b2jW9fHq.U8k8zH6a4L3j2h1g0f9e8d7c6b5a4s3';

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
  const userAgent = req.headers.get('user-agent') || 'Unknown';
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();

  // 1. Distributed Token-Bucket + Sliding-Window Rate Limiting (10 attempts/min/IP)
  const rlResult = await checkAuthRateLimit(req, 'login');
  const rlHeaders = buildRateLimitHeaders(rlResult);

  if (!rlResult.allowed) {
    logger.warn('[AUTH/LOGIN] Rate limit exceeded', {
      component: 'LoginRoute',
      action: 'RATE_LIMIT_EXCEEDED',
      correlationId,
      ipHash,
      backend: rlResult.backend,
      retryAfterSeconds: rlResult.retryAfterSeconds,
    });
    return createRateLimitExceededResponse(
      rlResult,
      `Too many login attempts. Please wait ${rlResult.retryAfterSeconds} seconds before trying again.`
    );
  }

  try {
    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload', code: 'INVALID_PAYLOAD' },
        { status: 400, headers: rlHeaders }
      );
    }

    // 2. Shared Typed Zod Schema Validation + XSS Sanitization
    const validationResult = loginPayloadSchema.safeParse(rawBody);
    if (!validationResult.success) {
      const code = validationResult.error.errors[0]?.message || 'auth/invalid-credential';
      return NextResponse.json(
        { success: false, error: 'Invalid email or password format', code },
        { status: 400, headers: rlHeaders }
      );
    }

    const sanitizedEmail = sanitizePlainText(validationResult.data.email).toLowerCase();
    const { password } = validationResult.data;

    // 3. User Lookup in PostgreSQL Database (circuit-breaker protected via prisma proxy)
    const user = await prisma.user.findUnique({
      where: { email: sanitizedEmail },
      select: {
        id: true,
        email: true,
        name: true,
        image: true,
        password: true,
        role: true,
      },
    });

    let isPasswordValid = false;
    if (
      user &&
      user.password &&
      (user.password.startsWith('$2a$') ||
        user.password.startsWith('$2b$') ||
        user.password.startsWith('$2y$'))
    ) {
      isPasswordValid = await bcrypt.compare(password, user.password);
    } else {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH).catch(() => false);
    }

    // 4. Generic Invalid Credentials Response (Anti-Enumeration)
    if (!user || !isPasswordValid) {
      logger.warn('[AUTH/LOGIN] Failed authentication attempt', {
        component: 'LoginRoute',
        action: 'LOGIN_FAILED',
        correlationId,
        ipHash,
      });

      return NextResponse.json(
        {
          success: false,
          error: 'Invalid email or password.',
          code: 'auth/invalid-credential',
        },
        { status: 401, headers: rlHeaders }
      );
    }

    // 5. Atomic ACID Serializable Transaction: Session Creation + Immutable SecurityEvent
    const isHttps =
      req.headers.get('x-forwarded-proto') === 'https' || req.url.startsWith('https:');
    const isProd = process.env.NODE_ENV === 'production' || isHttps;

    const deterministicEventKey = crypto
      .createHash('sha256')
      .update(`${user.id}:LOGIN_SUCCESS:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`)
      .digest('hex');

    const { token, secEventId } = await runSerializableTransaction(async (tx) => {
      const createdSession = await createServerSession(user.id, user.role, {
        ip,
        userAgent,
        isHttps: isProd,
        tx,
      });

      const secEvent = await tx.securityEvent
        .create({
          data: {
            userId: user.id,
            eventType: 'USER_LOGIN_SUCCESS',
            idempotencyKey: deterministicEventKey,
            ipAddress: ip,
            ipHash: ipHash || crypto.createHash('sha256').update(ip).digest('hex'),
            userAgent: userAgent.slice(0, 200),
            deviceInfo: userAgent.includes('Mobile') ? 'Mobile Device' : 'Desktop Browser',
            metadata: JSON.stringify({ method: 'Email & Password', correlationId }),
          },
          select: { id: true },
        })
        .catch(() => null);

      return { token: createdSession.token, secEventId: secEvent?.id };
    });

    const redirectTo = getAuthorizedRedirectForRole(user.role);

    // 6. Circuit-Breaker Protected Non-Blocking Login Notification Email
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

    executeWithCircuitBreaker(
      'email:transactional',
      () =>
        emailService.sendLoginNotification(
          user.email,
          user.name,
          {
            loginDateTime,
            loginMethod: 'Email & Password',
            device: userAgent.includes('Mobile') ? 'Mobile Device' : 'Desktop Browser',
            browser: userAgent.slice(0, 60),
            ipAddress: ip,
          },
          user.id,
          secEventId
        ),
      { failureThreshold: 5, cooldownMs: 30_000, timeoutMs: 4_000 }
    ).catch((emailErr) => {
      reportDependencyFailure(emailErr, {
        component: 'LoginRoute',
        action: 'LOGIN_EMAIL_DEGRADED',
        dependency: 'email:transactional',
        correlationId,
        userId: user.id,
        ipHash,
      }).catch(() => {});
    });

    // 7. Attach Secure Cookies (HttpOnly, Secure, SameSite=Lax + SameSite=Strict)
    const res = NextResponse.json(
      {
        success: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          role: user.role,
        },
        redirectTo,
      },
      { headers: rlHeaders }
    );

    attachSessionCookie(res, token, isProd);

    logger.info('[AUTH/LOGIN] User authenticated and serializable session created', {
      component: 'LoginRoute',
      action: 'LOGIN_SUCCESS',
      correlationId,
      userId: user.id,
      role: user.role,
    });

    return res;
  } catch (err: any) {
    await reportDependencyFailure(err, {
      component: 'LoginRoute',
      action: 'LOGIN_EXCEPTION',
      dependency: isConnectionClosedError(err) ? 'db:postgres' : 'auth:login',
      correlationId,
      path: '/api/auth/login',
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
          ? 'Authentication service is temporarily unavailable. Please try again in a moment.'
          : 'An unexpected authentication error occurred on the server. Please try again.',
        code: isUnavailable ? 'AUTH_SERVICE_UNAVAILABLE' : 'sign-in-failed',
      },
      { status: isUnavailable ? 503 : 500, headers: rlHeaders }
    );
  }
}
