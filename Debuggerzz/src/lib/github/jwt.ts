import crypto from 'node:crypto';
import { assertGitHubServerContext, type GitHubAppConfig } from './config';
import { GitHubConfigError } from './errors';

const CLOCK_SKEW_BACKDATE_SECONDS = 60;
const JWT_LIFETIME_SECONDS = 480; // 8m forward + 1m backdate = 9m total (< GitHub's 10m hard cap)

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export interface GeneratedAppJwt {
  token: string;
  iat: number;
  exp: number;
  iss: string;
}

/**
 * Generates a short-lived RS256 JWT authenticating Debuggerzz as the GitHub App.
 * Never logs or persists the signed JWT.
 */
export function generateGitHubAppJwt(
  config: Pick<GitHubAppConfig, 'appId' | 'privateKeyPem'> & { clientId?: string | null },
  nowMs: number = Date.now()
): GeneratedAppJwt {
  assertGitHubServerContext();

  const clientId = typeof config.clientId === 'string' ? config.clientId.trim() : '';
  if (!clientId && (!config.appId || !/^\d{1,20}$/.test(config.appId))) {
    throw new GitHubConfigError('Invalid GitHub App ID or Client ID for JWT generation.');
  }
  if (!Number.isFinite(nowMs) || nowMs <= 0) {
    throw new GitHubConfigError('Invalid timestamp for JWT generation.');
  }

  const issuer = clientId || config.appId;
  const nowSec = Math.floor(nowMs / 1000);
  const iat = nowSec - CLOCK_SKEW_BACKDATE_SECONDS;
  const exp = nowSec + JWT_LIFETIME_SECONDS;

  const headerEncoded = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payloadEncoded = toBase64Url(JSON.stringify({ iat, exp, iss: issuer }));
  const signingInput = `${headerEncoded}.${payloadEncoded}`;

  let signature: Buffer;
  try {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    signature = signer.sign(config.privateKeyPem);
  } catch {
    throw new GitHubConfigError('Failed to sign GitHub App JWT with configured private key.');
  }

  return {
    token: `${signingInput}.${toBase64Url(signature)}`,
    iat,
    exp,
    iss: issuer,
  };
}

