import type { SupabaseClient } from '@supabase/supabase-js';
import type { ExternalProblem } from './types';

export const LEETCODE_DAILY_SHEET_SLUG = 'leetcode-daily';
export const LEETCODE_DAILY_SHEET_TITLE = 'LeetCode Daily';
export const LEETCODE_DAILY_SHEET_DESCRIPTION =
  'Daily LeetCode Problem of the Day archive. Solve inside Debuggerzz to automatically push accepted solutions to your connected GitHub repository under sheets/leetcode-daily/.';

const LEETCODE_GRAPHQL_URL = 'https://leetcode.com/graphql';
const LEETCODE_DAILY_QUERY = `
  query questionOfToday {
    activeDailyCodingChallengeQuestion {
      date
      link
      question {
        questionFrontendId
        title
        titleSlug
        difficulty
        isPaidOnly
      }
    }
  }
`;

const CACHE_TTL_MS = 15 * 60 * 1000;
const STRICT_LC_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type LeetCodeDifficulty = 'EASY' | 'MEDIUM' | 'HARD';

export interface LeetCodeDailyChallenge {
  date: string;
  link: string;
  officialUrl: string;
  frontendId: string | null;
  title: string;
  slug: string;
  difficulty: LeetCodeDifficulty;
  isPaidOnly: boolean;
}

export interface LeetCodeDailyResult {
  date: string;
  problemId: string;
  frontendId: string | null;
  title: string;
  slug: string;
  difficulty: LeetCodeDifficulty;
  tags: string[];
  isPaidOnly: boolean;
  officialUrl: string;
  sheetId: string;
  sheetSlug: string;
  sheetTitle: string;
  solverPath: string;
  solved: boolean;
  isFallback: boolean;
}

interface CachedDailyEntry {
  key: string;
  expiresAt: number;
  value: Omit<LeetCodeDailyResult, 'solved'>;
}

let cachedDailyEntry: CachedDailyEntry | null = null;
let cachedFailureUntilMs = 0;
let inFlightDailyChallenge: Promise<LeetCodeDailyChallenge | null> | null = null;
let cachedCreatorId: string | null = null;
const NEGATIVE_CACHE_TTL_MS = 60_000;

function slugifyLocal(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 100);
}

function normalizeDifficulty(value: unknown): LeetCodeDifficulty {
  const upper = String(value || '').toUpperCase();
  if (upper === 'HARD') return 'HARD';
  if (upper === 'MEDIUM') return 'MEDIUM';
  return 'EASY';
}

export function isCompleteLeetCodeProblem(problem: any, sampleCount: number): boolean {
  if (!problem) return false;
  const description = typeof problem.description === 'string' ? problem.description.trim() : '';
  const hasFullStatement =
    description.length > 0 &&
    !description.includes('Solve LeetCode Problem') &&
    (problem.metadata as Record<string, unknown> | null)?.statement_source !== 'official_api_only';
  const hasStarterCode =
    Boolean(problem.starter_code) &&
    typeof problem.starter_code === 'object' &&
    Object.keys(problem.starter_code).length > 0;
  return hasFullStatement && hasStarterCode && sampleCount > 0;
}

export function parseLeetCodeDailyPayload(json: unknown): LeetCodeDailyChallenge | null {
  if (!json || typeof json !== 'object') return null;
  const challenge = (json as any)?.data?.activeDailyCodingChallengeQuestion;
  if (!challenge || typeof challenge !== 'object') return null;

  const q = challenge.question;
  if (!q || typeof q !== 'object') return null;

  const rawSlug = typeof q.titleSlug === 'string' ? q.titleSlug.trim().toLowerCase() : '';
  if (!rawSlug || !STRICT_LC_SLUG_RE.test(rawSlug)) return null;

  const date = typeof challenge.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(challenge.date)
    ? challenge.date
    : new Date().toISOString().slice(0, 10);

  const title = typeof q.title === 'string' && q.title.trim().length > 0
    ? q.title.trim()
    : rawSlug.split('-').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

  const frontendIdRaw = q.questionFrontendId != null ? String(q.questionFrontendId).trim() : '';
  const frontendId = /^\d+$/.test(frontendIdRaw) ? frontendIdRaw : null;

  const rawLink = typeof challenge.link === 'string' && challenge.link.startsWith('/problems/')
    ? challenge.link
    : `/problems/${rawSlug}/`;

  return {
    date,
    link: rawLink,
    officialUrl: `https://leetcode.com/problems/${rawSlug}/`,
    frontendId,
    title,
    slug: rawSlug,
    difficulty: normalizeDifficulty(q.difficulty),
    isPaidOnly: Boolean(q.isPaidOnly),
  };
}

export async function fetchLeetCodeDailyChallenge(
  fetchImpl: typeof fetch = fetch
): Promise<LeetCodeDailyChallenge | null> {
  const isDefaultFetch = fetchImpl === fetch;
  if (isDefaultFetch && cachedFailureUntilMs > Date.now()) {
    return null;
  }
  if (isDefaultFetch && inFlightDailyChallenge) {
    return inFlightDailyChallenge;
  }

  const run = (async () => {
    try {
      const res = await fetchImpl(LEETCODE_GRAPHQL_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://leetcode.com/problemset/',
        },
        body: JSON.stringify({ query: LEETCODE_DAILY_QUERY }),
        signal: AbortSignal.timeout(6000),
      } as RequestInit);

      if (!res.ok) {
        if (isDefaultFetch) cachedFailureUntilMs = Date.now() + NEGATIVE_CACHE_TTL_MS;
        return null;
      }
      const json = await res.json();
      const parsed = parseLeetCodeDailyPayload(json);
      if (!parsed && isDefaultFetch) cachedFailureUntilMs = Date.now() + NEGATIVE_CACHE_TTL_MS;
      else if (parsed && isDefaultFetch) cachedFailureUntilMs = 0;
      return parsed;
    } catch (err) {
      if (isDefaultFetch) cachedFailureUntilMs = Date.now() + NEGATIVE_CACHE_TTL_MS;
      console.warn('[LEETCODE DAILY] GraphQL fetch failed:', err);
      return null;
    }
  })();

  if (isDefaultFetch) {
    inFlightDailyChallenge = run;
    try {
      return await run;
    } finally {
      if (inFlightDailyChallenge === run) inFlightDailyChallenge = null;
    }
  }
  return run;
}

async function resolveSheetCreatorId(
  adminClient: SupabaseClient,
  fallbackUserId?: string | null
): Promise<string | null> {
  if (cachedCreatorId) return cachedCreatorId;
  const { data: staff } = await adminClient
    .from('profiles')
    .select('id')
    .in('role', ['super_admin', 'admin', 'instructor'])
    .limit(1)
    .maybeSingle();

  if (staff?.id) {
    cachedCreatorId = String(staff.id);
    return cachedCreatorId;
  }
  return fallbackUserId ? String(fallbackUserId) : null;
}

export async function ensureLeetCodeDailySheet(
  adminClient: SupabaseClient,
  fallbackUserId?: string | null
): Promise<{ id: string; slug: string; title: string }> {
  const { data: existing } = await adminClient
    .from('coding_sheets')
    .select('id, slug, title')
    .eq('slug', LEETCODE_DAILY_SHEET_SLUG)
    .maybeSingle();

  if (existing?.id) {
    return {
      id: String(existing.id),
      slug: String(existing.slug || LEETCODE_DAILY_SHEET_SLUG),
      title: String(existing.title || LEETCODE_DAILY_SHEET_TITLE),
    };
  }

  const creatorId = await resolveSheetCreatorId(adminClient, fallbackUserId);
  if (!creatorId) {
    throw new Error('No creator profile available to initialize the LeetCode Daily sheet.');
  }

  const nowIso = new Date().toISOString();
  const { data: created, error } = await adminClient
    .from('coding_sheets')
    .insert({
      title: LEETCODE_DAILY_SHEET_TITLE,
      slug: LEETCODE_DAILY_SHEET_SLUG,
      description: LEETCODE_DAILY_SHEET_DESCRIPTION,
      sheet_type: 'DSA',
      is_public: true,
      published_at: nowIso,
      created_by: creatorId,
    })
    .select('id, slug, title')
    .single();

  if (!error && created?.id) {
    return {
      id: String(created.id),
      slug: String(created.slug || LEETCODE_DAILY_SHEET_SLUG),
      title: String(created.title || LEETCODE_DAILY_SHEET_TITLE),
    };
  }

  // Handle concurrent creation race safely
  if (error?.code === '23505') {
    const { data: raced } = await adminClient
      .from('coding_sheets')
      .select('id, slug, title')
      .eq('slug', LEETCODE_DAILY_SHEET_SLUG)
      .single();
    if (raced?.id) {
      return {
        id: String(raced.id),
        slug: String(raced.slug || LEETCODE_DAILY_SHEET_SLUG),
        title: String(raced.title || LEETCODE_DAILY_SHEET_TITLE),
      };
    }
  }

  throw new Error(`Failed to ensure LeetCode Daily sheet: ${error?.message || 'unknown error'}`);
}

async function linkProblemToDailySheet(
  adminClient: SupabaseClient,
  sheetId: string,
  problemId: string
): Promise<void> {
  const { data: existingLink } = await adminClient
    .from('coding_sheet_problems')
    .select('problem_id')
    .eq('sheet_id', sheetId)
    .eq('problem_id', problemId)
    .maybeSingle();

  if (existingLink?.problem_id) return;

  const { data: latestRow } = await adminClient
    .from('coding_sheet_problems')
    .select('order_index')
    .eq('sheet_id', sheetId)
    .order('order_index', { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextOrder = typeof latestRow?.order_index === 'number' ? latestRow.order_index + 1 : 0;

  await adminClient
    .from('coding_sheet_problems')
    .upsert(
      {
        sheet_id: sheetId,
        problem_id: problemId,
        order_index: nextOrder,
      },
      { onConflict: 'sheet_id,problem_id', ignoreDuplicates: true }
    );
}

async function hasUserSolvedProblem(
  adminClient: SupabaseClient,
  userId: string | null | undefined,
  problemId: string
): Promise<boolean> {
  if (!userId) return false;
  const [{ data: sub }, { data: completed }] = await Promise.all([
    adminClient
      .from('coding_submissions')
      .select('id')
      .eq('student_id', userId)
      .eq('problem_id', problemId)
      .eq('status', 'ACCEPTED')
      .limit(1)
      .maybeSingle(),
    adminClient
      .from('student_completed_problems')
      .select('problem_id')
      .eq('student_id', userId)
      .eq('problem_id', problemId)
      .eq('platform', 'SMART_LEARN')
      .limit(1)
      .maybeSingle(),
  ]);
  return Boolean(sub?.id || completed?.problem_id);
}

async function loadLatestFallbackFromSheet(
  adminClient: SupabaseClient
): Promise<Omit<LeetCodeDailyResult, 'solved'> | null> {
  const { data: sheet } = await adminClient
    .from('coding_sheets')
    .select('id, slug, title')
    .eq('slug', LEETCODE_DAILY_SHEET_SLUG)
    .maybeSingle();

  if (!sheet?.id) return null;

  const { data: link } = await adminClient
    .from('coding_sheet_problems')
    .select('problem_id, coding_problems(id, title, slug, difficulty, tags, external_problem_id, external_url, is_premium, metadata)')
    .eq('sheet_id', sheet.id)
    .order('order_index', { ascending: false })
    .limit(1)
    .maybeSingle();

  const rawProb = Array.isArray((link as any)?.coding_problems)
    ? (link as any).coding_problems[0]
    : (link as any)?.coding_problems;
  if (!rawProb?.id) return null;

  const meta = (rawProb.metadata && typeof rawProb.metadata === 'object' ? rawProb.metadata : {}) as Record<string, unknown>;
  const lcSlug = String(rawProb.external_problem_id || rawProb.slug || '');

  return {
    date: typeof meta.potd_date === 'string' ? meta.potd_date : new Date().toISOString().slice(0, 10),
    problemId: String(rawProb.id),
    frontendId: typeof meta.questionFrontendId === 'string' ? meta.questionFrontendId : null,
    title: String(rawProb.title || lcSlug),
    slug: lcSlug,
    difficulty: normalizeDifficulty(rawProb.difficulty),
    tags: Array.isArray(rawProb.tags) ? rawProb.tags.map(String) : ['leetcode'],
    isPaidOnly: Boolean(rawProb.is_premium),
    officialUrl: String(rawProb.external_url || `https://leetcode.com/problems/${lcSlug}/`),
    sheetId: String(sheet.id),
    sheetSlug: String(sheet.slug || LEETCODE_DAILY_SHEET_SLUG),
    sheetTitle: String(sheet.title || LEETCODE_DAILY_SHEET_TITLE),
    solverPath: `/code-arena/problems/${rawProb.id}?sheet=${sheet.id}`,
    isFallback: true,
  };
}

export function clearLeetCodeDailyCache(): void {
  cachedDailyEntry = null;
  cachedFailureUntilMs = 0;
  inFlightDailyChallenge = null;
  cachedCreatorId = null;
}

export interface GetOrSyncLeetCodeDailyOptions {
  adminClient: SupabaseClient;
  userId?: string | null;
  fetchImpl?: typeof fetch;
  fetchProblemDetail?: (slug: string) => Promise<ExternalProblem>;
  now?: () => number;
  bypassCache?: boolean;
}

/**
 * Fetches today's LeetCode Problem of the Day, ensures it exists in `coding_problems`
 * and is linked to the `leetcode-daily` sheet (`coding_sheets` + `coding_sheet_problems`)
 * so solving it inside Debuggerzz automatically syncs to GitHub under `sheets/leetcode-daily/`.
 */
export async function getOrSyncLeetCodeDailyProblem(
  options: GetOrSyncLeetCodeDailyOptions
): Promise<LeetCodeDailyResult | null> {
  const { adminClient, userId, fetchImpl = fetch, bypassCache = false } = options;
  const nowMs = (options.now ?? Date.now)();
  const todayUtcKey = new Date(nowMs).toISOString().slice(0, 10);

  if (!bypassCache && cachedDailyEntry && cachedDailyEntry.key === todayUtcKey && cachedDailyEntry.expiresAt > nowMs) {
    const solved = await hasUserSolvedProblem(adminClient, userId, cachedDailyEntry.value.problemId);
    return { ...cachedDailyEntry.value, solved };
  }

  const challenge = await fetchLeetCodeDailyChallenge(fetchImpl);
  if (!challenge) {
    const fallback = await loadLatestFallbackFromSheet(adminClient);
    if (!fallback) return null;
    const solved = await hasUserSolvedProblem(adminClient, userId, fallback.problemId);
    return { ...fallback, solved };
  }

  // 1. Check existing coding_problems entry
  const { data: existingProblem } = await adminClient
    .from('coding_problems')
    .select('id, title, slug, description, difficulty, tags, external_url, starter_code, is_premium, is_published, metadata')
    .eq('external_platform', 'LEETCODE')
    .eq('external_problem_id', challenge.slug)
    .maybeSingle();

  let existingSampleCount = 0;
  if (existingProblem?.id) {
    const { count } = await adminClient
      .from('coding_problem_test_cases')
      .select('id', { count: 'exact', head: true })
      .eq('problem_id', existingProblem.id)
      .eq('is_hidden', false);
    existingSampleCount = count ?? 0;
  }

  const existingMeta =
    existingProblem?.metadata && typeof existingProblem.metadata === 'object'
      ? (existingProblem.metadata as Record<string, unknown>)
      : {};
  const potdMeta = {
    ...existingMeta,
    potd_date: challenge.date,
    source: 'leetcode_potd',
    ...(challenge.frontendId ? { questionFrontendId: challenge.frontendId } : {}),
  };

  let problemRow: any = existingProblem;

  // 2. Fetch full details via existing leetcodeAdapter only if missing or incomplete
  if (!isCompleteLeetCodeProblem(existingProblem, existingSampleCount)) {
    const fetchDetail =
      options.fetchProblemDetail ??
      (async (slug: string) => {
        const { leetcodeAdapter } = await import('./leetcode');
        return leetcodeAdapter.fetchProblem({ platform: 'LEETCODE', slug, rawInput: slug });
      });

    let externalProblem: ExternalProblem | null = null;
    try {
      externalProblem = await fetchDetail(challenge.slug);
    } catch (err) {
      console.warn('[LEETCODE DAILY] Problem detail fetch failed:', err);
    }

    const isFetchedFallback =
      !externalProblem ||
      String(externalProblem.statement || '').includes('Solve LeetCode Problem');

    if (existingProblem?.id && isFetchedFallback) {
      // Never overwrite an existing row with a degraded fallback
      const { data: updated } = await adminClient
        .from('coding_problems')
        .update({ is_published: true, metadata: potdMeta })
        .eq('id', existingProblem.id)
        .select('id, title, slug, difficulty, tags, external_url, is_premium, metadata')
        .single();
      problemRow = updated || existingProblem;
    } else if (externalProblem) {
      const creatorId = await resolveSheetCreatorId(adminClient, userId);
      if (!creatorId) {
        throw new Error('No creator profile available to persist LeetCode Daily problem.');
      }

      const upsertPayload = {
        title: externalProblem.title || challenge.title,
        slug: existingProblem?.slug || slugifyLocal(`leetcode-${challenge.slug}-${externalProblem.title || challenge.title}`),
        description: externalProblem.statement,
        difficulty: externalProblem.difficulty || challenge.difficulty,
        tags: externalProblem.tags?.length ? externalProblem.tags : ['leetcode'],
        constraints: externalProblem.constraints || null,
        input_format: externalProblem.inputFormat || null,
        output_format: externalProblem.outputFormat || null,
        explanation: externalProblem.explanation || null,
        time_limit_ms: 2000,
        memory_limit_mb: 256,
        supported_languages: ['cpp17', 'c', 'java', 'python', 'javascript'],
        source_type: 'LEETCODE',
        external_platform: 'LEETCODE',
        external_problem_id: challenge.slug,
        external_url: externalProblem.officialUrl || challenge.officialUrl,
        is_published: true,
        created_by: existingProblem?.id ? undefined : creatorId,
        signature: externalProblem.signature || null,
        starter_code: externalProblem.starterCode || {},
        examples: externalProblem.examples || [],
        hints: externalProblem.hints || [],
        follow_up: externalProblem.followUp || null,
        is_premium: Boolean(externalProblem.isPremium ?? challenge.isPaidOnly),
        metadata: {
          ...potdMeta,
          ...(externalProblem.metadata || {}),
          potd_date: challenge.date,
          source: 'leetcode_potd',
        },
        fetched_at: new Date(nowMs).toISOString(),
      };
      if (upsertPayload.created_by === undefined) {
        delete (upsertPayload as Record<string, unknown>).created_by;
      }

      const { data: upserted, error: upsertErr } = await adminClient
        .from('coding_problems')
        .upsert(upsertPayload, { onConflict: 'external_platform,external_problem_id' })
        .select('id, title, slug, difficulty, tags, external_url, is_premium, metadata')
        .single();

      if (upsertErr || !upserted?.id) {
        throw new Error(`Failed to persist LeetCode Daily problem: ${upsertErr?.message || 'unknown error'}`);
      }
      problemRow = upserted;

      // Idempotently insert public sample test cases only when missing (race-safe with 23505 recovery)
      if (existingSampleCount === 0 && (externalProblem.examples || []).length > 0) {
        const { syncSampleTestCasesIdempotently } = await import('../../features/code-arena/lib/testCaseDedupe');
        await syncSampleTestCasesIdempotently({
          client: adminClient,
          problemId: upserted.id,
          examples: externalProblem.examples,
        });
      }
    }
  } else if (existingProblem?.id) {
    // Problem is already complete; stamp potd_date only if changed
    if (existingMeta.potd_date !== challenge.date || existingMeta.source !== 'leetcode_potd' || !existingProblem.is_published) {
      await adminClient
        .from('coding_problems')
        .update({ is_published: true, metadata: potdMeta })
        .eq('id', existingProblem.id);
    }
  }

  if (!problemRow?.id) {
    return null;
  }

  // 3. Ensure `leetcode-daily` sheet exists and link today's problem
  const sheet = await ensureLeetCodeDailySheet(adminClient, userId);
  await linkProblemToDailySheet(adminClient, sheet.id, String(problemRow.id));

  const value: Omit<LeetCodeDailyResult, 'solved'> = {
    date: challenge.date,
    problemId: String(problemRow.id),
    frontendId: challenge.frontendId,
    title: String(problemRow.title || challenge.title),
    slug: challenge.slug,
    difficulty: normalizeDifficulty(problemRow.difficulty || challenge.difficulty),
    tags: Array.isArray(problemRow.tags) ? problemRow.tags.map(String) : ['leetcode'],
    isPaidOnly: Boolean(problemRow.is_premium ?? challenge.isPaidOnly),
    officialUrl: String(problemRow.external_url || challenge.officialUrl),
    sheetId: sheet.id,
    sheetSlug: sheet.slug,
    sheetTitle: sheet.title,
    solverPath: `/code-arena/problems/${problemRow.id}?sheet=${sheet.id}`,
    isFallback: false,
  };

  cachedDailyEntry = {
    key: todayUtcKey,
    expiresAt: nowMs + CACHE_TTL_MS,
    value,
  };

  const solved = await hasUserSolvedProblem(adminClient, userId, value.problemId);
  return { ...value, solved };
}
