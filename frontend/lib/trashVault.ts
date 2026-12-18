import crypto from "crypto";

export type TrashEntityType = "EVENT" | "REPORT" | "SERMON";

export interface TrashItem {
  trashId: string;
  entityType: TrashEntityType;
  entityId: string;
  title: string;
  deletedBy?: string;
  deletedAt: string;
  expiresAt: number;
  payload: Record<string, any>;
}

const DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const TRASH_INDEX_KEY = "kcm:trash:index";
const TRASH_ITEM_PREFIX = "kcm:trash:item:";

// In-memory fallback for local dev when Upstash Redis env vars are not configured
const memoryStore = new Map<string, { value: string; expiresAt: number }>();

function getActiveKeyVersion(): string {
  return process.env.TRASH_ENCRYPTION_KEY_VERSION || "v1";
}

function getEncryptionKey(version?: string): Buffer {
  const ver = version || getActiveKeyVersion();
  const raw =
    (ver !== "v1" ? process.env[`TRASH_ENCRYPTION_KEY_${ver.toUpperCase()}`] : undefined) ||
    process.env.TRASH_ENCRYPTION_KEY ||
    process.env.NEXTAUTH_SECRET ||
    process.env.JWT_SECRET ||
    "kcm-portal-volatile-trash-default-key";
  return crypto.createHash("sha256").update(`${ver}:${raw}`).digest();
}

export function encryptPayload(data: unknown): string {
  const version = getActiveKeyVersion();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(version), iv);
  const json = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${version}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptPayload<T = any>(token: string): T {
  const parts = token.split(":");
  const hasVersion = parts.length === 4;
  const [version, ivB64, tagB64, dataB64] = hasVersion ? parts : ["v1", parts[0], parts[1], parts[2]];
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted trash payload");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(version),
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8")) as T;
}

async function redisCommand(command: (string | number)[]): Promise<any> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Redis error: ${res.status}`);
  }
  const data = await res.json();
  return data.result;
}

function hasRedis(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export async function moveToTrash(
  entityType: TrashEntityType,
  entityId: string,
  title: string,
  payload: Record<string, any>,
  deletedBy?: string,
  ttlSeconds = DEFAULT_TTL_SECONDS
): Promise<TrashItem> {
  const trashId = `${entityType.toLowerCase()}_${entityId}_${Date.now()}`;
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const item: TrashItem = {
    trashId,
    entityType,
    entityId,
    title,
    deletedBy,
    deletedAt: new Date().toISOString(),
    expiresAt,
    payload,
  };

  const encrypted = encryptPayload(item);
  const key = `${TRASH_ITEM_PREFIX}${trashId}`;

  if (hasRedis()) {
    await redisCommand(["SET", key, encrypted, "EX", ttlSeconds]);
    await redisCommand(["SADD", TRASH_INDEX_KEY, trashId]);
  } else {
    memoryStore.set(key, { value: encrypted, expiresAt });
  }

  return item;
}

export async function listTrashItems(): Promise<TrashItem[]> {
  const items: TrashItem[] = [];

  if (hasRedis()) {
    const ids: string[] = (await redisCommand(["SMEMBERS", TRASH_INDEX_KEY])) || [];
    for (const id of ids) {
      const raw = await redisCommand(["GET", `${TRASH_ITEM_PREFIX}${id}`]);
      if (!raw) {
        await redisCommand(["SREM", TRASH_INDEX_KEY, id]);
        continue;
      }
      try {
        items.push(decryptPayload<TrashItem>(raw));
      } catch {
        // Ignore corrupted entries
      }
    }
  } else {
    const now = Date.now();
    for (const [key, entry] of memoryStore.entries()) {
      if (entry.expiresAt <= now) {
        memoryStore.delete(key);
        continue;
      }
      try {
        items.push(decryptPayload<TrashItem>(entry.value));
      } catch {
        // Ignore corrupted entries
      }
    }
  }

  return items.sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime());
}

export async function getTrashItem(trashId: string): Promise<TrashItem | null> {
  const key = `${TRASH_ITEM_PREFIX}${trashId}`;
  if (hasRedis()) {
    const raw = await redisCommand(["GET", key]);
    if (!raw) return null;
    return decryptPayload<TrashItem>(raw);
  }
  const entry = memoryStore.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  return decryptPayload<TrashItem>(entry.value);
}

export async function purgeTrashItem(trashId: string): Promise<void> {
  const key = `${TRASH_ITEM_PREFIX}${trashId}`;
  if (hasRedis()) {
    await redisCommand(["DEL", key]);
    await redisCommand(["SREM", TRASH_INDEX_KEY, trashId]);
  } else {
    memoryStore.delete(key);
  }
}
