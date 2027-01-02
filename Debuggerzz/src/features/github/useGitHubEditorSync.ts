'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createDexieOutboxAdapter,
  getCachedGitHubSolution,
  getGitHubOutboxEngine,
  prepareOutboxItemForManualRetry,
  putCachedGitHubSolution,
} from '@/lib/cache/githubOutbox';
import type { OutboxRecord } from '@/lib/github/outbox-engine';
import { isSupportedSolutionLanguage, normalizeSolutionLanguage } from '@/lib/github/validation';
import {
  GitHubClientApiError,
  fetchGitHubConnection,
  fetchGitHubProblemSolution,
  fetchGitHubSolutionHistory,
  isBrowserOnline,
  resolveEditorSyncBadge,
  sanitizeClientErrorMessage,
  submitOutboxBatch,
  syncWipToGitHub,
  type FetchedGitHubHistoryResult,
  type FetchedGitHubSolutionResult,
  type GitHubSolutionCommitItem,
  type SyncWipResultPayload,
} from './client-service';

interface WipSyncMetadata {
  status: 'syncing' | 'pending' | 'synced' | 'failed';
  commitSha: string | null;
  commitMessage: string | null;
  errorMessage: string | null;
  idempotencyKey: string | null;
  safeToRetryWithNewKey: boolean;
  commitType: 'wip' | 'progress';
  commitNote: string;
  updatedAt: string;
}

function buildWipStorageKey(userId: string, problemId: string, lang: string): string {
  return `dbz:github-wip:${userId}:${problemId}:${lang}`;
}

function readWipMetadata(key: string): WipSyncMetadata | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WipSyncMetadata>;
    if (!parsed || typeof parsed.status !== 'string' || typeof parsed.updatedAt !== 'string') return null;
    return {
      status:
        parsed.status === 'syncing'
          ? 'pending' // Recover cleanly after reload/crash — never stay stuck in 'syncing'.
          : (parsed.status as WipSyncMetadata['status']),
      commitSha: typeof parsed.commitSha === 'string' ? parsed.commitSha : null,
      commitMessage: typeof parsed.commitMessage === 'string' ? parsed.commitMessage : null,
      errorMessage: typeof parsed.errorMessage === 'string' ? parsed.errorMessage : null,
      idempotencyKey: typeof parsed.idempotencyKey === 'string' ? parsed.idempotencyKey : null,
      safeToRetryWithNewKey: parsed.safeToRetryWithNewKey === true,
      commitType: parsed.commitType === 'progress' ? 'progress' : 'wip',
      commitNote: typeof parsed.commitNote === 'string' ? parsed.commitNote : '',
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

function writeWipMetadata(key: string, meta: WipSyncMetadata | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!meta) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(meta));
    }
  } catch {
    // Ignore storage quota issues; editor drafts stay intact in IndexedDB.
  }
}

function makeWipIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `wip-${globalThis.crypto.randomUUID()}`;
  }
  return `wip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface UseGitHubEditorSyncParams {
  userId: string | null;
  problemId: string;
  problemSlug?: string | null;
  problemTitle?: string | null;
  language: string;
  sheetSlug?: string | null;
  isLocalProblem: boolean;
}

export function useGitHubEditorSync({
  userId,
  problemId,
  problemSlug,
  problemTitle,
  language,
  sheetSlug,
  isLocalProblem,
}: UseGitHubEditorSyncParams) {
  const [online, setOnline] = useState<boolean>(() => isBrowserOnline());
  const [connected, setConnected] = useState(false);
  const [hasActiveRepo, setHasActiveRepo] = useState(false);
  const [activeRepoName, setActiveRepoName] = useState<string | null>(null);
  const [record, setRecord] = useState<OutboxRecord | null>(null);
  const [wipState, setWipState] = useState<WipSyncMetadata | null>(null);
  const [wipSyncing, setWipSyncing] = useState(false);
  const [fetchingSolution, setFetchingSolution] = useState(false);
  const [history, setHistory] = useState<GitHubSolutionCommitItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLoadedFor, setHistoryLoadedFor] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const engineRef = useRef<ReturnType<typeof getGitHubOutboxEngine> | null>(null);
  const activeUserRef = useRef<string | null>(null);
  const wipInFlightRef = useRef(false);

  const canonicalLang = useMemo(() => {
    try {
      const normalized = normalizeSolutionLanguage(language);
      return isSupportedSolutionLanguage(normalized) ? normalized : null;
    } catch {
      return null;
    }
  }, [language]);

  const eligible = Boolean(userId && userId !== 'guest' && problemId && canonicalLang);
  const logicalKey = canonicalLang ? `${problemId}:${canonicalLang}` : null;

  // Track browser online/offline state accurately.
  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    setOnline(isBrowserOnline());
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load connection status once per user via shared TTL+in-flight cache (never blocks editor or flaps offline).
  const connectionLoadedForUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!userId || userId === 'guest') {
      connectionLoadedForUserRef.current = null;
      setConnected(false);
      setHasActiveRepo(false);
      setActiveRepoName(null);
      return;
    }
    if (!online) return;
    if (connectionLoadedForUserRef.current === userId) return;

    let cancelled = false;
    fetchGitHubConnection()
      .then((status) => {
        if (cancelled) return;
        connectionLoadedForUserRef.current = userId;
        setConnected(Boolean(status.connected));
        setHasActiveRepo(Boolean(status.activeRepository));
        setActiveRepoName(status.activeRepository?.fullName ?? null);
      })
      .catch(() => {
        // Silent degradation: disconnected/offline students keep using the editor normally.
      });

    return () => {
      cancelled = true;
    };
  }, [userId, online]);

  // Bind single-flight outbox engine per user and recover stuck syncing entries after refresh.
  useEffect(() => {
    if (!userId || userId === 'guest') {
      engineRef.current = null;
      activeUserRef.current = null;
      setRecord(null);
      return;
    }

    if (activeUserRef.current !== userId || !engineRef.current) {
      activeUserRef.current = userId;
      const engine = getGitHubOutboxEngine(userId);
      engineRef.current = engine;
      engine.recoverStuckSyncing().catch(() => {});
    }
  }, [userId]);

  const refreshRecord = useCallback(async () => {
    if (!userId || userId === 'guest' || !canonicalLang) {
      setRecord(null);
      setWipState(null);
      return;
    }
    setWipState(readWipMetadata(buildWipStorageKey(userId, problemId, canonicalLang)));
    if (isLocalProblem) {
      setRecord(null);
      return;
    }
    try {
      const adapter = createDexieOutboxAdapter(userId);
      const existing = await adapter.getByLogicalKey(`${problemId}:${canonicalLang}`);
      setRecord(existing);
    } catch {
      setRecord(null);
    }
  }, [userId, problemId, canonicalLang, isLocalProblem]);

  useEffect(() => {
    refreshRecord();
    // Reset history view cleanly when switching problem or language.
    setHistory([]);
    setHistoryError(null);
    setHistoryLoadedFor(null);
    setFetchError(null);
  }, [refreshRecord]);

  const runSync = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || !connected || !hasActiveRepo || !isBrowserOnline()) {
      await refreshRecord();
      return;
    }

    try {
      await engine.syncNow(submitOutboxBatch);
    } catch {
      // Outbox engine already preserved source code and scheduled backoff.
    } finally {
      await refreshRecord();
    }
  }, [connected, hasActiveRepo, refreshRecord]);

  // Auto-resume queued ACCEPTED sync once browser comes back online and user has a connected repo.
  useEffect(() => {
    if (online && connected && hasActiveRepo && record && record.sync_status === 'pending') {
      runSync();
    }
  }, [online, connected, hasActiveRepo, record?.sync_status, runSync]);

  /**
   * Queues a server-confirmed ACCEPTED solution only when the student has GitHub connected
   * (or already tracks a pending outbox row for this problem+language).
   * Debounced local draft saves must NOT call this helper.
   */
  const enqueueSolution = useCallback(
    async (params: { code: string; language?: string; submissionId?: string | null; forceEnqueue?: boolean }) => {
      if (!userId || userId === 'guest' || isLocalProblem || !params.code.trim()) return;
      let targetLang: string | null = null;
      try {
        const normalized = normalizeSolutionLanguage(params.language ?? language);
        targetLang = isSupportedSolutionLanguage(normalized) ? normalized : null;
      } catch {
        targetLang = null;
      }
      if (!targetLang) return;
      if (!connected && !hasActiveRepo && !params.forceEnqueue && !(targetLang === canonicalLang && record)) return;

      const engine = engineRef.current;
      if (!engine) return;

      const isActiveTabLang = targetLang === canonicalLang;
      const incomingSubId =
        typeof params.submissionId === 'string' && params.submissionId.trim()
          ? params.submissionId.trim()
          : null;
      // Never queue unverified editor code without an authoritative server-confirmed submissionId.
      if (!incomingSubId) return;

      try {
        const adapter = createDexieOutboxAdapter(userId);
        const existing = await adapter.getByLogicalKey(`${problemId}:${targetLang}`);
        if (existing) {
          const sameCode = existing.source_code === params.code;
          const duplicateSynced = sameCode && existing.sync_status === 'synced';
          const duplicateQueued =
            sameCode &&
            (existing.sync_status === 'pending' || existing.sync_status === 'syncing') &&
            (!incomingSubId || incomingSubId === existing.submission_id);
          if (duplicateSynced || duplicateQueued) {
            if (isActiveTabLang) setRecord(existing);
            return;
          }
        }

        const queued = await engine.enqueueOrUpdate({
          problemId,
          problemSlug: problemSlug || problemId,
          language: targetLang,
          sourceCode: params.code,
          sheetSlugs: sheetSlug ? [sheetSlug] : undefined,
          submissionId: incomingSubId,
        });
        if (isActiveTabLang) setRecord(queued);

        if (connected && hasActiveRepo && isBrowserOnline()) {
          if (isActiveTabLang) setRecord({ ...queued, sync_status: 'syncing' });
          await engine.syncNow(submitOutboxBatch);
          await refreshRecord();
          if (isActiveTabLang) {
            setHistoryLoadedFor(null);
          }
        }
      } catch (err) {
        setFetchError(sanitizeClientErrorMessage(err instanceof Error ? err.message : undefined));
        await refreshRecord();
      }
    },
    [userId, language, canonicalLang, isLocalProblem, connected, hasActiveRepo, record, problemId, problemSlug, sheetSlug, refreshRecord]
  );

  /**
   * Explicitly commits incomplete / in-progress code to GitHub without marking the problem solved.
   * Reuses existing idempotency keys across ambiguous retries so duplicate commits are avoided.
   */
  const syncWip = useCallback(
    async (params: {
      code: string;
      commitType?: 'wip' | 'progress';
      commitNote?: string;
    }): Promise<{ ok: boolean; result?: SyncWipResultPayload; errorMessage?: string }> => {
      if (!userId || userId === 'guest' || !canonicalLang) {
        return { ok: false, errorMessage: 'Connect GitHub in Settings to commit code.' };
      }
      if (!connected || !hasActiveRepo) {
        return { ok: false, errorMessage: 'GitHub repository is not connected yet.' };
      }
      if (!params.code.trim()) {
        return { ok: false, errorMessage: 'Write some code before committing to GitHub.' };
      }
      if (wipInFlightRef.current) {
        return { ok: false, errorMessage: 'A GitHub commit is already in progress.' };
      }

      const storageKey = buildWipStorageKey(userId, problemId, canonicalLang);
      const commitType = params.commitType === 'progress' ? 'progress' : 'wip';
      const commitNote = (params.commitNote ?? '').trim();
      const prev = readWipMetadata(storageKey);
      const shouldReuseKey =
        Boolean(prev?.idempotencyKey) &&
        (prev?.status === 'failed' || prev?.status === 'pending') &&
        prev?.safeToRetryWithNewKey === false;
      const idempotencyKey = shouldReuseKey && prev?.idempotencyKey
        ? prev.idempotencyKey
        : makeWipIdempotencyKey();

      if (!isBrowserOnline()) {
        const offlineMeta: WipSyncMetadata = {
          status: 'pending',
          commitSha: prev?.commitSha ?? null,
          commitMessage: prev?.commitMessage ?? null,
          errorMessage: 'You are offline. Draft stays saved locally — retry when online.',
          idempotencyKey,
          safeToRetryWithNewKey: true,
          commitType,
          commitNote,
          updatedAt: new Date().toISOString(),
        };
        writeWipMetadata(storageKey, offlineMeta);
        setWipState(offlineMeta);
        setFetchError(offlineMeta.errorMessage);
        return { ok: false, errorMessage: offlineMeta.errorMessage ?? undefined };
      }

      wipInFlightRef.current = true;
      setWipSyncing(true);
      setFetchError(null);
      const syncingMeta: WipSyncMetadata = {
        status: 'syncing',
        commitSha: prev?.commitSha ?? null,
        commitMessage: prev?.commitMessage ?? null,
        errorMessage: null,
        idempotencyKey,
        safeToRetryWithNewKey: false,
        commitType,
        commitNote,
        updatedAt: new Date().toISOString(),
      };
      writeWipMetadata(storageKey, syncingMeta);
      setWipState(syncingMeta);

      try {
        const result = await syncWipToGitHub({
          idempotencyKey,
          problemId,
          problemSlug: problemSlug || null,
          problemTitle: problemTitle || null,
          language: canonicalLang,
          sourceCode: params.code,
          commitType,
          commitNote,
        });

        const syncedMeta: WipSyncMetadata = {
          status: 'synced',
          commitSha: result.commitSha,
          commitMessage: result.commitMessage,
          errorMessage: null,
          idempotencyKey: null,
          safeToRetryWithNewKey: true,
          commitType,
          commitNote,
          updatedAt: new Date().toISOString(),
        };
        writeWipMetadata(storageKey, syncedMeta);
        setWipState(syncedMeta);
        setHistoryLoadedFor(null);

        // Update local cache copy cleanly so reloading fetches up-to-date metadata without stale ETag.
        await putCachedGitHubSolution(userId, {
          cache_key: `${problemId}:${canonicalLang}`,
          problem_id: problemId,
          problem_slug: problemSlug || '',
          language: canonicalLang,
          file_path: result.filePath,
          etag: null,
          sha: result.commitSha,
          source_code: params.code,
          size_bytes: new TextEncoder().encode(params.code).byteLength,
          updated_at: syncedMeta.updatedAt,
        }).catch(() => {});

        return { ok: true, result };
      } catch (err) {
        const message = sanitizeClientErrorMessage(
          err instanceof Error ? err.message : undefined,
          'GitHub commit failed. Your editor code is unchanged.'
        );
        const safeRotate = err instanceof GitHubClientApiError ? err.safeToRetryWithNewKey : false;
        const failedMeta: WipSyncMetadata = {
          status: err instanceof GitHubClientApiError && err.code === 'BATTLE_EMBARGO_ACTIVE' ? 'pending' : 'failed',
          commitSha: prev?.commitSha ?? null,
          commitMessage: prev?.commitMessage ?? null,
          errorMessage: message,
          idempotencyKey: safeRotate ? null : idempotencyKey,
          safeToRetryWithNewKey: safeRotate,
          commitType,
          commitNote,
          updatedAt: new Date().toISOString(),
        };
        writeWipMetadata(storageKey, failedMeta);
        setWipState(failedMeta);
        setFetchError(message);
        return { ok: false, errorMessage: message };
      } finally {
        wipInFlightRef.current = false;
        setWipSyncing(false);
      }
    },
    [userId, canonicalLang, connected, hasActiveRepo, problemId, problemSlug, problemTitle]
  );

  const manualRetry = useCallback(
    async (currentCode?: string) => {
      if (!userId || userId === 'guest') return;
      setFetchError(null);

      // Prefer retrying the latest failed/pending WIP commit if it is newer than the outbox record.
      const wipNewer =
        wipState &&
        (wipState.status === 'failed' || wipState.status === 'pending') &&
        (!record || Date.parse(wipState.updatedAt) >= Date.parse(record.updated_at || ''));

      if (wipNewer && typeof currentCode === 'string' && currentCode.trim()) {
        await syncWip({
          code: currentCode,
          commitType: wipState.commitType,
          commitNote: wipState.commitNote,
        });
        return;
      }

      if (!record) return;
      try {
        const reset = await prepareOutboxItemForManualRetry(userId, record.local_id);
        if (reset) setRecord(reset as OutboxRecord);
        await runSync();
      } catch (err) {
        setFetchError(sanitizeClientErrorMessage(err instanceof Error ? err.message : undefined));
        await refreshRecord();
      }
    },
    [userId, record, wipState, syncWip, runSync, refreshRecord]
  );

  const fetchFromGitHub = useCallback(
    async (options?: { ref?: string | null }): Promise<FetchedGitHubSolutionResult> => {
      if (!eligible || !userId || userId === 'guest' || !canonicalLang) {
        return { status: 'error', errorMessage: 'GitHub solution fetching is unavailable for this problem or language.' };
      }
      setFetchingSolution(true);
      setFetchError(null);
      const cacheKey = `${problemId}:${canonicalLang}`;
      const targetRef = options?.ref?.trim() || null;

      try {
        const cached = targetRef ? null : await getCachedGitHubSolution(userId, cacheKey).catch(() => null);
        const res = await fetchGitHubProblemSolution({
          problemId,
          problemSlug: problemSlug || null,
          language: canonicalLang,
          ref: targetRef,
          cached: cached
            ? {
                sourceCode: cached.source_code,
                etag: cached.etag,
                sha: cached.sha,
                filePath: cached.file_path,
                sizeBytes: cached.size_bytes,
              }
            : null,
        });

        if (!targetRef && res.status === 'loaded' && res.data) {
          await putCachedGitHubSolution(userId, {
            cache_key: cacheKey,
            problem_id: res.data.problemId || problemId,
            problem_slug: res.data.problemSlug || problemSlug || '',
            language: canonicalLang,
            file_path: res.data.filePath,
            etag: res.data.etag,
            sha: res.data.sha,
            source_code: res.data.sourceCode,
            size_bytes: res.data.sizeBytes,
            updated_at: new Date().toISOString(),
          }).catch(() => {});
        } else if (!targetRef && res.status === 'offline' && cached) {
          return {
            status: 'not_modified',
            data: {
              problemId,
              problemSlug: cached.problem_slug,
              language: canonicalLang,
              filePath: cached.file_path,
              branch: '',
              sha: cached.sha || '',
              sizeBytes: cached.size_bytes,
              etag: cached.etag,
              sourceCode: cached.source_code,
            },
            errorMessage: res.errorMessage,
          };
        } else if (res.errorMessage && res.status !== 'missing') {
          setFetchError(res.errorMessage);
        }

        return res;
      } finally {
        setFetchingSolution(false);
      }
    },
    [eligible, userId, canonicalLang, problemId, problemSlug]
  );

  const fetchHistory = useCallback(async (): Promise<FetchedGitHubHistoryResult> => {
    if (!eligible || !userId || userId === 'guest' || !canonicalLang || !connected || !hasActiveRepo) {
      return { status: 'disconnected', errorMessage: 'Connect a GitHub repository to view commit history.' };
    }
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const res = await fetchGitHubSolutionHistory({
        problemId,
        problemSlug: problemSlug || null,
        language: canonicalLang,
        perPage: 10,
      });
      if (res.status === 'loaded' && res.data) {
        setHistory(res.data.commits);
        setHistoryLoadedFor(logicalKey);
      } else if (res.status === 'empty') {
        setHistory([]);
        setHistoryLoadedFor(logicalKey);
      } else {
        setHistoryError(res.errorMessage || 'Could not load commit history from GitHub.');
      }
      return res;
    } finally {
      setLoadingHistory(false);
    }
  }, [eligible, userId, canonicalLang, connected, hasActiveRepo, problemId, problemSlug, logicalKey]);

  const badge = useMemo(() => {
    if (wipState?.status === 'syncing' || wipSyncing) {
      return { kind: 'syncing' as const, label: 'Syncing' };
    }
    if (record?.sync_status === 'syncing') {
      return { kind: 'syncing' as const, label: 'Syncing' };
    }
    const wipIsNewer =
      Boolean(wipState) &&
      (!record || Date.parse(wipState!.updatedAt) >= Date.parse(record.updated_at || ''));

    if (wipIsNewer && wipState) {
      if (wipState.status === 'synced' && wipState.commitSha) {
        return { kind: 'synced' as const, label: 'Synced' };
      }
      if (wipState.status === 'failed') {
        return { kind: 'failed' as const, label: 'Failed' };
      }
      if (!online) {
        return { kind: 'offline' as const, label: 'Offline · Pending' };
      }
      if (wipState.status === 'pending') {
        return { kind: 'pending' as const, label: 'Pending' };
      }
    }

    return resolveEditorSyncBadge({ connected, hasActiveRepo, online, record });
  }, [wipState, wipSyncing, connected, hasActiveRepo, online, record]);

  const commitSha = useMemo(() => {
    const wipIsNewer =
      Boolean(wipState?.commitSha) &&
      (!record?.commit_sha || Date.parse(wipState!.updatedAt) >= Date.parse(record.updated_at || ''));
    if (wipIsNewer) return wipState!.commitSha;
    return record?.commit_sha ?? wipState?.commitSha ?? null;
  }, [wipState, record]);

  return {
    eligible,
    online,
    connected,
    hasActiveRepo,
    activeRepoName,
    record,
    wipState,
    wipSyncing,
    badge,
    lastError: fetchError || wipState?.errorMessage || record?.last_error || null,
    commitSha,
    fetchingSolution,
    history,
    loadingHistory,
    historyError,
    historyLoaded: Boolean(logicalKey && historyLoadedFor === logicalKey),
    enqueueSolution,
    syncWip,
    manualRetry,
    fetchFromGitHub,
    fetchHistory,
  };
}
