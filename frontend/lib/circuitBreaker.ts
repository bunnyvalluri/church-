/**
 * frontend/lib/circuitBreaker.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Production 3-State Circuit Breaker (CLOSED -> OPEN -> HALF_OPEN)
 * Protects external dependencies (Redis, PostgreSQL, OAuth providers, Email)
 * against cascading failures and enforces strict execution timeouts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { logger } from '@/lib/logger';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  /** Consecutive infrastructure failures before tripping to OPEN (default: 5). */
  failureThreshold?: number;
  /** Time in ms to keep circuit OPEN before probing HALF_OPEN (default: 20000). */
  cooldownMs?: number;
  /** Execution timeout in ms per operation (default: 5000). */
  timeoutMs?: number;
  /** Optional predicate; only errors returning true count toward tripping the breaker. */
  isFailure?: (err: unknown) => boolean;
}

interface BreakerRecord {
  state: CircuitState;
  failures: number;
  lastFailureAt: number;
  nextAttemptAt: number;
  halfOpenInFlight: boolean;
  lastErrorMessage?: string;
}

export class CircuitOpenError extends Error {
  public readonly circuitName: string;
  public readonly retryAfterMs: number;

  constructor(circuitName: string, retryAfterMs: number) {
    super(`Circuit breaker '${circuitName}' is OPEN. Retry in ${Math.ceil(retryAfterMs / 1000)}s.`);
    this.name = 'CircuitOpenError';
    this.circuitName = circuitName;
    this.retryAfterMs = retryAfterMs;
  }
}

export class CircuitTimeoutError extends Error {
  public readonly circuitName: string;
  public readonly timeoutMs: number;

  constructor(circuitName: string, timeoutMs: number) {
    super(`Dependency '${circuitName}' timed out after ${timeoutMs}ms.`);
    this.name = 'CircuitTimeoutError';
    this.circuitName = circuitName;
    this.timeoutMs = timeoutMs;
  }
}

const globalBreakers = globalThis as unknown as {
  __kcmCircuitBreakers?: Map<string, BreakerRecord>;
};

const registry: Map<string, BreakerRecord> =
  globalBreakers.__kcmCircuitBreakers ?? new Map<string, BreakerRecord>();

if (!globalBreakers.__kcmCircuitBreakers) {
  globalBreakers.__kcmCircuitBreakers = registry;
}

function getRecord(name: string): BreakerRecord {
  let rec = registry.get(name);
  if (!rec) {
    rec = {
      state: 'CLOSED',
      failures: 0,
      lastFailureAt: 0,
      nextAttemptAt: 0,
      halfOpenInFlight: false,
    };
    registry.set(name, rec);
  }
  return rec;
}

async function withTimeout<T>(name: string, promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return promise;

  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new CircuitTimeoutError(name, timeoutMs));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Executes an async operation guarded by a named circuit breaker and timeout.
 */
export async function executeWithCircuitBreaker<T>(
  name: string,
  operation: () => Promise<T>,
  options: CircuitBreakerOptions = {}
): Promise<T> {
  const failureThreshold = options.failureThreshold ?? 5;
  const cooldownMs = options.cooldownMs ?? 20_000;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const isFailure = options.isFailure ?? (() => true);

  const rec = getRecord(name);
  const now = Date.now();

  if (rec.state === 'OPEN') {
    if (now < rec.nextAttemptAt) {
      throw new CircuitOpenError(name, rec.nextAttemptAt - now);
    }
    // Transition OPEN -> HALF_OPEN for a single probe
    rec.state = 'HALF_OPEN';
    rec.halfOpenInFlight = false;
    logger.warn(`[CIRCUIT] Transitioned ${name} OPEN -> HALF_OPEN`, {
      component: 'CircuitBreaker',
      action: 'HALF_OPEN_PROBE',
    });
  }

  if (rec.state === 'HALF_OPEN') {
    if (rec.halfOpenInFlight) {
      throw new CircuitOpenError(name, Math.max(1000, cooldownMs / 2));
    }
    rec.halfOpenInFlight = true;
  }

  try {
    const result = await withTimeout(name, operation(), timeoutMs);

    if (rec.state !== 'CLOSED' || rec.failures > 0) {
      logger.info(`[CIRCUIT] Recovered ${name} -> CLOSED`, {
        component: 'CircuitBreaker',
        action: 'CIRCUIT_CLOSED',
        previousState: rec.state,
      });
    }

    rec.state = 'CLOSED';
    rec.failures = 0;
    rec.nextAttemptAt = 0;
    rec.halfOpenInFlight = false;
    rec.lastErrorMessage = undefined;
    return result;
  } catch (err) {
    rec.halfOpenInFlight = false;

    if (!isFailure(err)) {
      // Business / validation error — does not indicate downstream outage
      if (rec.state === 'HALF_OPEN') {
        rec.state = 'CLOSED';
        rec.failures = 0;
      }
      throw err;
    }

    rec.failures += 1;
    rec.lastFailureAt = Date.now();
    rec.lastErrorMessage = err instanceof Error ? err.message : String(err);

    if (rec.state === 'HALF_OPEN' || rec.failures >= failureThreshold) {
      rec.state = 'OPEN';
      rec.nextAttemptAt = Date.now() + cooldownMs;
      logger.error(`[CIRCUIT] Tripped ${name} -> OPEN`, {
        component: 'CircuitBreaker',
        action: 'CIRCUIT_OPENED',
        failures: rec.failures,
        cooldownMs,
        error: err instanceof Error ? err : { name: 'Error', message: String(err) },
      });
    }

    throw err;
  }
}

export function getCircuitSnapshot(): Record<
  string,
  {
    state: CircuitState;
    failures: number;
    retryAfterMs: number;
    lastErrorMessage?: string;
  }
> {
  const now = Date.now();
  const snapshot: Record<
    string,
    { state: CircuitState; failures: number; retryAfterMs: number; lastErrorMessage?: string }
  > = {};

  for (const [name, rec] of registry.entries()) {
    snapshot[name] = {
      state: rec.state,
      failures: rec.failures,
      retryAfterMs: rec.state === 'OPEN' ? Math.max(0, rec.nextAttemptAt - now) : 0,
      lastErrorMessage: rec.lastErrorMessage,
    };
  }
  return snapshot;
}

export function resetCircuitBreaker(name: string): void {
  registry.delete(name);
}
