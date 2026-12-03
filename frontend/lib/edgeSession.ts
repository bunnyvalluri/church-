/**
 * frontend/lib/edgeSession.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Edge-compatible session token verification for Next.js Edge Middleware.
 * Uses the standard Web Crypto API (crypto.subtle) with 0ms latency and no DB overhead.
 * Supports automatic epoch secret rotation + SESSION_SECRET_PREVIOUS key ring.
 * Companion cookie parameters: httpOnly: true, secure: true, sameSite: 'lax' / 'strict'.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  getMasterSessionSecret,
  parseSessionToken,
  getVerificationCandidateSecrets,
} from '@/lib/sessionKeys';

export const SESSION_COOKIE_NAME = 'kcm_session';
export const STRICT_SESSION_COOKIE_NAME = 'kcm_session_strict';
export const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface EdgeSessionPayload {
  sessionId: string;
  role: string;
  expiresAtMs: number;
  kid: string | null;
}

// Convert base64url string to Uint8Array
function base64UrlToUint8Array(base64Url: string): Uint8Array {
  let base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Verifies the cryptographic HMAC-SHA256 signature of a session token at the Edge.
 * Runs in pure Web Crypto API (crypto.subtle) without Node.js or DB dependencies.
 */
export async function verifySessionAtEdge(
  tokenString: string | null | undefined
): Promise<EdgeSessionPayload | null> {
  // Enforce fail-closed secret check outside try/catch so missing SESSION_SECRET throws loudly in prod
  getMasterSessionSecret();

  const parsed = parseSessionToken(tokenString);
  if (!parsed) return null;

  // 1. Check expiration timestamp first (fastest check)
  const now = Date.now();
  if (now > parsed.expiresAtMs) {
    return null;
  }

  try {
    const encoder = new TextEncoder();
    const payloadData = encoder.encode(parsed.signaturePayload);
    const signatureData = base64UrlToUint8Array(parsed.signature);
    const candidateSecrets = await getVerificationCandidateSecrets(parsed, now);

    for (const secret of candidateSecrets) {
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify']
      );

      const isValid = await crypto.subtle.verify(
        'HMAC',
        cryptoKey,
        signatureData as unknown as BufferSource,
        payloadData as unknown as BufferSource
      );

      if (isValid) {
        return {
          sessionId: parsed.sessionId,
          role: parsed.role,
          expiresAtMs: parsed.expiresAtMs,
          kid: parsed.kid,
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}
