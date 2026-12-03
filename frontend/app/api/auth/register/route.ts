export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma, runSerializableTransaction, isConnectionClosedError } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { getClientIp } from '@/lib/apiResponse';
import {
  checkAuthRateLimit,
  buildRateLimitHeaders,
  createRateLimitExceededResponse,
} from '@/lib/rateLimit';
import { registerPayloadSchema } from '@/lib/validators/auth';
import { sanitizePlainText, sanitizeOptionalPlainText } from '@/lib/sanitize';
import { executeWithCircuitBreaker, CircuitOpenError, CircuitTimeoutError } from '@/lib/circuitBreaker';
import { reportDependencyFailure } from '@/lib/monitoring';
import { hashIp } from '@/lib/session';
import { emailService } from '@/lib/email';
import { logger } from '@/lib/logger';

class DuplicateEmailConflictError extends Error {
  constructor() {
    super('An account with this email address already exists. Please sign in.');
    this.name = 'DuplicateEmailConflictError';
  }
}

const CODE_TO_FRIENDLY_MESSAGE: Record<string, string> = {
  'first-name-required': 'First name is required',
  'first-name-too-long': 'First name cannot exceed 50 characters',
  'last-name-required': 'Last name is required',
  'last-name-too-long': 'Last name cannot exceed 50 characters',
  'invalid-email-format': 'Please enter a valid email address',
  'phone-too-long': 'Phone number cannot exceed 30 characters',
  'password-too-short': 'Password must be at least 8 characters long',
  'password-too-long': 'Password cannot exceed 128 characters',
  'password-missing-uppercase': 'Password must contain at least one uppercase letter',
  'password-missing-number': 'Password must contain at least one number',
  'password-missing-special': 'Password must contain at least one special character',
  'passwords-mismatch': 'Passwords do not match',
  'terms-required': 'You must accept the Terms of Service and Privacy Policy to register',
};

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const ipHash = hashIp(ip);
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();

  // 1. Distributed Token-Bucket + Sliding-Window Rate Limiting (10 attempts/min/IP)
  const rlResult = await checkAuthRateLimit(req, 'register');
  const rlHeaders = buildRateLimitHeaders(rlResult);

  if (!rlResult.allowed) {
    logger.warn('[AUTH/REGISTER] Rate limit exceeded', {
      component: 'RegisterRoute',
      action: 'RATE_LIMIT_EXCEEDED',
      correlationId,
      ipHash,
      backend: rlResult.backend,
    });
    return createRateLimitExceededResponse(
      rlResult,
      `Too many registration attempts. Please wait ${rlResult.retryAfterSeconds} seconds before trying again.`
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

    // 2. Shared Typed Zod Schema Validation
    const validationResult = registerPayloadSchema.safeParse(rawBody);
    if (!validationResult.success) {
      const firstCode = validationResult.error.errors[0]?.message || 'registration-failed';
      const friendlyMessage = CODE_TO_FRIENDLY_MESSAGE[firstCode] || 'Validation failed';
      return NextResponse.json(
        {
          success: false,
          error: friendlyMessage,
          code: firstCode,
          details: validationResult.error.flatten().fieldErrors,
        },
        { status: 400, headers: rlHeaders }
      );
    }

    const { firstName, lastName, email, phone, password } = validationResult.data;

    // 3. Server-side XSS Sanitization via `sanitize-html`
    const sanitizedFirstName = sanitizePlainText(firstName);
    const sanitizedLastName = sanitizePlainText(lastName);
    const sanitizedEmail = sanitizePlainText(email).toLowerCase();
    const sanitizedPhone = sanitizeOptionalPlainText(phone);
    const fullName = `${sanitizedFirstName} ${sanitizedLastName}`.trim();

    if (!sanitizedFirstName || !sanitizedLastName) {
      return NextResponse.json(
        {
          success: false,
          error: !sanitizedFirstName ? 'First name is required' : 'Last name is required',
          code: !sanitizedFirstName ? 'first-name-required' : 'last-name-required',
        },
        { status: 400, headers: rlHeaders }
      );
    }

    // 4. Strong Password Hashing with bcryptjs (Work Factor: 12) before transaction
    const hashedPassword = await bcrypt.hash(password, 12);

    // 5. Atomic ACID Serializable Transaction: Duplicate Check + User Creation + SecurityEvent + Notification
    const { newUser, secEventId } = await runSerializableTransaction(async (tx) => {
      const existingUser = await tx.user.findUnique({
        where: { email: sanitizedEmail },
        select: { id: true },
      });

      if (existingUser) {
        throw new DuplicateEmailConflictError();
      }

      const createdUser = await tx.user.create({
        data: {
          name: fullName,
          email: sanitizedEmail,
          password: hashedPassword,
          role: 'MEMBER',
          phone: sanitizedPhone,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
        },
      });

      const deterministicRegKey = crypto
        .createHash('sha256')
        .update(`${createdUser.id}:REGISTER:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`)
        .digest('hex');

      const secEvent = await tx.securityEvent
        .create({
          data: {
            userId: createdUser.id,
            eventType: 'USER_REGISTERED',
            idempotencyKey: deterministicRegKey,
            ipAddress: ip,
            ipHash: ipHash || crypto.createHash('sha256').update(ip).digest('hex'),
            userAgent: req.headers.get('user-agent')?.slice(0, 200) || null,
            deviceInfo: 'Registration Flow',
            metadata: JSON.stringify({ email: sanitizedEmail, correlationId }),
          },
          select: { id: true },
        })
        .catch(() => null);

      await tx.notification
        .create({
          data: {
            type: 'NEW_MEMBER',
            title: 'New Member Registered',
            content: `${fullName} (${sanitizedEmail}) registered on the portal.`,
            link: '/admin/members',
          },
        })
        .catch(() => null);

      return { newUser: createdUser, secEventId: secEvent?.id };
    });

    logger.info('[AUTH/REGISTER] User registered atomically under Serializable transaction', {
      component: 'RegisterRoute',
      action: 'REGISTER_SUCCESS',
      correlationId,
      userId: newUser.id,
      role: newUser.role,
    });

    // 6. Circuit-Breaker Protected Welcome Email Dispatch (bounded 3.5s)
    try {
      const emailPromise = executeWithCircuitBreaker(
        'email:transactional',
        () =>
          emailService.sendWelcomeEmail(
            sanitizedEmail,
            sanitizedFirstName || 'Member',
            undefined,
            newUser.id,
            secEventId
          ),
        { failureThreshold: 5, cooldownMs: 30_000, timeoutMs: 3_500 }
      );

      await Promise.race([
        emailPromise,
        new Promise((resolve) => setTimeout(resolve, 3500)),
      ]);
    } catch (emailErr) {
      reportDependencyFailure(emailErr, {
        component: 'RegisterRoute',
        action: 'WELCOME_EMAIL_DEGRADED',
        dependency: 'email:transactional',
        correlationId,
        userId: newUser.id,
        ipHash,
      }).catch(() => {});
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Account created successfully. Please sign in.',
        user: {
          id: newUser.id,
          email: newUser.email,
          name: newUser.name,
          role: newUser.role,
        },
      },
      { status: 201, headers: rlHeaders }
    );
  } catch (err: any) {
    if (err instanceof DuplicateEmailConflictError || err?.code === 'P2002') {
      return NextResponse.json(
        {
          success: false,
          error: 'An account with this email address already exists. Please sign in.',
          code: 'auth/email-already-in-use',
        },
        { status: 409, headers: rlHeaders }
      );
    }

    await reportDependencyFailure(err, {
      component: 'RegisterRoute',
      action: 'REGISTER_EXCEPTION',
      dependency: isConnectionClosedError(err) ? 'db:postgres' : 'auth:register',
      correlationId,
      path: '/api/auth/register',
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
          ? 'Registration service is temporarily unavailable. Please try again in a moment.'
          : 'An error occurred while creating your account. Please try again later.',
        code: isUnavailable ? 'AUTH_SERVICE_UNAVAILABLE' : 'registration-failed',
      },
      { status: isUnavailable ? 503 : 500, headers: rlHeaders }
    );
  }
}
