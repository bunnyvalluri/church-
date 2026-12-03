/**
 * frontend/lib/monitoring.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Enriched Monitoring & Incident Telemetry Pipeline
 * - Redacts sensitive fields before logging or transmitting.
 * - Emits structured JSON logs (Loki / stdout).
 * - Mirrors enriched incident payloads asynchronously to MongoDB Atlas
 *   (`system_events` / `audit_events`) and an optional external webhook.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { logger } from '@/lib/logger';
import { CircuitOpenError, CircuitTimeoutError } from '@/lib/circuitBreaker';

export interface MonitoringContext {
  component: string;
  action: string;
  correlationId?: string;
  path?: string;
  userId?: string;
  ipHash?: string | null;
  dependency?: string;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'confirmpassword',
  'token',
  'idtoken',
  'accesstoken',
  'credential',
  'secret',
  'authorization',
  'cookie',
  'set-cookie',
]);

export function redactSensitiveMetadata(
  input?: Record<string, unknown>
): Record<string, unknown> {
  if (!input) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = redactSensitiveMetadata(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Logs an enriched error event to structured logs, MongoDB system_events,
 * and an optional external monitoring webhook without throwing or blocking.
 */
export async function reportDependencyFailure(
  err: unknown,
  ctx: MonitoringContext
): Promise<void> {
  const errObj =
    err instanceof Error
      ? {
          name: err.name,
          message: err.message,
          stack: process.env.NODE_ENV === 'production' ? undefined : err.stack,
        }
      : { name: 'UnknownError', message: String(err) };

  const safeMeta = redactSensitiveMetadata(ctx.metadata);
  const severity =
    err instanceof CircuitOpenError || err instanceof CircuitTimeoutError
      ? 'CRITICAL'
      : 'ERROR';

  logger.error(`[MONITORING] ${ctx.component}:${ctx.action}`, {
    component: ctx.component,
    action: ctx.action,
    correlationId: ctx.correlationId,
    path: ctx.path,
    userId: ctx.userId,
    dependency: ctx.dependency,
    severity,
    error: errObj,
    ...safeMeta,
  });

  // 1. Non-blocking MongoDB system_events persistence
  try {
    const { getMongoDb } = await import('@/lib/mongodb/client');
    const db = await getMongoDb();
    if (db) {
      db.collection('system_events')
        .insertOne({
          eventId: `mon_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          severity,
          component: ctx.component,
          action: ctx.action,
          dependency: ctx.dependency || null,
          correlationId: ctx.correlationId || null,
          path: ctx.path || null,
          userId: ctx.userId || null,
          ipHash: ctx.ipHash || null,
          error: errObj,
          metadata: safeMeta,
          createdAt: new Date(),
        })
        .catch(() => {});
    }
  } catch {
    // Graceful degradation: monitoring failure must never break request handling
  }

  // 2. Optional external monitoring webhook (e.g. PagerDuty / Slack / Datadog relay)
  const webhookUrl = process.env.MONITORING_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: 'kcm-frontend-nextjs',
          environment: process.env.NODE_ENV || 'development',
          severity,
          component: ctx.component,
          action: ctx.action,
          dependency: ctx.dependency,
          correlationId: ctx.correlationId,
          error: errObj.message,
          timestamp: new Date().toISOString(),
        }),
        signal: controller.signal,
      })
        .catch(() => {})
        .finally(() => clearTimeout(timer));
    } catch {
      // Ignore webhook errors
    }
  }
}
