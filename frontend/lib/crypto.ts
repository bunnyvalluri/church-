import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

function getEncryptionKey(): Buffer {
  const secret =
    process.env.PII_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    'kcm-portal-default-32-byte-secret-key!';
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypts sensitive PII fields (phone, email, panNumber, upiRef)
 * using AES-256-GCM authenticated symmetric encryption.
 */
export function encryptPII(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts AES-256-GCM encrypted PII fields.
 */
export function decryptPII(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) return payload;
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
