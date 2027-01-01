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
  fetchGitHubConnection,
  fetchGitHubProblemSolution,
  isBrowserOnline,
  resolveEditorSyncBadge,
  sanitizeClientErrorMessage,
  submitOutboxBatch,
  type FetchedGitHubSolutionResult,
} from './client-service';

interface UseGitHubEditorSyncParams {
  userId: string | null;
  problemId: string;
  problemSlug?: string | null;
  language: string;
  sheetSlug?: string | null;
  isLocalProblem: boolean;
}

export function useGitHubEditorSync({
  userId,
  problemId,
  problemSlug,
  language,
  sheetSlug,
  isLocalProblem,
}: UseGitHubEditorSyncParams) {
  const [online, setOnline] = useState<boolean>(() => isBrowserOnline());
  const [connected, setConnected] = useState(false);
  const [hasActiveRepo, setHasActiveRepo] = useState(false);
  const [activeRepoName, setActiveRepoName] = useState<string | null>(null);
  const [record, setRecord] = useState<OutboxRecord | null>(null);
  const [fetchingSolution, setFetchingSolution] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const engineRef = useRef<ReturnType<typeof getGitHubOutboxEngine> | null>(null);
  const activeUserRef = useRef<string | null>(null);

  const canonicalLang = useMemo(() => {
    try {
      const normalized = normalizeSolutionLanguage(language);
      return isSupportedSolutionLanguage(normalized) ? normalized : null;
    } catch {
      return null;
    }
  }, [language]);

  const eligible = Boolean(userId && !isLocalProblem && problemId && canonicalLang);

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

  // Load connection status lazily once per user (never blocks editor).
  useEffect(() => {
    if (!userId || isLocalProblem) {
      setConnected(false);
      setHasActiveRepo(false);
      setActiveRepoName(null);
      return;
    }

    let cancelled = false;
    fetchGitHubConnection()
      .then((status) => {
        if (cancelled) return;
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
  }, [userId, isLocalProblem, online]);

  // Bind single-flight outbox engine per user and recover stuck syncing entries after refresh.
  useEffect(() => {
    if (!userId) {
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
    if (!userId || !canonicalLang || isLocalProblem) {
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

  // Auto-resume queued sync once browser comes back online and user has a connected repo.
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
      if (!userId || isLocalProblem || !params.code.trim()) return;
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
          // Reflect syncing immediately while keeping source safely in Dexie.
          if (isActiveTabLang) setRecord({ ...queued, sync_status: 'syncing' });
          await engine.syncNow(submitOutboxBatch);
          await refreshRecord();
        }
      } catch (err) {
        setFetchError(sanitizeClientErrorMessage(err instanceof Error ? err.message : undefined));
        await refreshRecord();
      }
    },
    [userId, language, canonicalLang, isLocalProblem, connected, hasActiveRepo, record, problemId, problemSlug, sheetSlug, refreshRecord]
  );

  const manualRetry = useCallback(async () => {
    if (!userId || !record) return;
    setFetchError(null);
    try {
      const reset = await prepareOutboxItemForManualRetry(userId, record.local_id);
      if (reset) setRecord(reset as OutboxRecord);
      await runSync();
    } catch (err) {
      setFetchError(sanitizeClientErrorMessage(err instanceof Error ? err.message : undefined));
      await refreshRecord();
    }
  }, [userId, record, runSync, refreshRecord]);

  const fetchFromGitHub = useCallback(async (): Promise<FetchedGitHubSolutionResult> => {
    if (!eligible || !userId || !canonicalLang) {
      return { status: 'error', errorMessage: 'GitHub solution fetching is unavailable for this problem or language.' };
    }
    setFetchingSolution(true);
    setFetchError(null);
    const cacheKey = `${problemId}:${canonicalLang}`;

    try {
      const cached = await getCachedGitHubSolution(userId, cacheKey).catch(() => null);
      const res = await fetchGitHubProblemSolution({
        problemId,
        problemSlug: problemSlug || null,
        language: canonicalLang,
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

      if (res.status === 'loaded' && res.data) {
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
      } else if (res.status === 'offline' && cached) {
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
      } else if (res.errorMessage) {
        setFetchError(res.errorMessage);
      }

      return res;
    } finally {
      setFetchingSolution(false);
    }
  }, [eligible, userId, canonicalLang, problemId, problemSlug]);

  const badge = useMemo(
    () => resolveEditorSyncBadge({ connected, hasActiveRepo, online, record }),
    [connected, hasActiveRepo, online, record]
  );

  return {
    eligible,
    online,
    connected,
    hasActiveRepo,
    activeRepoName,
    record,
    badge,
    lastError: fetchError || record?.last_error || null,
    commitSha: record?.commit_sha ?? null,
    fetchingSolution,
    enqueueSolution,
    manualRetry,
    fetchFromGitHub,
  };
}

