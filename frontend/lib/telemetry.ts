import crypto from "crypto";

export interface TraceContext {
  traceId: string;
  spanId: string;
  startedAt: number;
}

export function createTraceContext(): TraceContext {
  return {
    traceId: crypto.randomUUID(),
    spanId: crypto.randomBytes(8).toString("hex"),
    startedAt: Date.now(),
  };
}

export function logTelemetry(
  level: "info" | "warn" | "error",
  event: string,
  ctx: TraceContext,
  meta: Record<string, unknown> = {}
) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    traceId: ctx.traceId,
    spanId: ctx.spanId,
    durationMs: Date.now() - ctx.startedAt,
    ...meta,
  };
  if (level === "error") {
    console.error(JSON.stringify(entry));
  } else if (level === "warn") {
    console.warn(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}
