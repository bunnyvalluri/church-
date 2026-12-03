import { PrismaClient, Prisma } from '../prisma/generated/client';
import { executeWithCircuitBreaker } from '@/lib/circuitBreaker';

// ── Global type extension for singleton pattern ───────────────────────────────
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaDisconnectRegistered: boolean | undefined;
};

const DB_QUERY_TIMEOUT_MS = Number(process.env.PRISMA_QUERY_TIMEOUT_MS || 8000);

/**
 * Enhances DATABASE_URL with serverless-safe connection pooling & socket timeouts
 * when not explicitly configured in the connection string.
 */
function buildPooledDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return undefined;

  try {
    const parsed = new URL(raw);
    if (!parsed.searchParams.has('connection_limit')) {
      const defaultLimit = process.env.VERCEL ? '5' : '10';
      parsed.searchParams.set('connection_limit', process.env.PRISMA_CONNECTION_LIMIT || defaultLimit);
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', process.env.PRISMA_POOL_TIMEOUT_S || '5');
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', process.env.PRISMA_CONNECT_TIMEOUT_S || '5');
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

// ── Infrastructure vs Business Error Classification ──────────────────────────
export function isConnectionClosedError(error: any): boolean {
  if (!error) return false;
  const msg = String(error?.message || error || '');
  const cause = String(error?.cause?.message || error?.cause || '');
  const stack = String(error?.stack || '');
  const code = String(error?.code || '');
  const combined = `${msg} ${cause} ${stack} ${code}`.toLowerCase();

  return (
    combined.includes('closed') ||
    combined.includes('kind: closed') ||
    combined.includes('p1017') ||
    combined.includes('p1001') ||
    combined.includes('p2024') ||
    combined.includes('connection closed') ||
    combined.includes('connection reset') ||
    combined.includes('connection terminated') ||
    combined.includes('server has closed the connection') ||
    combined.includes("can't reach database server") ||
    combined.includes('timed out') ||
    code === 'P1017' ||
    code === 'P1001' ||
    code === 'P2024'
  );
}

export function isSerializationConflictError(error: any): boolean {
  return error?.code === 'P2034';
}

async function executeWithRetry<T>(
  fn: () => Promise<T>,
  client: PrismaClient,
  maxRetries = 2
): Promise<T> {
  return executeWithCircuitBreaker(
    'db:postgres',
    async () => {
      let attempt = 0;
      while (true) {
        try {
          return await fn();
        } catch (err: any) {
          attempt++;
          if (isConnectionClosedError(err) && attempt <= maxRetries) {
            if (process.env.NODE_ENV === 'development') {
              console.warn(
                `[Prisma:Neon] Connection dropped (attempt ${attempt}/${maxRetries}). Reconnecting...`
              );
            }
            try {
              await client.$disconnect().catch(() => {});
              const jitter = Math.floor(Math.random() * 150);
              await new Promise((resolve) => setTimeout(resolve, 400 * attempt + jitter));
              await client.$connect().catch(() => {});
            } catch {
              // Retry loop will attempt query again
            }
            continue;
          }
          throw err;
        }
      }
    },
    {
      failureThreshold: 5,
      cooldownMs: 20_000,
      timeoutMs: DB_QUERY_TIMEOUT_MS,
      // Trip DB circuit breaker ONLY on infrastructure/socket/timeout errors, never on P2002/P2025/P2034
      isFailure: (err) => isConnectionClosedError(err),
    }
  );
}

function createPrismaClient(): PrismaClient {
  const pooledUrl = buildPooledDatabaseUrl();
  const client = new PrismaClient({
    ...(pooledUrl ? { datasources: { db: { url: pooledUrl } } } : {}),
    log: [
      { emit: 'event', level: 'error' },
      { emit: 'event', level: 'warn' },
    ],
    errorFormat: 'pretty',
  });

  (client as any).$on('error', (e: any) => {
    const msg = String(e?.message || '');
    if (isConnectionClosedError(e) || isConnectionClosedError(msg)) {
      if (process.env.NODE_ENV === 'development') {
        console.info(
          '[Prisma:Neon] Idle pooled connection closed by serverless PgBouncer; reconnecting automatically on next query.'
        );
      }
      return;
    }
    console.error('[Prisma Error]:', e?.message || e);
  });

  (client as any).$on('warn', (e: any) => {
    const msg = String(e?.message || '');
    if (isConnectionClosedError(e) || isConnectionClosedError(msg)) return;
    console.warn('[Prisma Warning]:', msg || e);
  });

  return client;
}

// ── Optimized Prisma Client Singleton ─────────────────────────────────────────
const realPrisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = realPrisma;
}

export const prisma = new Proxy(realPrisma, {
  get(target, prop, receiver) {
    if (process.env.DB_OFFLINE === 'true') {
      if (prop === '$disconnect' || prop === '$connect') {
        return () => Promise.resolve();
      }
      throw new Error('Database offline: Bypassed via DB_OFFLINE environment variable.');
    }

    const val = Reflect.get(target, prop, receiver);

    if (typeof val === 'function' && typeof prop === 'string' && prop.startsWith('$')) {
      if (prop === '$queryRaw' || prop === '$executeRaw' || prop === '$transaction') {
        return function (...args: any[]) {
          return executeWithRetry(() => val.apply(target, args), target);
        };
      }
      return val.bind(target);
    }

    if (val && typeof val === 'object' && typeof prop === 'string' && !prop.startsWith('$')) {
      return new Proxy(val, {
        get(modelTarget, modelProp, modelReceiver) {
          const method = Reflect.get(modelTarget, modelProp, modelReceiver);
          if (typeof method === 'function') {
            return function (...args: any[]) {
              return executeWithRetry(() => method.apply(modelTarget, args), target);
            };
          }
          return method;
        },
      });
    }

    if (val === undefined && typeof prop === 'string' && !prop.startsWith('$')) {
      const fresh = createPrismaClient();
      globalForPrisma.prisma = fresh;
      return Reflect.get(fresh, prop);
    }

    return val;
  },
}) as unknown as PrismaClient;

/**
 * Executes an atomic ACID transaction with `Serializable` isolation level
 * and automatic retries on `P2034` write conflicts / deadlocks.
 */
export async function runSerializableTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { maxRetries?: number; maxWait?: number; timeout?: number } = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const maxWait = options.maxWait ?? 5000;
  const timeout = options.timeout ?? 10000;

  let attempt = 0;
  while (true) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait,
        timeout,
      });
    } catch (err: any) {
      attempt++;
      if (isSerializationConflictError(err) && attempt <= maxRetries) {
        const jitter = Math.floor(Math.random() * 80) + 40 * attempt;
        await new Promise((resolve) => setTimeout(resolve, jitter));
        continue;
      }
      throw err;
    }
  }
}

if (!globalForPrisma.prismaDisconnectRegistered) {
  process.on('beforeExit', async () => {
    try {
      await prisma.$disconnect();
    } catch {
      // Ignore disconnect errors during exit
    }
  });
  globalForPrisma.prismaDisconnectRegistered = true;
}
