import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSolvedStatusMap, type SolvedStatusMap } from '@/lib/coding-platforms/solved-matcher';
import { enrichProblemWithExternalLinks } from '@/features/code-arena/utils/externalLinksServer';
import type { ExternalPlatformLink } from '@/features/code-arena/utils/externalLinks';

export const DEFAULT_PROBLEMS_PAGE_SIZE = 20;
export const MAX_PROBLEMS_PAGE_SIZE = 50;

export interface SheetProblemFilterInput {
  page?: number;
  limit?: number;
  cursor?: string | null;
  q?: string | null;
  difficulty?: string | null;
  platform?: string | null;
  topic?: string | null;
  company?: string | null;
  level?: number | null;
  status?: 'all' | 'solved' | 'unsolved';
  includeCount?: boolean;
}

export interface LeanSheetProblem {
  id: string;
  order_index: number;
  title: string;
  difficulty: string;
  source_type?: string | null;
  external_platform?: string | null;
  external_problem_id?: string | null;
  external_url?: string | null;
  tags: string[];
  youtube_url: string | null;
  has_text_solution: boolean;
  metadata?: { external_links?: ExternalPlatformLink[] } | null;
}

export interface SheetProblemsPageResult {
  items: LeanSheetProblem[];
  page: number;
  limit: number;
  has_next_page: boolean;
  has_prev_page: boolean;
  next_cursor: string | null;
  prev_cursor: string | null;
  total_count: number | null;
  solved_status_map: SolvedStatusMap;
}

interface CursorPayload {
  o: number;
  p: string;
  d: 'next' | 'prev';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_DIFFICULTIES = new Set(['EASY', 'MEDIUM', 'HARD']);
const VALID_PLATFORMS = new Set([
  'LEETCODE',
  'GFG',
  'GEEKSFORGEEKS',
  'CODEFORCES',
  'CODECHEF',
  'CODING_NINJAS',
  'A2Z',
  'HACKERRANK',
  'HACKEREARTH',
  'INTERNAL',
]);

// Bounded in-memory cache for sheet/filter counts (60s TTL, max 250 entries)
const COUNT_CACHE_TTL_MS = 60_000;
const COUNT_CACHE_MAX = 250;
const g = globalThis as unknown as {
  __slCatalogueCountCache?: Map<string, { count: number; expiresAt: number }>;
};
if (!g.__slCatalogueCountCache) {
  g.__slCatalogueCountCache = new Map();
}
const countCache = g.__slCatalogueCountCache;

function getCachedCount(key: string): number | undefined {
  const entry = countCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    countCache.delete(key);
    return undefined;
  }
  return entry.count;
}

function setCachedCount(key: string, count: number) {
  if (countCache.size >= COUNT_CACHE_MAX) {
    const oldest = countCache.keys().next().value;
    if (oldest !== undefined) countCache.delete(oldest);
  }
  countCache.set(key, { count, expiresAt: Date.now() + COUNT_CACHE_TTL_MS });
}

export function invalidateSheetCatalogueCount(sheetId: string) {
  for (const k of countCache.keys()) {
    if (k.startsWith(`${sheetId}:`)) countCache.delete(k);
  }
}

export function encodeCursor(o: number, p: string, d: 'next' | 'prev'): string {
  return Buffer.from(JSON.stringify({ o, p, d }), 'utf8').toString('base64url');
}

export function decodeCursor(raw?: string | null): CursorPayload | null {
  if (!raw || raw.length > 256) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      typeof parsed?.o === 'number' &&
      Number.isFinite(parsed.o) &&
      typeof parsed?.p === 'string' &&
      UUID_RE.test(parsed.p) &&
      (parsed.d === 'next' || parsed.d === 'prev')
    ) {
      return { o: Math.trunc(parsed.o), p: parsed.p, d: parsed.d };
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizePostgrestToken(raw: string): string {
  return raw.replace(/[,()*%\\"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function parseSheetProblemFilters(searchParams: URLSearchParams): SheetProblemFilterInput {
  const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
  const rawLimit = Number.parseInt(searchParams.get('limit') || String(DEFAULT_PROBLEMS_PAGE_SIZE), 10);
  const rawLevel = searchParams.get('level');
  const parsedLevel =
    rawLevel && /^\d+$/.test(rawLevel) ? Math.min(99, Math.max(1, Number.parseInt(rawLevel, 10))) : null;
  const rawDiff = (searchParams.get('difficulty') || '').trim().toUpperCase();
  const rawPlat = (searchParams.get('platform') || '').trim().toUpperCase();
  const rawStatus = (searchParams.get('status') || 'all').trim().toLowerCase();

  return {
    page: Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 10_000) : 1,
    limit: Number.isFinite(rawLimit)
      ? Math.min(MAX_PROBLEMS_PAGE_SIZE, Math.max(1, rawLimit))
      : DEFAULT_PROBLEMS_PAGE_SIZE,
    cursor: searchParams.get('cursor')?.trim() || null,
    q: sanitizePostgrestToken(searchParams.get('q') || ''),
    difficulty: VALID_DIFFICULTIES.has(rawDiff) ? rawDiff : null,
    platform: VALID_PLATFORMS.has(rawPlat) ? rawPlat : null,
    topic: sanitizePostgrestToken(searchParams.get('topic') || '') || null,
    company: sanitizePostgrestToken(searchParams.get('company') || '') || null,
    level: parsedLevel,
    status: rawStatus === 'solved' || rawStatus === 'unsolved' ? rawStatus : 'all',
    includeCount: searchParams.get('include_count') !== '0',
  };
}

async function getUserSolvedProblemIds(
  supabase: SupabaseClient,
  userId: string,
  sheetId: string
): Promise<string[]> {
  // Fetch user's accepted Arena submissions scoped to problems in this user's history
  // Indexed by idx_coding_submissions_student_status_prob (student_id, status, problem_id, created_at DESC)
  const { data: subs } = await supabase
    .from('coding_submissions')
    .select('problem_id')
    .eq('student_id', userId)
    .eq('status', 'ACCEPTED')
    .limit(500);

  const ids = Array.from(new Set((subs || []).map((s: any) => String(s.problem_id)).filter((id) => UUID_RE.test(id))));
  if (ids.length === 0) return [];

  // Narrow strictly to problems present in this sheet using PK (sheet_id, problem_id)
  const { data: inSheet } = await supabase
    .from('coding_sheet_problems')
    .select('problem_id')
    .eq('sheet_id', sheetId)
    .in('problem_id', ids.slice(0, 300));

  return (inSheet || []).map((r: any) => String(r.problem_id));
}

function applyCatalogueFilters(
  query: any,
  filters: SheetProblemFilterInput,
  solvedIds: string[] | null
) {
  if (filters.difficulty) {
    query = query.eq('coding_problems.difficulty', filters.difficulty);
  }
  if (filters.platform) {
    if (filters.platform === 'INTERNAL') {
      query = query.is('coding_problems.external_platform', null);
    } else if (filters.platform === 'GEEKSFORGEEKS' || filters.platform === 'GFG') {
      query = query.or(
        'external_platform.eq.GEEKSFORGEEKS,external_url.ilike.%geeksforgeeks.org%',
        { referencedTable: 'coding_problems' }
      );
    } else if (filters.platform === 'CODING_NINJAS') {
      query = query.or(
        'external_platform.eq.CODING_NINJAS,external_url.ilike.%code360%',
        { referencedTable: 'coding_problems' }
      );
    } else if (filters.platform === 'A2Z') {
      query = query.or('external_url.ilike.%takeuforward.org%', {
        referencedTable: 'coding_problems',
      });
    } else if (filters.platform === 'HACKERRANK') {
      query = query.or(
        'external_platform.eq.HACKERRANK,external_url.ilike.%hackerrank.com%',
        { referencedTable: 'coding_problems' }
      );
    } else if (filters.platform === 'HACKEREARTH') {
      query = query.or(
        'external_platform.eq.HACKEREARTH,external_url.ilike.%hackerearth.com%',
        { referencedTable: 'coding_problems' }
      );
    } else {
      query = query.eq('coding_problems.external_platform', filters.platform);
    }
  }
  if (filters.level) {
    query = query.contains('coding_problems.tags', [`Level ${filters.level}`]);
  }
  if (filters.topic) {
    query = query.contains('coding_problems.tags', [filters.topic]);
  }
  if (filters.company) {
    query = query.contains('coding_problems.tags', [filters.company]);
  }
  if (filters.q) {
    const q = filters.q;
    query = query.or(
      `title.ilike.%${q}%,external_problem_id.ilike.%${q}%,slug.ilike.%${q}%`,
      { referencedTable: 'coding_problems' }
    );
  }
  if (filters.status === 'solved' && solvedIds) {
    query = query.in('problem_id', solvedIds);
  } else if (filters.status === 'unsolved' && solvedIds && solvedIds.length > 0 && solvedIds.length <= 250) {
    query = query.not('problem_id', 'in', `(${solvedIds.join(',')})`);
  }
  return query;
}

export async function fetchSheetProblemsPage(opts: {
  supabase: SupabaseClient;
  sheetId: string;
  userId?: string | null;
  knownTotalCount?: number | null;
  filters: SheetProblemFilterInput;
}): Promise<SheetProblemsPageResult> {
  const { supabase, sheetId, userId, knownTotalCount, filters } = opts;
  const limit = Math.min(
    MAX_PROBLEMS_PAGE_SIZE,
    Math.max(1, filters.limit || DEFAULT_PROBLEMS_PAGE_SIZE)
  );
  const page = Math.max(1, filters.page || 1);
  const cursor = decodeCursor(filters.cursor);

  const hasFilters = Boolean(
    filters.q ||
      filters.difficulty ||
      filters.platform ||
      filters.topic ||
      filters.company ||
      filters.level ||
      (filters.status && filters.status !== 'all')
  );

  // If filtering by solved/unsolved, resolve user's solved IDs inside this sheet first
  let solvedIds: string[] | null = null;
  if (filters.status === 'solved' || filters.status === 'unsolved') {
    if (!userId) {
      return {
        items: [],
        page,
        limit,
        has_next_page: false,
        has_prev_page: false,
        next_cursor: null,
        prev_cursor: null,
        total_count: 0,
        solved_status_map: {},
      };
    }
    solvedIds = await getUserSolvedProblemIds(supabase, userId, sheetId);
    if (filters.status === 'solved' && solvedIds.length === 0) {
      return {
        items: [],
        page: 1,
        limit,
        has_next_page: false,
        has_prev_page: false,
        next_cursor: null,
        prev_cursor: null,
        total_count: 0,
        solved_status_map: {},
      };
    }
  }

  // Lean projection — omits description, constraints, examples, test_cases, text_solution, and bloated metadata
  const selectClause =
    'order_index, problem_id, youtube_url, coding_problems!inner(id, title, difficulty, source_type, external_platform, external_problem_id, external_url, tags, external_links:metadata->external_links)';

  let dataQuery = supabase
    .from('coding_sheet_problems')
    .select(selectClause)
    .eq('sheet_id', sheetId);

  dataQuery = applyCatalogueFilters(dataQuery, filters, solvedIds);

  const ascending = cursor?.d !== 'prev';
  if (cursor) {
    if (cursor.d === 'next') {
      dataQuery = dataQuery.or(
        `order_index.gt.${cursor.o},and(order_index.eq.${cursor.o},problem_id.gt.${cursor.p})`
      );
    } else {
      dataQuery = dataQuery.or(
        `order_index.lt.${cursor.o},and(order_index.eq.${cursor.o},problem_id.lt.${cursor.p})`
      );
    }
    dataQuery = dataQuery
      .order('order_index', { ascending })
      .order('problem_id', { ascending })
      .limit(limit + 1);
  } else {
    const offset = (page - 1) * limit;
    dataQuery = dataQuery
      .order('order_index', { ascending: true })
      .order('problem_id', { ascending: true })
      .range(offset, offset + limit);
  }

  // Cached count — never hits exact COUNT(*) on every sequential page request
  const filterKey = `${sheetId}:${JSON.stringify({
    q: filters.q || '',
    d: filters.difficulty || '',
    p: filters.platform || '',
    t: filters.topic || '',
    c: filters.company || '',
    l: filters.level || '',
    s: filters.status || 'all',
    u: filters.status && filters.status !== 'all' ? userId || '' : '',
  })}`;

  let countPromise: Promise<number | null> = Promise.resolve(null);
  if (!hasFilters && typeof knownTotalCount === 'number' && knownTotalCount >= 0) {
    countPromise = Promise.resolve(knownTotalCount);
  } else if (filters.includeCount !== false && !cursor) {
    const cached = getCachedCount(filterKey);
    if (cached !== undefined) {
      countPromise = Promise.resolve(cached);
    } else {
      countPromise = (async () => {
        let countQuery = supabase
          .from('coding_sheet_problems')
          .select('problem_id, coding_problems!inner(id)', { count: 'exact', head: true })
          .eq('sheet_id', sheetId);
        countQuery = applyCatalogueFilters(countQuery, filters, solvedIds);
        const { count } = await countQuery;
        if (typeof count === 'number') {
          setCachedCount(filterKey, count);
          return count;
        }
        return null;
      })();
    }
  } else {
    const cached = getCachedCount(filterKey);
    if (cached !== undefined) countPromise = Promise.resolve(cached);
  }

  const [{ data: rawRows, error }, totalCount] = await Promise.all([dataQuery, countPromise]);
  if (error) {
    throw new Error(error.message);
  }

  const fetched = (rawRows || []) as any[];
  const hasExtra = fetched.length > limit;
  let pageRows = hasExtra ? fetched.slice(0, limit) : fetched;
  if (cursor?.d === 'prev') {
    pageRows = [...pageRows].reverse();
  }

  const pageIds = pageRows
    .map((r) => r.coding_problems?.id || r.problem_id)
    .filter(Boolean) as string[];

  // Parallel PK-scoped check for has_text_solution (transfers UUIDs only, 0 bytes of Markdown)
  // + user solved status strictly for the <=20 returned problems
  const [hasSolutionRes, solvedStatusMap] = await Promise.all([
    pageIds.length > 0
      ? supabase
          .from('coding_sheet_problems')
          .select('problem_id')
          .eq('sheet_id', sheetId)
          .in('problem_id', pageIds)
          .not('text_solution', 'is', null)
          .neq('text_solution', '')
      : Promise.resolve({ data: [] as any[] }),
    userId && pageRows.length > 0
      ? getSolvedStatusMap(
          supabase,
          userId,
          pageRows.map((r) => ({
            id: r.coding_problems.id,
            title: r.coding_problems.title,
            external_platform: r.coding_problems.external_platform,
            external_problem_id: r.coding_problems.external_problem_id,
            external_url: r.coding_problems.external_url,
            source_type: r.coding_problems.source_type,
          }))
        )
      : Promise.resolve({} as SolvedStatusMap),
  ]);

  const hasSolSet = new Set(
    ((hasSolutionRes as any)?.data || []).map((r: any) => String(r.problem_id))
  );

  const items: LeanSheetProblem[] = pageRows.map((r) => {
    const cp = r.coding_problems;
    const rawExtLinks = Array.isArray(cp.external_links) ? cp.external_links : [];
    const enriched = enrichProblemWithExternalLinks({
      id: cp.id,
      title: cp.title,
      difficulty: cp.difficulty,
      source_type: cp.source_type,
      external_platform: cp.external_platform,
      external_problem_id: cp.external_problem_id,
      external_url: cp.external_url,
      tags: Array.isArray(cp.tags) ? cp.tags : [],
      metadata: rawExtLinks.length > 0 ? { external_links: rawExtLinks } : {},
    });

    const outLinks = Array.isArray(enriched.metadata?.external_links)
      ? enriched.metadata.external_links
      : [];

    return {
      id: enriched.id,
      order_index: r.order_index,
      title: enriched.title,
      difficulty: enriched.difficulty,
      source_type: enriched.source_type || null,
      external_platform: enriched.external_platform || null,
      external_problem_id: enriched.external_problem_id || null,
      external_url: enriched.external_url || null,
      tags: Array.isArray(enriched.tags) ? enriched.tags : [],
      youtube_url: r.youtube_url || null,
      has_text_solution: hasSolSet.has(String(enriched.id)),
      metadata: outLinks.length > 0 ? { external_links: outLinks } : null,
    };
  });

  const first = items[0];
  const last = items[items.length - 1];
  const hasNext = cursor?.d === 'prev' ? true : hasExtra;
  const hasPrev = cursor ? (cursor.d === 'next' ? true : hasExtra) : page > 1;

  return {
    items,
    page,
    limit,
    has_next_page: hasNext,
    has_prev_page: hasPrev,
    next_cursor: hasNext && last ? encodeCursor(last.order_index, last.id, 'next') : null,
    prev_cursor: hasPrev && first ? encodeCursor(first.order_index, first.id, 'prev') : null,
    total_count: totalCount,
    solved_status_map: solvedStatusMap,
  };
}

