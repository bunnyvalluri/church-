/**
 * frontend/lib/rateLimit.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Distributed Token Bucket + Sliding Window Log Rate Limiter
 *
 * Features:
 *  1. Supports distributed Redis (`UPSTASH_REDIS_REST_URL` / `REDIS_REST_URL`
 *     or `REDIS_URL`) using an atomic Lua script combining:
 *       - Token Bucket burst control
 *       - Sliding Window Log (ZSET) exact request timestamp tracking
 *  2. Protected by the `cache:redis` Circuit Breaker so Redis outages fail
 *     gracefully to an in-memory LRU Token-Bucket + Sliding-Window fallback.
 *  3. Standardized HTTP 429 JSON responses with `Retry-After`, `retryAfterSeconds`,
 *     `retryAt`, and RFC-aligned `X-RateLimit-*` headers.
 *  4. Preserves synchronous `isRateLimited` / `rateLimitHeaders` for legacy routes.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { NextResponse } from 'next/server';
import { LRUCache } from '@/lib/lruCache';
import { executeWithCircuitBreaker } from '@/lib/circuitBreaker';
import { executeRedisCommands } from '@/lib/redisResp';
import { reportDependencyFailure } from '@/lib/monitoring';
import { getClientIp } from '@/lib/apiResponse';

type RateEntry = { count: number; lastReset: number };

// Legacy synchronous LRU store (capped at 5,000 IPs)
const store = new LRUCache<string, RateEntry>(5000);

// In-memory distributed fallback store holding Token Bucket + Sliding Window Log
interface LocalBucketWindowEntry {
  tokens: number;
  lastRefillMs: number;
  timestamps: number[];
}
const fallbackBucketStore = new LRUCache<string, LocalBucketWindowEntry>(10_000);

export interface RateLimitOptions {
  windowMs: number; // time window in ms
  maxRequests: number; // max requests per window
}

export interface DistributedRateLimitOptions extends RateLimitOptions {
  /** Token bucket burst capacity (defaults to maxRequests). */
  capacity?: number;
  /** Logical scope prefix (e.g. 'auth:login', 'auth:register'). */
  scope?: string;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
  windowMs: number;
  backend: 'redis-rest' | 'redis-tcp' | 'memory-fallback';
}

export const AUTH_RATE_LIMITS = {
  login: { scope: 'auth:login', windowMs: 60_000, maxRequests: 10, capacity: 10 },
  register: { scope: 'auth:register', windowMs: 60_000, maxRequests: 10, capacity: 10 },
  google: { scope: 'auth:google', windowMs: 60_000, maxRequests: 10, capacity: 10 },
  sync: { scope: 'auth:sync', windowMs: 60_000, maxRequests: 10, capacity: 10 },
  forgotPassword: { scope: 'auth:forgot', windowMs: 60_000, maxRequests: 5, capacity: 5 },
  session: { scope: 'auth:session', windowMs: 60_000, maxRequests: 60, capacity: 60 },
} as const;

/**
 * Atomic Lua script executing BOTH:
 *  - Token Bucket (KEYS[1])
 *  - Sliding Window Log ZSET (KEYS[2])
 * Returns: { allowed (1|0), remaining, retryAfterMs, resetAtMs }
 */
const TOKEN_BUCKET_SLIDING_WINDOW_LUA = `
local bucketKey = KEYS[1]
local windowKey = KEYS[2]

local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxRequests = tonumber(ARGV[3])
local capacity = tonumber(ARGV[4])
local refillPerMs = capacity / windowMs
local memberId = ARGV[5]

-- 1. Sliding window log eviction & count
local windowStart = now - windowMs
redis.call('ZREMRANGEBYSCORE', windowKey, '-inf', windowStart)
local windowCount = redis.call('ZCARD', windowKey)

-- 2. Token bucket refill
local bucket = redis.call('HMGET', bucketKey, 'tokens', 'lastRefill')
local tokens = tonumber(bucket[1])
local lastRefill = tonumber(bucket[2])
if tokens == nil or lastRefill == nil then
  tokens = capacity
  lastRefill = now
else
  local elapsed = math.max(0, now - lastRefill)
  tokens = math.min(capacity, tokens + (elapsed * refillPerMs))
  lastRefill = now
end

-- 3. Evaluate both sliding window & token bucket
local allowed = 0
local retryAfterMs = 0
if windowCount < maxRequests and tokens >= 1 then
  allowed = 1
  tokens = tokens - 1
  redis.call('ZADD', windowKey, now, memberId)
  windowCount = windowCount + 1
else
  local oldest = redis.call('ZRANGE', windowKey, 0, 0, 'WITHSCORES')
  local windowRetryMs = 1000
  if oldest and oldest[2] then
    windowRetryMs = math.max(1000, (tonumber(oldest[2]) + windowMs) - now)
  end
  local tokenRetryMs = 0
  if tokens < 1 then
    tokenRetryMs = math.ceil((1 - tokens) / refillPerMs)
  end
  retryAfterMs = math.max(windowRetryMs, tokenRetryMs)
end

redis.call('HMSET', bucketKey, 'tokens', tostring(tokens), 'lastRefill', tostring(lastRefill))
redis.call('PEXPIRE', bucketKey, windowMs * 2)
redis.call('PEXPIRE', windowKey, windowMs)

local remainingWindow = math.max(0, maxRequests - windowCount)
local remainingTokens = math.max(0, math.floor(tokens))
local remaining = math.min(remainingWindow, remainingTokens)
local resetAtMs = now + windowMs

return { allowed, remaining, retryAfterMs, resetAtMs }
`;

function checkInMemoryDualLimiter(
  compositeKey: string,
  opts: DistributedRateLimitOptions
): RateLimitCheckResult {
  const now = Date.now();
  const capacity = opts.capacity ?? opts.maxRequests;
  const refillPerMs = capacity / opts.windowMs;

  let entry = fallbackBucketStore.get(compositeKey);
  if (!entry) {
    entry = { tokens: capacity, lastRefillMs: now, timestamps: [] };
  }

  // Evict expired timestamps from sliding window log
  const windowStart = now - opts.windowMs;
  entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);

  // Refill token bucket
  const elapsed = Math.max(0, now - entry.lastRefillMs);
  entry.tokens = Math.min(capacity, entry.tokens + elapsed * refillPerMs);
  entry.lastRefillMs = now;

  let allowed = false;
  let retryAfterMs = 0;

  if (entry.timestamps.length < opts.maxRequests && entry.tokens >= 1) {
    allowed = true;
    entry.tokens -= 1;
    entry.timestamps.push(now);
  } else {
    const oldestTs = entry.timestamps[0];
    const windowRetryMs = oldestTs ? Math.max(1000, oldestTs + opts.windowMs - now) : 1000;
    const tokenRetryMs = entry.tokens < 1 ? Math.ceil((1 - entry.tokens) / refillPerMs) : 0;
    retryAfterMs = Math.max(windowRetryMs, tokenRetryMs);
  }

  fallbackBucketStore.put(compositeKey, entry);

  const remainingWindow = Math.max(0, opts.maxRequests - entry.timestamps.length);
  const remainingTokens = Math.max(0, Math.floor(entry.tokens));
  const remaining = Math.min(remainingWindow, remainingTokens);
  const resetAtMs = entry.timestamps[0] ? entry.timestamps[0] + opts.windowMs : now + opts.windowMs;

  return {
    allowed,
    limit: opts.maxRequests,
    remaining,
    resetAtMs,
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(retryAfterMs / 1000)),
    windowMs: opts.windowMs,
    backend: 'memory-fallback',
  };
}

async function evalRedisRest(
  restUrl: string,
  restToken: string,
  bucketKey: string,
  windowKey: string,
  opts: DistributedRateLimitOptions
): Promise<RateLimitCheckResult> {
  const now = Date.now();
  const capacity = opts.capacity ?? opts.maxRequests;
  const memberId = `${now}-${Math.random().toString(36).slice(2, 10)}`;

  const endpoint = `${restUrl.replace(/\/+$/, '')}/eval`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 900);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${restToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        TOKEN_BUCKET_SLIDING_WINDOW_LUA,
        2,
        bucketKey,
        windowKey,
        now,
        opts.windowMs,
        opts.maxRequests,
        capacity,
        memberId,
      ]),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Redis REST EVAL returned HTTP ${res.status}`);
    }

    const body = (await res.json()) as { result?: unknown[]; error?: string };
    if (body.error || !Array.isArray(body.result) || body.result.length < 4) {
      throw new Error(body.error || 'Malformed Redis REST EVAL response');
    }

    const [allowedRaw, remainingRaw, retryAfterMsRaw, resetAtMsRaw] = body.result.map(Number);
    const allowed = allowedRaw === 1;

    return {
      allowed,
      limit: opts.maxRequests,
      remaining: Math.max(0, remainingRaw),
      resetAtMs: resetAtMsRaw || now + opts.windowMs,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(retryAfterMsRaw / 1000)),
      windowMs: opts.windowMs,
      backend: 'redis-rest',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function evalRedisTcp(
  redisUrl: string,
  bucketKey: string,
  windowKey: string,
  opts: DistributedRateLimitOptions
): Promise<RateLimitCheckResult> {
  const now = Date.now();
  const capacity = opts.capacity ?? opts.maxRequests;
  const memberId = `${now}-${Math.random().toString(36).slice(2, 10)}`;

  const [evalRes] = await executeRedisCommands(
    redisUrl,
    [
      [
        'EVAL',
        TOKEN_BUCKET_SLIDING_WINDOW_LUA,
        2,
        bucketKey,
        windowKey,
        now,
        opts.windowMs,
        opts.maxRequests,
        capacity,
        memberId,
      ],
    ],
    900
  );

  if (!Array.isArray(evalRes) || evalRes.length < 4) {
    throw new Error('Malformed Redis TCP EVAL response');
  }

  const [allowedRaw, remainingRaw, retryAfterMsRaw, resetAtMsRaw] = evalRes.map(Number);
  const allowed = allowedRaw === 1;

  return {
    allowed,
    limit: opts.maxRequests,
    remaining: Math.max(0, remainingRaw),
    resetAtMs: resetAtMsRaw || now + opts.windowMs,
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(retryAfterMsRaw / 1000)),
    windowMs: opts.windowMs,
    backend: 'redis-tcp',
  };
}

/**
 * Distributed rate-limit check protected by Circuit Breaker.
 * Automatically uses Redis REST or Redis TCP if configured, and falls back
 * gracefully to an in-memory Token-Bucket + Sliding-Window limiter if Redis is absent/down.
 */
export async function checkDistributedRateLimit(
  identifier: string,
  opts: DistributedRateLimitOptions
): Promise<RateLimitCheckResult> {
  const scope = opts.scope || 'global';
  const compositeKey = `${scope}:${identifier}`;
  const bucketKey = `kcm:rl:bucket:${compositeKey}`;
  const windowKey = `kcm:rl:sw:${compositeKey}`;

  const restUrl =
    process.env.UPSTASH_REDIS_REST_URL?.trim() || process.env.REDIS_REST_URL?.trim();
  const restToken =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || process.env.REDIS_REST_TOKEN?.trim();
  const tcpUrl = process.env.REDIS_URL?.trim();

  if (restUrl && restToken) {
    try {
      return await executeWithCircuitBreaker(
        'cache:redis',
        () => evalRedisRest(restUrl, restToken, bucketKey, windowKey, opts),
        { failureThreshold: 3, cooldownMs: 30_000, timeoutMs: 1_200 }
      );
    } catch (err) {
      reportDependencyFailure(err, {
        component: 'DistributedRateLimiter',
        action: 'REDIS_REST_FALLBACK',
        dependency: 'redis-rest',
        metadata: { scope },
      }).catch(() => {});
    }
  } else if (tcpUrl && (tcpUrl.startsWith('redis://') || tcpUrl.startsWith('rediss://'))) {
    try {
      return await executeWithCircuitBreaker(
        'cache:redis',
        () => evalRedisTcp(tcpUrl, bucketKey, windowKey, opts),
        { failureThreshold: 3, cooldownMs: 30_000, timeoutMs: 1_200 }
      );
    } catch (err) {
      reportDependencyFailure(err, {
        component: 'DistributedRateLimiter',
        action: 'REDIS_TCP_FALLBACK',
        dependency: 'redis-tcp',
        metadata: { scope },
      }).catch(() => {});
    }
  }

  return checkInMemoryDualLimiter(compositeKey, opts);
}

/**
 * Convenience helper for auth routes: extracts IP and enforces distributed rate limiting.
 */
export async function checkAuthRateLimit(
  req: Request,
  endpoint: keyof typeof AUTH_RATE_LIMITS
): Promise<RateLimitCheckResult> {
  const ip = getClientIp(req);
  const config = AUTH_RATE_LIMITS[endpoint];
  return checkDistributedRateLimit(ip, config);
}

export function buildRateLimitHeaders(result: RateLimitCheckResult): Record<string, string> {
  const windowSec = Math.max(1, Math.ceil(result.windowMs / 1000));
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetAtMs / 1000)),
    'X-RateLimit-Policy': `${result.limit};w=${windowSec};burst=${result.limit}`,
    'X-RateLimit-Backend': result.backend,
  };

  if (!result.allowed) {
    headers['Retry-After'] = String(result.retryAfterSeconds);
  }
  return headers;
}

export function createRateLimitExceededResponse(
  result: RateLimitCheckResult,
  message?: string
): NextResponse {
  const retryAt = new Date(Date.now() + result.retryAfterSeconds * 1000).toISOString();
  return NextResponse.json(
    {
      success: false,
      error:
        message ||
        `Too many requests. Please wait ${result.retryAfterSeconds} seconds before trying again.`,
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSeconds: result.retryAfterSeconds,
      retryAt,
    },
    {
      status: 429,
      headers: buildRateLimitHeaders(result),
    }
  );
}

// ── Legacy Synchronous Helpers (preserved for existing non-auth routes) ──────
export function isRateLimited(ip: string, opts: RateLimitOptions): boolean {
  const now = Date.now();
  const entry = store.get(ip);

  if (!entry || now - entry.lastReset > opts.windowMs) {
    store.put(ip, { count: 1, lastReset: now });
    return false;
  }

  if (entry.count >= opts.maxRequests) return true;

  entry.count += 1;
  store.put(ip, entry);
  return false;
}

export function rateLimitHeaders(ip: string, opts: RateLimitOptions) {
  const entry = store.get(ip);
  const remaining = entry ? Math.max(0, opts.maxRequests - entry.count) : opts.maxRequests;
  const resetEpochSec = entry
    ? Math.ceil((entry.lastReset + opts.windowMs) / 1000)
    : Math.ceil((Date.now() + opts.windowMs) / 1000);

  return {
    'X-RateLimit-Limit': String(opts.maxRequests),
    'X-RateLimit-Remaining': String(remaining),
    'X-RateLimit-Reset': String(resetEpochSec),
  };
}

export function getRateLimitStatus(ip: string, opts: RateLimitOptions) {
  const entry = store.get(ip);
  if (!entry || Date.now() - entry.lastReset > opts.windowMs) {
    return { limited: false, remaining: opts.maxRequests, resetIn: opts.windowMs };
  }
  const remaining = Math.max(0, opts.maxRequests - entry.count);
  const resetIn = Math.max(0, opts.windowMs - (Date.now() - entry.lastReset));
  return { limited: remaining === 0, remaining, resetIn };
}
