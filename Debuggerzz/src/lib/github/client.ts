import {
  GITHUB_API_VERSION,
  GITHUB_USER_AGENT,
  assertGitHubServerContext,
  type GitHubAppConfig,
  type GitHubPermissionMode,
} from './config';
import {
  GitHubAuthError,
  GitHubConflictError,
  GitHubError,
  GitHubNotFoundError,
  GitHubPermissionError,
  GitHubRateLimitError,
  sanitizeGitHubErrorMessage,
} from './errors';
import { InstallationTokenManager } from './tokens';
import {
  validateBranchName,
  validateGitSha,
  validatePositiveInteger,
  validateRepoFilePath,
  validateRepoName,
  validateRepoOwner,
} from './validation';

export interface GitHubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  isPrivate: boolean;
  archived: boolean;
  defaultBranch: string;
  htmlUrl: string;
  permissions: {
    pull?: boolean;
    push?: boolean;
    admin?: boolean;
  };
}

export interface GitHubOAuthTokenResult {
  accessToken: string;
  refreshToken: string | null;
  expiresAtIso: string | null;
}

export interface GitHubAuthenticatedUser {
  id: number;
  login: string;
  avatarUrl: string | null;
}

export interface GitHubRepoContext {
  installationId: number;
  repositoryId: number;
  owner: string;
  repo: string;
}

export interface GitHubTreeEntryInput {
  path: string;
  mode: '100644';
  type: 'blob';
  sha: string;
}

export interface GitHubFileCommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  committedAt: string;
}

export interface GitHubApiClientOptions {
  config: GitHubAppConfig;
  tokenManager?: InstallationTokenManager;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function parseRetryAfter(headers: Headers, nowMs: number): number | undefined {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const secs = Number.parseInt(retryAfter, 10);
    if (Number.isFinite(secs) && secs > 0) return secs;
    const dateMs = Date.parse(retryAfter);
    if (Number.isFinite(dateMs) && dateMs > nowMs) {
      return Math.ceil((dateMs - nowMs) / 1000);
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

function mapRepoSummary(raw: any): GitHubRepoSummary {
  return {
    id: Number(raw.id),
    name: String(raw.name),
    fullName: String(raw.full_name),
    owner: String(raw.owner?.login || ''),
    isPrivate: Boolean(raw.private),
    archived: Boolean(raw.archived),
    defaultBranch: String(raw.default_branch || 'main'),
    htmlUrl: String(raw.html_url || ''),
    permissions: {
      pull: typeof raw.permissions?.pull === 'boolean' ? raw.permissions.pull : undefined,
      push: typeof raw.permissions?.push === 'boolean' ? raw.permissions.push : undefined,
      admin: typeof raw.permissions?.admin === 'boolean' ? raw.permissions.admin : undefined,
    },
  };
}

/**
 * Validated, rate-limit-aware, token-sanitized GitHub REST & Git Data API client.
 * Uses only minimum GitHub App permissions (Contents: R/W, Metadata: R).
 */
export class GitHubApiClient {
  private readonly config: GitHubAppConfig;
  private readonly tokenManager: InstallationTokenManager;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(options: GitHubApiClientOptions) {
    assertGitHubServerContext();
    this.config = options.config;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.tokenManager =
      options.tokenManager ??
      new InstallationTokenManager({
        config: options.config,
        fetchImpl: this.fetchImpl,
        now: this.now,
      });
  }

  private validateRepoCtx(ctx: GitHubRepoContext): GitHubRepoContext {
    return {
      installationId: validatePositiveInteger(ctx.installationId, 'installationId'),
      repositoryId: validatePositiveInteger(ctx.repositoryId, 'repositoryId'),
      owner: validateRepoOwner(ctx.owner),
      repo: validateRepoName(ctx.repo),
    };
  }

  private async requestJson<T>(params: {
    installationId: number;
    repositoryId: number | null;
    mode: GitHubPermissionMode;
    method: 'GET' | 'POST' | 'PUT' | 'PATCH';
    path: string;
    body?: unknown;
    allowAuthRefresh?: boolean;
    allowTransientGetRetry?: boolean;
  }): Promise<T> {
    assertGitHubServerContext();

    const isIdempotent = params.method === 'GET';
    const allowAuthRefresh = params.allowAuthRefresh ?? true;
    const allowTransientRetry = params.allowTransientGetRetry ?? isIdempotent;

    let tokenAttempt = 0;
    let transientAttempt = 0;

    while (true) {
      const tokenRecord = await this.tokenManager.getToken({
        installationId: params.installationId,
        repositoryId: params.repositoryId,
        mode: params.mode,
        forceRefresh: tokenAttempt > 0,
      });

      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
        'User-Agent': GITHUB_USER_AGENT,
        Authorization: `Bearer ${tokenRecord.token}`,
      };
      if (params.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      let response: Response;
      try {
        response = await this.fetchImpl(`${this.config.apiBaseUrl}${params.path}`, {
          method: params.method,
          headers,
          body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
          signal: AbortSignal.timeout(this.config.requestTimeoutMs),
        });
      } catch (err: unknown) {
        const isTimeout = err instanceof Error && err.name === 'TimeoutError';
        if (allowTransientRetry && transientAttempt < 1) {
          transientAttempt += 1;
          continue;
        }
        throw new GitHubError(
          isTimeout ? 'GitHub API request timed out.' : 'Network error communicating with GitHub API.',
          { code: isTimeout ? 'GITHUB_TIMEOUT' : 'GITHUB_API_ERROR', status: 502, isRetryable: true, cause: err }
        );
      }

      if (response.ok) {
        if (response.status === 204) return undefined as T;
        return (await response.json()) as T;
      }

      const nowMs = this.now();
      const retryAfterSeconds = parseRetryAfter(response.headers, nowMs);
      let rawMessage = `GitHub API error (HTTP ${response.status}).`;
      try {
        const errJson = (await response.json()) as { message?: string };
        if (errJson?.message) rawMessage = errJson.message;
      } catch {
        // Ignore non-JSON error body
      }
      const message = sanitizeGitHubErrorMessage(rawMessage);

      if (response.status === 401) {
        this.tokenManager.invalidate(params.installationId, params.repositoryId, params.mode);
        if (allowAuthRefresh && tokenAttempt < 1 && isIdempotent) {
          tokenAttempt += 1;
          continue;
        }
        throw new GitHubAuthError(`GitHub authorization failed or token expired: ${message}`, 401);
      }

      const lowerMsg = message.toLowerCase();
      const isSecondaryRateLimit =
        response.status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' ||
          lowerMsg.includes('rate limit') ||
          lowerMsg.includes('abuse detection'));

      if (response.status === 429 || isSecondaryRateLimit) {
        throw new GitHubRateLimitError(message, {
          status: response.status,
          retryAfterSeconds,
          resetAt: retryAfterSeconds ? nowMs + retryAfterSeconds * 1000 : null,
        });
      }

      if (response.status === 403) {
        throw new GitHubPermissionError(message, 403);
      }

      if (response.status === 404) {
        throw new GitHubNotFoundError(message);
      }

      if (response.status === 409 || response.status === 422) {
        throw new GitHubConflictError(message, { status: response.status });
      }

      if (response.status >= 500 && allowTransientRetry && transientAttempt < 1) {
        transientAttempt += 1;
        continue;
      }

      throw new GitHubError(message, {
        status: response.status,
        isRetryable: response.status >= 500,
        retryAfterSeconds,
      });
    }
  }

  /**
   * Lists repositories accessible to the installation.
   * Note: GitHub App installation tokens always return legacy repo.permissions.{pull,push} as false,
   * so authoritative read/write access is derived from the minted installation token permissions.
   */
  async listInstallationRepositories(
    installationId: number,
    options: { page?: number; perPage?: number } = {}
  ): Promise<{ totalCount: number; repositories: GitHubRepoSummary[] }> {
    const safeInstallId = validatePositiveInteger(installationId, 'installationId');
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const perPage = Math.min(100, Math.max(1, Math.floor(options.perPage ?? 50)));

    let tokenMode: GitHubPermissionMode = 'write';
    let grantedToken;
    try {
      grantedToken = await this.tokenManager.getToken({
        installationId: safeInstallId,
        repositoryId: null,
        mode: 'write',
      });
    } catch (err) {
      if (err instanceof GitHubPermissionError) {
        tokenMode = 'read';
        grantedToken = await this.tokenManager.getToken({
          installationId: safeInstallId,
          repositoryId: null,
          mode: 'read',
        });
      } else {
        throw err;
      }
    }

    const canWrite = grantedToken.permissions.contents === 'write';
    const canRead = canWrite || grantedToken.permissions.contents === 'read';

    const data = await this.requestJson<{ total_count?: number; repositories?: any[] }>({
      installationId: safeInstallId,
      repositoryId: null,
      mode: tokenMode,
      method: 'GET',
      path: `/installation/repositories?per_page=${perPage}&page=${page}`,
    });

    const repositories = Array.isArray(data?.repositories)
      ? data.repositories.map((raw) => {
          const summary = mapRepoSummary(raw);
          return {
            ...summary,
            permissions: {
              ...summary.permissions,
              pull: canRead,
              push: canWrite && !summary.archived,
            },
          };
        })
      : [];
    return {
      totalCount: Number(data?.total_count ?? repositories.length),
      repositories,
    };
  }

  async getRepository(
    ctx: GitHubRepoContext,
    tokenMode: GitHubPermissionMode = 'read'
  ): Promise<GitHubRepoSummary> {
    const safe = this.validateRepoCtx(ctx);
    const data = await this.requestJson<any>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: tokenMode,
      method: 'GET',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}`,
    });

    const summary = mapRepoSummary(data);
    if (summary.id !== safe.repositoryId) {
      throw new GitHubPermissionError('Repository ID mismatch detected for this GitHub connection.');
    }
    return summary;
  }

  /**
   * Confirms the installation token actually holds Contents: Write & Metadata: Read on the target repo.
   * Authoritative write access comes from the downscoped installation token grant — not GitHub's legacy
   * repo.permissions.push boolean (which GitHub always returns as false for App installation tokens).
   */
  async validateRepositoryWriteAccess(ctx: GitHubRepoContext): Promise<GitHubRepoSummary> {
    const safe = this.validateRepoCtx(ctx);
    const writeToken = await this.tokenManager.getToken({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'write',
    });
    const repo = await this.getRepository(safe, 'write');
    if (repo.archived) {
      throw new GitHubConflictError('Archived repositories are read-only and cannot be selected for solution storage.', {
        code: 'GITHUB_VALIDATION_ERROR',
        status: 409,
      });
    }
    return {
      ...repo,
      permissions: {
        ...repo.permissions,
        pull: true,
        push: writeToken.permissions.contents === 'write',
      },
    };
  }

  /**
   * Exchanges a GitHub App user-authorization code (NOT classic OAuth repo scope)
   * for a short-lived user token used solely to verify installation ownership.
   */
  async exchangeUserAuthorizationCode(params: {
    code: string;
    redirectUri: string;
  }): Promise<GitHubOAuthTokenResult> {
    assertGitHubServerContext();
    if (!this.config.clientId || !this.config.clientSecret) {
      throw new GitHubAuthError('GitHub App OAuth client credentials are not configured.', 500);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.webBaseUrl}/login/oauth/access_token`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': GITHUB_USER_AGENT,
        },
        body: JSON.stringify({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          code: params.code,
          redirect_uri: params.redirectUri,
        }),
        signal: AbortSignal.timeout(this.config.requestTimeoutMs),
      });
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      throw new GitHubError(
        isTimeout ? 'Timed out exchanging GitHub authorization code.' : 'Network error exchanging GitHub authorization code.',
        { code: isTimeout ? 'GITHUB_TIMEOUT' : 'GITHUB_API_ERROR', status: 502, isRetryable: true, cause: err }
      );
    }

    if (!response.ok) {
      throw new GitHubAuthError(`GitHub authorization code exchange failed (HTTP ${response.status}).`, 401);
    }

    const data = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (data.error || !data.access_token || typeof data.access_token !== 'string') {
      throw new GitHubAuthError(
        sanitizeGitHubErrorMessage(data.error_description || data.error || 'GitHub did not return a user access token.'),
        401
      );
    }

    const expiresAtIso =
      typeof data.expires_in === 'number' && Number.isFinite(data.expires_in) && data.expires_in > 0
        ? new Date(this.now() + data.expires_in * 1000).toISOString()
        : null;

    return {
      accessToken: data.access_token,
      refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : null,
      expiresAtIso,
    };
  }

  /**
   * Fetches the authenticated GitHub user identity from a user-to-server token.
   */
  async getAuthenticatedUser(userAccessToken: string): Promise<GitHubAuthenticatedUser> {
    assertGitHubServerContext();
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.apiBaseUrl}/user`, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': GITHUB_USER_AGENT,
          Authorization: `Bearer ${userAccessToken}`,
        },
        signal: AbortSignal.timeout(this.config.requestTimeoutMs),
      });
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      throw new GitHubError(
        isTimeout ? 'Timed out fetching GitHub user profile.' : 'Network error fetching GitHub user profile.',
        { code: isTimeout ? 'GITHUB_TIMEOUT' : 'GITHUB_API_ERROR', status: 502, isRetryable: true, cause: err }
      );
    }

    if (!response.ok) {
      throw new GitHubAuthError(`Failed to verify GitHub user identity (HTTP ${response.status}).`, 401);
    }

    const data = (await response.json()) as { id?: number; login?: string; avatar_url?: string | null };
    if (!data?.id || !data?.login) {
      throw new GitHubAuthError('GitHub returned an incomplete user identity.', 502);
    }

    return {
      id: validatePositiveInteger(data.id, 'githubUserId'),
      login: String(data.login),
      avatarUrl: typeof data.avatar_url === 'string' ? data.avatar_url : null,
    };
  }

  /**
   * Confirms the given installation_id actually belongs to the authenticated GitHub user
   * (prevents installation-ID spoofing during callback).
   */
  async verifyUserOwnsInstallation(userAccessToken: string, installationId: number): Promise<boolean> {
    assertGitHubServerContext();
    const safeInstallId = validatePositiveInteger(installationId, 'installationId');

    for (let page = 1; page <= 5; page += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(
          `${this.config.apiBaseUrl}/user/installations?per_page=100&page=${page}`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': GITHUB_API_VERSION,
              'User-Agent': GITHUB_USER_AGENT,
              Authorization: `Bearer ${userAccessToken}`,
            },
            signal: AbortSignal.timeout(this.config.requestTimeoutMs),
          }
        );
      } catch (err: unknown) {
        const isTimeout = err instanceof Error && err.name === 'TimeoutError';
        throw new GitHubError(
          isTimeout ? 'Timed out verifying GitHub installation ownership.' : 'Network error verifying GitHub installation ownership.',
          { code: isTimeout ? 'GITHUB_TIMEOUT' : 'GITHUB_API_ERROR', status: 502, isRetryable: true, cause: err }
        );
      }

      if (!response.ok) {
        const nowMs = this.now();
        const retryAfterSeconds = parseRetryAfter(response.headers, nowMs);
        if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
          throw new GitHubRateLimitError('GitHub rate limit exceeded while verifying installation ownership.', {
            status: response.status,
            retryAfterSeconds,
            resetAt: retryAfterSeconds ? nowMs + retryAfterSeconds * 1000 : null,
          });
        }
        throw new GitHubAuthError(`Failed to verify GitHub installation ownership (HTTP ${response.status}).`, 401);
      }

      const data = (await response.json()) as {
        total_count?: number;
        installations?: Array<{ id?: number }>;
      };
      const installs = Array.isArray(data?.installations) ? data.installations : [];
      if (installs.some((inst) => Number(inst?.id) === safeInstallId)) {
        return true;
      }
      if (installs.length < 100) {
        break;
      }
    }

    return false;
  }

  async getBranchRef(ctx: GitHubRepoContext, branch: string): Promise<{ ref: string; sha: string }> {
    const safe = this.validateRepoCtx(ctx);
    const safeBranch = validateBranchName(branch);
    const data = await this.requestJson<{ ref: string; object: { sha: string } }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'read',
      method: 'GET',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/git/ref/heads/${encodeURIComponent(safeBranch)}`,
    });
    return { ref: data.ref, sha: validateGitSha(data.object.sha, 'branch commit SHA') };
  }

  async getCommitTreeSha(ctx: GitHubRepoContext, commitSha: string): Promise<string> {
    const safe = this.validateRepoCtx(ctx);
    const safeSha = validateGitSha(commitSha, 'commit SHA');
    const data = await this.requestJson<{ tree: { sha: string } }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'read',
      method: 'GET',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/git/commits/${safeSha}`,
    });
    return validateGitSha(data.tree.sha, 'tree SHA');
  }

  async createBlob(ctx: GitHubRepoContext, utf8Content: string): Promise<{ sha: string }> {
    const safe = this.validateRepoCtx(ctx);
    const data = await this.requestJson<{ sha: string }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'write',
      method: 'POST',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/git/blobs`,
      body: { content: utf8Content, encoding: 'utf-8' },
      allowAuthRefresh: false,
      allowTransientGetRetry: false,
    });
    return { sha: validateGitSha(data.sha, 'blob SHA') };
  }

  async getBlobText(ctx: GitHubRepoContext, blobSha: string): Promise<{ content: string; sha: string; size: number }> {
    const safe = this.validateRepoCtx(ctx);
    const safeSha = validateGitSha(blobSha, 'blob SHA');
    const data = await this.requestJson<{ sha: string; content: string; encoding: string; size: number }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'read',
      method: 'GET',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/git/blobs/${safeSha}`,
    });
    const decoded =
      data.encoding === 'base64'
        ? Buffer.from(data.content.replace(/\s+/g, ''), 'base64').toString('utf8')
        : String(data.content ?? '');
    return { sha: data.sha, content: decoded, size: Number(data.size ?? Buffer.byteLength(decoded, 'utf8')) };
  }

  async createTree(
    ctx: GitHubRepoContext,
    baseTreeSha: string | null,
    entries: GitHubTreeEntryInput[]
  ): Promise<{ sha: string }> {
    const safe = this.validateRepoCtx(ctx);
    if (!entries.length) {
      throw new GitHubError('Cannot create an empty Git tree.', { code: 'GITHUB_VALIDATION_ERROR', status: 400 });
    }
    const sanitizedTree = entries.map((entry) => ({
      path: validateRepoFilePath(entry.path),
      mode: entry.mode,
      type: entry.type,
      sha: validateGitSha(entry.sha, 'entry blob SHA'),
    }));

    const payload: Record<string, unknown> = { tree: sanitizedTree };
    if (baseTreeSha) {
      payload.base_tree = validateGitSha(baseTreeSha, 'base tree SHA');
    }

    const data = await this.requestJson<{ sha: string }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'write',
      method: 'POST',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/git/trees`,
      body: payload,
      allowAuthRefresh: false,
      allowTransientGetRetry: false,
    });
    return { sha: validateGitSha(data.sha, 'new tree SHA') };
  }

  async createCommit(
    ctx: GitHubRepoContext,
    params: { message: string; treeSha: string; parents: string[] }
  ): Promise<{ sha: string }> {
    const safe = this.validateRepoCtx(ctx);
    const data = await this.requestJson<{ sha: string }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'write',
      method: 'POST',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/git/commits`,
      body: {
        message: params.message.slice(0, 1000),
        tree: validateGitSha(params.treeSha, 'tree SHA'),
        parents: params.parents.map((p) => validateGitSha(p, 'parent commit SHA')),
      },
      allowAuthRefresh: false,
      allowTransientGetRetry: false,
    });
    return { sha: validateGitSha(data.sha, 'commit SHA') };
  }

  async updateBranchRef(ctx: GitHubRepoContext, branch: string, commitSha: string): Promise<{ sha: string }> {
    const safe = this.validateRepoCtx(ctx);
    const safeBranch = validateBranchName(branch);
    const safeSha = validateGitSha(commitSha, 'commit SHA');
    const data = await this.requestJson<{ object: { sha: string } }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'write',
      method: 'PATCH',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/git/refs/heads/${encodeURIComponent(safeBranch)}`,
      body: { sha: safeSha, force: false },
      allowAuthRefresh: false,
      allowTransientGetRetry: false,
    });
    return { sha: validateGitSha(data.object.sha, 'updated ref SHA') };
  }

  /**
   * Fetches a single file at a specific branch or commit ref using optional ETag conditional GET.
   * Never downloads the entire repository.
   */
  async getFileAtRef(
    ctx: GitHubRepoContext,
    params: { path: string; ref: string; ifNoneMatch?: string | null; maxBytes?: number }
  ): Promise<
    | { notModified: true; etag: string | null }
    | { notModified: false; content: string; sha: string; size: number; etag: string | null }
  > {
    assertGitHubServerContext();
    const safe = this.validateRepoCtx(ctx);
    const safePath = validateRepoFilePath(params.path);
    const encodedPath = safePath.split('/').map(encodeURIComponent).join('/');
    const maxBytes = params.maxBytes ?? 512 * 1024;

    let tokenAttempt = 0;
    let transientAttempt = 0;
    while (true) {
      const tokenRecord = await this.tokenManager.getToken({
        installationId: safe.installationId,
        repositoryId: safe.repositoryId,
        mode: 'read',
        forceRefresh: tokenAttempt > 0,
      });

      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
        'User-Agent': GITHUB_USER_AGENT,
        Authorization: `Bearer ${tokenRecord.token}`,
      };
      if (params.ifNoneMatch && params.ifNoneMatch.trim()) {
        headers['If-None-Match'] = params.ifNoneMatch.trim();
      }

      let response: Response;
      try {
        response = await this.fetchImpl(
          `${this.config.apiBaseUrl}/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(params.ref)}`,
          {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(this.config.requestTimeoutMs),
          }
        );
      } catch (err: unknown) {
        if (transientAttempt < 1) {
          transientAttempt += 1;
          continue;
        }
        const isTimeout = err instanceof Error && err.name === 'TimeoutError';
        throw new GitHubError(
          isTimeout ? 'GitHub API request timed out.' : 'Network error communicating with GitHub API.',
          { code: isTimeout ? 'GITHUB_TIMEOUT' : 'GITHUB_API_ERROR', status: 502, isRetryable: true, cause: err }
        );
      }

      const etag = response.headers.get('etag');
      if (response.status === 304) {
        return { notModified: true, etag: etag ?? params.ifNoneMatch ?? null };
      }

      if (response.ok) {
        const data = (await response.json()) as {
          type?: string;
          sha?: string;
          size?: number;
          content?: string;
          encoding?: string;
        };
        if (data.type && data.type !== 'file') {
          throw new GitHubNotFoundError('Requested repository path is not a file.');
        }
        const size = Number(data.size ?? 0);
        if (size > maxBytes) {
          throw new GitHubError('Requested solution file exceeds maximum allowed size.', {
            code: 'GITHUB_VALIDATION_ERROR',
            status: 413,
          });
        }
        const content =
          data.encoding === 'base64' && typeof data.content === 'string'
            ? Buffer.from(data.content.replace(/\s+/g, ''), 'base64').toString('utf8')
            : typeof data.content === 'string'
            ? data.content
            : '';
        return {
          notModified: false,
          content,
          sha: validateGitSha(String(data.sha || ''), 'file blob SHA'),
          size: Number.isFinite(size) && size > 0 ? size : Buffer.byteLength(content, 'utf8'),
          etag,
        };
      }

      const nowMs = this.now();
      const retryAfterSeconds = parseRetryAfter(response.headers, nowMs);
      let rawMessage = `GitHub API error (HTTP ${response.status}).`;
      try {
        const errJson = (await response.json()) as { message?: string };
        if (errJson?.message) rawMessage = errJson.message;
      } catch {
        // Ignore non-JSON error body
      }
      const message = sanitizeGitHubErrorMessage(rawMessage);

      if (response.status === 401) {
        this.tokenManager.invalidate(safe.installationId, safe.repositoryId, 'read');
        if (tokenAttempt < 1) {
          tokenAttempt += 1;
          continue;
        }
        throw new GitHubAuthError(`GitHub authorization failed or token expired: ${message}`, 401);
      }

      const isRateLimit =
        response.status === 429 ||
        (response.status === 403 &&
          (response.headers.get('x-ratelimit-remaining') === '0' ||
            message.toLowerCase().includes('rate limit')));
      if (isRateLimit) {
        throw new GitHubRateLimitError(message, {
          status: response.status,
          retryAfterSeconds,
          resetAt: retryAfterSeconds ? nowMs + retryAfterSeconds * 1000 : null,
        });
      }
      if (response.status === 403) {
        throw new GitHubPermissionError(message, 403);
      }
      if (response.status === 404) {
        throw new GitHubNotFoundError(message);
      }
      if (response.status === 409 || response.status === 422) {
        throw new GitHubConflictError(message, { status: response.status });
      }
      if (response.status >= 500 && transientAttempt < 1) {
        transientAttempt += 1;
        continue;
      }
      throw new GitHubError(message, {
        status: response.status,
        isRetryable: response.status >= 500,
        retryAfterSeconds,
      });
    }
  }

  /**
   * Lists recent commits touching a single canonical solution file on the selected branch.
   * Never exposes tokens or downloads the entire repository history.
   */
  async listFileCommits(
    ctx: GitHubRepoContext,
    params: { path: string; ref: string; perPage?: number }
  ): Promise<GitHubFileCommitSummary[]> {
    const safe = this.validateRepoCtx(ctx);
    const safePath = validateRepoFilePath(params.path);
    const safeRef = validateBranchName(params.ref);
    const perPage = Math.min(20, Math.max(1, Math.floor(params.perPage ?? 10)));

    const data = await this.requestJson<any[]>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'read',
      method: 'GET',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/commits?path=${encodeURIComponent(safePath)}&sha=${encodeURIComponent(safeRef)}&per_page=${perPage}`,
    });

    if (!Array.isArray(data)) return [];
    const results: GitHubFileCommitSummary[] = [];
    for (const row of data) {
      if (!row || typeof row.sha !== 'string') continue;
      let sha: string;
      try {
        sha = validateGitSha(row.sha, 'commit SHA');
      } catch {
        continue;
      }
      const rawMessage = typeof row.commit?.message === 'string' ? row.commit.message : 'Commit';
      const firstLine = sanitizeGitHubErrorMessage(rawMessage.split(/\r?\n/)[0] || 'Commit').slice(0, 160);
      const authorName = sanitizeGitHubErrorMessage(
        String(row.commit?.author?.name || row.author?.login || 'GitHub User')
      ).slice(0, 80);
      const committedAt =
        typeof row.commit?.author?.date === 'string' && row.commit.author.date
          ? row.commit.author.date
          : typeof row.commit?.committer?.date === 'string'
          ? row.commit.committer.date
          : '';
      results.push({
        sha,
        shortSha: sha.slice(0, 7),
        message: firstLine,
        authorName,
        committedAt,
      });
    }
    return results;
  }

  /**
   * Creates the initial README.md commit on a freshly created empty repository (no extra permissions needed).
   */
  async bootstrapEmptyRepository(
    ctx: GitHubRepoContext,
    branch: string,
    readmeMarkdown: string
  ): Promise<{ commitSha: string; blobSha: string }> {
    const safe = this.validateRepoCtx(ctx);
    const safeBranch = validateBranchName(branch);
    const data = await this.requestJson<{ commit: { sha: string }; content: { sha: string } }>({
      installationId: safe.installationId,
      repositoryId: safe.repositoryId,
      mode: 'write',
      method: 'PUT',
      path: `/repos/${encodeURIComponent(safe.owner)}/${encodeURIComponent(safe.repo)}/contents/README.md`,
      body: {
        message: 'chore: initialize Debuggerzz solutions repository',
        content: Buffer.from(readmeMarkdown, 'utf8').toString('base64'),
        branch: safeBranch,
      },
      allowAuthRefresh: false,
      allowTransientGetRetry: false,
    });
    return {
      commitSha: validateGitSha(data.commit.sha, 'bootstrap commit SHA'),
      blobSha: validateGitSha(data.content.sha, 'bootstrap blob SHA'),
    };
  }
}

