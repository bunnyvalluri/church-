export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  verifyServerSession,
  revokeSessionByToken,
  removeSessionCookie,
  hashIp,
} from '@/lib/session';
import { verifyFirebaseToken, isAdminReady } from '@/lib/firebaseAdmin';
import { executeWithCircuitBreaker } from '@/lib/circuitBreaker';
import { reportDependencyFailure } from '@/lib/monitoring';
import {
  checkAuthRateLimit,
  buildRateLimitHeaders,
  createRateLimitExceededResponse,
} from '@/lib/rateLimit';
import { getClientIp } from '@/lib/apiResponse';

// ── GET /api/auth/session ─────────────────────────────────────────────────────
export async function GET(req: Request) {
  const rlResult = await checkAuthRateLimit(req, 'session');
  const rlHeaders = buildRateLimitHeaders(rlResult);

  if (!rlResult.allowed) {
    return createRateLimitExceededResponse(rlResult);
  }

  try {
    // 1. Authoritative HttpOnly Session Cookie Verification (with rotation key ring + DB check)
    const cookieHeader = req.headers.get('cookie') ?? '';
    const sessionMatch = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`));

    if (sessionMatch && sessionMatch[1]) {
      const sessionUser = await verifyServerSession(decodeURIComponent(sessionMatch[1]));
      if (sessionUser) {
        return NextResponse.json(
          {
            authenticated: true,
            user: {
              uid: sessionUser.uid,
              email: sessionUser.email,
              name: sessionUser.name || 'Member',
              image: sessionUser.image || null,
              role: sessionUser.role,
            },
          },
          { status: 200, headers: rlHeaders }
        );
      }
    }

    // 2. Cryptographic Bearer Token Check (Circuit-Breaker Protected Fallback for Mobile/API Clients)
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (bearerToken && !bearerToken.startsWith('session-token-') && isAdminReady()) {
      const decoded = await executeWithCircuitBreaker(
        'oauth:firebase',
        () => verifyFirebaseToken(bearerToken),
        { failureThreshold: 5, cooldownMs: 20_000, timeoutMs: 4_000 }
      ).catch(() => null);

      if (decoded) {
        return NextResponse.json(
          {
            authenticated: true,
            user: {
              uid: decoded.uid,
              email: decoded.email ?? '',
              name: decoded.name ?? (decoded.email ? decoded.email.split('@')[0] : 'Member'),
              image: decoded.picture ?? null,
              role: 'MEMBER',
            },
          },
          { status: 200, headers: rlHeaders }
        );
      }
    }

    return NextResponse.json({ authenticated: false, user: null }, { status: 200, headers: rlHeaders });
  } catch (err) {
    await reportDependencyFailure(err, {
      component: 'SessionRoute',
      action: 'SESSION_GET_FAILED',
      dependency: 'db:postgres',
      path: '/api/auth/session',
      ipHash: hashIp(getClientIp(req)),
    });
    return NextResponse.json({ authenticated: false, user: null }, { status: 500, headers: rlHeaders });
  }
}

// ── DELETE /api/auth/session ──────────────────────────────────────────────────
export async function DELETE(req: Request) {
  try {
    const cookieHeader = req.headers.get('cookie') ?? '';
    const sessionMatch = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`));

    if (sessionMatch && sessionMatch[1]) {
      await revokeSessionByToken(decodeURIComponent(sessionMatch[1]));
    }
  } catch (revocationErr) {
    await reportDependencyFailure(revocationErr, {
      component: 'SessionRoute',
      action: 'SESSION_REVOKE_WARN',
      dependency: 'db:postgres',
      path: '/api/auth/session',
      ipHash: hashIp(getClientIp(req)),
    });
  }

  const response = NextResponse.json({ success: true, message: 'Logged out' });
  const isHttps = req.headers.get('x-forwarded-proto') === 'https' || req.url.startsWith('https:');
  removeSessionCookie(response, process.env.NODE_ENV === 'production' || isHttps);

  return response;
}
