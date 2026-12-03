/**
 * frontend/lib/session.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Production-Ready Dual-Layer Session Architecture for KCM Ministries.
 *
 * Security Features:
 *  1. Cryptographically unguessable 32-byte session secrets.
 *  2. Raw session tokens are NEVER stored in the database — only SHA-256 hashes.
 *  3. Automatic epoch-rotated HMAC-SHA256 keys (`v2.<kid>...`) + manual
 *     `SESSION_SECRET_PREVIOUS` rollover key ring for zero-downtime secret rotation.
 *  4. Authoritative PostgreSQL session tracking with instant revocation & TTL,
 *     supporting atomic creation inside `Serializable` transactions.
 *  5. Asynchronous telemetry logging to MongoDB Atlas (non-blocking).
 *  6. HttpOnly=true, Secure=true (in prod), SameSite=Lax (`kcm_session`) +
 *     SameSite=Strict (`kcm_session_strict`), Path=/ cookies.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { Prisma, UserRole } from '@/prisma/generated/client';
import {
  getMasterSessionSecret,
  getCurrentRotationEpoch,
  getEpochKid,
  parseSessionToken,
  getVerificationCandidateSecrets,
} from '@/lib/sessionKeys';

export const SESSION_COOKIE_NAME = 'kcm_session';
export const STRICT_SESSION_COOKIE_NAME = 'kcm_session_strict';
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

// Re-export fail-closed master secret resolver
export function getSessionSecret(): string {
  return getMasterSessionSecret();
}

// ── Anonymized Hashes for Security Forensics ─────────────────────────────────
export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return crypto.createHash('sha256').update(ip.trim()).digest('hex');
}

export function hashUserAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  return crypto.createHash('sha256').update(ua.trim()).digest('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function deriveNodeRotatedKey(masterSecret: string, kid: string): string {
  return crypto
    .createHmac('sha256', masterSecret)
    .update(`kcm-session-key:${kid}`)
    .digest('hex');
}

function signHmacWithSecret(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

// ── HMAC Signature Generation & Verification ─────────────────────────────────
export function signPayload(payload: string): string {
  const secret = getMasterSessionSecret();
  return signHmacWithSecret(payload, secret);
}

export function verifyHmacSignature(payload: string, signature: string, secret = getMasterSessionSecret()): boolean {
  const expected = signHmacWithSecret(payload, secret);
  if (expected.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export function signRotatedSessionToken(
  sessionId: string,
  rawSecret: string,
  role: string,
  expiresAtMs: number
): string {
  const master = getMasterSessionSecret();
  const kid = getEpochKid(getCurrentRotationEpoch());
  const derivedKey = deriveNodeRotatedKey(master, kid);
  const signaturePayload = `v2.${kid}.${sessionId}.${rawSecret}.${role}.${expiresAtMs}`;
  const signature = signHmacWithSecret(signaturePayload, derivedKey);
  return `${signaturePayload}.${signature}`;
}

export async function verifySessionTokenSignature(
  tokenString: string | null | undefined
): Promise<ReturnType<typeof parseSessionToken>> {
  const parsed = parseSessionToken(tokenString);
  if (!parsed) return null;

  const now = Date.now();
  if (now > parsed.expiresAtMs) return null;

  const candidateSecrets = await getVerificationCandidateSecrets(parsed, now);
  for (const candidate of candidateSecrets) {
    if (verifyHmacSignature(parsed.signaturePayload, parsed.signature, candidate)) {
      return parsed;
    }
  }
  return null;
}

// ── Types ───────────────────────────────────────────────────────────────────
export interface SessionUser {
  uid: string;
  email: string;
  name?: string | null;
  image?: string | null;
  role: UserRole;
  sessionId: string;
}

export interface SessionCreationOptions {
  ip?: string | null;
  userAgent?: string | null;
  isHttps?: boolean;
  /** Optional Prisma transaction client so session creation is atomic with login/signup. */
  tx?: Prisma.TransactionClient;
}

// ── Asynchronous Telemetry to MongoDB Atlas (Non-Blocking) ───────────────────
async function logSessionTelemetry(
  action: 'SESSION_CREATED' | 'SESSION_REVOKED' | 'SESSION_EXPIRED',
  actorId: string,
  actorRole: string,
  ipHash?: string | null,
  metadata?: Record<string, any>
) {
  try {
    const { getMongoDb } = await import('@/lib/mongodb/client');
    const db = await getMongoDb();
    if (!db) return;

    db.collection('audit_events')
      .insertOne({
        eventId: `sess_evt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
        actorId,
        actorRole,
        action,
        resource: 'session',
        metadata: metadata || {},
        ipHash: ipHash || null,
        createdAt: new Date(),
      })
      .catch(() => {});
  } catch {
    // Graceful degradation: never block application operations if MongoDB is offline
  }
}

// ── Session Creation ─────────────────────────────────────────────────────────
/**
 * Creates a server-side session in PostgreSQL, hashes the token,
 * signs the rotated v2 cookie payload, and returns the signed token.
 */
export async function createServerSession(
  userId: string,
  role: UserRole,
  options: SessionCreationOptions = {}
): Promise<{ token: string; expiresAt: Date; sessionId: string }> {
  const rawSecret = crypto.randomBytes(32).toString('hex');
  const sessionTokenHash = hashSessionToken(rawSecret);

  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  const ipHash = hashIp(options.ip);
  const userAgentHash = hashUserAgent(options.userAgent);
  const db = options.tx ?? prisma;

  const session = await db.session.create({
    data: {
      userId,
      sessionTokenHash,
      role,
      expiresAt,
      ipHash,
      userAgentHash,
    },
    select: { id: true, userId: true, role: true, expiresAt: true },
  });

  const token = signRotatedSessionToken(
    session.id,
    rawSecret,
    role,
    expiresAt.getTime()
  );

  logSessionTelemetry('SESSION_CREATED', userId, role, ipHash, { sessionId: session.id });

  return {
    token,
    expiresAt,
    sessionId: session.id,
  };
}

// ── Session Verification (Server-Side with Database Lookup) ──────────────────
/**
 * Verifies the signed session cookie (v2 rotated or v1 legacy) against PostgreSQL.
 * Ensures the session has not been revoked, has not expired,
 * and syncs latest role from the user record.
 */
export async function verifyServerSession(
  tokenString: string | null | undefined
): Promise<SessionUser | null> {
  const parsed = await verifySessionTokenSignature(tokenString);
  if (!parsed) return null;

  try {
    const sessionTokenHash = hashSessionToken(parsed.rawSecret);
    const dbSession = await prisma.session.findUnique({
      where: { sessionTokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            image: true,
            role: true,
          },
        },
      },
    });

    if (!dbSession) return null;
    if (dbSession.revokedAt) return null;
    if (dbSession.expiresAt.getTime() <= Date.now()) return null;
    if (!dbSession.user) return null;

    const user = dbSession.user;

    if (dbSession.role !== user.role) {
      prisma.session
        .update({
          where: { id: dbSession.id },
          data: { role: user.role },
        })
        .catch(() => {});
    }

    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    if (dbSession.lastActivityAt < fifteenMinutesAgo) {
      prisma.session
        .update({
          where: { id: dbSession.id },
          data: { lastActivityAt: new Date() },
        })
        .catch(() => {});
    }

    return {
      uid: user.id,
      email: user.email,
      name: user.name,
      image: user.image,
      role: user.role,
      sessionId: dbSession.id,
    };
  } catch (err) {
    console.error('[SESSION] Verification database error:', err);
    return null;
  }
}

// ── Session Revocation ───────────────────────────────────────────────────────
export async function revokeServerSession(sessionId: string): Promise<boolean> {
  try {
    const session = await prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
      select: { id: true, userId: true, role: true },
    });

    logSessionTelemetry('SESSION_REVOKED', session.userId, session.role, null, { sessionId });
    return true;
  } catch (err) {
    console.warn('[SESSION] Session revocation error:', err);
    return false;
  }
}

export async function revokeSessionByToken(tokenString: string | null | undefined): Promise<boolean> {
  const parsed = parseSessionToken(tokenString);
  if (!parsed) return false;
  return revokeServerSession(parsed.sessionId);
}

export async function revokeAllUserSessions(userId: string): Promise<number> {
  try {
    const result = await prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    logSessionTelemetry('SESSION_REVOKED', userId, 'ALL', null, {
      revokedCount: result.count,
    });
    return result.count;
  } catch (err) {
    console.warn('[SESSION] Revoke all user sessions error:', err);
    return 0;
  }
}

// ── Cookie Management Helpers ────────────────────────────────────────────────
/**
 * Attaches secure session cookies:
 *  - `kcm_session`: HttpOnly, Secure (in prod), SameSite=Lax (navigation & OAuth flows)
 *  - `kcm_session_strict`: HttpOnly, Secure (in prod), SameSite=Strict (strict CSRF binding)
 */
export function attachSessionCookie(
  response: NextResponse,
  token: string,
  isHttps = process.env.NODE_ENV === 'production'
): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  const parsed = parseSessionToken(token);
  const strictValue = parsed ? `${parsed.sessionId}.${parsed.kid || 'v1'}` : '1';
  response.cookies.set(STRICT_SESSION_COOKIE_NAME, strictValue, {
    path: '/',
    httpOnly: true,
    secure: isHttps,
    sameSite: 'strict',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function removeSessionCookie(
  response: NextResponse,
  isHttps = process.env.NODE_ENV === 'production'
): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    path: '/',
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    maxAge: 0,
  });

  response.cookies.set(STRICT_SESSION_COOKIE_NAME, '', {
    path: '/',
    httpOnly: true,
    secure: isHttps,
    sameSite: 'strict',
    maxAge: 0,
  });

  // Purge deprecated client-side presence cookies
  response.cookies.set('__kcm_session_uid', '', { path: '/', maxAge: 0 });
  response.cookies.set('__kcm_session_role', '', { path: '/', maxAge: 0 });
}

export function extractTokenFromRequest(req: Request): string | null {
  const cookieHeader = req.headers.get('cookie') || '';
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export async function getSessionFromRequest(req: Request): Promise<SessionUser | null> {
  const token = extractTokenFromRequest(req);
  return verifyServerSession(token);
}
