import crypto from 'node:crypto';
import { GitHubConfigError } from './errors';

export const DEFAULT_GITHUB_API_BASE_URL = 'https://api.github.com';
export const DEFAULT_GITHUB_WEB_BASE_URL = 'https://github.com';
export const GITHUB_API_VERSION = '2022-11-28';
export const GITHUB_USER_AGENT = 'Debuggerzz-GitHub-App/1.0';

/**
 * Minimum GitHub App repository permissions finalized in architecture decisions.
 * Administration, Workflows, Secrets, Issues, and Pull Requests are intentionally excluded.
 */
export const REQUIRED_GITHUB_WRITE_PERMISSIONS = Object.freeze({
  contents: 'write',
  metadata: 'read',
} as const);

export const REQUIRED_GITHUB_READ_PERMISSIONS = Object.freeze({
  contents: 'read',
  metadata: 'read',
} as const);

export type GitHubPermissionMode = 'read' | 'write';

export interface GitHubAppConfig {
  appId: string;
  privateKeyPem: string;
  apiBaseUrl: string;
  webBaseUrl: string;
  appSlug: string | null;
  clientId: string | null;
  clientSecret: string | null;
  webhookSecret: string | null;
  requestTimeoutMs: number;
}

export interface LoadGitHubAppConfigOptions {
  env?: Record<string, string | undefined>;
  requireOAuth?: boolean;
  requireWebhookSecret?: boolean;
  requireAppSlug?: boolean;
  nodeEnv?: string;
}

const APP_ID_RE = /^\d{1,20}$/;
const APP_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const MIN_RSA_MODULUS_BITS = 2048;

export function assertGitHubServerContext(): void {
  if (typeof window !== 'undefined') {
    throw new GitHubConfigError('GitHub App utilities are server-only and cannot run in the browser.');
  }
}

export function normalizePrivateKeyPem(raw: string): string {
  const normalized = raw.trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
  if (
    !normalized.includes('BEGIN PRIVATE KEY') &&
    !normalized.includes('BEGIN RSA PRIVATE KEY')
  ) {
    throw new GitHubConfigError('GITHUB_APP_PRIVATE_KEY is not a valid PEM private key.');
  }

  let keyObject: crypto.KeyObject;
  try {
    keyObject = crypto.createPrivateKey({ key: normalized, format: 'pem' });
  } catch {
    throw new GitHubConfigError('GITHUB_APP_PRIVATE_KEY could not be parsed as a valid PEM private key.');
  }

  if (keyObject.asymmetricKeyType !== 'rsa') {
    throw new GitHubConfigError('GITHUB_APP_PRIVATE_KEY must be an RSA private key for RS256 GitHub App JWTs.');
  }

  const modulusLength = keyObject.asymmetricKeyDetails?.modulusLength ?? 0;
  if (modulusLength < MIN_RSA_MODULUS_BITS) {
    throw new GitHubConfigError(`GITHUB_APP_PRIVATE_KEY RSA modulus must be at least ${MIN_RSA_MODULUS_BITS} bits.`);
  }

  return normalized;
}

function normalizeApiBaseUrl(raw: string | undefined, nodeEnv: string): string {
  const value = (raw || DEFAULT_GITHUB_API_BASE_URL).trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new GitHubConfigError('GITHUB_API_BASE_URL must be a valid URL.');
  }

  if (parsed.username || parsed.password) {
    throw new GitHubConfigError('GITHUB_API_BASE_URL must not contain embedded credentials.');
  }

  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(nodeEnv !== 'production' && isLocalHost)) {
    throw new GitHubConfigError('GITHUB_API_BASE_URL must use HTTPS.');
  }

  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Loads and validates GitHub App configuration from environment variables.
 * Fails closed on missing or invalid credentials without ever exposing secret values.
 */
export function loadGitHubAppConfig(options: LoadGitHubAppConfigOptions = {}): GitHubAppConfig {
  assertGitHubServerContext();

  const env = options.env ?? process.env;
  const nodeEnv = options.nodeEnv ?? env.NODE_ENV ?? 'production';

  const appId = (env.GITHUB_APP_ID || '').trim();
  if (!appId || !APP_ID_RE.test(appId)) {
    throw new GitHubConfigError('GITHUB_APP_ID must be configured as a numeric GitHub App ID.');
  }

  const rawPrivateKey = env.GITHUB_APP_PRIVATE_KEY || '';
  if (!rawPrivateKey.trim()) {
    throw new GitHubConfigError('GITHUB_APP_PRIVATE_KEY must be configured.');
  }
  const privateKeyPem = normalizePrivateKeyPem(rawPrivateKey);

  const apiBaseUrl = normalizeApiBaseUrl(env.GITHUB_API_BASE_URL, nodeEnv);
  const webBaseUrl = normalizeApiBaseUrl(env.GITHUB_WEB_BASE_URL || DEFAULT_GITHUB_WEB_BASE_URL, nodeEnv);

  const rawSlug = (env.GITHUB_APP_SLUG || '').trim().toLowerCase();
  if (options.requireAppSlug && !rawSlug) {
    throw new GitHubConfigError('GITHUB_APP_SLUG must be configured.');
  }
  if (rawSlug && !APP_SLUG_RE.test(rawSlug)) {
    throw new GitHubConfigError('GITHUB_APP_SLUG contains invalid characters.');
  }

  const clientId = (env.GITHUB_CLIENT_ID || '').trim() || null;
  const clientSecret = (env.GITHUB_CLIENT_SECRET || '').trim() || null;
  if (options.requireOAuth && (!clientId || !clientSecret)) {
    throw new GitHubConfigError('GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be configured for GitHub OAuth.');
  }

  const webhookSecret = (env.GITHUB_WEBHOOK_SECRET || '').trim() || null;
  if (options.requireWebhookSecret && (!webhookSecret || webhookSecret.length < 16)) {
    throw new GitHubConfigError('GITHUB_WEBHOOK_SECRET must be configured with at least 16 characters.');
  }

  const rawTimeout = Number.parseInt((env.GITHUB_API_TIMEOUT_MS || '').trim(), 10);
  const requestTimeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(30_000, Math.max(1_000, rawTimeout))
    : 10_000;

  return {
    appId,
    privateKeyPem,
    apiBaseUrl,
    webBaseUrl,
    appSlug: rawSlug || null,
    clientId,
    clientSecret,
    webhookSecret,
    requestTimeoutMs,
  };
}

