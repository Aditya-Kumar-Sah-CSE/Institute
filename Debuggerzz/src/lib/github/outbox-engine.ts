import {
  SUPPORTED_SOLUTION_EXTENSIONS,
  normalizeSolutionLanguage,
  toCanonicalSlug,
} from './validation';

export type OutboxSyncStatus = 'pending' | 'syncing' | 'synced' | 'failed';

export interface OutboxRecord {
  local_id: string;
  logical_key: string;
  problem_id: string;
  problem_slug: string;
  language: string;
  file_extension: string;
  source_code: string;
  sheet_slugs: string[];
  submission_id: string | null;
  battle_id: string | null;
  idempotency_key: string;
  sync_status: OutboxSyncStatus;
  retry_count: number;
  next_retry_at: number | null;
  last_error: string | null;
  last_error_code: string | null;
  last_error_retryable: boolean;
  commit_sha: string | null;
  edit_revision: number;
  created_at: string;
  updated_at: string;
}

export interface EnqueueSolutionInput {
  problemId: string;
  problemSlug: string;
  language: string;
  sourceCode: string;
  sheetSlugs?: string[];
  submissionId?: string | null;
  battleId?: string | null;
}

export interface SyncBatchItemPayload {
  localId: string;
  problemId: string;
  problemSlug: string;
  language: string;
  sourceCode: string;
  sheetSlugs: string[];
  submissionId: string | null;
  battleId: string | null;
}

export interface SyncBatchItemResult {
  localId: string;
  problemId: string;
  language: string;
  status: 'synced' | 'unchanged' | 'embargoed' | 'conflict' | 'failed';
  filePath?: string;
  commitSha?: string | null;
  errorCode?: string;
  errorMessage?: string;
  retryable?: boolean;
}

export interface SyncBatchResponsePayload {
  success: boolean;
  batchStatus: 'succeeded' | 'partial' | 'noop' | 'conflict' | 'failed';
  committed: boolean;
  commitSha: string | null;
  results: SyncBatchItemResult[];
}

export interface OutboxStorageAdapter {
  getByLogicalKey(logicalKey: string): Promise<OutboxRecord | null>;
  getByLocalId(localId: string): Promise<OutboxRecord | null>;
  put(record: OutboxRecord): Promise<void>;
  listAll(): Promise<OutboxRecord[]>;
}

export interface OutboxEngineOptions {
  adapter: OutboxStorageAdapter;
  now?: () => number;
  random?: () => number;
  generateId?: () => string;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  maxBatchSize?: number;
}

export const DEFAULT_MAX_RETRIES = 5;
export const DEFAULT_BASE_BACKOFF_MS = 2_000;
export const DEFAULT_MAX_BACKOFF_MS = 5 * 60 * 1000;
export const DEFAULT_MAX_BATCH_SIZE = 20;

const PERMANENT_ERROR_CODES = new Set([
  'INVALID_PROBLEM',
  'INVALID_LANGUAGE',
  'GITHUB_VALIDATION_ERROR',
  'PATH_TRAVERSAL',
  'FORBIDDEN_SUBMISSION',
  'OVERSIZED_SOURCE',
  'GITHUB_PERMISSION_ERROR',
]);

function defaultRandomId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `sol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isRetryableSyncError(errorCode?: string | null, explicitRetryable?: boolean): boolean {
  if (typeof explicitRetryable === 'boolean') return explicitRetryable;
  if (!errorCode) return true;
  if (PERMANENT_ERROR_CODES.has(errorCode)) return false;
  return true;
}

/**
 * Bounded exponential backoff with up to 25% positive jitter.
 */
export function computeBackoffMs(
  retryAttempt: number,
  options: { baseMs?: number; maxMs?: number; random?: () => number } = {}
): number {
  const baseMs = options.baseMs ?? DEFAULT_BASE_BACKOFF_MS;
  const maxMs = options.maxMs ?? DEFAULT_MAX_BACKOFF_MS;
  const rand = options.random ?? Math.random;
  const exp = Math.max(0, retryAttempt - 1);
  const raw = Math.min(maxMs, baseMs * 2 ** exp);
  const jitter = Math.floor(raw * 0.25 * Math.max(0, Math.min(1, rand())));
  return Math.min(maxMs, raw + jitter);
}

/**
 * Builds a stable logical key so repeated saves for the same problem+language
 * update one outbox row rather than creating duplicate entries.
 */
export function buildLogicalSolutionKey(problemId: string, language: string): string {
  const canonicalLang = normalizeSolutionLanguage(language);
  return `${problemId.trim()}:${canonicalLang}`;
}

function buildStableBatchKey(items: OutboxRecord[]): string {
  const canonical = items
    .map((r) => `${r.local_id}:${r.edit_revision}:${r.idempotency_key}`)
    .sort()
    .join(',');
  // Two deterministic 32-bit FNV-1a passes -> safe [A-Za-z0-9._:-] browser+Node idempotency key.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < canonical.length; i += 1) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return `batch-${items.length}-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function createOutboxEngine(options: OutboxEngineOptions) {
  const { adapter } = options;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const generateId = options.generateId ?? defaultRandomId;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const maxBatchSize = options.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE;

  // Single-flight mutex prevents concurrent duplicate batch synchronizations in the same tab.
  let activeSyncPromise: Promise<{ ran: boolean; batchIdempotencyKey?: string; response?: SyncBatchResponsePayload }> | null = null;

  /**
   * Queues a new solution or safely updates an existing entry with the same logical key.
   * Never silently deletes pending work.
   */
  async function enqueueOrUpdate(input: EnqueueSolutionInput): Promise<OutboxRecord> {
    if (!input.problemId || !input.problemId.trim()) {
      throw new Error('problemId is required to queue a solution.');
    }
    const problemId = input.problemId.trim();
    const canonicalLang = normalizeSolutionLanguage(input.language);
    const fileExt = SUPPORTED_SOLUTION_EXTENSIONS[canonicalLang];
    const problemSlug = toCanonicalSlug(input.problemSlug, { fallback: 'problem', maxLength: 100 });
    const logicalKey = `${problemId}:${canonicalLang}`;
    const nowIso = new Date(now()).toISOString();

    const existing = await adapter.getByLogicalKey(logicalKey);
    const mergedSheets = Array.from(
      new Set([
        ...(existing?.sheet_slugs ?? []),
        ...(input.sheetSlugs ?? []).filter((s) => typeof s === 'string' && s.trim().length > 0),
      ])
    ).slice(0, 50);

    if (existing) {
      const codeChanged = existing.source_code !== input.sourceCode;
      const incomingSubId = input.submissionId ?? null;
      const isDuplicateSynced =
        !codeChanged && existing.sync_status === 'synced';
      const isDuplicateQueued =
        !codeChanged &&
        (existing.sync_status === 'pending' || existing.sync_status === 'syncing') &&
        (!incomingSubId || incomingSubId === existing.submission_id);

      // Avoid duplicate outbox mutations, revision bumps, or redundant API calls
      // for repeated accepted-submission events carrying identical source code.
      if (isDuplicateSynced || isDuplicateQueued) {
        return existing;
      }

      const updated: OutboxRecord = {
        ...existing,
        problem_slug: problemSlug,
        language: canonicalLang,
        file_extension: fileExt,
        source_code: input.sourceCode,
        sheet_slugs: mergedSheets,
        submission_id: incomingSubId ?? existing.submission_id,
        battle_id: input.battleId ?? existing.battle_id,
        // Keep stable local_id; rotate idempotency key only when new content needs a fresh commit.
        idempotency_key: codeChanged ? `sol-${generateId()}` : existing.idempotency_key,
        // Keep 'syncing' only when in-flight, but bump edit_revision so reconciliation re-queues it!
        sync_status: existing.sync_status === 'syncing' ? 'syncing' : 'pending',
        retry_count: codeChanged ? 0 : existing.retry_count,
        next_retry_at: null,
        last_error: codeChanged ? null : existing.last_error,
        last_error_code: codeChanged ? null : existing.last_error_code,
        last_error_retryable: true,
        edit_revision: existing.edit_revision + 1,
        updated_at: nowIso,
      };
      await adapter.put(updated);
      return updated;
    }

    const record: OutboxRecord = {
      local_id: `loc-${generateId()}`,
      logical_key: logicalKey,
      problem_id: problemId,
      problem_slug: problemSlug,
      language: canonicalLang,
      file_extension: fileExt,
      source_code: input.sourceCode,
      sheet_slugs: mergedSheets,
      submission_id: input.submissionId ?? null,
      battle_id: input.battleId ?? null,
      idempotency_key: `sol-${generateId()}`,
      sync_status: 'pending',
      retry_count: 0,
      next_retry_at: null,
      last_error: null,
      last_error_code: null,
      last_error_retryable: true,
      commit_sha: null,
      edit_revision: 1,
      created_at: nowIso,
      updated_at: nowIso,
    };
    await adapter.put(record);
    return record;
  }

  /**
   * Browser refresh / tab-crash recovery: resets stuck 'syncing' records back to 'pending'
   * without losing source code or idempotency keys.
   */
  async function recoverStuckSyncing(): Promise<number> {
    const all = await adapter.listAll();
    let recovered = 0;
    const nowIso = new Date(now()).toISOString();
    for (const row of all) {
      if (row.sync_status === 'syncing') {
        await adapter.put({
          ...row,
          sync_status: 'pending',
          next_retry_at: null,
          updated_at: nowIso,
        });
        recovered += 1;
      }
    }
    return recovered;
  }

  async function listPendingReady(nowMs: number = now()): Promise<OutboxRecord[]> {
    const all = await adapter.listAll();
    return all
      .filter((r) => {
        if (r.sync_status === 'synced' || r.sync_status === 'syncing') return false;
        if (r.sync_status === 'failed' && (!r.last_error_retryable || r.retry_count >= maxRetries)) {
          return false;
        }
        if (r.next_retry_at !== null && r.next_retry_at > nowMs) return false;
        return true;
      })
      .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
      .slice(0, maxBatchSize);
  }

  /**
   * Runs one synchronized batch commit through the caller-supplied transport function.
   * Prevents concurrent duplicate runs, tracks edit revisions during in-flight commits,
   * never claims 'synced' without server confirmation, and preserves source code on errors.
   */
  async function syncNow(
    transport: (payload: { idempotencyKey: string; items: SyncBatchItemPayload[] }) => Promise<SyncBatchResponsePayload>,
    opts: { batchIdempotencyKey?: string } = {}
  ): Promise<{ ran: boolean; batchIdempotencyKey?: string; response?: SyncBatchResponsePayload }> {
    if (activeSyncPromise) {
      return { ran: false };
    }

    const runner = (async () => {
      const ready = await listPendingReady();
      if (ready.length === 0) {
        return { ran: false };
      }

      const nowMs = now();
      const nowIso = new Date(nowMs).toISOString();
      const snapshotRevisions = new Map<string, number>();

      // Stable batch key derived deterministically from item revisions & idempotency keys.
      const batchIdempotencyKey = opts.batchIdempotencyKey ?? buildStableBatchKey(ready);

      for (const row of ready) {
        snapshotRevisions.set(row.local_id, row.edit_revision);
        await adapter.put({
          ...row,
          sync_status: 'syncing',
          updated_at: nowIso,
        });
      }

      const items: SyncBatchItemPayload[] = ready.map((r) => ({
        localId: r.local_id,
        problemId: r.problem_id,
        problemSlug: r.problem_slug,
        language: r.language,
        sourceCode: r.source_code,
        sheetSlugs: r.sheet_slugs,
        submissionId: r.submission_id,
        battleId: r.battle_id,
      }));

      let response: SyncBatchResponsePayload;
      try {
        response = await transport({ idempotencyKey: batchIdempotencyKey, items });
      } catch (err: any) {
        const errorCode = typeof err?.code === 'string' ? err.code : 'NETWORK_ERROR';
        const errorMsg = typeof err?.message === 'string' ? err.message.slice(0, 240) : 'Network failure during sync.';
        const retryable = isRetryableSyncError(errorCode, err?.retryable ?? err?.isRetryable);
        // Rotate idempotency key ONLY when the server explicitly proved the prior batch
        // definitely did NOT commit. Never rotate blindly on 502/503/504/429/timeout/network errors.
        const rotateKeyForNextRetry =
          err?.safeToRetryWithNewKey === true || errorCode === 'PREVIOUS_BATCH_DID_NOT_COMMIT';
        const failIso = new Date(now()).toISOString();

        for (const orig of ready) {
          const current = (await adapter.getByLocalId(orig.local_id)) ?? orig;
          const editedInFlight = current.edit_revision !== snapshotRevisions.get(orig.local_id);
          const nextRetries = current.retry_count + 1;
          await adapter.put({
            ...current,
            idempotency_key: rotateKeyForNextRetry && !editedInFlight ? `sol-${generateId()}` : current.idempotency_key,
            sync_status: editedInFlight ? 'pending' : retryable && nextRetries < maxRetries ? 'pending' : 'failed',
            retry_count: editedInFlight ? 0 : nextRetries,
            next_retry_at:
              !editedInFlight && retryable && nextRetries < maxRetries
                ? now() + computeBackoffMs(nextRetries, { baseMs: baseBackoffMs, maxMs: maxBackoffMs, random })
                : null,
            last_error: errorMsg,
            last_error_code: errorCode,
            last_error_retryable: retryable,
            updated_at: failIso,
          });
        }
        throw err;
      }

      // Reconcile strictly from per-item confirmed server results.
      const resultMap = new Map(response.results.map((r) => [r.localId, r]));
      const finishIso = new Date(now()).toISOString();

      for (const orig of ready) {
        const current = (await adapter.getByLocalId(orig.local_id)) ?? orig;
        const editedInFlight = current.edit_revision !== snapshotRevisions.get(orig.local_id);
        const itemRes = resultMap.get(orig.local_id);

        if (!itemRes) {
          // Missing server confirmation -> NEVER assume synced!
          const nextRetries = current.retry_count + 1;
          await adapter.put({
            ...current,
            sync_status: 'pending',
            retry_count: nextRetries,
            next_retry_at: now() + computeBackoffMs(nextRetries, { baseMs: baseBackoffMs, maxMs: maxBackoffMs, random }),
            last_error: 'Server did not confirm sync status for this solution.',
            last_error_code: 'MISSING_SERVER_CONFIRMATION',
            last_error_retryable: true,
            updated_at: finishIso,
          });
          continue;
        }

        const confirmedSynced =
          (itemRes.status === 'synced' && Boolean(itemRes.commitSha || response.commitSha)) ||
          itemRes.status === 'unchanged';

        if (confirmedSynced) {
          await adapter.put({
            ...current,
            // If user edited while syncing, stay pending so the newer edit pushes next!
            sync_status: editedInFlight ? 'pending' : 'synced',
            commit_sha: itemRes.commitSha ?? response.commitSha ?? current.commit_sha,
            retry_count: editedInFlight ? 0 : current.retry_count,
            next_retry_at: null,
            last_error: null,
            last_error_code: null,
            last_error_retryable: true,
            updated_at: finishIso,
          });
          continue;
        }

        const retryable = isRetryableSyncError(itemRes.errorCode, itemRes.retryable);
        const nextRetries = current.retry_count + 1;
        const canRetryLater = retryable && nextRetries < maxRetries;
        await adapter.put({
          ...current,
          sync_status: editedInFlight ? 'pending' : canRetryLater ? 'pending' : 'failed',
          retry_count: editedInFlight ? 0 : nextRetries,
          next_retry_at:
            !editedInFlight && canRetryLater
              ? now() + computeBackoffMs(nextRetries, { baseMs: baseBackoffMs, maxMs: maxBackoffMs, random })
              : null,
          last_error: itemRes.errorMessage ?? 'Solution synchronization failed.',
          last_error_code: itemRes.errorCode ?? 'SYNC_FAILED',
          last_error_retryable: retryable,
          updated_at: finishIso,
        });
      }

      return { ran: true, batchIdempotencyKey, response };
    })();

    activeSyncPromise = runner;
    try {
      return await runner;
    } finally {
      activeSyncPromise = null;
    }
  }

  return {
    enqueueOrUpdate,
    recoverStuckSyncing,
    listPendingReady,
    syncNow,
    isSyncing: () => activeSyncPromise !== null,
  };
}
