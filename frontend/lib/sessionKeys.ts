/**
 * frontend/lib/sessionKeys.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Edge- & Node-compatible Session Key Ring & Token Parser with Automatic
 * Zero-Downtime Secret Rotation.
 *
 * Key Ring Strategy:
 *  1. `SESSION_SECRET` is REQUIRED in production (throws immediately if unset).
 *  2. Supports explicit manual zero-downtime key rotation via
 *     `SESSION_SECRET_PREVIOUS` (comma-separated legacy secrets accepted during
 *     verification while new tokens sign exclusively with the latest key).
 *  3. Supports automatic deterministic time-bucket subkey derivation
 *     (`v2.<kid>.<sessionId>.<rawSecret>.<role>.<expiresAtMs>.<sig>`)
 *     using Web Crypto HMAC-SHA256 so Edge Middleware and Serverless API routes
 *     derive identical rotated subkeys with zero DB/Redis round trips.
 *  4. Also verifies legacy/test 5-part tokens (`<sessionId>.<rawSecret>.<role>.<expiresAtMs>.<sig>`).
 * ─────────────────────────────────────────────────────────────────────────────
 */

const DEFAULT_ROTATION_DAYS = 7;

export interface ParsedSessionToken {
  version: 'v1' | 'v2';
  kid: string | null;
  sessionId: string;
  rawSecret: string;
  role: string;
  expiresAtMs: number;
  signaturePayload: string;
  signature: string;
}

export function getMasterSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret) {
    return secret;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET environment variable must be set in production.');
  }

  const devFallbackSecret = (process.env.NEXTAUTH_SECRET || process.env.JWT_SECRET)?.trim();
  if (devFallbackSecret) {
    return devFallbackSecret;
  }

  throw new Error('SESSION_SECRET environment variable is not configured.');
}

export function getPreviousMasterSecrets(): string[] {
  const raw = process.env.SESSION_SECRET_PREVIOUS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function getRotationWindowMs(): number {
  const days = Number(process.env.SESSION_ROTATION_DAYS || DEFAULT_ROTATION_DAYS);
  const validDays = Number.isFinite(days) && days >= 1 ? days : DEFAULT_ROTATION_DAYS;
  return validDays * 24 * 60 * 60 * 1000;
}

export function getCurrentRotationEpoch(nowMs = Date.now()): number {
  return Math.floor(nowMs / getRotationWindowMs());
}

export function getEpochKid(epoch: number): string {
  return `k${epoch}`;
}

/**
 * Parses either a v2 rotated token (7 segments) or v1 5-segment token.
 */
export function parseSessionToken(tokenString: string | null | undefined): ParsedSessionToken | null {
  if (!tokenString || typeof tokenString !== 'string') return null;
  if (tokenString.length > 1024) return null;

  const parts = tokenString.split('.');

  if (parts.length === 7 && parts[0] === 'v2') {
    const [, kid, sessionId, rawSecret, role, expiresAtMsStr, signature] = parts;
    if (!kid || !sessionId || !rawSecret || !role || !expiresAtMsStr || !signature) return null;
    const expiresAtMs = parseInt(expiresAtMsStr, 10);
    if (isNaN(expiresAtMs)) return null;

    return {
      version: 'v2',
      kid,
      sessionId,
      rawSecret,
      role: role.toUpperCase(),
      expiresAtMs,
      signaturePayload: `v2.${kid}.${sessionId}.${rawSecret}.${role}.${expiresAtMsStr}`,
      signature,
    };
  }

  if (parts.length === 5) {
    const [sessionId, rawSecret, role, expiresAtMsStr, signature] = parts;
    if (!sessionId || !rawSecret || !role || !expiresAtMsStr || !signature) return null;
    const expiresAtMs = parseInt(expiresAtMsStr, 10);
    if (isNaN(expiresAtMs)) return null;

    return {
      version: 'v1',
      kid: null,
      sessionId,
      rawSecret,
      role: role.toUpperCase(),
      expiresAtMs,
      signaturePayload: `${sessionId}.${rawSecret}.${role}.${expiresAtMsStr}`,
      signature,
    };
  }

  return null;
}

/**
 * Derives a rotated signing key from a master secret + key ID using SubtleCrypto.
 */
export async function deriveSubtleRotatedKey(masterSecret: string, kid: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable in this runtime.');
  }
  const encoder = new TextEncoder();
  const key = await subtle.importKey(
    'raw',
    encoder.encode(masterSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const derivedBuf = await subtle.sign('HMAC', key, encoder.encode(`kcm-session-key:${kid}`));
  const bytes = new Uint8Array(derivedBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Builds candidate HMAC secrets to validate a parsed token across current/previous
 * rotation epochs and manual SESSION_SECRET_PREVIOUS rollover keys.
 */
export async function getVerificationCandidateSecrets(
  parsed: ParsedSessionToken,
  nowMs = Date.now()
): Promise<string[]> {
  const master = getMasterSessionSecret();
  const previousMasters = getPreviousMasterSecrets();
  const allMasters = [master, ...previousMasters];

  const candidates: string[] = [];

  if (parsed.version === 'v2' && parsed.kid) {
    const currentEpoch = getCurrentRotationEpoch(nowMs);
    const allowedKids = new Set([getEpochKid(currentEpoch), getEpochKid(currentEpoch - 1)]);

    // Only accept current or immediately preceding rotation epoch keys
    if (allowedKids.has(parsed.kid)) {
      for (const m of allMasters) {
        candidates.push(await deriveSubtleRotatedKey(m, parsed.kid));
      }
    }
  } else {
    // Legacy/test 5-part format: allow current & previous master secrets
    for (const m of allMasters) {
      candidates.push(m);
    }
  }

  return candidates;
}
