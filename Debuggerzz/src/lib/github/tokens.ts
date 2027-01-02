import {
  GITHUB_API_VERSION,
  GITHUB_USER_AGENT,
  REQUIRED_GITHUB_READ_PERMISSIONS,
  REQUIRED_GITHUB_WRITE_PERMISSIONS,
  assertGitHubServerContext,
  type GitHubAppConfig,
  type GitHubPermissionMode,
} from './config';
import {
  GitHubAuthError,
  GitHubError,
  GitHubNotFoundError,
  GitHubPermissionError,
  GitHubRateLimitError,
} from './errors';
import { generateGitHubAppJwt } from './jwt';
import { validatePositiveInteger } from './validation';

const EXPIRY_SAFETY_BUFFER_MS = 5 * 60 * 1000; // Refresh 5 minutes before token expiry
const MAX_CACHE_ENTRIES = 1000;

export interface InstallationTokenRecord {
  token: string;
  expiresAtMs: number;
  permissions: Record<string, string>;
  installationId: number;
  repositoryId: number | null;
  mode: GitHubPermissionMode;
}

export interface InstallationTokenManagerOptions {
  config: GitHubAppConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  expiryBufferMs?: number;
}

function parseRetryAfterSeconds(headers: Headers, nowMs: number): number | undefined {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const asInt = Number.parseInt(retryAfter, 10);
    if (Number.isFinite(asInt) && asInt > 0) return asInt;
    const asDate = Date.parse(retryAfter);
    if (Number.isFinite(asDate) && asDate > nowMs) {
      return Math.ceil((asDate - nowMs) / 1000);
    }
  }
  const resetHeader = headers.get('x-ratelimit-reset');
  if (resetHeader) {
    const resetSec = Number.parseInt(resetHeader, 10);
    if (Number.isFinite(resetSec) && resetSec * 1000 > nowMs) {
      return Math.ceil((resetSec * 1000 - nowMs) / 1000);
    }
  }
  return undefined;
}

/**
 * Validates that granted GitHub installation permissions satisfy Debuggerzz's minimum contract
 * (Contents: Read or Write depending on mode, Metadata: Read).
 */
export function assertGrantedPermissions(
  granted: Record<string, string> | undefined | null,
  mode: GitHubPermissionMode
): void {
  if (!granted || typeof granted !== 'object') {
    throw new GitHubPermissionError('GitHub installation token did not return permission metadata.');
  }

  const metaPerm = String(granted.metadata || '').toLowerCase();
  if (metaPerm !== 'read' && metaPerm !== 'write') {
    throw new GitHubPermissionError('GitHub App installation is missing required "Metadata: Read" permission.');
  }

  const contentsPerm = String(granted.contents || '').toLowerCase();
  if (mode === 'write' && contentsPerm !== 'write') {
    throw new GitHubPermissionError('GitHub App installation is missing required "Contents: Write" permission.');
  }
  if (mode === 'read' && contentsPerm !== 'read' && contentsPerm !== 'write') {
    throw new GitHubPermissionError('GitHub App installation is missing required "Contents: Read" permission.');
  }
}

/**
 * Exchanges short-lived GitHub App JWTs for downscoped installation access tokens.
 * Tokens live strictly in server memory and are NEVER persisted to Supabase or sent to browsers.
 */
export class InstallationTokenManager {
  private readonly config: GitHubAppConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly expiryBufferMs: number;
  private readonly cache = new Map<string, InstallationTokenRecord>();
  private readonly inFlight = new Map<string, Promise<InstallationTokenRecord>>();

  constructor(options: InstallationTokenManagerOptions) {
    assertGitHubServerContext();
    this.config = options.config;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.expiryBufferMs = options.expiryBufferMs ?? EXPIRY_SAFETY_BUFFER_MS;
  }

  private buildCacheKey(installationId: number, repositoryId: number | null, mode: GitHubPermissionMode): string {
    return `${installationId}:${repositoryId ?? 'all'}:${mode}`;
  }

  invalidate(installationId: number, repositoryId: number | null = null, mode?: GitHubPermissionMode): void {
    if (mode) {
      this.cache.delete(this.buildCacheKey(installationId, repositoryId, mode));
      return;
    }
    const prefix = `${installationId}:${repositoryId ?? 'all'}:`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  invalidateAllForInstallation(installationId: number): void {
    const prefix = `${installationId}:`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  async getToken(params: {
    installationId: number;
    repositoryId?: number | null;
    mode: GitHubPermissionMode;
    forceRefresh?: boolean;
  }): Promise<InstallationTokenRecord> {
    assertGitHubServerContext();

    const installationId = validatePositiveInteger(params.installationId, 'installationId');
    const repositoryId =
      params.repositoryId !== undefined && params.repositoryId !== null
        ? validatePositiveInteger(params.repositoryId, 'repositoryId')
        : null;
    const mode = params.mode;
    const cacheKey = this.buildCacheKey(installationId, repositoryId, mode);
    const nowMs = this.now();

    if (!params.forceRefresh) {
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expiresAtMs - this.expiryBufferMs > nowMs) {
        return cached;
      }
      if (cached) {
        this.cache.delete(cacheKey);
      }
      const existingFlight = this.inFlight.get(cacheKey);
      if (existingFlight) {
        return existingFlight;
      }
    }

    const mintPromise = this.mintInstallationToken({
      installationId,
      repositoryId,
      mode,
      cacheKey,
      nowMs,
    });
    this.inFlight.set(cacheKey, mintPromise);
    try {
      return await mintPromise;
    } finally {
      if (this.inFlight.get(cacheKey) === mintPromise) {
        this.inFlight.delete(cacheKey);
      }
    }
  }

  private async mintInstallationToken(params: {
    installationId: number;
    repositoryId: number | null;
    mode: GitHubPermissionMode;
    cacheKey: string;
    nowMs: number;
  }): Promise<InstallationTokenRecord> {
    const { installationId, repositoryId, mode, cacheKey, nowMs } = params;
    const appJwt = generateGitHubAppJwt(this.config, nowMs);
    const requestedPermissions =
      mode === 'write' ? REQUIRED_GITHUB_WRITE_PERMISSIONS : REQUIRED_GITHUB_READ_PERMISSIONS;

    const payload: Record<string, unknown> = { permissions: requestedPermissions };
    if (repositoryId !== null) {
      payload.repository_ids = [repositoryId];
    }

    let response: Response;
    try {
      response = await this.fetchImpl(
        `${this.config.apiBaseUrl}/app/installations/${installationId}/access_tokens`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': GITHUB_API_VERSION,
            'User-Agent': GITHUB_USER_AGENT,
            Authorization: `Bearer ${appJwt.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.config.requestTimeoutMs),
        }
      );
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      throw new GitHubError(
        isTimeout ? 'Timed out requesting GitHub installation token.' : 'Network error requesting GitHub installation token.',
        { code: isTimeout ? 'GITHUB_TIMEOUT' : 'GITHUB_API_ERROR', status: 502, isRetryable: true, cause: err }
      );
    }

    if (!response.ok) {
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers, nowMs);
      if (response.status === 401) {
        throw new GitHubAuthError('GitHub App JWT authentication failed. Verify GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY.', 401);
      }
      if (response.status === 404) {
        throw new GitHubNotFoundError('GitHub App installation or repository is no longer accessible.');
      }
      if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
        throw new GitHubRateLimitError('GitHub rate limit exceeded while minting installation token.', {
          status: response.status,
          retryAfterSeconds,
          resetAt: retryAfterSeconds ? nowMs + retryAfterSeconds * 1000 : null,
        });
      }
      if (response.status === 403 || response.status === 422) {
        throw new GitHubPermissionError(
          'GitHub denied the requested repository permissions or repository access for this installation.',
          403
        );
      }
      throw new GitHubError(`GitHub installation token request failed (HTTP ${response.status}).`, {
        status: response.status,
        isRetryable: response.status >= 500,
      });
    }

    const body = (await response.json()) as {
      token?: unknown;
      expires_at?: unknown;
      permissions?: Record<string, string>;
    };

    if (typeof body.token !== 'string' || !body.token.trim()) {
      throw new GitHubAuthError('GitHub returned an empty installation access token.', 502);
    }

    const expiresAtMs = typeof body.expires_at === 'string' ? Date.parse(body.expires_at) : Number.NaN;
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
      throw new GitHubAuthError('GitHub returned an already-expired or invalid installation access token.', 401);
    }

    assertGrantedPermissions(body.permissions, mode);

    const record: InstallationTokenRecord = {
      token: body.token,
      expiresAtMs,
      permissions: { ...(body.permissions || {}) },
      installationId,
      repositoryId,
      mode,
    };

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(cacheKey, record);

    return record;
  }
}

