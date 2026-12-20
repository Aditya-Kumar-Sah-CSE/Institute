'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SolvedStatusMap } from '@/lib/coding-platforms/solved-matcher';
import type { ExternalPlatformLink } from '@/features/code-arena/utils/externalLinks';

export interface SheetCatalogueProblem {
  id: string;
  order_index: number;
  title: string;
  difficulty: string;
  source_type?: string | null;
  external_platform?: string | null;
  external_problem_id?: string | null;
  external_url?: string | null;
  tags: string[];
  youtube_url?: string | null;
  has_text_solution?: boolean;
  text_solution?: string | null;
  metadata?: { external_links?: ExternalPlatformLink[] } | null;
}

export interface SheetCatalogueParams {
  page: number;
  limit: number;
  cursor?: string | null;
  q?: string;
  difficulty?: string;
  platform?: string;
  topic?: string;
  company?: string;
  level?: 'ALL' | number;
  status?: 'all' | 'solved' | 'unsolved';
}

export interface SheetCatalogueResponse {
  items: SheetCatalogueProblem[];
  page: number;
  limit: number;
  has_next_page: boolean;
  has_prev_page: boolean;
  next_cursor: string | null;
  prev_cursor: string | null;
  total_count: number | null;
  solved_status_map: SolvedStatusMap;
}

const CATALOGUE_STALE_MS = 3 * 60_000; // 3 minutes
const PROGRESS_STALE_MS = 45_000; // 45 seconds when filtering by solved/unsolved
const SOLUTION_STALE_MS = 15 * 60_000; // 15 minutes
const GC_TTL_MS = 12 * 60_000; // 12 minutes
const MAX_CACHE_ENTRIES = 120;

interface CacheRecord<T> {
  data: T;
  fetchedAt: number;
  staleMs: number;
}

const pageCache = new Map<string, CacheRecord<SheetCatalogueResponse>>();
const inFlightRequests = new Map<string, Promise<SheetCatalogueResponse>>();
const solutionCache = new Map<
  string,
  CacheRecord<{ problem_id: string; youtube_url: string | null; text_solution: string | null }>
>();

function pruneMap<T>(map: Map<string, CacheRecord<T>>) {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (now - v.fetchedAt > GC_TTL_MS) map.delete(k);
  }
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
}

export function buildCatalogueCacheKey(sheetId: string, params: SheetCatalogueParams): string {
  return JSON.stringify([
    sheetId,
    params.page,
    params.limit,
    params.cursor || '',
    (params.q || '').trim().toLowerCase(),
    params.difficulty || '',
    params.platform || '',
    params.topic || '',
    params.company || '',
    params.level === 'ALL' || params.level == null ? 'ALL' : String(params.level),
    params.status || 'all',
  ]);
}

function buildUrl(sheetId: string, params: SheetCatalogueParams): string {
  const sp = new URLSearchParams();
  sp.set('page', String(params.page));
  sp.set('limit', String(params.limit));
  if (params.cursor) sp.set('cursor', params.cursor);
  if (params.q?.trim()) sp.set('q', params.q.trim());
  if (params.difficulty && params.difficulty !== 'ALL') sp.set('difficulty', params.difficulty);
  if (params.platform && params.platform !== 'ALL') sp.set('platform', params.platform);
  if (params.topic && params.topic !== 'ALL') sp.set('topic', params.topic);
  if (params.company && params.company !== 'ALL') sp.set('company', params.company);
  if (params.level && params.level !== 'ALL') sp.set('level', String(params.level));
  if (params.status && params.status !== 'all') sp.set('status', params.status);
  return `/api/coding/sheets/${encodeURIComponent(sheetId)}/problems?${sp.toString()}`;
}

async function fetchCatalogueWithRetry(
  sheetId: string,
  params: SheetCatalogueParams,
  signal?: AbortSignal,
  retries = 2
): Promise<SheetCatalogueResponse> {
  const url = buildUrl(sheetId, params);
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal, credentials: 'same-origin' });
      if (!res.ok) {
        if (res.status < 500 || attempt === retries) {
          throw new Error(`HTTP ${res.status}`);
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      if (!json?.success || !json?.data) {
        throw new Error(json?.error?.message || 'Invalid response');
      }
      return json.data as SheetCatalogueResponse;
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  throw lastErr || new Error('Failed to load problems');
}

export async function fetchProblemSolutionCached(
  sheetId: string,
  problemId: string,
  signal?: AbortSignal
): Promise<{ problem_id: string; youtube_url: string | null; text_solution: string | null }> {
  pruneMap(solutionCache);
  const key = `${sheetId}:${problemId}`;
  const hit = solutionCache.get(key);
  if (hit && Date.now() - hit.fetchedAt < hit.staleMs) {
    return hit.data;
  }
  const res = await fetch(
    `/api/coding/sheets/${encodeURIComponent(sheetId)}/problems/${encodeURIComponent(problemId)}/solution`,
    { signal, credentials: 'same-origin' }
  );
  if (!res.ok) throw new Error('Failed to load solution.');
  const json = await res.json();
  if (!json?.success || !json?.data) throw new Error('Solution unavailable.');
  solutionCache.set(key, {
    data: json.data,
    fetchedAt: Date.now(),
    staleMs: SOLUTION_STALE_MS,
  });
  return json.data;
}

export function invalidateSheetSolutionCache(sheetId: string, problemId: string) {
  solutionCache.delete(`${sheetId}:${problemId}`);
}

export function invalidateSheetProblemProgress(sheetId: string, problemId?: string) {
  // Selective invalidation — only marks progress-sensitive cache entries stale without dropping catalogue
  for (const [key, entry] of pageCache.entries()) {
    if (!key.startsWith(`["${sheetId}"`)) continue;
    const containsId = !problemId || entry.data.items.some((p) => p.id === problemId);
    if (containsId) {
      entry.fetchedAt = 0;
    }
  }
}

export function useDebouncedValue<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function useSheetProblemsQuery({
  sheetId,
  params,
  initialData,
  enabled = true,
}: {
  sheetId: string;
  params: SheetCatalogueParams;
  initialData?: SheetCatalogueResponse;
  enabled?: boolean;
}) {
  const key = buildCatalogueCacheKey(sheetId, params);

  const [data, setData] = useState<SheetCatalogueResponse | undefined>(
    () => pageCache.get(key)?.data ?? initialData
  );
  const [isLoading, setIsLoading] = useState<boolean>(() => !(pageCache.get(key)?.data ?? initialData) && enabled);
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seededInitialRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialData && seededInitialRef.current === null) {
      seededInitialRef.current = key;
      if (!pageCache.has(key)) {
        pageCache.set(key, {
          data: initialData,
          fetchedAt: Date.now(),
          staleMs: CATALOGUE_STALE_MS,
        });
      }
    }
  }, [initialData, key]);

  const loadKey = useCallback(
    async (targetParams: SheetCatalogueParams, targetKey: string, isPrefetch = false) => {
      pruneMap(pageCache);
      const cached = pageCache.get(targetKey);
      const staleMs =
        targetParams.status && targetParams.status !== 'all'
          ? PROGRESS_STALE_MS
          : CATALOGUE_STALE_MS;

      if (cached && Date.now() - cached.fetchedAt < cached.staleMs) {
        if (!isPrefetch) {
          setData(cached.data);
          setIsLoading(false);
          setIsFetching(false);
          setError(null);
        }
        return;
      }

      if (!isPrefetch) {
        // Stale-while-revalidate: keep previous data visible to avoid flickering
        if (cached) setData(cached.data);
        else setIsLoading((prev) => prev || !data);
        setIsFetching(true);
        setError(null);
      }

      let pending = inFlightRequests.get(targetKey);
      let ownController: AbortController | null = null;
      if (!pending) {
        if (!isPrefetch) {
          abortRef.current?.abort();
          ownController = new AbortController();
          abortRef.current = ownController;
        }
        pending = fetchCatalogueWithRetry(sheetId, targetParams, ownController?.signal);
        inFlightRequests.set(targetKey, pending);
      }

      try {
        const result = await pending;
        pageCache.set(targetKey, { data: result, fetchedAt: Date.now(), staleMs });
        if (!isPrefetch) {
          setData(result);
          setIsLoading(false);
          setIsFetching(false);
          setError(null);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (!isPrefetch) {
          setError(err?.message || 'Failed to load problems.');
          setIsLoading(false);
          setIsFetching(false);
        }
      } finally {
        if (inFlightRequests.get(targetKey) === pending) {
          inFlightRequests.delete(targetKey);
        }
      }
    },
    [sheetId] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (!enabled) return;
    loadKey(params, key, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const prefetch = useCallback(
    (nextParams: SheetCatalogueParams) => {
      const nextKey = buildCatalogueCacheKey(sheetId, nextParams);
      void loadKey(nextParams, nextKey, true);
    },
    [sheetId, loadKey]
  );

  const refetch = useCallback(() => {
    const existing = pageCache.get(key);
    if (existing) existing.fetchedAt = 0;
    void loadKey(params, key, false);
  }, [key, params, loadKey]);

  const patchLocalProblem = useCallback(
    (problemId: string, patch: Partial<SheetCatalogueProblem>) => {
      for (const [k, rec] of pageCache.entries()) {
        if (!k.startsWith(`["${sheetId}"`)) continue;
        let changed = false;
        const nextItems = rec.data.items.map((item) => {
          if (item.id !== problemId) return item;
          changed = true;
          return { ...item, ...patch };
        });
        if (changed) {
          pageCache.set(k, { ...rec, data: { ...rec.data, items: nextItems } });
        }
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.id === problemId ? { ...item, ...patch } : item
              ),
            }
          : prev
      );
    },
    [sheetId]
  );

  return { data, isLoading, isFetching, error, prefetch, refetch, patchLocalProblem };
}

