import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV recommended by NIST SP 800-38D for AES-GCM
const AUTH_TAG_LENGTH = 16; // 128-bit authentication tag
const KEY_LENGTH_BYTES = 32; // 256-bit key
const ENVELOPE_VERSION_V2 = 'v2';
const DEFAULT_AAD_V2 = Buffer.from('debuggerzz:enc:v2', 'utf8');
const HEX_RE = /^[0-9a-f]+$/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const DISALLOWED_PLACEHOLDERS = new Set([
  'changeme',
  'placeholder',
  'replace-me',
  'your-secret-here',
  'smartlearn-local-dev-byok-ephemeral-key',
]);

export class EncryptionConfigError extends Error {
  readonly code = 'ENCRYPTION_CONFIG_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'EncryptionConfigError';
  }
}

export class DecryptionError extends Error {
  readonly code = 'DECRYPTION_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'DecryptionError';
  }
}

export interface EncryptOptions {
  /** Optional Additional Authenticated Data binding ciphertext to context (e.g. userId + table). */
  aad?: string;
}

export interface DecryptOptions {
  /** Must match the AAD supplied during encryption (if any). */
  aad?: string;
}

function assertServerContext(): void {
  if (typeof window !== 'undefined') {
    throw new EncryptionConfigError('Encryption utilities are server-only and cannot run in the browser.');
  }
}

function decodeStrict32ByteKey(raw: string, label: string): Buffer {
  const value = raw.trim();
  if (!value) {
    throw new EncryptionConfigError(`${label} is missing or empty.`);
  }

  if (DISALLOWED_PLACEHOLDERS.has(value.toLowerCase())) {
    throw new EncryptionConfigError(`${label} cannot use a placeholder or default value.`);
  }

  // Explicitly block accidental reuse of Supabase or NextAuth credentials as the encryption key.
  const forbiddenSecrets = [
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    process.env.NEXTAUTH_SECRET?.trim(),
  ].filter((v): v is string => Boolean(v));

  if (forbiddenSecrets.some((forbidden) => value === forbidden)) {
    throw new EncryptionConfigError(`${label} must be a dedicated secret, not SUPABASE_SERVICE_ROLE_KEY or NEXTAUTH_SECRET.`);
  }

  // Accept exact 64-character hex encoding of 32 bytes.
  if (value.length === KEY_LENGTH_BYTES * 2 && HEX_RE.test(value)) {
    const key = Buffer.from(value, 'hex');
    if (key.length === KEY_LENGTH_BYTES) return key;
  }

  // Accept exact base64 / base64url encoding of 32 bytes (44 chars w/ padding or 43 chars unpadded).
  if (value.length === 44 && BASE64_RE.test(value)) {
    const key = Buffer.from(value, 'base64');
    if (key.length === KEY_LENGTH_BYTES && key.toString('base64') === value) {
      return key;
    }
  }
  if (value.length === 43 && /^[A-Za-z0-9_-]+$/.test(value)) {
    const key = Buffer.from(value, 'base64url');
    if (key.length === KEY_LENGTH_BYTES && key.toString('base64url') === value) {
      return key;
    }
  }

  throw new EncryptionConfigError(
    `${label} must decode to exactly 32 cryptographically random bytes (base64 or 64-char hex).`
  );
}

function getPrimaryKey(): { rawKey: Buffer; rawSecret: string } {
  const rawSecret = process.env.ENCRYPTION_SECRET;
  if (!rawSecret || !rawSecret.trim()) {
    throw new EncryptionConfigError('ENCRYPTION_SECRET must be configured with a dedicated 32-byte key.');
  }
  const rawKey = decodeStrict32ByteKey(rawSecret, 'ENCRYPTION_SECRET');
  return { rawKey, rawSecret: rawSecret.trim() };
}

function getPreviousKeys(): Array<{ rawKey: Buffer; rawSecret: string }> {
  const rawPrev = process.env.ENCRYPTION_SECRET_PREVIOUS;
  if (!rawPrev || !rawPrev.trim()) return [];

  const entries = rawPrev
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return entries.map((secret, idx) => ({
    rawKey: decodeStrict32ByteKey(secret, `ENCRYPTION_SECRET_PREVIOUS[${idx}]`),
    rawSecret: secret,
  }));
}

function deriveLegacySha256Key(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

function buildAadBuffer(aad?: string): Buffer {
  if (!aad) return DEFAULT_AAD_V2;
  return Buffer.concat([DEFAULT_AAD_V2, Buffer.from(`:${aad}`, 'utf8')]);
}

function parseHexStrict(hex: string, expectedBytes: number | null, label: string): Buffer {
  if (!hex || hex.length % 2 !== 0 || !HEX_RE.test(hex)) {
    throw new DecryptionError(`Malformed ${label} in encrypted payload.`);
  }
  const buf = Buffer.from(hex, 'hex');
  if (expectedBytes !== null && buf.length !== expectedBytes) {
    throw new DecryptionError(`Invalid ${label} length in encrypted payload.`);
  }
  return buf;
}

function tryDecryptGcm(
  key: Buffer,
  iv: Buffer,
  authTag: Buffer,
  ciphertext: Buffer,
  aad?: Buffer
): string {
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  if (aad) {
    decipher.setAAD(aad);
  }
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Encrypts plaintext with AES-256-GCM using ONLY the dedicated 32-byte ENCRYPTION_SECRET.
 * Fails closed when ENCRYPTION_SECRET is missing, weak, invalid, or equal to another credential.
 *
 * Output envelope: v2:ivHex:authTagHex:ciphertextHex
 */
export function encryptKey(plainKey: string, options?: EncryptOptions): string {
  assertServerContext();
  if (!plainKey || typeof plainKey !== 'string') {
    throw new EncryptionConfigError('Invalid plaintext value provided for encryption.');
  }

  const { rawKey } = getPrimaryKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, rawKey, iv, { authTagLength: AUTH_TAG_LENGTH });
  cipher.setAAD(buildAadBuffer(options?.aad));

  const ciphertext = Buffer.concat([cipher.update(plainKey, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENVELOPE_VERSION_V2}:${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`;
}

/**
 * Decrypts AES-256-GCM payloads using ONLY dedicated keys (ENCRYPTION_SECRET and optional
 * ENCRYPTION_SECRET_PREVIOUS for zero-downtime key rotation).
 *
 * Supports:
 *  - v2 envelopes: v2:ivHex:authTagHex:ciphertextHex (raw 32-byte key + GCM AAD)
 *  - legacy v1 envelopes: ivHex:authTagHex:ciphertextHex (SHA-256 derived from dedicated key)
 *
 * Never falls back to SUPABASE_SERVICE_ROLE_KEY or NEXTAUTH_SECRET.
 */
export function decryptKey(cipherText: string, options?: DecryptOptions): string {
  assertServerContext();
  if (!cipherText || typeof cipherText !== 'string' || !cipherText.includes(':')) {
    throw new DecryptionError('Invalid ciphertext format.');
  }

  const primary = getPrimaryKey();
  const candidates = [primary, ...getPreviousKeys()];
  const parts = cipherText.split(':');

  // v2 authenticated envelope (preferred)
  if (parts[0] === ENVELOPE_VERSION_V2) {
    if (parts.length !== 4) {
      throw new DecryptionError('Invalid v2 encrypted payload structure.');
    }
    const iv = parseHexStrict(parts[1], IV_LENGTH, 'IV');
    const authTag = parseHexStrict(parts[2], AUTH_TAG_LENGTH, 'auth tag');
    const ciphertext = parseHexStrict(parts[3], null, 'ciphertext');
    const aad = buildAadBuffer(options?.aad);

    for (const candidate of candidates) {
      try {
        return tryDecryptGcm(candidate.rawKey, iv, authTag, ciphertext, aad);
      } catch {
        // Continue trying rotation keys without leaking key material.
      }
    }
    throw new DecryptionError('Failed to decrypt v2 payload with configured encryption keys.');
  }

  // Legacy v1 envelope (no version prefix, no AAD, SHA-256 key derivation)
  if (parts.length !== 3) {
    throw new DecryptionError('Invalid encrypted payload structure.');
  }
  const iv = parseHexStrict(parts[0], IV_LENGTH, 'IV');
  const authTag = parseHexStrict(parts[1], AUTH_TAG_LENGTH, 'auth tag');
  const ciphertext = parseHexStrict(parts[2], null, 'ciphertext');

  for (const candidate of candidates) {
    try {
      return tryDecryptGcm(deriveLegacySha256Key(candidate.rawSecret), iv, authTag, ciphertext);
    } catch {
      // Continue trying rotation keys.
    }
  }

  throw new DecryptionError('Failed to decrypt payload with configured encryption keys.');
}

/**
 * Explicit migration-only helper for legacy v1 records (e.g. pre-existing user_ai_providers rows)
 * that may have been encrypted before ENCRYPTION_SECRET was provisioned.
 *
 * Disabled by default. Requires ALLOW_LEGACY_KEY_MIGRATION=true AND never applies to v2 envelopes
 * or GitHub App credentials. Callers should re-encrypt via encryptKey() once decrypted.
 */
export function decryptLegacyRecord(cipherText: string, options?: DecryptOptions): string {
  assertServerContext();
  try {
    return decryptKey(cipherText, options);
  } catch (primaryErr) {
    if (
      process.env.ALLOW_LEGACY_KEY_MIGRATION !== 'true' ||
      typeof cipherText !== 'string' ||
      cipherText.startsWith(`${ENVELOPE_VERSION_V2}:`)
    ) {
      throw primaryErr;
    }

    const parts = cipherText.split(':');
    if (parts.length !== 3) {
      throw primaryErr;
    }
    const iv = parseHexStrict(parts[0], IV_LENGTH, 'IV');
    const authTag = parseHexStrict(parts[1], AUTH_TAG_LENGTH, 'auth tag');
    const ciphertext = parseHexStrict(parts[2], null, 'ciphertext');

    const legacySecrets = [
      process.env.NEXTAUTH_SECRET?.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    ].filter((v): v is string => Boolean(v));

    for (const secret of Array.from(new Set(legacySecrets))) {
      try {
        const plain = tryDecryptGcm(deriveLegacySha256Key(secret), iv, authTag, ciphertext);
        console.warn('[encryption] Decrypted legacy v1 record using migration fallback; re-encrypt with ENCRYPTION_SECRET.');
        return plain;
      } catch {
        // Continue
      }
    }

    throw primaryErr;
  }
}

/**
 * Returns true if the ciphertext is a legacy v1 envelope or encrypted under a previous rotation key.
 */
export function needsReencryption(cipherText: string, options?: DecryptOptions): boolean {
  assertServerContext();
  if (!cipherText || !cipherText.startsWith(`${ENVELOPE_VERSION_V2}:`)) {
    return true;
  }
  const parts = cipherText.split(':');
  if (parts.length !== 4) return true;

  const { rawKey } = getPrimaryKey();
  try {
    const iv = parseHexStrict(parts[1], IV_LENGTH, 'IV');
    const authTag = parseHexStrict(parts[2], AUTH_TAG_LENGTH, 'auth tag');
    const ciphertext = parseHexStrict(parts[3], null, 'ciphertext');
    tryDecryptGcm(rawKey, iv, authTag, ciphertext, buildAadBuffer(options?.aad));
    return false;
  } catch {
    return true;
  }
}

/**
 * Masks a credential for safe UI display (e.g. ••••••••abcd).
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
