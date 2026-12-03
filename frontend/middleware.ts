/**
 * middleware.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Next.js Zero-Trust Edge Middleware — Ingress Validation, Strict CSP,
 * Role-Based Access Control, SubtleCrypto HMAC Session Verification (with key
 * rotation support), and CSRF Defense.
 *
 * Role Matrix:
 *  SUPER_ADMIN     → /admin/*, /pastor/*, /member/*, /event-manager/*
 *  ADMIN           → /admin/*, /pastor/*, /member/*, /event-manager/*
 *  PASTOR          → /pastor/*, /member/*
 *  EVENT_MANAGER   → /event-manager/*, /member/*
 *  FIELD_VOLUNTEER → /field-volunteer/*, /event-manager/*, /member/*
 *  MEMBER          → /member/* only
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  verifySessionAtEdge,
  SESSION_COOKIE_NAME,
  STRICT_SESSION_COOKIE_NAME,
} from '@/lib/edgeSession';

// ── Role Protected Prefixes ──────────────────────────────────────────────────
const ADMIN_PREFIXES = ['/admin'];
const PASTOR_PREFIXES = ['/pastor'];
const EVENT_MANAGER_PREFIXES = ['/event-manager', '/event-management'];
const FIELD_VOLUNTEER_PREFIXES = ['/field-volunteer'];
const MEMBER_PREFIXES = ['/member', '/church-member', '/memberships'];

// ── API Protected Prefixes ───────────────────────────────────────────────────
const ADMIN_API_PREFIXES = ['/api/admin'];
const PASTOR_API_PREFIXES = ['/api/pastor'];
const EVENT_MANAGER_API_PREFIXES = ['/api/event-manager'];
const FIELD_VOLUNTEER_API_PREFIXES = ['/api/field-volunteer'];
const MEMBER_API_PREFIXES = ['/api/member'];

// ── Public Paths ─────────────────────────────────────────────────────────────
const PUBLIC_PATHS = [
  '/login',
  '/admin/login',
  '/pastor/login',
  '/event-manager/login',
  '/register',
  '/forgot-password',
  '/api/auth',
  '/api/donations',
  '/api/sermons',
  '/api/events',
  '/api/contact',
  '/api/services',
  '/api/gallery',
  '/api/cms',
  '/api/health',
  '/api/ready',
  '/api/devtools',
  '/.well-known',
  '/health',
  '/_next',
  '/favicon',
  '/apple-icon',
  '/icon',
  '/sitemap',
  '/robots',
  '/llms.txt',
  '/llms',
];

// ── Webhook Exemptions for CSRF ──────────────────────────────────────────────
const WEBHOOK_PREFIXES = [
  '/api/donations/stripe/webhook',
  '/api/payments/webhook',
  '/api/webhooks/razorpay',
  '/api/webhooks/httpsms',
  '/api/google-event-trigger',
  '/api/donations/test-webhook',
];

const API_STRICT_CSP =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const AUTH_STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://apis.google.com https://*.firebaseapp.com https://accounts.google.com https://vercel.live",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
  "font-src 'self' https://fonts.gstatic.com https://assets.vercel.com",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com https://*.googleusercontent.com https://www.google-analytics.com",
  "connect-src 'self' https://*.neon.tech https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.firebaseapp.com https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com https://www.google-analytics.com https://vercel.live",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://accounts.google.com/o/oauth2/auth https://accounts.google.com/signin https://vercel.live",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p + '?')
  );
}

function isWebhookPath(pathname: string): boolean {
  return WEBHOOK_PREFIXES.some((w) => pathname.startsWith(w));
}

function isAuthPage(pathname: string): boolean {
  return (
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/register' ||
    pathname.startsWith('/register/') ||
    pathname === '/admin/login' ||
    pathname === '/pastor/login' ||
    pathname === '/event-manager/login' ||
    pathname === '/forgot-password'
  );
}

function isPrivatePath(pathname: string): boolean {
  return (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/member') ||
    pathname.startsWith('/pastor') ||
    pathname.startsWith('/event-manager') ||
    pathname.startsWith('/event-management') ||
    pathname.startsWith('/field-volunteer') ||
    pathname.startsWith('/portal-select') ||
    isAuthPage(pathname) ||
    pathname.startsWith('/api/')
  );
}

function applySecurityHeaders(res: NextResponse, pathname: string, isProd: boolean): NextResponse {
  if (isPrivatePath(pathname)) {
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  if (pathname.startsWith('/api/')) {
    res.headers.set('Content-Security-Policy', API_STRICT_CSP);
    res.headers.set('X-Frame-Options', 'DENY');
    res.headers.set('X-Content-Type-Options', 'nosniff');
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  } else if (isAuthPage(pathname)) {
    const csp = isProd ? `${AUTH_STRICT_CSP}; upgrade-insecure-requests` : AUTH_STRICT_CSP;
    res.headers.set('Content-Security-Policy', csp);
    res.headers.set('X-Frame-Options', 'DENY');
    res.headers.set('X-Content-Type-Options', 'nosniff');
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  }

  return res;
}

function purgeInvalidSessionCookies(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
  res.cookies.set(STRICT_SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // ── 1. HTTPS Enforcement in Production ────────────────────────────────────
  const isProd = process.env.NODE_ENV === 'production';
  const proto = req.headers.get('x-forwarded-proto');
  if (isProd && proto && proto !== 'https') {
    const httpsUrl = req.nextUrl.clone();
    httpsUrl.protocol = 'https:';
    return NextResponse.redirect(httpsUrl, 301);
  }

  // Always allow static files, well-known probes & next internals
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/.well-known/') ||
    pathname.includes('.')
  ) {
    return NextResponse.next();
  }

  // ── 2. Zero-Trust Edge Ingress Validation (before serverless invocation) ──
  const fullUrlLen = pathname.length + search.length;
  const decodedPath = (() => {
    try {
      return decodeURIComponent(pathname);
    } catch {
      return null;
    }
  })();

  if (
    decodedPath === null ||
    decodedPath.includes('\0') ||
    decodedPath.includes('..') ||
    (pathname.startsWith('/api/auth') && fullUrlLen > 2048) ||
    fullUrlLen > 4096
  ) {
    return applySecurityHeaders(
      NextResponse.json(
        { success: false, error: 'Malformed request URL rejected at Edge.', code: 'BAD_REQUEST' },
        { status: 400 }
      ),
      pathname,
      isProd
    );
  }

  const method = req.method.toUpperCase();
  const isStateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

  // Enforce strict JSON Content-Type and bounded payload sizes on mutating /api/auth/* routes
  if (
    pathname.startsWith('/api/auth/') &&
    ['POST', 'PUT', 'PATCH'].includes(method) &&
    pathname !== '/api/auth/_log'
  ) {
    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return applySecurityHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Unsupported Content-Type. Expected application/json.',
            code: 'UNSUPPORTED_MEDIA_TYPE',
          },
          { status: 415 }
        ),
        pathname,
        isProd
      );
    }

    const contentLengthRaw = req.headers.get('content-length');
    if (contentLengthRaw) {
      const contentLength = Number(contentLengthRaw);
      const maxAllowedBytes = pathname.startsWith('/api/auth/sync') ? 262_144 : 32_768;
      if (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > maxAllowedBytes) {
        return applySecurityHeaders(
          NextResponse.json(
            {
              success: false,
              error: 'Request payload exceeds maximum allowed boundary size.',
              code: 'PAYLOAD_TOO_LARGE',
            },
            { status: 413 }
          ),
          pathname,
          isProd
        );
      }
    }
  }

  if (pathname === '/admin/register' || pathname === '/admin/register/') {
    const target = req.nextUrl.clone();
    target.pathname = '/register';
    return NextResponse.redirect(target, 308);
  }

  // ── 3. CSRF Protection on State-Changing API Requests ──────────────────────
  if (isStateChanging && pathname.startsWith('/api/') && !isWebhookPath(pathname)) {
    const origin = req.headers.get('origin');
    const referer = req.headers.get('referer');
    const host = req.headers.get('host') || req.nextUrl.host;

    const isAllowedHost = (candidateHost: string) =>
      candidateHost === host ||
      candidateHost === 'kcmchurch.vercel.app' ||
      candidateHost.endsWith('.vercel.app') ||
      candidateHost.startsWith('localhost') ||
      candidateHost.startsWith('127.0.0.1');

    if (origin) {
      try {
        const originUrl = new URL(origin);
        if (!isAllowedHost(originUrl.host)) {
          return applySecurityHeaders(
            NextResponse.json(
              {
                success: false,
                error: 'Forbidden: Cross-site request forgery protection triggered.',
                code: 'CSRF_FORBIDDEN',
              },
              { status: 403 }
            ),
            pathname,
            isProd
          );
        }
      } catch {
        return applySecurityHeaders(
          NextResponse.json(
            { success: false, error: 'Forbidden: Malformed request origin.', code: 'CSRF_FORBIDDEN' },
            { status: 403 }
          ),
          pathname,
          isProd
        );
      }
    } else if (referer) {
      try {
        const refererUrl = new URL(referer);
        if (!isAllowedHost(refererUrl.host)) {
          return applySecurityHeaders(
            NextResponse.json(
              {
                success: false,
                error: 'Forbidden: Cross-site request forgery protection triggered.',
                code: 'CSRF_FORBIDDEN',
              },
              { status: 403 }
            ),
            pathname,
            isProd
          );
        }
      } catch {
        // Ignored if unparseable referer
      }
    }
  }

  // Validate Authorization Bearer header format if supplied on API routes
  const authHeader = req.headers.get('authorization') || '';
  if (pathname.startsWith('/api/') && authHeader) {
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!bearer || bearer.length < 10 || /\s/.test(bearer) || bearer.startsWith('session-token-')) {
      return applySecurityHeaders(
        NextResponse.json(
          { success: false, error: 'Malformed authorization token.', code: 'INVALID_AUTH_HEADER' },
          { status: 401 }
        ),
        pathname,
        isProd
      );
    }
  }

  // ── 4. SubtleCrypto Edge Session Verification (Zero DB Latency) ────────────
  const sessionCookie = req.cookies.get(SESSION_COOKIE_NAME)?.value || null;
  const verifiedSession = sessionCookie ? await verifySessionAtEdge(sessionCookie) : null;
  const hasInvalidSessionCookie = Boolean(sessionCookie && !verifiedSession);

  // Enforce fail-closed Secret Check in production even when unauthenticated
  if (!sessionCookie) {
    await verifySessionAtEdge(null);
  }

  const effectiveRole = verifiedSession?.role ?? null;
  const isAuthenticated = !!effectiveRole;
  const isSuperAdmin = effectiveRole === 'SUPER_ADMIN';
  const isAdminRole = effectiveRole === 'ADMIN' || isSuperAdmin;
  const isPastorRole = effectiveRole === 'PASTOR' || isAdminRole;
  const isEventManagerRole = effectiveRole === 'EVENT_MANAGER' || isAdminRole;
  const isVolunteerRole = effectiveRole === 'FIELD_VOLUNTEER' || isEventManagerRole;

  function redirectToLogin(next?: string) {
    const loginUrl = req.nextUrl.clone();
    if (next?.startsWith('/admin')) {
      loginUrl.pathname = '/admin/login';
      loginUrl.searchParams.delete('next');
    } else if (next?.startsWith('/pastor')) {
      loginUrl.pathname = '/pastor/login';
      loginUrl.searchParams.delete('next');
    } else if (next?.startsWith('/event-manager')) {
      loginUrl.pathname = '/event-manager/login';
      loginUrl.searchParams.delete('next');
    } else {
      loginUrl.pathname = '/login';
      if (next && next !== '/' && next !== '/login' && next !== '/register') {
        loginUrl.searchParams.set('next', next);
      }
    }
    const res = NextResponse.redirect(loginUrl);
    if (hasInvalidSessionCookie) {
      purgeInvalidSessionCookies(res);
    }
    return res;
  }

  function redirectToAuthorizedPortal() {
    const portalUrl = req.nextUrl.clone();
    if (isAdminRole) {
      portalUrl.pathname = '/admin/dashboard';
    } else if (effectiveRole === 'PASTOR') {
      portalUrl.pathname = '/pastor/main/dashboard';
    } else if (isVolunteerRole) {
      portalUrl.pathname = '/event-manager';
    } else {
      portalUrl.pathname = '/member';
    }
    return NextResponse.redirect(portalUrl);
  }

  function unauthorizedApiResponse(message = 'Authentication required. Please sign in.') {
    const res = NextResponse.json(
      { success: false, error: message, code: 'UNAUTHENTICATED' },
      { status: 401 }
    );
    if (hasInvalidSessionCookie) {
      purgeInvalidSessionCookies(res);
    }
    return applySecurityHeaders(res, pathname, isProd);
  }

  function forbiddenApiResponse(message: string) {
    return applySecurityHeaders(
      NextResponse.json({ success: false, error: message, code: 'FORBIDDEN' }, { status: 403 }),
      pathname,
      isProd
    );
  }

  // ── 5. Logged-In User Redirects on /login, /register, and portal logins ───
  const isAuthEntryPage =
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/admin/login' ||
    pathname === '/pastor/login' ||
    pathname === '/event-manager/login';

  if (isAuthenticated && isAuthEntryPage) {
    const nextParam = req.nextUrl.searchParams.get('next');
    if (nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//')) {
      if (nextParam.startsWith('/admin') && isAdminRole)
        return NextResponse.redirect(new URL(nextParam, req.url));
      if (nextParam.startsWith('/pastor') && isPastorRole)
        return NextResponse.redirect(new URL(nextParam, req.url));
      if (nextParam.startsWith('/event-manager') && isVolunteerRole)
        return NextResponse.redirect(new URL(nextParam, req.url));
      if (nextParam.startsWith('/member') && !isAdminRole && effectiveRole !== 'PASTOR') {
        return NextResponse.redirect(new URL(nextParam, req.url));
      }
    }
    return redirectToAuthorizedPortal();
  }

  // If public path, allow through with strict security + X-Robots-Tag headers applied
  if (isPublicPath(pathname)) {
    const res = NextResponse.next();
    if (hasInvalidSessionCookie && !pathname.startsWith('/api/auth/session')) {
      purgeInvalidSessionCookies(res);
    }
    return applySecurityHeaders(res, pathname, isProd);
  }

  // ── Root /pastor & /admin redirects ────────────────────────────────────────
  if (pathname === '/pastor' || pathname === '/pastor/') {
    if (!isAuthenticated) return redirectToLogin('/pastor/main/dashboard');
    if (!isPastorRole) return redirectToAuthorizedPortal();
    const target = req.nextUrl.clone();
    target.pathname = '/pastor/main/dashboard';
    return NextResponse.redirect(target);
  }

  if (pathname === '/admin' || pathname === '/admin/') {
    if (!isAuthenticated) return redirectToLogin('/admin/dashboard');
    if (!isAdminRole) return redirectToAuthorizedPortal();
    const target = req.nextUrl.clone();
    target.pathname = '/admin/dashboard';
    return NextResponse.redirect(target);
  }

  // ── Protected Page Guards ──────────────────────────────────────────────────
  if (ADMIN_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    if (!isAuthenticated) return redirectToLogin(pathname);
    if (!isAdminRole) return redirectToAuthorizedPortal();
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (PASTOR_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    if (!isAuthenticated) return redirectToLogin(pathname);
    if (!isPastorRole) return redirectToAuthorizedPortal();
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (EVENT_MANAGER_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    if (!isAuthenticated) return redirectToLogin(pathname);
    if (!isVolunteerRole) return redirectToAuthorizedPortal();
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (FIELD_VOLUNTEER_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    if (!isAuthenticated) return redirectToLogin(pathname);
    if (!isVolunteerRole) return redirectToAuthorizedPortal();
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (MEMBER_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    if (!isAuthenticated) return redirectToLogin(pathname);
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  // ── Protected API Guards ───────────────────────────────────────────────────
  if (ADMIN_API_PREFIXES.some((p) => pathname.startsWith(p))) {
    if (!isAuthenticated) return unauthorizedApiResponse();
    if (!isAdminRole) return forbiddenApiResponse('Access denied. Admin privileges required.');
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (PASTOR_API_PREFIXES.some((p) => pathname.startsWith(p))) {
    const isGetPublicPastorResource =
      req.method === 'GET' &&
      (pathname === '/api/pastor' ||
        pathname === '/api/pastor/' ||
        pathname.startsWith('/api/pastor/sermons') ||
        pathname.startsWith('/api/pastor/announcements'));

    if (!isGetPublicPastorResource) {
      if (!isAuthenticated) return unauthorizedApiResponse();
      const isSermonOrAnnouncementEndpoint =
        pathname.startsWith('/api/pastor/sermons') ||
        pathname.startsWith('/api/pastor/announcements') ||
        pathname.startsWith('/api/pastor/clear-seeded-sermons');
      const canAccess = isPastorRole || (isSermonOrAnnouncementEndpoint && isVolunteerRole);
      if (!canAccess) {
        return forbiddenApiResponse('Access denied. Pastor or Admin privileges required.');
      }
    }
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (EVENT_MANAGER_API_PREFIXES.some((p) => pathname.startsWith(p))) {
    if (!isAuthenticated) return unauthorizedApiResponse();
    if (!isVolunteerRole)
      return forbiddenApiResponse('Access denied. Event Management privileges required.');
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (FIELD_VOLUNTEER_API_PREFIXES.some((p) => pathname.startsWith(p))) {
    if (!isAuthenticated) return unauthorizedApiResponse();
    if (!isVolunteerRole)
      return forbiddenApiResponse('Access denied. Volunteer privileges required.');
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  if (MEMBER_API_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    if (hasInvalidSessionCookie) {
      return unauthorizedApiResponse('Invalid or expired session token.');
    }
    const hasBearerToken = authHeader.startsWith('Bearer ') && authHeader.length > 7;
    const isDevBypass =
      process.env.NODE_ENV !== 'production' && Boolean(process.env.NEXT_PUBLIC_DEV_AUTO_LOGIN);

    if (!isAuthenticated && !hasBearerToken && !isDevBypass) {
      return unauthorizedApiResponse();
    }
    return applySecurityHeaders(NextResponse.next(), pathname, isProd);
  }

  return applySecurityHeaders(NextResponse.next(), pathname, isProd);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|sitemap\\.xml|image-sitemap\\.xml|robots\\.txt|manifest\\.json|sw\\.js|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|woff|woff2|ttf|eot|mp4|webm|ogg|mp3|wav|pdf)$).*)',
  ],
};
