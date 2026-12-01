import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 12 bytes recommended for GCM

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

function getCandidateSecrets(): string[] {
  const candidates = [
    process.env.ENCRYPTION_SECRET,
    process.env.NEXTAUTH_SECRET,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  ].filter((v): v is string => Boolean(v && v.trim()));

  if (candidates.length === 0) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('ENCRYPTION_SECRET must be configured in production.');
    }
    return ['smartlearn-local-dev-byok-ephemeral-key'];
  }
  return Array.from(new Set(candidates));
}

function getPrimaryKey(): Buffer {
  return deriveAesKey(getCandidateSecrets()[0]);
}

/**
 * Encrypts plain text string using AES-256-GCM.
 * Output format: ivHex:authTagHex:ciphertextHex
 */
export function encryptKey(plainKey: string): string {
  if (!plainKey || typeof plainKey !== 'string') {
    throw new Error('Invalid key provided for encryption');
  }
  const key = getPrimaryKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  
  let encrypted = cipher.update(plainKey, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Decrypts AES-256-GCM ciphertext supporting secret rotation across configured keys.
 */
export function decryptKey(cipherText: string): string {
  if (!cipherText || typeof cipherText !== 'string' || !cipherText.includes(':')) {
    throw new Error('Invalid ciphertext format');
  }
  
  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload structure');
  }
  
  const [ivHex, authTagHex, encryptedHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const secrets = getCandidateSecrets();

  let lastErr: unknown;
  for (const secret of secrets) {
    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, deriveAesKey(secret), iv);
      decipher.setAuthTag(authTag);
      let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to decrypt payload');
}

/**
 * Masks an API key for safe UI display (e.g. ••••••••abcd).
 */
export function maskKey(key: string): string {
  if (!key) return '';
  const trimmed = key.trim();
  if (trimmed.length <= 4) {
    return '••••' + trimmed;
  }
  const lastFour = trimmed.slice(-4);
  return '••••••••' + lastFour;
}
