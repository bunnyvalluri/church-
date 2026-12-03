import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { Prisma } from '../prisma/generated/client';

// ── Standard success response ────────────────────────────────────────────────
export function ok<T>(
  data: T,
  status = 200,
  extra?: Record<string, unknown>
) {
  return NextResponse.json(
    { success: true, data, ...(extra ?? {}) },
    { status }
  );
}

// ── Standard error response ──────────────────────────────────────────────────
export function err(message: string, status = 500, details?: unknown) {
  return NextResponse.json(
    { success: false, error: message, ...(details ? { details } : {}) },
    { status }
  );
}

// ── Centralized Zod + Prisma error mapper for consistent API responses ───────
export function handleApiError(error: unknown, fallbackMessage = 'Internal server error') {
  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    const fieldPath = firstIssue?.path?.length ? `${firstIssue.path.join('.')}: ` : '';
    return err(`${fieldPath}${firstIssue?.message || 'Validation failed'}`, 400, {
      issues: error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return err('Duplicate record conflict. This action was already recorded.', 409);
    }
    if (error.code === 'P2025') {
      return err('Requested record not found.', 404);
    }
    if (error.code === 'P2003') {
      return err('Invalid reference ID provided.', 400);
    }
  }

  const msg = error instanceof Error ? error.message : fallbackMessage;
  if (msg.toLowerCase().includes('not found')) {
    return err(msg, 404);
  }
  if (msg.toLowerCase().includes('forbidden') || msg.toLowerCase().includes('permission')) {
    return err(msg, 403);
  }
  return err(msg || fallbackMessage, 500);
}

// ── Extracts real client IP, handles proxies and Vercel edge ─────────────────
export function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    // x-forwarded-for can be a comma-separated list — first is the real client
    return forwardedFor.split(',')[0].trim();
  }
  return (
    req.headers.get('x-real-ip') ||
    req.headers.get('cf-connecting-ip') || // Cloudflare
    'unknown'
  );
}

// ── Safely parses JSON body; returns null on any failure ────────────────────
export async function safeJson<T = unknown>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

// ── Build a standard paginated response ──────────────────────────────────────
export function paginated<T>(
  data: T[],
  total: number,
  page: number,
  pageSize: number
) {
  return NextResponse.json({
    success: true,
    data,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  });
}
