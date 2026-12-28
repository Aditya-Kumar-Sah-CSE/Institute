import crypto from 'node:crypto';
import type { UnsubscribeScope } from './config';

export interface UnsubscribeTokenPayload {
  userId: string;
  scope: UnsubscribeScope;
  exp: number; // unix seconds
}

const VALID_SCOPES = new Set<UnsubscribeScope>([
  'all',
  'signup_confirmation',
  'password_reset',
  'sheet_enrollment',
  'course_enrollment',
  'daily_progress',
  'weekly_summary',
  'contest_notification',
  'coding_battle',
  'battle_invitation',
  'battle_reminder',
  'battle_registration',
  'battle_start',
  'battle_result',
  'battle_winner',
  'manual_campaign',
  'transactional',
]);

const DEFAULT_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days

function resolveSigningSecret(explicitSecret?: string): string {
  const secret = (
    explicitSecret ||
    process.env.EMAIL_UNSUBSCRIBE_SECRET ||
    process.env.ENCRYPTION_SECRET ||
    process.env.CRON_SECRET ||
    ''
  ).trim();
  if (!secret) {
    throw new Error('Missing EMAIL_UNSUBSCRIBE_SECRET (or fallback ENCRYPTION_SECRET / CRON_SECRET).');
  }
  return secret;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function signPayload(encodedPayload: string, secret: string): string {
  const digest = crypto.createHmac('sha256', secret).update(encodedPayload, 'utf8').digest();
  return base64UrlEncode(digest);
}

/**
 * Create a stateless HMAC-SHA256 unsubscribe token bound to userId and scope.
 */
export function createUnsubscribeToken(
  userId: string,
  scope: UnsubscribeScope,
  options?: { secret?: string; ttlSeconds?: number; nowMs?: number }
): string {
  const secret = resolveSigningSecret(options?.secret);
  const ttlSeconds = options?.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);

  const payload: UnsubscribeTokenPayload = {
    userId,
    scope,
    exp: nowSec + ttlSeconds,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encoded, secret);
  return `${encoded}.${signature}`;
}

/**
 * Verify signature (timing-safe), payload structure, scope, and expiration.
 */
export function verifyUnsubscribeToken(
  token: string | null | undefined,
  options?: { secret?: string; nowMs?: number }
): UnsubscribeTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) return null;

  let secret: string;
  try {
    secret = resolveSigningSecret(options?.secret);
  } catch {
    return null;
  }

  const encoded = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(encoded, secret);

  const actualDigest = crypto.createHash('sha256').update(providedSig, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedSig, 'utf8').digest();
  if (!crypto.timingSafeEqual(actualDigest, expectedDigest)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as Partial<UnsubscribeTokenPayload>;
    if (
      typeof parsed.userId !== 'string' ||
      !/^[0-9a-f-]{20,64}$/i.test(parsed.userId) ||
      !parsed.scope ||
      !VALID_SCOPES.has(parsed.scope) ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }

    const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);
    if (parsed.exp < nowSec) {
      return null;
    }

    return {
      userId: parsed.userId,
      scope: parsed.scope,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function buildUnsubscribeUrls(
  siteUrl: string,
  userId: string,
  scope: UnsubscribeScope,
  options?: { secret?: string }
): { unsubscribeUrl: string; oneClickApiUrl: string; managePreferencesUrl: string } {
  const base = siteUrl.replace(/\/+$/, '');
  const managePreferencesUrl = `${base}/settings/preferences`;
  try {
    const token = createUnsubscribeToken(userId, scope, options);
    const encodedToken = encodeURIComponent(token);
    return {
      unsubscribeUrl: `${base}/unsubscribe?token=${encodedToken}`,
      oneClickApiUrl: `${base}/api/email/unsubscribe?token=${encodedToken}`,
      managePreferencesUrl,
    };
  } catch {
    return {
      unsubscribeUrl: managePreferencesUrl,
      oneClickApiUrl: managePreferencesUrl,
      managePreferencesUrl,
    };
  }
}

