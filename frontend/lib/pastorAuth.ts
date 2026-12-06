import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { verifyServerSession, SESSION_COOKIE_NAME } from '@/lib/session';
import { checkDistributedRateLimit, createRateLimitExceededResponse } from '@/lib/rateLimit';
import { getClientIp } from '@/lib/apiResponse';

export interface PastorSessionContext {
  uid: string;
  email: string;
  name?: string;
  role: 'PASTOR' | 'ADMIN' | 'SUPER_ADMIN';
  sessionId: string;
  ip: string;
}

const ALLOWED_PASTOR_ROLES = new Set(['PASTOR', 'ADMIN', 'SUPER_ADMIN']);

/**
 * Zero-Trust Pastor Session Guard + Sliding-Window Rate Limiter.
 * - Verifies `kcm_session` HMAC cookie
 * - Verifies active PostgreSQL `Session` record (not expired)
 * - Enforces PASTOR | ADMIN | SUPER_ADMIN role
 * - Enforces 60 req/min GET, 20 req/min write (POST/PATCH/DELETE)
 */
export async function requirePastorSession(
  req: Request
): Promise<PastorSessionContext | NextResponse> {
  const ip = getClientIp(req);
  const method = req.method.toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';

  // 1. Sliding-window rate limit
  const rlResult = await checkDistributedRateLimit(
    `pastor:${isRead ? 'read' : 'write'}:${ip}`,
    {
      scope: isRead ? 'pastor:get' : 'pastor:write',
      windowMs: 60_000,
      maxRequests: isRead ? 60 : 20,
      capacity: isRead ? 60 : 20,
    }
  );

  if (!rlResult.allowed) {
    return createRateLimitExceededResponse(
      rlResult,
      'Too many requests. Please slow down and try again shortly.'
    );
  }

  // 2. Verify kcm_session HMAC cookie
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionCookie) {
    return NextResponse.json(
      { success: false, error: 'Authentication required' },
      { status: 401 }
    );
  }

  const sessionPayload = await verifyServerSession(sessionCookie);
  if (!sessionPayload || !sessionPayload.sessionId || !sessionPayload.uid) {
    return NextResponse.json(
      { success: false, error: 'Invalid or expired session' },
      { status: 401 }
    );
  }

  // 3. Verify active PostgreSQL Session record
  const dbSession = await prisma.session.findUnique({
    where: { id: sessionPayload.sessionId },
    include: {
      user: {
        select: { id: true, email: true, name: true, role: true },
      },
    },
  });

  if (!dbSession || dbSession.expiresAt < new Date() || !dbSession.user) {
    return NextResponse.json(
      { success: false, error: 'Session expired or revoked' },
      { status: 401 }
    );
  }

  const role = dbSession.user.role;
  if (!ALLOWED_PASTOR_ROLES.has(role)) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Pastor or Admin role required' },
      { status: 403 }
    );
  }

  return {
    uid: dbSession.user.id,
    email: dbSession.user.email,
    name: dbSession.user.name || undefined,
    role: role as PastorSessionContext['role'],
    sessionId: dbSession.id,
    ip,
  };
}
