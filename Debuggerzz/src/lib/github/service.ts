import crypto from 'node:crypto';
import { encryptKey } from '../security/encryption';
import {
  assertConnectionOwnership,
  assertPublicRepoAcknowledged,
  requireAuthenticatedUser,
  toSafeConnectionDto,
  type SafeGitHubConnectionDto,
} from './authorization';
import type { GitHubApiClient, GitHubRepoSummary } from './client';
import type { GitHubAppConfig } from './config';
import {
  GitHubAuthError,
  GitHubConflictError,
  GitHubError,
  GitHubNotFoundError,
  GitHubPermissionError,
  GitHubValidationError,
  sanitizeGitHubErrorMessage,
} from './errors';
import type { GitHubStorageStore } from './store';
import {
  validateBranchName,
  validateGitSha,
  validatePositiveInteger,
  validateRepoName,
  validateRepoOwner,
  validateRootPath,
  verifyWebhookSignature,
} from './validation';

export const GITHUB_INSTALL_STATE_COOKIE = 'gh_install_state';
export const GITHUB_INSTALL_RETURN_COOKIE = 'gh_install_return_to';
export const GITHUB_INSTALL_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_WEBHOOK_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_RETURN_PATH = '/settings/profile';

const SUPPORTED_WEBHOOK_EVENTS = new Set([
  'installation',
  'installation_repositories',
  'push',
  'repository',
]);

const FORBIDDEN_SELECT_KEYS = new Set([
  'url',
  'repoUrl',
  'repositoryUrl',
  'cloneUrl',
  'htmlUrl',
  'userId',
  'user_id',
  'installationId',
  'installation_id',
]);

export interface CookieInstruction {
  name: string;
  value: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax';
  maxAge: number;
  path: string;
}

export interface ServiceContext {
  config: GitHubAppConfig;
  client: GitHubApiClient;
  store: GitHubStorageStore;
  now?: () => number;
  isProduction?: boolean;
  encrypt?: (plain: string, options?: { aad?: string }) => string;
}

function hashStateToken(rawState: string): string {
  return crypto.createHash('sha256').update(rawState, 'utf8').digest('hex');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validates that post-OAuth redirects stay strictly on internal application paths
 * without open redirects, backslashes, or CRLF injection.
 */
export function sanitizeGitHubReturnPath(raw: unknown, fallback = DEFAULT_RETURN_PATH): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  if (trimmed.includes('\\') || /[\r\n\0]/.test(trimmed)) return fallback;
  const pathOnly = trimmed.split(/[?#]/)[0].toLowerCase();
  if (
    pathOnly === '/login' ||
    pathOnly === '/signup' ||
    pathOnly.startsWith('/api/github/callback') ||
    pathOnly.startsWith('/api/auth/callback')
  ) {
    return fallback;
  }
  return trimmed.length <= 300 ? trimmed : fallback;
}

function appendQuery(path: string, key: string, value: string): string {
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function buildCookieClear(name: string, isProduction: boolean): CookieInstruction {
  return {
    name,
    value: '',
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 0,
    path: '/api/github/callback',
  };
}

/**
 * Phase 2A/2B: Initiates secure GitHub App installation authorization flow.
 * Does NOT request classic OAuth repo scope — relies strictly on App-level minimum permissions.
 */
export async function executeGitHubInstall(
  ctx: ServiceContext,
  input: {
    user: { id?: string | null } | null;
    returnTo?: string | null;
  }
): Promise<{ redirectUrl: string; cookies: CookieInstruction[] }> {
  const user = requireAuthenticatedUser(input.user);
  if (!ctx.config.appSlug) {
    throw new GitHubError('GITHUB_APP_SLUG is not configured.', { code: 'GITHUB_CONFIG_ERROR', status: 500 });
  }

  const nowMs = (ctx.now ?? Date.now)();
  const isProduction = ctx.isProduction ?? process.env.NODE_ENV === 'production';
  const returnTo = sanitizeGitHubReturnPath(input.returnTo);
  const rawState = crypto.randomBytes(32).toString('hex');
  const stateHash = hashStateToken(rawState);
  const expiresAtIso = new Date(nowMs + GITHUB_INSTALL_STATE_TTL_MS).toISOString();

  await ctx.store.createInstallState({
    stateHash,
    userId: user.id,
    returnTo,
    expiresAtIso,
  });

  const redirectUrl = `${ctx.config.webBaseUrl}/apps/${encodeURIComponent(ctx.config.appSlug)}/installations/new?state=${encodeURIComponent(rawState)}`;

  return {
    redirectUrl,
    cookies: [
      {
        name: GITHUB_INSTALL_STATE_COOKIE,
        value: rawState,
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        maxAge: Math.floor(GITHUB_INSTALL_STATE_TTL_MS / 1000),
        path: '/api/github/callback',
      },
      {
        name: GITHUB_INSTALL_RETURN_COOKIE,
        value: returnTo,
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        maxAge: Math.floor(GITHUB_INSTALL_STATE_TTL_MS / 1000),
        path: '/api/github/callback',
      },
    ],
  };
}

/**
 * Phase 2A/2B: Validates CSRF state, prevents replay, verifies installation ownership
 * against the authenticated GitHub user, encrypts optional user token with dedicated key,
 * and saves connection metadata.
 */
export async function executeGitHubCallback(
  ctx: ServiceContext,
  input: {
    user: { id?: string | null } | null;
    searchParams: URLSearchParams;
    cookieState?: string | null;
    cookieReturnTo?: string | null;
    callbackRedirectUri: string;
  }
): Promise<{ redirectPath: string; cookies: CookieInstruction[]; status: 'connected' | 'cancelled' | 'pending' | 'error'; errorCode?: string }> {
  const user = requireAuthenticatedUser(input.user);
  const nowMs = (ctx.now ?? Date.now)();
  const isProduction = ctx.isProduction ?? process.env.NODE_ENV === 'production';
  const fallbackReturn = sanitizeGitHubReturnPath(input.cookieReturnTo);
  const clearCookies = [
    buildCookieClear(GITHUB_INSTALL_STATE_COOKIE, isProduction),
    buildCookieClear(GITHUB_INSTALL_RETURN_COOKIE, isProduction),
  ];

  const stateParam = input.searchParams.get('state')?.trim() || '';
  const cookieState = input.cookieState?.trim() || '';

  // 1. Constant-time CSRF cookie verification (rejects missing or mismatched state before DB hit).
  if (!stateParam || !cookieState || !/^[0-9a-f]{64}$/i.test(stateParam) || !constantTimeStringEqual(stateParam, cookieState)) {
    return {
      redirectPath: appendQuery(fallbackReturn, 'github_error', 'invalid_state'),
      cookies: clearCookies,
      status: 'error',
      errorCode: 'invalid_state',
    };
  }

  // 2. Atomic single-use DB consumption bound strictly to user.id (blocks expiry, replay, and cross-user swaps).
  const consumed = await ctx.store.consumeInstallStateAtomic({
    stateHash: hashStateToken(stateParam),
    userId: user.id,
    nowIso: new Date(nowMs).toISOString(),
  });
  if (!consumed) {
    return {
      redirectPath: appendQuery(fallbackReturn, 'github_error', 'expired_or_replayed_state'),
      cookies: clearCookies,
      status: 'error',
      errorCode: 'expired_or_replayed_state',
    };
  }

  const returnTo = sanitizeGitHubReturnPath(consumed.return_to, fallbackReturn);

  // 3. Handle cancelled authorization or org-approval-pending flows cleanly.
  const oauthError = input.searchParams.get('error');
  const setupAction = (input.searchParams.get('setup_action') || '').toLowerCase();
  if (oauthError) {
    const code = oauthError === 'access_denied' ? 'cancelled' : 'authorization_failed';
    return {
      redirectPath: appendQuery(returnTo, oauthError === 'access_denied' ? 'github_status' : 'github_error', code),
      cookies: clearCookies,
      status: oauthError === 'access_denied' ? 'cancelled' : 'error',
      errorCode: oauthError === 'access_denied' ? undefined : code,
    };
  }
  if (setupAction === 'request') {
    return {
      redirectPath: appendQuery(returnTo, 'github_status', 'pending_approval'),
      cookies: clearCookies,
      status: 'pending',
    };
  }

  // 4. Validate installation_id and mandatory user-authorization code.
  const rawInstallId = input.searchParams.get('installation_id');
  const code = input.searchParams.get('code')?.trim() || '';
  if (!rawInstallId || !code) {
    return {
      redirectPath: appendQuery(returnTo, 'github_error', 'missing_authorization_params'),
      cookies: clearCookies,
      status: 'error',
      errorCode: 'missing_authorization_params',
    };
  }

  let installationId: number;
  try {
    installationId = validatePositiveInteger(rawInstallId, 'installation_id');
  } catch {
    return {
      redirectPath: appendQuery(returnTo, 'github_error', 'invalid_installation_id'),
      cookies: clearCookies,
      status: 'error',
      errorCode: 'invalid_installation_id',
    };
  }

  // 5. Verify installation is not already linked to a different Debuggerzz user.
  const existingByInstall = await ctx.store.getConnectionByInstallationId(installationId);
  if (existingByInstall && existingByInstall.user_id !== user.id) {
    return {
      redirectPath: appendQuery(returnTo, 'github_error', 'installation_already_linked'),
      cookies: clearCookies,
      status: 'error',
      errorCode: 'installation_already_linked',
    };
  }

  // 6. Exchange GitHub App user-authorization code & prove installation belongs to this GitHub user.
  try {
    const tokenRes = await ctx.client.exchangeUserAuthorizationCode({
      code,
      redirectUri: input.callbackRedirectUri,
    });
    const ghUser = await ctx.client.getAuthenticatedUser(tokenRes.accessToken);
    const ownsInstallation = await ctx.client.verifyUserOwnsInstallation(tokenRes.accessToken, installationId);
    if (!ownsInstallation) {
      return {
        redirectPath: appendQuery(returnTo, 'github_error', 'installation_ownership_failed'),
        cookies: clearCookies,
        status: 'error',
        errorCode: 'installation_ownership_failed',
      };
    }

    const encryptFn = ctx.encrypt ?? encryptKey;
    const encryptedUserToken = encryptFn(tokenRes.accessToken, { aad: `${user.id}:github_user_token` });
    const encryptedUserRefreshToken = tokenRes.refreshToken
      ? encryptFn(tokenRes.refreshToken, { aad: `${user.id}:github_user_refresh_token` })
      : null;

    await ctx.store.upsertConnection({
      userId: user.id,
      githubUserId: ghUser.id,
      githubUsername: ghUser.login,
      githubAvatarUrl: ghUser.avatarUrl,
      installationId,
      encryptedUserToken,
      encryptedUserRefreshToken,
      userTokenExpiresAt: tokenRes.expiresAtIso,
    });

    return {
      redirectPath: appendQuery(returnTo, 'github_status', 'connected'),
      cookies: clearCookies,
      status: 'connected',
    };
  } catch (err) {
    const errCode =
      err instanceof GitHubConflictError
        ? 'installation_already_linked'
        : err instanceof GitHubError && err.code === 'GITHUB_RATE_LIMIT'
        ? 'rate_limited'
        : 'callback_failed';
    return {
      redirectPath: appendQuery(returnTo, 'github_error', errCode),
      cookies: clearCookies,
      status: 'error',
      errorCode: errCode,
    };
  }
}

export interface SafeRepositoryListItem {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  isPrivate: boolean;
  archived: boolean;
  defaultBranch: string;
  permissions: {
    pull?: boolean;
    push?: boolean;
  };
}

function toSafeRepoListItem(repo: GitHubRepoSummary): SafeRepositoryListItem {
  return {
    id: repo.id,
    owner: repo.owner,
    name: repo.name,
    fullName: repo.fullName,
    isPrivate: repo.isPrivate,
    archived: repo.archived,
    defaultBranch: repo.defaultBranch,
    permissions: {
      pull: repo.permissions.pull,
      push: repo.permissions.push,
    },
  };
}

/**
 * GET /api/github/repositories
 */
export async function executeListRepositories(
  ctx: ServiceContext,
  input: {
    user: { id?: string | null } | null;
    page?: number;
    perPage?: number;
  }
): Promise<{ totalCount: number; repositories: SafeRepositoryListItem[] }> {
  const user = requireAuthenticatedUser(input.user);
  const connection = assertConnectionOwnership(user.id, await ctx.store.getConnectionByUserId(user.id));

  const res = await ctx.client.listInstallationRepositories(connection.installation_id, {
    page: input.page,
    perPage: input.perPage,
  });

  return {
    totalCount: res.totalCount,
    repositories: res.repositories.map(toSafeRepoListItem),
  };
}

/**
 * POST /api/github/repositories/select
 * Rejects arbitrary URLs and client-supplied user/installation IDs.
 * Verifies installation grant, write permission, non-archived status, branch existence, and public ack.
 */
export async function executeSelectRepository(
  ctx: ServiceContext,
  input: {
    user: { id?: string | null } | null;
    body: unknown;
  }
): Promise<SafeGitHubConnectionDto> {
  const user = requireAuthenticatedUser(input.user);
  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    throw new GitHubValidationError('Request body must be a JSON object.');
  }

  const record = input.body as Record<string, unknown>;
  for (const forbidden of FORBIDDEN_SELECT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(record, forbidden)) {
      throw new GitHubValidationError(`Unsupported field "${forbidden}". Select a repository by repoId from your authorized installation.`);
    }
  }

  const repoId = validatePositiveInteger(record.repoId, 'repoId');
  const requestedBranch =
    typeof record.branch === 'string' && record.branch.trim()
      ? validateBranchName(record.branch.trim())
      : null;
  const rootPath = validateRootPath(typeof record.rootPath === 'string' ? record.rootPath : '');
  const acknowledgePublic = record.acknowledgePublic === true;

  const connection = assertConnectionOwnership(user.id, await ctx.store.getConnectionByUserId(user.id));

  // Verify repository actually belongs to this user's authorized installation (prevents cross-installation probing).
  let matchedRepo: GitHubRepoSummary | null = null;
  for (let page = 1; page <= 5; page += 1) {
    const listed = await ctx.client.listInstallationRepositories(connection.installation_id, {
      page,
      perPage: 100,
    });
    const found = listed.repositories.find((r) => r.id === repoId);
    if (found) {
      matchedRepo = found;
      break;
    }
    if (listed.repositories.length < 100) break;
  }
  if (!matchedRepo) {
    throw new GitHubPermissionError('Selected repository is not accessible through your Debuggerzz GitHub App installation.', 403);
  }

  const repoCtx = {
    installationId: connection.installation_id,
    repositoryId: matchedRepo.id,
    owner: matchedRepo.owner,
    repo: matchedRepo.name,
  };

  // Enforce Contents: Write + Metadata: Read, non-archived status, and matching repo identity.
  const verifiedRepo = await ctx.client.validateRepositoryWriteAccess(repoCtx);
  if (verifiedRepo.id !== repoId) {
    throw new GitHubPermissionError('Repository identity mismatch detected.', 403);
  }
  if (verifiedRepo.archived) {
    throw new GitHubConflictError('Archived repositories cannot be selected for solution storage.', {
      code: 'GITHUB_VALIDATION_ERROR',
      status: 409,
    });
  }

  assertPublicRepoAcknowledged({ isPrivate: verifiedRepo.isPrivate, acknowledgePublic });

  const targetBranch = requestedBranch || verifiedRepo.defaultBranch;
  // Verify branch exists on GitHub (empty repos return 409 Conflict from GitHub and are allowed only on default branch).
  try {
    await ctx.client.getBranchRef(repoCtx, targetBranch);
  } catch (err) {
    if (err instanceof GitHubConflictError && err.status === 409 && targetBranch === verifiedRepo.defaultBranch) {
      // Freshly created empty repo — bootstrap commit will happen on first sync.
    } else if (err instanceof GitHubNotFoundError) {
      throw new GitHubValidationError(`Branch "${targetBranch}" does not exist in ${verifiedRepo.fullName}.`);
    } else {
      throw err;
    }
  }

  const nowIso = new Date((ctx.now ?? Date.now)()).toISOString();
  const savedRepo = await ctx.store.upsertActiveRepository({
    userId: user.id,
    connectionId: connection.id,
    repoId: verifiedRepo.id,
    repoOwner: verifiedRepo.owner,
    repoName: verifiedRepo.name,
    fullName: verifiedRepo.fullName,
    isPrivate: verifiedRepo.isPrivate,
    isArchived: verifiedRepo.archived,
    publicRepoAckAt: verifiedRepo.isPrivate ? null : nowIso,
    defaultBranch: targetBranch,
    rootPath,
    permissions: {
      contents: 'write',
      metadata: 'read',
      pull: verifiedRepo.permissions.pull,
      push: verifiedRepo.permissions.push,
    },
  });

  return toSafeConnectionDto(connection, savedRepo);
}

/**
 * GET /api/github/connection
 */
export async function executeGetConnection(
  ctx: Pick<ServiceContext, 'store'>,
  input: { user: { id?: string | null } | null }
): Promise<SafeGitHubConnectionDto & { syncedSolutionsCount: number; pendingSolutionsCount: number }> {
  const user = requireAuthenticatedUser(input.user);
  const connection = await ctx.store.getConnectionByUserId(user.id);
  const counts = await ctx.store.countSolutionSyncStatuses(user.id);

  if (!connection) {
    return {
      connected: false,
      githubUsername: '',
      githubAvatarUrl: null,
      syncStatus: 'revoked',
      lastError: null,
      connectedAt: '',
      activeRepository: null,
      syncedSolutionsCount: counts.syncedCount,
      pendingSolutionsCount: counts.pendingCount,
    };
  }

  const activeRepo = await ctx.store.getActiveRepositoryByUserId(user.id);
  const dto = toSafeConnectionDto(connection, activeRepo);
  return {
    ...dto,
    syncedSolutionsCount: counts.syncedCount,
    pendingSolutionsCount: counts.pendingCount,
  };
}

/**
 * DELETE /api/github/connection
 * Preserves previously synced GitHub solutions and pending solution rows.
 */
export async function executeDisconnectConnection(
  ctx: Pick<ServiceContext, 'store' | 'now'>,
  input: { user: { id?: string | null } | null }
): Promise<{
  disconnected: boolean;
  preserved: { syncedSolutionsCount: number; pendingSolutionsCount: number };
}> {
  const user = requireAuthenticatedUser(input.user);
  const connection = await ctx.store.getConnectionByUserId(user.id);
  const counts = await ctx.store.countSolutionSyncStatuses(user.id);

  if (!connection || connection.sync_status === 'revoked') {
    return {
      disconnected: true,
      preserved: {
        syncedSolutionsCount: counts.syncedCount,
        pendingSolutionsCount: counts.pendingCount,
      },
    };
  }

  assertConnectionOwnership(user.id, connection);
  const nowIso = new Date((ctx.now ?? Date.now)()).toISOString();

  await ctx.store.revokeConnection({
    connectionId: connection.id,
    reason: 'Disconnected by user',
    nowIso,
  });
  await ctx.store.deactivateRepositories({ connectionId: connection.id });

  return {
    disconnected: true,
    preserved: {
      syncedSolutionsCount: counts.syncedCount,
      pendingSolutionsCount: counts.pendingCount,
    },
  };
}

/**
 * Phase 2C: Secure GitHub App webhook processor.
 * Verifies HMAC-SHA256 signature, delivery idempotency, event allowlist, and payload shape.
 * Never trusts webhook user IDs — resolves solely via installation_id / repo_id.
 */
export async function executeWebhookEvent(
  ctx: Pick<ServiceContext, 'config' | 'store' | 'now'>,
  input: {
    rawBody: string | Buffer;
    signatureHeader: string | null;
    eventHeader: string | null;
    deliveryHeader: string | null;
  }
): Promise<{ status: number; body: Record<string, unknown> }> {
  const byteLen = typeof input.rawBody === 'string' ? Buffer.byteLength(input.rawBody, 'utf8') : input.rawBody.byteLength;
  if (byteLen > MAX_WEBHOOK_BODY_BYTES) {
    return { status: 413, body: { success: false, error: 'Webhook payload too large.' } };
  }

  if (!ctx.config.webhookSecret) {
    throw new GitHubAuthError('GITHUB_WEBHOOK_SECRET is not configured.', 500);
  }

  const validSignature = verifyWebhookSignature(input.rawBody, input.signatureHeader, ctx.config.webhookSecret);
  if (!validSignature) {
    return { status: 401, body: { success: false, error: 'Invalid webhook signature.' } };
  }

  const eventType = (input.eventHeader || '').trim().toLowerCase();
  const deliveryId = (input.deliveryHeader || '').trim();
  if (!eventType) {
    return { status: 400, body: { success: false, error: 'Missing X-GitHub-Event header.' } };
  }
  if (!deliveryId || deliveryId.length > 128) {
    return { status: 400, body: { success: false, error: 'Missing or invalid X-GitHub-Delivery header.' } };
  }

  if (!SUPPORTED_WEBHOOK_EVENTS.has(eventType)) {
    return { status: 200, body: { success: true, ignored: true, event: eventType } };
  }

  let payload: Record<string, any>;
  try {
    const parsed = JSON.parse(typeof input.rawBody === 'string' ? input.rawBody : input.rawBody.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { status: 400, body: { success: false, error: 'Webhook payload must be a JSON object.' } };
    }
    payload = parsed;
  } catch {
    return { status: 400, body: { success: false, error: 'Invalid JSON payload.' } };
  }

  const installationIdRaw = payload.installation?.id;
  const installationId =
    installationIdRaw !== undefined && installationIdRaw !== null
      ? Number(installationIdRaw)
      : null;
  if (installationId === null || !Number.isSafeInteger(installationId) || installationId <= 0) {
    return { status: 400, body: { success: false, error: 'Missing valid installation.id in webhook payload.' } };
  }

  const repoIdRaw = payload.repository?.id;
  const repositoryId =
    repoIdRaw !== undefined && repoIdRaw !== null && Number.isSafeInteger(Number(repoIdRaw)) && Number(repoIdRaw) > 0
      ? Number(repoIdRaw)
      : null;
  const action = typeof payload.action === 'string' ? payload.action.toLowerCase().slice(0, 64) : null;

  const deliveryResult = await ctx.store.recordWebhookDelivery({
    deliveryId,
    eventType,
    action,
    installationId,
    repositoryId,
  });
  if (deliveryResult.isDuplicate) {
    return { status: 200, body: { success: true, duplicate: true, deliveryId } };
  }

  const connection = await ctx.store.getConnectionByInstallationId(installationId);
  if (!connection) {
    return { status: 200, body: { success: true, handled: false, reason: 'unknown_installation' } };
  }

  const nowIso = new Date((ctx.now ?? Date.now)()).toISOString();

  if (eventType === 'installation') {
    if (action === 'deleted' || action === 'suspend') {
      await ctx.store.revokeConnection({
        connectionId: connection.id,
        reason: action === 'deleted' ? 'GitHub App installation deleted' : 'GitHub App installation suspended',
        nowIso,
      });
      await ctx.store.deactivateRepositories({ connectionId: connection.id });
      return { status: 200, body: { success: true, handled: true, action } };
    }
    if (action === 'unsuspend' && !connection.disconnected_at) {
      await ctx.store.setConnectionSyncStatus({
        connectionId: connection.id,
        syncStatus: 'idle',
        lastError: null,
      });
      return { status: 200, body: { success: true, handled: true, action } };
    }
    return { status: 200, body: { success: true, ignored: true, event: eventType, action } };
  }

  if (eventType === 'installation_repositories') {
    if (action === 'removed' && Array.isArray(payload.repositories_removed)) {
      const removedIds = payload.repositories_removed
        .map((r: any) => Number(r?.id))
        .filter((id: number) => Number.isSafeInteger(id) && id > 0);
      if (removedIds.length > 0) {
        await ctx.store.deactivateRepositories({
          connectionId: connection.id,
          repoIds: removedIds,
        });
      }
      return { status: 200, body: { success: true, handled: true, removedCount: removedIds.length } };
    }
    return { status: 200, body: { success: true, ignored: true, event: eventType, action } };
  }

  if (eventType === 'repository' && repositoryId) {
    if (action === 'deleted') {
      await ctx.store.deactivateRepositories({ connectionId: connection.id, repoIds: [repositoryId] });
      return { status: 200, body: { success: true, handled: true, action } };
    }
    if (action === 'archived' || action === 'unarchived') {
      await ctx.store.updateRepositoryFromWebhook({
        connectionId: connection.id,
        repoId: repositoryId,
        patch: { is_archived: action === 'archived', is_active: action === 'archived' ? false : undefined },
      });
      return { status: 200, body: { success: true, handled: true, action } };
    }
    if (action === 'renamed' && payload.repository?.name && payload.repository?.owner?.login) {
      let owner: string;
      let name: string;
      try {
        owner = validateRepoOwner(String(payload.repository.owner.login));
        name = validateRepoName(String(payload.repository.name));
      } catch {
        return { status: 400, body: { success: false, error: 'Invalid repository rename payload.' } };
      }
      await ctx.store.updateRepositoryFromWebhook({
        connectionId: connection.id,
        repoId: repositoryId,
        patch: { repo_owner: owner, repo_name: name, full_name: `${owner}/${name}` },
      });
      return { status: 200, body: { success: true, handled: true, action } };
    }
    if (action === 'publicized' || action === 'privatized') {
      const isPrivate = action === 'privatized';
      await ctx.store.updateRepositoryFromWebhook({
        connectionId: connection.id,
        repoId: repositoryId,
        patch: isPrivate ? { is_private: true } : { is_private: false, public_repo_ack_at: null },
      });
      return { status: 200, body: { success: true, handled: true, action } };
    }
    return { status: 200, body: { success: true, ignored: true, event: eventType, action } };
  }

  if (eventType === 'push' && repositoryId) {
    const storedRepo = await ctx.store.getRepositoryByConnectionAndRepoId(connection.id, repositoryId);
    if (!storedRepo) {
      return { status: 200, body: { success: true, ignored: true, reason: 'untracked_repository' } };
    }

    const expectedRef = `refs/heads/${storedRepo.default_branch}`;
    if (payload.ref !== expectedRef) {
      return { status: 200, body: { success: true, ignored: true, reason: 'non_tracked_branch' } };
    }

    let afterSha: string | null = null;
    try {
      if (typeof payload.after === 'string' && !/^0{40}$/.test(payload.after)) {
        afterSha = validateGitSha(payload.after, 'push after SHA');
      }
    } catch {
      return { status: 400, body: { success: false, error: 'Invalid commit SHA in push webhook.' } };
    }

    const changedPaths = new Set<string>();
    if (Array.isArray(payload.commits)) {
      for (const commit of payload.commits) {
        if (Array.isArray(commit?.modified)) {
          for (const p of commit.modified) if (typeof p === 'string') changedPaths.add(p);
        }
        if (Array.isArray(commit?.removed)) {
          for (const p of commit.removed) if (typeof p === 'string') changedPaths.add(p);
        }
      }
    }

    let conflictsFlagged = 0;
    if (afterSha && afterSha !== storedRepo.last_commit_sha) {
      if (changedPaths.size > 0) {
        conflictsFlagged = await ctx.store.markSyncedPathsConflict({
          userId: connection.user_id,
          repositoryId: storedRepo.id,
          filePaths: Array.from(changedPaths).slice(0, 500),
          remoteCommitSha: afterSha,
        });
      }
      await ctx.store.updateRepositoryFromWebhook({
        connectionId: connection.id,
        repoId: repositoryId,
        patch: { last_commit_sha: afterSha, last_sync_at: nowIso },
      });
    }

    return {
      status: 200,
      body: { success: true, handled: true, event: 'push', conflictsFlagged },
    };
  }

  return { status: 200, body: { success: true, ignored: true, event: eventType } };
}

export function toGitHubErrorResponseBody(err: unknown): { status: number; body: Record<string, unknown>; retryAfter?: number } {
  if (err instanceof GitHubError) {
    return {
      status: err.status,
      body: {
        success: false,
        error: {
          code: err.code,
          message: sanitizeGitHubErrorMessage(err.message),
          ...(err.safeToRetryWithNewKey ? { safeToRetryWithNewKey: true } : {}),
        },
      },
      retryAfter: err.retryAfterSeconds,
    };
  }
  return {
    status: 500,
    body: {
      success: false,
      error: {
        code: 'GITHUB_API_ERROR',
        message: 'Unexpected GitHub integration error.',
      },
    },
  };
}
