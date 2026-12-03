/**
 * frontend/lib/redisResp.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Minimal, dependency-free RESP2 Redis TCP/TLS client for `REDIS_URL`
 * (`redis://` and `rediss://`) with strict socket timeouts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import net from 'net';
import tls from 'tls';

function encodeRespCommand(args: Array<string | number>): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const str = String(arg);
    const byteLen = Buffer.byteLength(str, 'utf8');
    out += `$${byteLen}\r\n${str}\r\n`;
  }
  return out;
}

function parseRespLine(buffer: Buffer, offset: number): { value: unknown; nextOffset: number } | null {
  if (offset >= buffer.length) return null;
  const lineEnd = buffer.indexOf('\r\n', offset);
  if (lineEnd === -1) return null;

  const prefix = String.fromCharCode(buffer[offset]);
  const line = buffer.slice(offset + 1, lineEnd).toString('utf8');
  const next = lineEnd + 2;

  if (prefix === '+') return { value: line, nextOffset: next };
  if (prefix === '-') throw new Error(`Redis error: ${line}`);
  if (prefix === ':') return { value: Number(line), nextOffset: next };

  if (prefix === '$') {
    const len = parseInt(line, 10);
    if (len === -1) return { value: null, nextOffset: next };
    if (next + len + 2 > buffer.length) return null;
    const str = buffer.slice(next, next + len).toString('utf8');
    return { value: str, nextOffset: next + len + 2 };
  }

  if (prefix === '*') {
    const count = parseInt(line, 10);
    if (count === -1) return { value: null, nextOffset: next };
    const arr: unknown[] = [];
    let cursor = next;
    for (let i = 0; i < count; i++) {
      const parsed = parseRespLine(buffer, cursor);
      if (!parsed) return null;
      arr.push(parsed.value);
      cursor = parsed.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }

  throw new Error(`Unsupported RESP prefix: ${prefix}`);
}

export async function executeRedisCommands(
  redisUrl: string,
  commands: Array<Array<string | number>>,
  timeoutMs = 800
): Promise<unknown[]> {
  const parsedUrl = new URL(redisUrl);
  const useTls = parsedUrl.protocol === 'rediss:';
  const host = parsedUrl.hostname || '127.0.0.1';
  const port = parseInt(parsedUrl.port || '6379', 10);
  const username = parsedUrl.username ? decodeURIComponent(parsedUrl.username) : '';
  const password = parsedUrl.password ? decodeURIComponent(parsedUrl.password) : '';
  const dbIndex =
    parsedUrl.pathname && parsedUrl.pathname.length > 1
      ? parseInt(parsedUrl.pathname.slice(1), 10)
      : 0;

  const allCommands: Array<Array<string | number>> = [];
  let preludeCount = 0;

  if (password) {
    allCommands.push(username ? ['AUTH', username, password] : ['AUTH', password]);
    preludeCount++;
  }
  if (Number.isInteger(dbIndex) && dbIndex > 0) {
    allCommands.push(['SELECT', dbIndex]);
    preludeCount++;
  }
  allCommands.push(...commands);

  const payload = allCommands.map(encodeRespCommand).join('');

  return new Promise<unknown[]>((resolve, reject) => {
    let settled = false;
    let recvBuffer = Buffer.alloc(0);

    const socket = useTls
      ? tls.connect({ host, port, servername: host })
      : net.createConnection({ host, port });

    const cleanup = () => {
      socket.removeAllListeners();
      socket.destroy();
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.setTimeout(timeoutMs);

    socket.on('timeout', () => fail(new Error(`Redis socket timed out after ${timeoutMs}ms`)));
    socket.on('error', (err) => fail(err));
    socket.on('connect', () => {
      socket.write(payload);
    });

    socket.on('data', (chunk: Buffer) => {
      recvBuffer = Buffer.concat([recvBuffer, chunk]);
      try {
        const results: unknown[] = [];
        let cursor = 0;
        for (let i = 0; i < allCommands.length; i++) {
          const parsed = parseRespLine(recvBuffer, cursor);
          if (!parsed) return; // Wait for more bytes
          results.push(parsed.value);
          cursor = parsed.nextOffset;
        }
        settled = true;
        cleanup();
        resolve(results.slice(preludeCount));
      } catch (parseErr: any) {
        fail(parseErr instanceof Error ? parseErr : new Error(String(parseErr)));
      }
    });
  });
}
