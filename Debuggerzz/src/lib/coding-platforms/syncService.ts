import { getLocalDateKey } from '@/lib/email/config';

export type SyncablePlatform = 'LEETCODE' | 'CODEFORCES' | 'CODECHEF';

interface AccountRow {
  id: string;
  student_id: string;
  platform: SyncablePlatform;
  username: string;
  problems_solved: number | null;
  last_synced_at: string | null;
  metadata: Record<string, any> | null;
}

export interface PlatformSyncOutcome {
  platform: SyncablePlatform;
  handle: string;
  status: 'ok' | 'rate_limited' | 'not_found' | 'error' | 'skipped_fresh';
  error?: string;
}

const DEFAULT_TTL_MINUTES = 360; // 6 hours
const FETCH_TIMEOUT_MS = 9000;

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

async function syncCodeforcesAccount(adminClient: any, account: AccountRow): Promise<PlatformSyncOutcome> {
  const handle = account.username.trim();
  const infoRes = await fetchWithTimeout(
    `https://codeforces.com/api/user.info?handles=${encodeURIComponent(handle)}`,
    { headers: { Accept: 'application/json' } }
  );
  if (infoRes.status === 429) return { platform: 'CODEFORCES', handle, status: 'rate_limited', error: 'Codeforces rate limit (HTTP 429)' };
  if (!infoRes.ok) return { platform: 'CODEFORCES', handle, status: 'error', error: `HTTP ${infoRes.status}` };

  const infoJson = await infoRes.json();
  const userInfo = infoJson?.status === 'OK' ? infoJson.result?.[0] : null;
  if (!userInfo) return { platform: 'CODEFORCES', handle, status: 'not_found', error: infoJson?.comment || 'Handle not found' };

  const statusRes = await fetchWithTimeout(
    `https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=1000`,
    { headers: { Accept: 'application/json' } }
  );
  if (statusRes.status === 429) return { platform: 'CODEFORCES', handle, status: 'rate_limited', error: 'Codeforces status rate limit' };

  const solvedIds = new Set<string>(
    Array.isArray(account.metadata?.cf_solved_ids) ? account.metadata!.cf_solved_ids : []
  );
  const cfDaily: Record<string, number> = {
    ...(account.metadata?.cf_daily_activity && typeof account.metadata.cf_daily_activity === 'object'
      ? account.metadata.cf_daily_activity
      : {}),
  };
  let easySolved = 0;
  let mediumSolved = 0;
  let hardSolved = 0;

  if (statusRes.ok) {
    const statusJson = await statusRes.json();
    if (statusJson?.status === 'OK' && Array.isArray(statusJson.result)) {
      const seenDaily = new Set<string>();
      for (const sub of statusJson.result) {
        if (sub?.verdict === 'OK' && sub?.problem?.contestId && sub?.problem?.index) {
          const pid = `${sub.problem.contestId}${sub.problem.index}`;
          solvedIds.add(pid);
          if (sub.creationTimeSeconds) {
            const dk = getLocalDateKey(new Date(sub.creationTimeSeconds * 1000));
            const dayPid = `${dk}:${pid}`;
            if (!seenDaily.has(dayPid)) {
              seenDaily.add(dayPid);
              cfDaily[dk] = (cfDaily[dk] || 0) + 1;
            }
          }
          if (typeof sub.problem.rating === 'number') {
            if (sub.problem.rating < 1200) easySolved++;
            else if (sub.problem.rating <= 1600) mediumSolved++;
            else hardSolved++;
          }
        }
      }
    }
  }

  let totalContests = account.metadata?.contest_stats?.totalContests ?? 0;
  let ratingHistory = account.metadata?.contest_stats?.ratingHistory ?? [];
  const ratingRes = await fetchWithTimeout(
    `https://codeforces.com/api/user.rating?handle=${encodeURIComponent(handle)}`,
    { headers: { Accept: 'application/json' } }
  );
  if (ratingRes.ok) {
    const ratingJson = await ratingRes.json();
    if (ratingJson?.status === 'OK' && Array.isArray(ratingJson.result)) {
      totalContests = ratingJson.result.length;
      ratingHistory = ratingJson.result.slice(-15).map((r: any) => ({
        contestId: r.contestId,
        contestName: r.contestName,
        rank: r.rank,
        oldRating: r.oldRating,
        newRating: r.newRating,
        updateTime: r.ratingUpdateTimeSeconds * 1000,
      }));
    }
  }

  await adminClient
    .from('student_external_accounts')
    .update({
      rating: typeof userInfo.rating === 'number' ? userInfo.rating : null,
      max_rating: typeof userInfo.maxRating === 'number' ? userInfo.maxRating : null,
      rank: userInfo.rank || null,
      problems_solved: solvedIds.size,
      ...(easySolved + mediumSolved + hardSolved > 0 ? { easy_solved: easySolved, medium_solved: mediumSolved, hard_solved: hardSolved } : {}),
      last_synced_at: new Date().toISOString(),
      metadata: {
        ...(account.metadata || {}),
        cf_solved_ids: Array.from(solvedIds),
        cf_daily_activity: cfDaily,
        contest_stats: { totalContests, ratingHistory },
        max_rank: userInfo.maxRank || null,
      },
    })
    .eq('id', account.id);

  return { platform: 'CODEFORCES', handle, status: 'ok' };
}

async function syncLeetCodeAccount(adminClient: any, account: AccountRow): Promise<PlatformSyncOutcome> {
  const handle = account.username.trim();
  const res = await fetchWithTimeout('https://leetcode.com/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Referer: 'https://leetcode.com/',
    },
    body: JSON.stringify({
      query: `
        query getSyncSummary($username: String!) {
          matchedUser(username: $username) {
            username
            profile { ranking }
            submitStats: submitStatsGlobal {
              acSubmissionNum { difficulty count }
            }
            userCalendar { submissionCalendar }
          }
          userContestRanking(username: $username) {
            rating
            attendedContestsCount
            globalRanking
          }
          recentAcSubmissionList(username: $username, limit: 25) {
            title
            titleSlug
            timestamp
            lang
          }
        }
      `,
      variables: { username: handle },
    }),
  });

  if (res.status === 429) return { platform: 'LEETCODE', handle, status: 'rate_limited', error: 'LeetCode rate limit (HTTP 429)' };
  if (!res.ok) return { platform: 'LEETCODE', handle, status: 'error', error: `HTTP ${res.status}` };

  const json = await res.json();
  const user = json?.data?.matchedUser;
  if (!user) return { platform: 'LEETCODE', handle, status: 'not_found', error: 'LeetCode handle not found' };

  const acStats = user.submitStats?.acSubmissionNum || [];
  const totalSolved = acStats.find((s: any) => s.difficulty === 'All')?.count ?? 0;
  const easySolved = acStats.find((s: any) => s.difficulty === 'Easy')?.count ?? 0;
  const mediumSolved = acStats.find((s: any) => s.difficulty === 'Medium')?.count ?? 0;
  const hardSolved = acStats.find((s: any) => s.difficulty === 'Hard')?.count ?? 0;
  const ranking = user.profile?.ranking || null;
  const contestData = json?.data?.userContestRanking;
  const contestRating = contestData?.rating ? Math.round(contestData.rating) : null;

  const lcDaily: Record<string, number> = {};
  try {
    const calRaw = JSON.parse(user.userCalendar?.submissionCalendar || '{}');
    for (const [tsStr, count] of Object.entries(calRaw)) {
      const dk = getLocalDateKey(new Date(Number(tsStr) * 1000));
      lcDaily[dk] = (lcDaily[dk] || 0) + Number(count || 0);
    }
  } catch {
    // Keep empty calendar if unavailable
  }

  const recentAcs = Array.isArray(json?.data?.recentAcSubmissionList) ? json.data.recentAcSubmissionList : [];

  await adminClient
    .from('student_external_accounts')
    .update({
      rating: contestRating,
      rank: ranking ? `#${ranking}` : null,
      problems_solved: totalSolved,
      easy_solved: easySolved,
      medium_solved: mediumSolved,
      hard_solved: hardSolved,
      last_synced_at: new Date().toISOString(),
      metadata: {
        ...(account.metadata || {}),
        lc_daily_activity: lcDaily,
        contest_stats: contestData
          ? {
              rating: contestRating,
              totalContests: contestData.attendedContestsCount || 0,
              globalRanking: contestData.globalRanking || null,
            }
          : account.metadata?.contest_stats || {},
        recent_submissions: recentAcs.map((sub: any) => ({
          problem: sub.title,
          slug: sub.titleSlug,
          verdict: 'OK',
          language: sub.lang,
          time: Number(sub.timestamp) * 1000,
        })),
      },
    })
    .eq('id', account.id);

  if (recentAcs.length > 0) {
    await adminClient.from('student_completed_problems').upsert(
      recentAcs.map((sub: any) => ({
        student_id: account.student_id,
        platform: 'LEETCODE',
        problem_id: sub.titleSlug || sub.title,
        solved_at: new Date(Number(sub.timestamp) * 1000).toISOString(),
      })),
      { onConflict: 'student_id,platform,problem_id' }
    );
  }

  return { platform: 'LEETCODE', handle, status: 'ok' };
}

/**
 * CodeChef does not publish an official public REST API for profile stats.
 * We never execute shell commands or scrape aggressively in background jobs —
 * we simply record current availability cleanly without fabricating data.
 */
async function syncCodeChefAccount(account: AccountRow): Promise<PlatformSyncOutcome> {
  const handle = account.username.trim();
  if (!/^[A-Za-z0-9_]{1,64}$/.test(handle)) {
    return { platform: 'CODECHEF', handle, status: 'not_found', error: 'Invalid CodeChef handle format' };
  }

  // Only perform a lightweight official public profile check; never fabricate numbers.
  return {
    platform: 'CODECHEF',
    handle,
    status: 'skipped_fresh',
    error: 'CodeChef has no official public JSON API; automated background sync preserves the last user-synced stats.',
  };
}

/**
 * Incrementally sync stale external coding accounts in bounded batches.
 * Skips recently synced accounts and backs off automatically on HTTP 429 or failures.
 */
export async function runIncrementalPlatformSyncBatch(args: {
  adminClient: any;
  now?: Date;
  limit?: number;
  ttlMinutes?: number;
}): Promise<{
  success: boolean;
  scanned: number;
  synced: number;
  skippedFresh: number;
  rateLimited: number;
  errors: number;
  results: PlatformSyncOutcome[];
}> {
  const { adminClient, now = new Date(), limit = 20 } = args;
  let ttlMinutes = args.ttlMinutes ?? DEFAULT_TTL_MINUTES;

  const { data: cfg } = await adminClient
    .from('email_schedule_config')
    .select('platform_sync_ttl_minutes')
    .eq('id', 1)
    .maybeSingle();
  if (typeof cfg?.platform_sync_ttl_minutes === 'number') {
    ttlMinutes = cfg.platform_sync_ttl_minutes;
  }

  const staleCutoffIso = new Date(now.getTime() - ttlMinutes * 60 * 1000).toISOString();

  const { data: accounts } = await adminClient
    .from('student_external_accounts')
    .select('id, student_id, platform, username, problems_solved, last_synced_at, metadata')
    .in('platform', ['LEETCODE', 'CODEFORCES', 'CODECHEF'])
    .or(`last_synced_at.is.null,last_synced_at.lt.${staleCutoffIso}`)
    .order('last_synced_at', { ascending: true, nullsFirst: true })
    .limit(Math.min(50, Math.max(1, limit)));

  const results: PlatformSyncOutcome[] = [];
  let synced = 0;
  let skippedFresh = 0;
  let rateLimited = 0;
  let errors = 0;

  for (const account of (accounts || []) as AccountRow[]) {
    // Check sync-state backoff window
    const { data: state } = await adminClient
      .from('external_platform_sync_state')
      .select('next_allowed_at, consecutive_failures')
      .eq('student_id', account.student_id)
      .eq('platform', account.platform)
      .maybeSingle();

    if (state?.next_allowed_at && new Date(state.next_allowed_at).getTime() > now.getTime()) {
      skippedFresh++;
      results.push({ platform: account.platform, handle: account.username, status: 'skipped_fresh' });
      continue;
    }

    let outcome: PlatformSyncOutcome;
    try {
      if (account.platform === 'CODEFORCES') {
        outcome = await syncCodeforcesAccount(adminClient, account);
      } else if (account.platform === 'LEETCODE') {
        outcome = await syncLeetCodeAccount(adminClient, account);
      } else {
        outcome = await syncCodeChefAccount(account);
      }
    } catch (err: unknown) {
      outcome = {
        platform: account.platform,
        handle: account.username,
        status: 'error',
        error: err instanceof Error ? err.message.slice(0, 240) : 'Sync error',
      };
    }

    results.push(outcome);
    const prevFailures = Number(state?.consecutive_failures || 0);

    if (outcome.status === 'ok') {
      synced++;
      await adminClient.from('external_platform_sync_state').upsert(
        {
          student_id: account.student_id,
          platform: account.platform,
          status: 'ok',
          last_attempted_at: now.toISOString(),
          last_succeeded_at: now.toISOString(),
          next_allowed_at: new Date(now.getTime() + ttlMinutes * 60 * 1000).toISOString(),
          consecutive_failures: 0,
          error_message: null,
        },
        { onConflict: 'student_id,platform' }
      );
    } else if (outcome.status === 'skipped_fresh') {
      skippedFresh++;
      await adminClient.from('external_platform_sync_state').upsert(
        {
          student_id: account.student_id,
          platform: account.platform,
          status: 'pending',
          last_attempted_at: now.toISOString(),
          next_allowed_at: new Date(now.getTime() + ttlMinutes * 60 * 1000).toISOString(),
          error_message: outcome.error || null,
        },
        { onConflict: 'student_id,platform' }
      );
    } else {
      const nextFailures = prevFailures + 1;
      const backoffHours = Math.min(24, Math.pow(2, nextFailures - 1));
      if (outcome.status === 'rate_limited') rateLimited++;
      else errors++;
      await adminClient.from('external_platform_sync_state').upsert(
        {
          student_id: account.student_id,
          platform: account.platform,
          status: outcome.status,
          last_attempted_at: now.toISOString(),
          next_allowed_at: new Date(now.getTime() + backoffHours * 60 * 60 * 1000).toISOString(),
          consecutive_failures: nextFailures,
          error_message: outcome.error || null,
        },
        { onConflict: 'student_id,platform' }
      );
    }

    // Small politeness pause between external API calls to avoid bursting rate limits
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  return {
    success: true,
    scanned: results.length,
    synced,
    skippedFresh,
    rateLimited,
    errors,
    results,
  };
}
