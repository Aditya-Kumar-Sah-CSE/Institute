import { NextResponse } from 'next/server';

export interface UnifiedContest {
  id: string;
  platform: 'CODECHEF' | 'CODEFORCES' | 'LEETCODE' | 'GEEKSFORGEEKS' | 'CODE360';
  title: string;
  startTime: number; // ms
  endTime: number; // ms
  duration: number; // seconds
  registerUrl: string;
  status: 'UPCOMING' | 'LIVE' | 'STARTING_SOON';
}

// In-memory cache with 5-minute TTL
let cachedContests: UnifiedContest[] = [];
let cachedSourceStatus: Record<string, boolean> = {};
let cacheTimestamp = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CONTEST_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
  'Vercel-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
};

export async function GET() {
  const now = Date.now();
  if (cachedContests.length > 0 && now - cacheTimestamp < CACHE_TTL_MS) {
    return NextResponse.json(
      { contests: cachedContests, sources: cachedSourceStatus, cached: true },
      { headers: CONTEST_CACHE_HEADERS }
    );
  }

  const contests: UnifiedContest[] = [];
  const sourceStatus: Record<string, boolean> = { CODEFORCES: false, CODECHEF: false, LEETCODE: false, GEEKSFORGEEKS: false, CODE360: false };
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

  await Promise.allSettled([
    // 1. Codeforces Contests
    (async () => {
      try {
        const cfRes = await fetch('https://codeforces.com/api/contest.list', {
          signal: AbortSignal.timeout(4000),
          next: { revalidate: 300 },
        });
        if (!cfRes.ok) return;
        const cfJson = await cfRes.json();
        if (cfJson.status === 'OK' && Array.isArray(cfJson.result)) {
          sourceStatus.CODEFORCES = true;
          const cfContests = cfJson.result.filter((c: any) => c.phase === 'BEFORE' || c.phase === 'CODING');
          for (const c of cfContests) {
            const startTime = c.startTimeSeconds * 1000;
            const duration = c.durationSeconds || 7200;
            const endTime = startTime + duration * 1000;
            let status: 'UPCOMING' | 'LIVE' | 'STARTING_SOON' = 'UPCOMING';
            if (c.phase === 'CODING' || (now >= startTime && now <= endTime)) status = 'LIVE';
            else if (startTime - now <= 3 * 3600 * 1000 && startTime > now) status = 'STARTING_SOON';
            contests.push({
              id: `cf-${c.id}`,
              platform: 'CODEFORCES',
              title: c.name,
              startTime,
              endTime,
              duration,
              registerUrl: `https://codeforces.com/contest/${c.id}`,
              status,
            });
          }
        }
      } catch (e) {
        console.warn('[CONTESTS API] Codeforces fetch error:', e);
      }
    })(),

    // 2. CodeChef Contests
    (async () => {
      try {
        const ccRes = await fetch('https://www.codechef.com/api/list/contests/all?sort_by=START&sorting_order=asc', {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(4000),
          next: { revalidate: 300 },
        });
        if (!ccRes.ok) return;
        const ccJson = await ccRes.json();
        if (Array.isArray(ccJson.present_contests) && Array.isArray(ccJson.future_contests)) sourceStatus.CODECHEF = true;
        if (Array.isArray(ccJson.present_contests)) {
          for (const c of ccJson.present_contests) {
            const startTime = new Date(c.contest_start_date_iso || c.contest_start_date).getTime() || now;
            const duration = (parseInt(c.contest_duration, 10) || 120) * 60;
            contests.push({
              id: `cc-${c.contest_code}`,
              platform: 'CODECHEF',
              title: c.contest_name || `CodeChef ${c.contest_code}`,
              startTime,
              endTime: startTime + duration * 1000,
              duration,
              registerUrl: `https://www.codechef.com/${c.contest_code}`,
              status: 'LIVE',
            });
          }
        }
        if (Array.isArray(ccJson.future_contests)) {
          for (const c of ccJson.future_contests) {
            const startTime = new Date(c.contest_start_date_iso || c.contest_start_date).getTime();
            if (!startTime || isNaN(startTime)) continue;
            const duration = (parseInt(c.contest_duration, 10) || 120) * 60;
            let status: 'UPCOMING' | 'LIVE' | 'STARTING_SOON' = 'UPCOMING';
            if (startTime - now <= 3 * 3600 * 1000 && startTime > now) status = 'STARTING_SOON';
            contests.push({
              id: `cc-${c.contest_code}`,
              platform: 'CODECHEF',
              title: c.contest_name || `CodeChef ${c.contest_code}`,
              startTime,
              endTime: startTime + duration * 1000,
              duration,
              registerUrl: `https://www.codechef.com/${c.contest_code}`,
              status,
            });
          }
        }
      } catch (e) {
        console.warn('[CONTESTS API] CodeChef fetch error:', e);
      }
    })(),

    // 3. LeetCode Contests
    (async () => {
      try {
        const lcRes = await fetch('https://leetcode.com/graphql', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
          body: JSON.stringify({ query: 'query { topTwoContests { title titleSlug startTime duration } }' }),
          signal: AbortSignal.timeout(4000),
          next: { revalidate: 300 },
        });
        if (!lcRes.ok) return;
        const lcJson = await lcRes.json();
        if (Array.isArray(lcJson.data?.topTwoContests)) sourceStatus.LEETCODE = true;
        for (const c of lcJson.data?.topTwoContests || []) {
          const startTime = Number(c.startTime) * 1000;
          const duration = Number(c.duration) || 5400;
          const endTime = startTime + duration * 1000;
          let status: 'UPCOMING' | 'LIVE' | 'STARTING_SOON' = 'UPCOMING';
          if (now >= startTime && now <= endTime) status = 'LIVE';
          else if (startTime - now <= 3 * 3600 * 1000 && startTime > now) status = 'STARTING_SOON';
          contests.push({
            id: `lc-${c.titleSlug}`,
            platform: 'LEETCODE',
            title: c.title,
            startTime,
            endTime,
            duration,
            registerUrl: `https://leetcode.com/contest/${c.titleSlug}`,
            status,
          });
        }
      } catch (e) {
        console.warn('[CONTESTS API] LeetCode fetch error:', e);
      }
    })(),

    // 4. GeeksforGeeks Contests
    (async () => {
      try {
        const gfgRes = await fetch('https://practiceapi.geeksforgeeks.org/api/vr/events/?type=contest&page_number=1&sub_type=all', {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(4000),
          next: { revalidate: 300 },
        });
        if (!gfgRes.ok) return;
        const gfgJson = await gfgRes.json();
        const eventsList = gfgJson.results || gfgJson.data || gfgJson.events || [];
        if (Array.isArray(eventsList)) {
          sourceStatus.GEEKSFORGEEKS = true;
          for (const ev of eventsList) {
            const startTimeStr = ev.start_time || ev.start_date || ev.startTime;
            const endTimeStr = ev.end_time || ev.end_date || ev.endTime;
            if (!startTimeStr) continue;
            const startTime = new Date(startTimeStr).getTime();
            if (isNaN(startTime)) continue;
            const endTime = endTimeStr ? new Date(endTimeStr).getTime() : startTime + 2 * 3600 * 1000;
            const duration = Math.max(3600, Math.floor((endTime - startTime) / 1000));
            let status: 'UPCOMING' | 'LIVE' | 'STARTING_SOON' = 'UPCOMING';
            if (now >= startTime && now <= endTime) status = 'LIVE';
            else if (startTime - now <= 3 * 3600 * 1000 && startTime > now) status = 'STARTING_SOON';
            const slug = ev.slug || ev.id || String(ev.title || 'contest').toLowerCase().replace(/\s+/g, '-');
            contests.push({
              id: `gfg-${slug}`,
              platform: 'GEEKSFORGEEKS',
              title: ev.title || ev.name || `GeeksforGeeks Contest ${slug}`,
              startTime,
              endTime,
              duration,
              registerUrl: ev.url || `https://practice.geeksforgeeks.org/contest/${slug}`,
              status,
            });
          }
        }
      } catch (e) {
        console.warn('[CONTESTS API] GeeksforGeeks fetch error:', e);
      }
    })(),

    // 5. Code 360 by Coding Ninjas Contests
    (async () => {
      try {
        let cnRes = await fetch('https://api.codingninjas.com/api/v3/public_section/contest_list', {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(4000),
          next: { revalidate: 300 },
        });
        if (!cnRes.ok) {
          cnRes = await fetch('https://www.naukri.com/code360/api/v3/public_section/contest_list', {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(4000),
            next: { revalidate: 300 },
          });
        }
        if (!cnRes.ok) return;
        const cnJson = await cnRes.json();
        const eventsList = cnJson.data?.events || [];
        if (Array.isArray(eventsList)) {
          sourceStatus.CODE360 = true;
          for (const ev of eventsList) {
            if (!ev.event_start_time || !ev.event_end_time) continue;
            const startTime = Number(ev.event_start_time) * 1000;
            const endTime = Number(ev.event_end_time) * 1000;
            if (isNaN(startTime) || isNaN(endTime) || endTime < now - 3600 * 1000) continue;
            const duration = Math.max(3600, Math.floor((endTime - startTime) / 1000));
            let status: 'UPCOMING' | 'LIVE' | 'STARTING_SOON' = 'UPCOMING';
            if (now >= startTime && now <= endTime) status = 'LIVE';
            else if (startTime - now <= 3 * 3600 * 1000 && startTime > now) status = 'STARTING_SOON';
            const slug = ev.slug || String(ev.id);
            contests.push({
              id: `code360-${slug}`,
              platform: 'CODE360',
              title: ev.name || ev.short_title || 'Code 360 Contest',
              startTime,
              endTime,
              duration,
              registerUrl: `https://www.naukri.com/code360/contests/${slug}`,
              status,
            });
          }
        }
      } catch (e) {
        console.warn('[CONTESTS API] Code 360 fetch error:', e);
      }
    })(),
  ]);

  contests.sort((a, b) => a.startTime - b.startTime);

  const successfulPlatforms = new Set(Object.entries(sourceStatus).filter(([, successful]) => successful).map(([platform]) => platform));
  if (successfulPlatforms.size > 0) {
    cachedContests = [
      ...cachedContests.filter((contest) => !successfulPlatforms.has(contest.platform)),
      ...contests.filter((contest) => successfulPlatforms.has(contest.platform)),
    ];
    cacheTimestamp = now;
  }
  cachedSourceStatus = { ...cachedSourceStatus, ...sourceStatus };

  const result = cachedContests.length > 0 ? cachedContests : contests;
  const headers = result.length > 0
    ? CONTEST_CACHE_HEADERS
    : { 'Cache-Control': 'public, max-age=0, s-maxage=10, stale-while-revalidate=20' };
  return NextResponse.json({ contests: result, sources: cachedSourceStatus }, { headers });
}
