import {
  getOfflineDb,
  type GitHubSolutionCacheRecord,
  type GitHubSolutionOutboxRecord,
} from '@/lib/cache/offlineDb';
import {
  createOutboxEngine,
  type OutboxRecord,
  type OutboxStorageAdapter,
} from '@/lib/github/outbox-engine';

const MAX_SOLUTION_CACHE_ENTRIES = 100;
const sharedOutboxEngines = new Map<string, ReturnType<typeof createOutboxEngine>>();

/**
 * Dexie v2 browser adapter for the GitHub solution outbox.
 * Stored per user (`smartlearn_cache_${userId}`); device/browser-specific only.
 */
export function createDexieOutboxAdapter(userId: string): OutboxStorageAdapter {
  const db = getOfflineDb(userId);

  return {
    async getByLogicalKey(logicalKey: string): Promise<OutboxRecord | null> {
      const row = await db.github_solution_outbox.where('logical_key').equals(logicalKey).first();
      return (row as OutboxRecord | undefined) ?? null;
    },
    async getByLocalId(localId: string): Promise<OutboxRecord | null> {
      const row = await db.github_solution_outbox.get(localId);
      return (row as OutboxRecord | undefined) ?? null;
    },
    async put(record: OutboxRecord): Promise<void> {
      await db.github_solution_outbox.put(record as GitHubSolutionOutboxRecord);
    },
    async listAll(): Promise<OutboxRecord[]> {
      return (await db.github_solution_outbox.toArray()) as OutboxRecord[];
    },
  };
}

/**
 * Returns a shared per-user outbox engine instance so editor sync and settings manual sync
 * share one single-flight mutex and cannot trigger duplicate concurrent batches.
 */
export function getGitHubOutboxEngine(userId: string) {
  let engine = sharedOutboxEngines.get(userId);
  if (!engine) {
    engine = createOutboxEngine({ adapter: createDexieOutboxAdapter(userId) });
    sharedOutboxEngines.set(userId, engine);
  }
  return engine;
}

export interface GitHubOutboxSummary {
  pendingCount: number;
  syncingCount: number;
  failedCount: number;
  syncedCount: number;
  unsyncedTotal: number;
}

/**
 * Reads live device-local outbox counts from IndexedDB without modifying any rows.
 */
export async function getGitHubOutboxSummary(userId: string): Promise<GitHubOutboxSummary> {
  const db = getOfflineDb(userId);
  const all = await db.github_solution_outbox.toArray();
  let pendingCount = 0;
  let syncingCount = 0;
  let failedCount = 0;
  let syncedCount = 0;

  for (const row of all) {
    if (row.sync_status === 'pending') pendingCount += 1;
    else if (row.sync_status === 'syncing') syncingCount += 1;
    else if (row.sync_status === 'failed') failedCount += 1;
    else if (row.sync_status === 'synced') syncedCount += 1;
  }

  return {
    pendingCount,
    syncingCount,
    failedCount,
    syncedCount,
    unsyncedTotal: pendingCount + syncingCount + failedCount,
  };
}

function makeNextRetryId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `sol-${globalThis.crypto.randomUUID()}`;
  }
  return `sol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function shouldRotateKeyOnManualRetry(row: GitHubSolutionOutboxRecord): boolean {
  // Rotate ONLY when server explicitly proved the previous batch did NOT commit.
  // Never rotate on 502/503/504/429/timeout/network/COMMIT_OUTCOME_UNCERTAIN errors.
  return row.last_error_code === 'PREVIOUS_BATCH_DID_NOT_COMMIT';
}

/**
 * Clears backoff timer so an explicit user manual retry runs immediately.
 * Never deletes source code.
 */
export async function prepareOutboxItemForManualRetry(
  userId: string,
  localId: string
): Promise<GitHubSolutionOutboxRecord | null> {
  const db = getOfflineDb(userId);
  const existing = await db.github_solution_outbox.get(localId);
  if (!existing || existing.sync_status === 'synced' || existing.sync_status === 'syncing') {
    return existing ?? null;
  }
  const updated: GitHubSolutionOutboxRecord = {
    ...existing,
    idempotency_key: shouldRotateKeyOnManualRetry(existing) ? makeNextRetryId() : existing.idempotency_key,
    sync_status: 'pending',
    next_retry_at: null,
    retry_count: 0,
    last_error_retryable: true,
    updated_at: new Date().toISOString(),
  };
  await db.github_solution_outbox.put(updated);
  return updated;
}

export async function prepareAllUnsyncedForManualRetry(userId: string): Promise<number> {
  const db = getOfflineDb(userId);
  const all = await db.github_solution_outbox.toArray();
  let count = 0;
  const nowIso = new Date().toISOString();
  for (const row of all) {
    if (row.sync_status === 'pending' || row.sync_status === 'failed') {
      await db.github_solution_outbox.put({
        ...row,
        idempotency_key: shouldRotateKeyOnManualRetry(row) ? makeNextRetryId() : row.idempotency_key,
        sync_status: 'pending',
        next_retry_at: null,
        retry_count: 0,
        last_error_retryable: true,
        updated_at: nowIso,
      });
      count += 1;
    }
  }
  return count;
}

/**
 * Bounded per-device solution cache with ETag storage (evicts oldest beyond 100 entries).
 */
export async function putCachedGitHubSolution(
  userId: string,
  entry: GitHubSolutionCacheRecord
): Promise<void> {
  const db = getOfflineDb(userId);
  await db.github_solution_cache.put(entry);

  const count = await db.github_solution_cache.count();
  if (count > MAX_SOLUTION_CACHE_ENTRIES) {
    const oldest = await db.github_solution_cache
      .orderBy('updated_at')
      .limit(count - MAX_SOLUTION_CACHE_ENTRIES)
      .primaryKeys();
    await db.github_solution_cache.bulkDelete(oldest as string[]);
  }
}

export async function getCachedGitHubSolution(
  userId: string,
  cacheKey: string
): Promise<GitHubSolutionCacheRecord | null> {
  const db = getOfflineDb(userId);
  return (await db.github_solution_cache.get(cacheKey)) ?? null;
}

