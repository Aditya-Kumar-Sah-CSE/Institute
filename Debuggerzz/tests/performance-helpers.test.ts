import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import type * as ContestCacheMod from '../src/features/coding/lib/contestClientCache';
import type * as FetchDeduplicatedMod from '../src/features/goals/utils/fetchDeduplicated';
import type * as PollProfilesMod from '../src/features/courses/lib/pollProfiles';

const { fetchContestsDeduped } = (await import(
  new URL('../src/features/coding/lib/contestClientCache.ts', import.meta.url).href
)) as typeof ContestCacheMod;

const { fetchDeduplicated } = (await import(
  new URL('../src/features/goals/utils/fetchDeduplicated.ts', import.meta.url).href
)) as typeof FetchDeduplicatedMod;

const { fetchProfilesMapByIds } = (await import(
  new URL('../src/features/courses/lib/pollProfiles.ts', import.meta.url).href
)) as typeof PollProfilesMod;

test('fetchContestsDeduped deduplicates concurrent calls and serves cached response', async () => {
  let networkCalls = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    networkCalls += 1;
    return new Response(
      JSON.stringify({
        contests: [
          {
            id: 'cf-1',
            platform: 'CODEFORCES',
            title: 'Round 1000',
            startTime: Date.now() + 60_000,
            endTime: Date.now() + 120_000,
            registerUrl: 'https://codeforces.com',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const [first, second] = await Promise.all([
      fetchContestsDeduped({ force: true }),
      fetchContestsDeduped(),
    ]);
    assert.equal(networkCalls, 1);
    assert.equal(first.length, 1);
    assert.equal(second.length, 1);

    const third = await fetchContestsDeduped();
    assert.equal(networkCalls, 1);
    assert.equal(third[0].id, 'cf-1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchDeduplicated does not cache HTTP error responses and supports abort signal', async () => {
  let attempts = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Response('Internal Error', { status: 500 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => fetchDeduplicated('https://local.test/goals/test-error', 5000),
      /500/
    );
    const recovered = await fetchDeduplicated('https://local.test/goals/test-error', 5000);
    assert.deepEqual(recovered, { ok: true });
    assert.equal(attempts, 2);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () => fetchDeduplicated('https://local.test/goals/aborted', 5000, { signal: controller.signal }),
      /Aborted/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchProfilesMapByIds falls back cleanly to profiles when public_profiles is unavailable', async () => {
  const queriedTables: string[] = [];

  const mockSupabase = {
    from(table: string) {
      queriedTables.push(table);
      return {
        select() {
          return {
            async in() {
              if (table === 'public_profiles') {
                return {
                  data: null,
                  error: { code: '42P01', message: 'relation "public.public_profiles" does not exist' },
                };
              }
              return {
                data: [
                  { id: 'u-1', name: 'Ada Lovelace', avatar_url: '/a.png', role: 'instructor' },
                ],
                error: null,
              };
            },
          };
        },
      };
    },
  };

  const firstMap = await fetchProfilesMapByIds(mockSupabase, ['u-1'], {
    includeRole: true,
    includeAvatar: true,
  });
  assert.equal(firstMap.get('u-1')?.name, 'Ada Lovelace');
  assert.equal(firstMap.get('u-1')?.avatar_url, '/a.png');
  assert.deepEqual(queriedTables, ['public_profiles', 'profiles']);

  queriedTables.length = 0;
  const secondMap = await fetchProfilesMapByIds(mockSupabase, ['u-1'], {
    includeRole: true,
    includeAvatar: true,
  });
  assert.equal(secondMap.get('u-1')?.name, 'Ada Lovelace');
  assert.deepEqual(queriedTables, ['profiles']);
});

const repoRoot = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

test('dashboard enforces Live Updates -> Mascot -> 4-card desktop row / 1-card mobile stack & 50-char contest title', () => {
  const pageTsx = readSrc('src/app/(dashboard)/dashboard/page.tsx');
  const loadingTsx = readSrc('src/app/(dashboard)/dashboard/loading.tsx');
  const layoutCss = readSrc('src/app/(dashboard)/DashboardLayout.css');
  const contestTsx = readSrc('src/app/(dashboard)/dashboard/components/DashboardContestCard.tsx');

  const activityHubIdx = pageTsx.indexOf('<DeferredActivityHub');
  const cardsGridIdx = pageTsx.indexOf('dashboard-stats-grid--cards');
  const courseIdx = pageTsx.indexOf('<AsyncDashboardCourseCard');
  const sheetsIdx = pageTsx.indexOf('<AsyncDashboardSheetsCard');
  const contestIdx = pageTsx.indexOf('<DashboardContestCard');
  const goalIdx = pageTsx.indexOf('<DashboardGoalSection');

  assert.ok(activityHubIdx > 0 && cardsGridIdx > activityHubIdx, 'DeferredActivityHub (Live Updates + Mascot) must render above dashboard cards');
  assert.ok(courseIdx < sheetsIdx && sheetsIdx < contestIdx && contestIdx < goalIdx, 'Cards must follow Course -> Sheets -> Contests -> Routine order');
  assert.ok(loadingTsx.includes('dashboard-stats-grid--cards'), 'Dashboard loading skeleton must use matching dashboard-stats-grid--cards class');

  assert.ok(layoutCss.includes('.dashboard-stats-grid.dashboard-stats-grid--cards'), 'Missing .dashboard-stats-grid--cards styles');
  assert.match(layoutCss, /\.dashboard-stats-grid\.dashboard-stats-grid--cards\s*\{[\s\S]*?repeat\(4,\s*minmax\(0,\s*1fr\)\)/, 'Desktop must render all 4 cards in 1 row');
  assert.match(layoutCss, /@media\s*\(max-width:\s*768px\)[\s\S]*?\.dashboard-stats-grid\.dashboard-stats-grid--cards\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/, 'Mobile must stack 1 card per row');
  assert.ok(!layoutCss.includes('display: contents'), 'Mobile display: contents reordering must be removed');
  assert.ok(!layoutCss.includes('order: 3;'), 'Mobile CSS order overrides must be removed');

  assert.ok(contestTsx.includes('maxContestTitleChars = 50'), 'Contest title must allow 50 characters before ellipsis');
});

test('RootLayout avoids useSearchParams CSR bailout and splits AI SDK runtime cleanly', () => {
  const btnHandler = readSrc('src/components/GlobalButtonLoadingHandler.tsx');
  const liveCtx = readSrc('src/features/analytics/context/LivePageContext.tsx');
  const globalAgent = readSrc('src/components/GlobalAgentProvider.tsx');

  assert.ok(!btnHandler.includes('useSearchParams'), 'GlobalButtonLoadingHandler must not call useSearchParams in RootLayout');
  assert.ok(!liveCtx.includes('useSearchParams'), 'LivePageContext must not call useSearchParams in RootLayout');
  assert.ok(!liveCtx.includes('MutationObserver'), 'LivePageContext must defer DOM observation until runtime drawer activation');
  assert.ok(globalAgent.includes('SmartAgentShellProvider'), 'GlobalAgentProvider must mount lightweight SmartAgentShellProvider');
  assert.ok(!globalAgent.includes('SmartAgentSessionProvider'), 'GlobalAgentProvider must not statically import SmartAgentSessionProvider');
});

test('dashboard animations use GPU composited properties and Realtime cleans up on pagehide', () => {
  const pbCss = readSrc('src/components/shared/ProgressBarMascot.css');
  const xpCss = readSrc('src/components/shared/XPBar.css');
  const animCss = readSrc('src/styles/animations.css');
  const bellTsx = readSrc('src/components/layout/NotificationBell.tsx');
  const xpTsx = readSrc('src/components/shared/XpCelebrator.tsx');

  assert.ok(!pbCss.includes('transition: left'), 'ProgressBarMascot must transition transform, not left');
  assert.ok(!xpCss.includes('transition: width'), 'XPBar fill must transition transform, not width');
  assert.ok(!animCss.includes('filter: brightness'), 'firePulse must not animate non-composited filter property');
  assert.ok(bellTsx.includes("'pagehide'") && bellTsx.includes("'pageshow'"), 'NotificationBell must close/restore Realtime on pagehide/pageshow for BFCache');
  assert.ok(xpTsx.includes("'pagehide'") && xpTsx.includes("'pageshow'"), 'XpCelebrator must close/restore Realtime on pagehide/pageshow for BFCache');
});

test('source files do not contain UTF-8 BOM prefixes', () => {
  const stack = [path.join(repoRoot, 'src')];
  const offenders: string[] = [];

  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (/\.(css|ts|tsx|js|jsx|json)$/i.test(entry.name)) {
        const buf = fs.readFileSync(fullPath);
        if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
          offenders.push(path.relative(repoRoot, fullPath));
        }
      }
    }
  }

  assert.deepEqual(offenders, []);
});
