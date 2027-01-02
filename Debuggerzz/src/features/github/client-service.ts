import type {
  OutboxRecord,
  SyncBatchItemPayload,
  SyncBatchResponsePayload,
} from '../../lib/github/outbox-engine';
import type { SafeGitHubConnectionDto } from '../../lib/github/authorization';
import type { SafeRepositoryListItem } from '../../lib/github/service';

export type GitHubConnectionStatusResponse = SafeGitHubConnectionDto & {
  syncedSolutionsCount: number;
  pendingSolutionsCount: number;
};

export type EditorSyncBadgeKind = 'hidden' | 'offline' | 'pending' | 'syncing' | 'synced' | 'failed';

export interface CachedSolutionSnapshot {
  sourceCode: string;
  etag: string | null;
  sha: string | null;
  filePath: string;
  sizeBytes: number;
}

export interface GitHubSolutionCommitItem {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  committedAt: string;
}

export interface FetchedGitHubHistoryResult {
  status: 'loaded' | 'empty' | 'repo_deleted' | 'disconnected' | 'offline' | 'error';
  data?: {
    problemId: string;
    problemSlug: string;
    language: string;
    filePath: string;
    branch: string;
    commits: GitHubSolutionCommitItem[];
  };
  errorMessage?: string;
}

export interface SyncWipResultPayload {
  success: boolean;
  status: 'synced' | 'noop';
  committed: boolean;
  commitSha: string | null;
  commitMessage: string;
  filePath: string;
  problemId: string;
  language: string;
  idempotentReplay?: boolean;
  batchId?: string;
}

export interface FetchedGitHubSolutionResult {
  status: 'loaded' | 'not_modified' | 'missing' | 'repo_deleted' | 'disconnected' | 'offline' | 'error';
  data?: {
    problemId: string;
    problemSlug: string;
    language: string;
    filePath: string;
    branch: string;
    ref?: string;
    sha: string;
    sizeBytes: number;
    etag: string | null;
    sourceCode: string;
  };
  errorMessage?: string;
}

export class GitHubClientApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;
  readonly safeToRetryWithNewKey: boolean;

  constructor(
    message: string,
    opts: { code?: string; status?: number; retryable?: boolean; safeToRetryWithNewKey?: boolean } = {}
  ) {
    super(sanitizeClientErrorMessage(message));
    this.name = 'GitHubClientApiError';
    this.code = opts.code ?? 'GITHUB_API_ERROR';
    this.status = opts.status ?? 500;
    this.retryable = opts.retryable ?? (this.status >= 500 || this.status === 429 || this.status === 0);
    this.safeToRetryWithNewKey = opts.safeToRetryWithNewKey === true;
  }
}

const SECRET_FRAGMENT_RE = /(Bearer\s+\S+|gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|-----BEGIN[\s\S]*END[^-]+-----)/gi;

export function sanitizeClientErrorMessage(
  raw: unknown,
  fallback = 'Something went wrong while communicating with GitHub.'
): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(SECRET_FRAGMENT_RE, '[redacted]').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > 220 ? `${cleaned.slice(0, 217)}...` : cleaned;
}

export function isBrowserOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

function getDefaultFetch(): typeof fetch {
  return globalThis.fetch.bind(globalThis);
}

async function parseErrorJson(
  res: Response,
  fallback: string
): Promise<{ code: string; message: string; safeToRetryWithNewKey: boolean }> {
  try {
    const json = (await res.json()) as {
      error?: { code?: string; message?: string; safeToRetryWithNewKey?: boolean } | string;
      message?: string;
    };
    if (json?.error && typeof json.error === 'object') {
      return {
        code: typeof json.error.code === 'string' ? json.error.code : 'GITHUB_API_ERROR',
        message: sanitizeClientErrorMessage(json.error.message, fallback),
        safeToRetryWithNewKey: json.error.safeToRetryWithNewKey === true,
      };
    }
    if (typeof json?.error === 'string') {
      return {
        code: 'GITHUB_API_ERROR',
        message: sanitizeClientErrorMessage(json.error, fallback),
        safeToRetryWithNewKey: false,
      };
    }
    if (typeof json?.message === 'string') {
      return {
        code: 'GITHUB_API_ERROR',
        message: sanitizeClientErrorMessage(json.message, fallback),
        safeToRetryWithNewKey: false,
      };
    }
  } catch {
    // Non-JSON response body
  }
  return { code: 'GITHUB_API_ERROR', message: fallback, safeToRetryWithNewKey: false };
}

const CONNECTION_CACHE_TTL_MS = 30_000;
let cachedConnection: { data: GitHubConnectionStatusResponse; expiresAt: number } | null = null;
let inFlightConnection: Promise<GitHubConnectionStatusResponse> | null = null;

export function invalidateGitHubConnectionCache(): void {
  cachedConnection = null;
  inFlightConnection = null;
}

export async function fetchGitHubConnection(
  fetchImpl: typeof fetch = getDefaultFetch(),
  options: { bypassCache?: boolean } = {}
): Promise<GitHubConnectionStatusResponse> {
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('You are offline. Showing local status only.', {
      code: 'OFFLINE',
      status: 0,
      retryable: true,
    });
  }

  const useSharedCache = !options.bypassCache && fetchImpl === getDefaultFetch();
  // Note: getDefaultFetch() returns a fresh bound function, so detect default callers by arity/flag below.
  const canCache = !options.bypassCache && arguments.length === 0;
  if (canCache) {
    if (cachedConnection && cachedConnection.expiresAt > Date.now()) {
      return cachedConnection.data;
    }
    if (inFlightConnection) {
      return inFlightConnection;
    }
  }
  void useSharedCache;

  const task = (async () => {
    let res: Response;
    try {
      res = await fetchImpl('/api/github/connection', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });
    } catch {
      throw new GitHubClientApiError('Network error while checking GitHub connection.', {
        code: 'NETWORK_ERROR',
        status: 0,
        retryable: true,
      });
    }

    if (!res.ok) {
      const parsed = await parseErrorJson(res, 'Could not load GitHub connection status.');
      throw new GitHubClientApiError(parsed.message, { code: parsed.code, status: res.status });
    }

    const json = (await res.json()) as { success?: boolean; data?: GitHubConnectionStatusResponse };
    if (!json?.success || !json.data) {
      throw new GitHubClientApiError('Unexpected response while loading GitHub connection.', { status: 502 });
    }
    if (canCache) {
      cachedConnection = { data: json.data, expiresAt: Date.now() + CONNECTION_CACHE_TTL_MS };
    }
    return json.data;
  })();

  if (canCache) {
    inFlightConnection = task;
    try {
      return await task;
    } finally {
      if (inFlightConnection === task) inFlightConnection = null;
    }
  }
  return task;
}

export async function fetchGitHubRepositories(
  options: { page?: number; perPage?: number } = {},
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<{ totalCount: number; repositories: SafeRepositoryListItem[] }> {
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('Connect to the internet to load your GitHub repositories.', {
      code: 'OFFLINE',
      status: 0,
      retryable: true,
    });
  }

  const page = Math.max(1, Math.floor(options.page ?? 1));
  const perPage = Math.min(100, Math.max(1, Math.floor(options.perPage ?? 50)));

  let res: Response;
  try {
    res = await fetchImpl(`/api/github/repositories?page=${page}&per_page=${perPage}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    throw new GitHubClientApiError('Network error while fetching repositories.', {
      code: 'NETWORK_ERROR',
      status: 0,
      retryable: true,
    });
  }

  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Could not load repositories from GitHub.');
    throw new GitHubClientApiError(parsed.message, { code: parsed.code, status: res.status });
  }

  const json = (await res.json()) as {
    success?: boolean;
    data?: { totalCount: number; repositories: SafeRepositoryListItem[] };
  };
  if (!json?.success || !json.data) {
    throw new GitHubClientApiError('Unexpected repository list response.', { status: 502 });
  }
  return json.data;
}

export async function selectGitHubRepository(
  input: {
    repoId: number;
    isPrivate: boolean;
    branch?: string;
    rootPath?: string;
    acknowledgePublic?: boolean;
  },
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<SafeGitHubConnectionDto> {
  if (!input.isPrivate && input.acknowledgePublic !== true) {
    throw new GitHubClientApiError(
      'Public repositories make your solutions visible to anyone. Acknowledge the privacy warning to continue.',
      { code: 'PUBLIC_REPO_ACK_REQUIRED', status: 409, retryable: false }
    );
  }
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('You are offline. Reconnect before changing repositories.', {
      code: 'OFFLINE',
      status: 0,
      retryable: true,
    });
  }

  let res: Response;
  try {
    res = await fetchImpl('/api/github/repositories/select', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoId: input.repoId,
        ...(input.branch ? { branch: input.branch } : {}),
        ...(input.rootPath !== undefined ? { rootPath: input.rootPath } : {}),
        ...(input.acknowledgePublic ? { acknowledgePublic: true } : {}),
      }),
    });
  } catch {
    throw new GitHubClientApiError('Network error while saving repository selection.', {
      code: 'NETWORK_ERROR',
      status: 0,
      retryable: true,
    });
  }

  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Could not select this repository.');
    throw new GitHubClientApiError(parsed.message, { code: parsed.code, status: res.status });
  }

  const json = (await res.json()) as { success?: boolean; data?: SafeGitHubConnectionDto };
  if (!json?.success || !json.data) {
    throw new GitHubClientApiError('Unexpected repository selection response.', { status: 502 });
  }
  invalidateGitHubConnectionCache();
  return json.data;
}

/**
 * Calls DELETE /api/github/connection. NEVER deletes IndexedDB outbox records.
 */
export async function disconnectGitHubConnection(
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<{
  disconnected: boolean;
  preserved: { syncedSolutionsCount: number; pendingSolutionsCount: number };
}> {
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('You are offline. Reconnect to disconnect GitHub.', {
      code: 'OFFLINE',
      status: 0,
      retryable: true,
    });
  }

  let res: Response;
  try {
    res = await fetchImpl('/api/github/connection', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    throw new GitHubClientApiError('Network error while disconnecting GitHub.', {
      code: 'NETWORK_ERROR',
      status: 0,
      retryable: true,
    });
  }

  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Could not disconnect GitHub.');
    throw new GitHubClientApiError(parsed.message, { code: parsed.code, status: res.status });
  }

  const json = (await res.json()) as {
    success?: boolean;
    data?: { disconnected: boolean; preserved: { syncedSolutionsCount: number; pendingSolutionsCount: number } };
  };
  if (!json?.success || !json.data) {
    throw new GitHubClientApiError('Unexpected disconnect response.', { status: 502 });
  }
  invalidateGitHubConnectionCache();
  return json.data;
}

/**
 * Calls POST /api/github/sync-batch as the transport for outbox-engine.ts.
 * Throws typed errors on HTTP/network failure so the outbox NEVER falsely marks items synced.
 */
export async function submitOutboxBatch(
  payload: { idempotencyKey: string; items: SyncBatchItemPayload[] },
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<SyncBatchResponsePayload> {
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('You are offline. Your solution stays safely queued on this device.', {
      code: 'NETWORK_ERROR',
      status: 0,
      retryable: true,
    });
  }

  let res: Response;
  try {
    res = await fetchImpl('/api/github/sync-batch', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new GitHubClientApiError('Network interruption during GitHub sync. Your solution remains queued.', {
      code: 'NETWORK_ERROR',
      status: 0,
      retryable: true,
    });
  }

  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'GitHub sync failed. Your solution remains queued.');
    const retryable =
      res.status >= 500 ||
      res.status === 429 ||
      parsed.code === 'GITHUB_TIMEOUT' ||
      parsed.code === 'GITHUB_RATE_LIMIT' ||
      parsed.code === 'GITHUB_CONFLICT' ||
      parsed.code === 'COMMIT_OUTCOME_UNCERTAIN' ||
      parsed.code === 'PREVIOUS_BATCH_DID_NOT_COMMIT' ||
      parsed.code === 'BATTLE_EMBARGO_ACTIVE';
    throw new GitHubClientApiError(parsed.message, {
      code: parsed.code,
      status: res.status,
      retryable,
      safeToRetryWithNewKey: parsed.safeToRetryWithNewKey,
    });
  }

  const json = (await res.json()) as Partial<SyncBatchResponsePayload>;
  if (!Array.isArray(json.results) || !json.batchStatus) {
    throw new GitHubClientApiError('Invalid sync response from server. Solution remains pending.', {
      code: 'INVALID_SERVER_RESPONSE',
      status: 502,
      retryable: true,
    });
  }

  return {
    success: Boolean(json.success),
    batchStatus: json.batchStatus,
    committed: Boolean(json.committed),
    commitSha: typeof json.commitSha === 'string' ? json.commitSha : null,
    results: json.results,
  };
}

/**
 * Fetches a single problem solution using ETag / If-None-Match conditional requests.
 * Never downloads the entire repository.
 */
export async function fetchGitHubProblemSolution(
  params: {
    problemId?: string | null;
    problemSlug?: string | null;
    language: string;
    ref?: string | null;
    cached?: CachedSolutionSnapshot | null;
  },
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<FetchedGitHubSolutionResult> {
  if (!isBrowserOnline()) {
    return {
      status: 'offline',
      errorMessage: params.cached && !params.ref
        ? 'You are offline. Showing your cached copy from this device.'
        : 'You are offline. Connect to the internet to fetch this solution from GitHub.',
    };
  }

  const query = new URLSearchParams();
  if (params.problemId) query.set('problemId', params.problemId);
  else if (params.problemSlug) query.set('problemSlug', params.problemSlug);
  query.set('language', params.language);
  if (params.ref) query.set('ref', params.ref);

  const headers: Record<string, string> = {};
  if (!params.ref && params.cached?.etag) {
    headers['If-None-Match'] = params.cached.etag;
  }

  let res: Response;
  try {
    res = await fetchImpl(`/api/github/solution?${query.toString()}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    return {
      status: 'error',
      errorMessage: 'Network error while fetching solution from GitHub.',
    };
  }

  if (res.status === 304 && params.cached) {
    return {
      status: 'not_modified',
      data: {
        problemId: params.problemId || '',
        problemSlug: params.problemSlug || '',
        language: params.language,
        filePath: params.cached.filePath,
        branch: '',
        sha: params.cached.sha || '',
        sizeBytes: params.cached.sizeBytes,
        etag: res.headers.get('etag') ?? params.cached.etag,
        sourceCode: params.cached.sourceCode,
      },
    };
  }

  if (res.status === 401) {
    const parsed = await parseErrorJson(res, 'GitHub is disconnected or needs reconnection.');
    return { status: 'disconnected', errorMessage: parsed.message };
  }

  if (res.status === 404) {
    const parsed = await parseErrorJson(res, 'No saved solution found on GitHub.');
    const isDeletedRepo = parsed.message.toLowerCase().includes('repository no longer exists');
    return {
      status: isDeletedRepo ? 'repo_deleted' : 'missing',
      errorMessage: parsed.message,
    };
  }

  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Could not fetch solution from GitHub.');
    return { status: 'error', errorMessage: parsed.message };
  }

  const json = (await res.json()) as {
    success?: boolean;
    data?: FetchedGitHubSolutionResult['data'];
  };
  if (!json?.success || !json.data || typeof json.data.sourceCode !== 'string') {
    return { status: 'error', errorMessage: 'GitHub returned an unexpected solution payload.' };
  }

  return {
    status: 'loaded',
    data: {
      ...json.data,
      etag: res.headers.get('etag') ?? json.data.etag ?? null,
    },
  };
}

export async function fetchGitHubSolutionHistory(
  params: {
    problemId?: string | null;
    problemSlug?: string | null;
    language: string;
    perPage?: number;
  },
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<FetchedGitHubHistoryResult> {
  if (!isBrowserOnline()) {
    return {
      status: 'offline',
      errorMessage: 'You are offline. Connect to the internet to view GitHub commit history.',
    };
  }

  const query = new URLSearchParams();
  if (params.problemId) query.set('problemId', params.problemId);
  else if (params.problemSlug) query.set('problemSlug', params.problemSlug);
  query.set('language', params.language);
  if (params.perPage) query.set('perPage', String(params.perPage));

  let res: Response;
  try {
    res = await fetchImpl(`/api/github/solution/history?${query.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    return {
      status: 'error',
      errorMessage: 'Network error while loading GitHub commit history.',
    };
  }

  if (res.status === 401) {
    const parsed = await parseErrorJson(res, 'GitHub is disconnected or needs reconnection.');
    return { status: 'disconnected', errorMessage: parsed.message };
  }

  if (res.status === 404) {
    const parsed = await parseErrorJson(res, 'No commit history found on GitHub.');
    const isDeletedRepo = parsed.message.toLowerCase().includes('repository no longer exists');
    return { status: isDeletedRepo ? 'repo_deleted' : 'empty', errorMessage: parsed.message };
  }

  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Could not load commit history from GitHub.');
    return { status: 'error', errorMessage: parsed.message };
  }

  const json = (await res.json()) as {
    success?: boolean;
    data?: FetchedGitHubHistoryResult['data'];
  };
  if (!json?.success || !json.data || !Array.isArray(json.data.commits)) {
    return { status: 'error', errorMessage: 'Unexpected commit history response from GitHub.' };
  }

  return {
    status: json.data.commits.length === 0 ? 'empty' : 'loaded',
    data: json.data,
  };
}

/**
 * Calls POST /api/github/sync-wip to commit incomplete/in-progress code to GitHub.
 * Never marks the problem as solved or modifies submissions/XP.
 */
export async function syncWipToGitHub(
  payload: {
    idempotencyKey: string;
    problemId: string;
    problemSlug?: string | null;
    language: string;
    sourceCode: string;
    commitType: 'wip' | 'progress';
    commitNote?: string;
  },
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<SyncWipResultPayload> {
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('You are offline. Your draft stays saved locally and ready to commit.', {
      code: 'OFFLINE',
      status: 0,
      retryable: true,
    });
  }

  let res: Response;
  try {
    res = await fetchImpl('/api/github/sync-wip', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: payload.idempotencyKey,
        problemId: payload.problemId,
        ...(payload.problemSlug ? { problemSlug: payload.problemSlug } : {}),
        language: payload.language,
        sourceCode: payload.sourceCode,
        commitType: payload.commitType,
        ...(payload.commitNote?.trim() ? { commitNote: payload.commitNote.trim() } : {}),
      }),
    });
  } catch {
    throw new GitHubClientApiError('Network interruption during GitHub commit. Editor code is unchanged.', {
      code: 'NETWORK_ERROR',
      status: 0,
      retryable: true,
    });
  }

  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Could not commit code to GitHub. Your draft is still saved locally.');
    const retryable =
      res.status >= 500 ||
      res.status === 429 ||
      parsed.code === 'GITHUB_TIMEOUT' ||
      parsed.code === 'GITHUB_RATE_LIMIT' ||
      parsed.code === 'GITHUB_CONFLICT' ||
      parsed.code === 'COMMIT_OUTCOME_UNCERTAIN' ||
      parsed.code === 'PREVIOUS_BATCH_DID_NOT_COMMIT' ||
      parsed.code === 'BATTLE_EMBARGO_ACTIVE';
    throw new GitHubClientApiError(parsed.message, {
      code: parsed.code,
      status: res.status,
      retryable,
      safeToRetryWithNewKey: parsed.safeToRetryWithNewKey,
    });
  }

  const json = (await res.json()) as Partial<SyncWipResultPayload>;
  if (!json.success || !json.status) {
    throw new GitHubClientApiError('Unexpected response from GitHub commit endpoint.', {
      code: 'INVALID_SERVER_RESPONSE',
      status: 502,
      retryable: true,
    });
  }
  return json as SyncWipResultPayload;
}

/**
 * Computes the honest UI sync badge state.
 * Never reports "synced" unless the record is confirmed synced with a commit SHA.
 */
export function resolveEditorSyncBadge(params: {
  connected: boolean;
  hasActiveRepo: boolean;
  online: boolean;
  record: Pick<OutboxRecord, 'sync_status' | 'commit_sha' | 'last_error'> | null;
}): { kind: EditorSyncBadgeKind; label: string } {
  const { connected, hasActiveRepo, online, record } = params;

  if (!record) {
    if (!connected || !hasActiveRepo) return { kind: 'hidden', label: '' };
    if (!online) return { kind: 'offline', label: 'Offline' };
    return { kind: 'hidden', label: '' };
  }

  if (record.sync_status === 'syncing') {
    return { kind: 'syncing', label: 'Syncing' };
  }
  if (record.sync_status === 'synced' && Boolean(record.commit_sha)) {
    return { kind: 'synced', label: 'Synced' };
  }
  if (record.sync_status === 'failed') {
    return { kind: 'failed', label: 'Failed' };
  }
  if (!online) {
    return { kind: 'offline', label: 'Offline · Pending' };
  }
  return { kind: 'pending', label: 'Pending' };
}

export interface GitHubBackfillResponse {
  success: boolean;
  totalAcceptedUnique: number;
  alreadySynced: number;
  embargoed: number;
  remaining: number;
  batchCommitted: boolean;
  commitSha: string | null;
  syncedInBatch: number;
  failedInBatch: number;
  batchStatus: 'succeeded' | 'partial' | 'noop' | 'skipped';
}

export async function fetchGitHubBackfillStatus(
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<GitHubBackfillResponse> {
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('You are offline.', { code: 'OFFLINE', status: 0, retryable: true });
  }
  const res = await fetchImpl('/api/github/backfill', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Could not check past solved solutions.');
    throw new GitHubClientApiError(parsed.message, { code: parsed.code, status: res.status });
  }
  return (await res.json()) as GitHubBackfillResponse;
}

export async function runGitHubBackfillBatch(
  fetchImpl: typeof fetch = getDefaultFetch()
): Promise<GitHubBackfillResponse> {
  if (!isBrowserOnline()) {
    throw new GitHubClientApiError('You are offline. Reconnect to sync past solutions.', {
      code: 'OFFLINE',
      status: 0,
      retryable: true,
    });
  }
  const res = await fetchImpl('/api/github/backfill', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const parsed = await parseErrorJson(res, 'Failed to push past solved solutions.');
    throw new GitHubClientApiError(parsed.message, {
      code: parsed.code,
      status: res.status,
      safeToRetryWithNewKey: parsed.safeToRetryWithNewKey,
    });
  }
  return (await res.json()) as GitHubBackfillResponse;
}

/**
 * Prevents silently overwriting unsaved editor content when loading a GitHub or past solution.
 */
export function shouldConfirmEditorOverwrite(params: {
  currentCode: string;
  lastSavedCode: string;
  incomingCode: string;
}): boolean {
  if (params.currentCode === params.incomingCode) return false;
  if (!params.currentCode.trim()) return false;
  return params.currentCode !== params.lastSavedCode;
}

