export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { initializeOpenClawSkills } from '@/lib/openclaw/initSkills';
import { SkillContext, UserRole } from '@/lib/openclaw/openclawTypes';
import { requirePastorSession } from '@/lib/pastorAuth';
import { checkDistributedRateLimit, createRateLimitExceededResponse } from '@/lib/rateLimit';
import { executeWithCircuitBreaker } from '@/lib/circuitBreaker';
import { prisma } from '@/lib/prisma';
import crypto from 'crypto';

const ROLE_HIERARCHY: Record<string, number> = {
  GUEST: 0,
  MEMBER: 1,
  FIELD_VOLUNTEER: 2,
  PASTOR: 3,
  ADMIN: 4,
  SUPER_ADMIN: 5,
};

function hasRequiredRole(userRole: string, requiredRole: string): boolean {
  return (ROLE_HIERARCHY[userRole] ?? 0) >= (ROLE_HIERARCHY[requiredRole] ?? 0);
}

async function executeWithTimeout<T>(fn: () => Promise<T>, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => {
          reject(new Error(`Skill execution timed out after ${timeoutMs}ms`));
        });
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: NextRequest) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const registry = initializeOpenClawSkills();
    const body = await req.json().catch(() => ({}));
    const { skillId, pipeline, input = {}, stream = false } = body;

    const steps: string[] = Array.isArray(pipeline) && pipeline.length > 0
      ? pipeline
      : skillId
      ? [skillId]
      : [];

    if (steps.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Parameter `skillId` or `pipeline` is required.' },
        { status: 400 }
      );
    }

    // Pre-validate all skills in the DAG (RBAC + Per-Skill Rate Limit)
    for (const id of steps) {
      const skill = registry.listSkills().find((s) => s.id === id);
      if (!skill) {
        return NextResponse.json(
          { success: false, error: `Skill '${id}' not found in registry.` },
          { status: 404 }
        );
      }

      const requiredRole = skill.policy?.requiredRole || 'PASTOR';
      if (!hasRequiredRole(auth.role, requiredRole)) {
        return NextResponse.json(
          { success: false, error: `Forbidden: '${id}' requires role ${requiredRole}.` },
          { status: 403 }
        );
      }

      const limitPerMin = skill.policy?.rateLimitPerMin ?? 30;
      const rl = await checkDistributedRateLimit(`openclaw:${auth.uid}:${id}`, {
        scope: `openclaw:${id}`,
        windowMs: 60_000,
        maxRequests: limitPerMin,
        capacity: limitPerMin,
      });

      if (!rl.allowed) {
        return createRateLimitExceededResponse(
          rl,
          `Rate limit exceeded for skill '${id}' (${limitPerMin}/min).`
        );
      }
    }

    const context: SkillContext = {
      userId: auth.uid,
      userRole: auth.role as UserRole,
      userEmail: auth.email,
      ipAddress: auth.ip,
      userAgent: req.headers.get('user-agent') || 'OpenClaw-Next-Client',
    };

    const wantsStream =
      stream === true || (req.headers.get('accept') || '').includes('text/event-stream');

    if (wantsStream) {
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        async start(controller) {
          const sendEvent = (event: string, data: unknown) => {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          };

          let currentInput = input;
          const completedSteps: string[] = [];

          try {
            for (let i = 0; i < steps.length; i++) {
              const id = steps[i];
              const stepStart = Date.now();
              sendEvent('telemetry', { step: i + 1, total: steps.length, skillId: id, status: 'QUEUED' });
              sendEvent('telemetry', { step: i + 1, total: steps.length, skillId: id, status: 'VALIDATING_POLICY' });
              sendEvent('telemetry', { step: i + 1, total: steps.length, skillId: id, status: 'EXECUTING_STEP' });

              const result = await executeWithCircuitBreaker(`openclaw:${id}`, () =>
                executeWithTimeout(() => registry.executeSkill(id, currentInput, context), 15_000)
              );

              const durationMs = Date.now() - stepStart;

              if (!result.success) {
                sendEvent('telemetry', {
                  step: i + 1,
                  total: steps.length,
                  skillId: id,
                  status: 'FAILED',
                  durationMs,
                  error: result.error,
                  compensatedSteps: completedSteps,
                });
                controller.close();
                return;
              }

              completedSteps.push(id);
              currentInput = { ...currentInput, ...(typeof result.data === 'object' && result.data ? result.data : {}) };

              await prisma.securityEvent.create({
                data: {
                  userId: auth.uid,
                  eventType: 'SECURITY_ALERT',
                  ipAddress: auth.ip,
                  idempotencyKey: crypto.randomUUID(),
                },
              });

              sendEvent('telemetry', {
                step: i + 1,
                total: steps.length,
                skillId: id,
                status: 'COMPLETED',
                durationMs,
                output: result.data,
              });
            }

            sendEvent('done', { success: true, completedSteps, finalOutput: currentInput });
          } catch (err: any) {
            sendEvent('error', { success: false, message: err?.message || 'Pipeline execution failed' });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // Standard JSON execution (single or DAG)
    let currentInput = input;
    let lastResult: any = null;
    for (const id of steps) {
      lastResult = await executeWithCircuitBreaker(`openclaw:${id}`, () =>
        executeWithTimeout(() => registry.executeSkill(id, currentInput, context), 15_000)
      );
      if (!lastResult.success) {
        return NextResponse.json(lastResult, { status: 400 });
      }
      if (typeof lastResult.data === 'object' && lastResult.data) {
        currentInput = { ...currentInput, ...lastResult.data };
      }
      await prisma.securityEvent.create({
        data: {
          userId: auth.uid,
          eventType: 'SECURITY_ALERT',
          ipAddress: auth.ip,
          idempotencyKey: crypto.randomUUID(),
        },
      });
    }

    return NextResponse.json(lastResult, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'SERVER_ERROR',
          message: err?.message || 'Internal server error executing OpenClaw skill.',
        },
      },
      { status: 500 }
    );
  }
}
