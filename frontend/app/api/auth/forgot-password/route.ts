export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/apiResponse';
import {
  checkAuthRateLimit,
  buildRateLimitHeaders,
  createRateLimitExceededResponse,
} from '@/lib/rateLimit';
import { forgotPasswordPayloadSchema } from '@/lib/validators/auth';
import { sanitizePlainText } from '@/lib/sanitize';
import { executeWithCircuitBreaker } from '@/lib/circuitBreaker';
import { reportDependencyFailure } from '@/lib/monitoring';
import { hashIp } from '@/lib/session';

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const ipHash = hashIp(ip);

  // 1. Distributed Rate Limit (5 requests / min / IP)
  const rlResult = await checkAuthRateLimit(req, 'forgotPassword');
  const rlHeaders = buildRateLimitHeaders(rlResult);

  if (!rlResult.allowed) {
    return createRateLimitExceededResponse(
      rlResult,
      `Too many password reset requests. Please wait ${rlResult.retryAfterSeconds} seconds before trying again.`
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const parsed = forgotPasswordPayloadSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Please enter a valid email address',
          code: 'invalid-email-format',
        },
        { status: 400, headers: rlHeaders }
      );
    }

    const email = sanitizePlainText(parsed.data.email).toLowerCase();

    // 2. Try Firebase Admin reset link + branded KCM email under Circuit Breakers
    try {
      const { generatePasswordResetLink } = await import('@/lib/firebaseAdmin');
      const { emailService } = await import('@/lib/email');
      const { prisma } = await import('@/lib/prisma');

      const resetLink = await executeWithCircuitBreaker(
        'oauth:firebase',
        () => generatePasswordResetLink(email),
        { failureThreshold: 4, cooldownMs: 25_000, timeoutMs: 5_000 }
      );

      if (resetLink) {
        const user = await prisma.user
          .findUnique({
            where: { email },
            select: { name: true, id: true },
          })
          .catch(() => null);

        const firstName = user?.name ? user.name.split(' ')[0] : undefined;

        await executeWithCircuitBreaker(
          'email:transactional',
          () => emailService.sendPasswordReset(email, resetLink, firstName, '1 hour'),
          { failureThreshold: 5, cooldownMs: 30_000, timeoutMs: 5_000 }
        );

        return NextResponse.json({ success: true }, { status: 200, headers: rlHeaders });
      }
    } catch (adminErr) {
      await reportDependencyFailure(adminErr, {
        component: 'ForgotPasswordRoute',
        action: 'ADMIN_RESET_LINK_FALLBACK',
        dependency: 'oauth:firebase',
        path: '/api/auth/forgot-password',
        ipHash,
      });
    }

    // 3. Fallback: Firebase Auth REST API under Circuit Breaker
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error: 'Auth service configuration error. Please contact support.',
          code: 'AUTH_MISCONFIGURED',
        },
        { status: 500, headers: rlHeaders }
      );
    }

    const result = await executeWithCircuitBreaker(
      'oauth:firebase',
      async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const firebaseResponse = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${apiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
              signal: controller.signal,
            }
          );
          const json = await firebaseResponse.json().catch(() => ({}));
          if (!firebaseResponse.ok && firebaseResponse.status >= 500) {
            throw new Error(`Firebase REST HTTP ${firebaseResponse.status}`);
          }
          return { ok: firebaseResponse.ok, json };
        } finally {
          clearTimeout(timer);
        }
      },
      { failureThreshold: 4, cooldownMs: 25_000, timeoutMs: 6_000 }
    );

    if (!result.ok) {
      // Return success to prevent email enumeration
      return NextResponse.json({ success: true }, { status: 200, headers: rlHeaders });
    }

    return NextResponse.json({ success: true }, { status: 200, headers: rlHeaders });
  } catch (err) {
    await reportDependencyFailure(err, {
      component: 'ForgotPasswordRoute',
      action: 'FORGOT_PASSWORD_FAILED',
      dependency: 'oauth:firebase',
      path: '/api/auth/forgot-password',
      ipHash,
    });

    return NextResponse.json(
      {
        success: false,
        error: 'Password reset service is temporarily unavailable. Please try again later.',
        code: 'AUTH_SERVICE_UNAVAILABLE',
      },
      { status: 503, headers: rlHeaders }
    );
  }
}
