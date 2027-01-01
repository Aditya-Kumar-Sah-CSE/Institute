/**
 * tests/leetcode-daily-and-marquee.test.ts
 * Run with: node --test tests/leetcode-daily-and-marquee.test.ts
 *
 * Covers:
 *  - Top marquee filters strictly to currently LIVE contests only
 *  - LeetCode POTD GraphQL payload parsing & slug safety
 *  - Reusing complete existing problems without overwriting or duplicating samples
 *  - Creating/linking `leetcode-daily` sheet automatically
 *  - Graceful fallback when LeetCode GraphQL fails
 *  - End-to-end GitHub sheet README path compatibility (`sheets/leetcode-daily/README.md`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const registerHooksFn = (nodeModule as unknown as {
  registerHooks?: (hooks: {
    resolve: (
      specifier: string,
      context: { parentURL?: string },
      nextResolve: (spec: string, ctx: { parentURL?: string }) => unknown
    ) => unknown;
  }) => void;
}).registerHooks;

registerHooksFn?.({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file://') &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      const parentPath = fileURLToPath(context.parentURL);
      const candidate = path.resolve(path.dirname(parentPath), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const marqueeMod = await import('../src/features/coding/lib/liveContestMarquee');
const potdMod = await import('../src/lib/coding-platforms/leetcode-daily');
const valMod = await import('../src/lib/github/validation');

test('buildLiveContestMarqueeItems keeps strictly live contests sorted by soonest endTime', () => {
  const now = Date.UTC(2027, 0, 1, 12, 0, 0);
  const contests = [
    {
      id: 'ended-1',
      platform: 'CODEFORCES' as const,
      title: 'Old Round',
      startTime: now - 3 * 3600_000,
      endTime: now - 1000,
      duration: 7200,
      registerUrl: 'https://codeforces.com/contest/1',
      status: 'LIVE' as const,
    },
    {
      id: 'upcoming-1',
      platform: 'LEETCODE' as const,
      title: 'Weekly Future',
      startTime: now + 60_000,
      endTime: now + 5400_000,
      duration: 5400,
      registerUrl: 'https://leetcode.com/contest/future',
      status: 'STARTING_SOON' as const,
    },
    {
      id: 'live-late',
      platform: 'CODECHEF' as const,
      title: 'Starters Live Long',
      startTime: now - 1800_000,
      endTime: now + 7200_000,
      duration: 9000,
      registerUrl: 'https://www.codechef.com/START1',
      status: 'LIVE' as const,
    },
    {
      id: 'live-soon',
      platform: 'CODEFORCES' as const,
      title: 'Educational Live Ending Soon',
      startTime: now - 3600_000,
      endTime: now + 1200_000,
      duration: 4800,
      registerUrl: 'https://codeforces.com/contest/2',
      status: 'LIVE' as const,
    },
    // Duplicate ID should be deduped
    {
      id: 'live-soon',
      platform: 'CODEFORCES' as const,
      title: 'Educational Live Ending Soon',
      startTime: now - 3600_000,
      endTime: now + 1200_000,
      duration: 4800,
      registerUrl: 'https://codeforces.com/contest/2',
      status: 'LIVE' as const,
    },
  ];

  const items = marqueeMod.buildLiveContestMarqueeItems(contests, now);
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'contest:live-soon');
  assert.equal(items[0].label, 'LIVE · Codeforces');
  assert.equal(items[0].accentColor, '#ef4444');
  assert.equal(items[1].id, 'contest:live-late');
  assert.equal(items[1].label, 'LIVE · CodeChef');
});

test('parseLeetCodeDailyPayload validates GraphQL response and rejects unsafe slugs', () => {
  const valid = potdMod.parseLeetCodeDailyPayload({
    data: {
      activeDailyCodingChallengeQuestion: {
        date: '2027-01-01',
        link: '/problems/first-bad-version/',
        question: {
          questionFrontendId: '278',
          title: 'First Bad Version',
          titleSlug: 'first-bad-version',
          difficulty: 'Easy',
          isPaidOnly: false,
        },
      },
    },
  });
  assert.ok(valid);
  assert.equal(valid.slug, 'first-bad-version');
  assert.equal(valid.frontendId, '278');
  assert.equal(valid.difficulty, 'EASY');
  assert.equal(valid.officialUrl, 'https://leetcode.com/problems/first-bad-version/');

  const invalidTraversal = potdMod.parseLeetCodeDailyPayload({
    data: {
      activeDailyCodingChallengeQuestion: {
        date: '2027-01-01',
        question: { title: 'Bad', titleSlug: '../etc/passwd', difficulty: 'Easy' },
      },
    },
  });
  assert.equal(invalidTraversal, null);
  assert.equal(valMod.validateStrictSlug(potdMod.LEETCODE_DAILY_SHEET_SLUG), 'leetcode-daily');
  assert.equal(valMod.buildSheetReadmePath('leetcode-daily', ''), 'sheets/leetcode-daily/README.md');
});

function createFakeAdminClient(seed?: {
  problems?: any[];
  sheets?: any[];
  sheetProblems?: any[];
  testCases?: any[];
  submissions?: any[];
  completed?: any[];
}) {
  const state = {
    problems: [...(seed?.problems ?? [])],
    sheets: [...(seed?.sheets ?? [])],
    sheetProblems: [...(seed?.sheetProblems ?? [])],
    testCases: [...(seed?.testCases ?? [])],
    submissions: [...(seed?.submissions ?? [])],
    completed: [...(seed?.completed ?? [])],
    profiles: [{ id: 'admin-1', role: 'admin' }],
    updates: [] as any[],
  };

  function makeBuilder(table: keyof typeof state) {
    const filters: Array<(row: any) => boolean> = [];
    let pendingAction: { kind: 'select' | 'insert' | 'upsert' | 'update'; payload?: any; opts?: any; head?: boolean } = { kind: 'select' };
    let orderCol: string | null = null;
    let orderAsc = true;
    let maxRows: number | null = null;

    const getRows = () => state[table] as any[];

    const exec = () => {
      if (pendingAction.kind === 'insert') {
        const items = Array.isArray(pendingAction.payload) ? pendingAction.payload : [pendingAction.payload];
        const inserted: any[] = [];
        for (const item of items) {
          const row = { id: item.id ?? `${table}-${getRows().length + 1}`, ...item };
          if (table === 'sheets' && getRows().some((r) => r.slug === row.slug)) {
            return { data: null, error: { code: '23505', message: 'duplicate key' }, count: null };
          }
          getRows().push(row);
          inserted.push(row);
        }
        return { data: inserted, error: null, count: inserted.length };
      }

      if (pendingAction.kind === 'upsert') {
        const payload = pendingAction.payload;
        if (table === 'problems') {
          const idx = getRows().findIndex(
            (r) =>
              r.external_platform === payload.external_platform &&
              r.external_problem_id === payload.external_problem_id
          );
          if (idx >= 0) {
            getRows()[idx] = { ...getRows()[idx], ...payload };
            return { data: [getRows()[idx]], error: null, count: 1 };
          }
          const created = { id: `prob-${getRows().length + 1}`, ...payload };
          getRows().push(created);
          return { data: [created], error: null, count: 1 };
        }
        if (table === 'sheetProblems') {
          const exists = getRows().some(
            (r) => r.sheet_id === payload.sheet_id && r.problem_id === payload.problem_id
          );
          if (!exists) {
            getRows().push({ ...payload });
          }
          return { data: [payload], error: null, count: 1 };
        }
      }

      if (pendingAction.kind === 'update') {
        const matched = getRows().filter((r) => filters.every((fn) => fn(r)));
        for (const r of matched) {
          Object.assign(r, pendingAction.payload);
          state.updates.push({ table, id: r.id, payload: pendingAction.payload });
        }
        return { data: matched, error: null, count: matched.length };
      }

      let rows = getRows().filter((r) => filters.every((fn) => fn(r)));
      if (table === 'sheetProblems') {
        rows = rows.map((r) => ({
          ...r,
          coding_problems: state.problems.find((p) => p.id === r.problem_id) ?? null,
        }));
      }
      if (orderCol) {
        rows = [...rows].sort((a, b) => {
          const av = a[orderCol!] ?? 0;
          const bv = b[orderCol!] ?? 0;
          return orderAsc ? av - bv : bv - av;
        });
      }
      const total = rows.length;
      if (maxRows !== null) rows = rows.slice(0, maxRows);
      return { data: pendingAction.head ? null : rows, error: null, count: total };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (pendingAction.kind === 'select') {
          pendingAction.head = opts?.head;
        }
        return builder;
      },
      insert(payload: any) {
        pendingAction = { kind: 'insert', payload };
        return builder;
      },
      upsert(payload: any, opts?: any) {
        pendingAction = { kind: 'upsert', payload, opts };
        return builder;
      },
      update(payload: any) {
        pendingAction = { kind: 'update', payload };
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        maxRows = n;
        return builder;
      },
      async maybeSingle() {
        const res = exec();
        return { data: res.data?.[0] ?? null, error: res.error, count: res.count };
      },
      async single() {
        const res = exec();
        return { data: res.data?.[0] ?? null, error: res.error, count: res.count };
      },
      then(resolve: any, reject: any) {
        return Promise.resolve(exec()).then(resolve, reject);
      },
    };
    return builder;
  }

  const client: any = {
    from(name: string) {
      if (name === 'coding_problems') return makeBuilder('problems');
      if (name === 'coding_sheets') return makeBuilder('sheets');
      if (name === 'coding_sheet_problems') return makeBuilder('sheetProblems');
      if (name === 'coding_problem_test_cases') return makeBuilder('testCases');
      if (name === 'coding_submissions') return makeBuilder('submissions');
      if (name === 'student_completed_problems') return makeBuilder('completed');
      if (name === 'profiles') return makeBuilder('profiles');
      throw new Error(`Unexpected table ${name}`);
    },
  };

  return { client, state };
}

test('getOrSyncLeetCodeDailyProblem reuses existing complete problem, avoids duplicate samples, and links leetcode-daily sheet', async () => {
  potdMod.clearLeetCodeDailyCache();
  const { client, state } = createFakeAdminClient({
    problems: [
      {
        id: 'lc-278-uuid',
        title: 'First Bad Version',
        slug: 'leetcode-first-bad-version-first-bad-version',
        description: '<p>Find the first bad version using binary search.</p>',
        difficulty: 'EASY',
        tags: ['Binary Search'],
        external_platform: 'LEETCODE',
        external_problem_id: 'first-bad-version',
        external_url: 'https://leetcode.com/problems/first-bad-version/',
        starter_code: { cpp17: 'int firstBadVersion(int n) {}' },
        is_premium: false,
        is_published: true,
        metadata: { questionId: '278' },
      },
    ],
    testCases: [
      { id: 'tc-1', problem_id: 'lc-278-uuid', is_hidden: false, input: '5\n4', expected_output: '4', order_index: 0 },
    ],
  });

  let detailFetchCalls = 0;
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        data: {
          activeDailyCodingChallengeQuestion: {
            date: '2027-01-01',
            link: '/problems/first-bad-version/',
            question: {
              questionFrontendId: '278',
              title: 'First Bad Version',
              titleSlug: 'first-bad-version',
              difficulty: 'Easy',
              isPaidOnly: false,
            },
          },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  const res = await potdMod.getOrSyncLeetCodeDailyProblem({
    adminClient: client,
    userId: 'student-1',
    fetchImpl: mockFetch,
    fetchProblemDetail: async () => {
      detailFetchCalls += 1;
      throw new Error('Should not re-fetch complete existing problem');
    },
    bypassCache: true,
  });

  assert.ok(res);
  assert.equal(detailFetchCalls, 0);
  assert.equal(res.problemId, 'lc-278-uuid');
  assert.equal(res.sheetSlug, 'leetcode-daily');
  assert.equal(res.solverPath, `/code-arena/problems/lc-278-uuid?sheet=${res.sheetId}`);
  assert.equal(state.sheets.length, 1);
  assert.equal(state.sheets[0].slug, 'leetcode-daily');
  assert.equal(state.sheetProblems.length, 1);
  assert.equal(state.testCases.length, 1); // No duplicate samples inserted
  assert.equal(state.problems[0].metadata.questionId, '278'); // Preserved existing metadata
  assert.equal(state.problems[0].metadata.potd_date, '2027-01-01');
  assert.equal(state.problems[0].metadata.source, 'leetcode_potd');
});

test('getOrSyncLeetCodeDailyProblem imports missing problem once and falls back gracefully on GraphQL outage', async () => {
  potdMod.clearLeetCodeDailyCache();
  const { client, state } = createFakeAdminClient();

  const okFetch = (async () =>
    new Response(
      JSON.stringify({
        data: {
          activeDailyCodingChallengeQuestion: {
            date: '2027-01-02',
            link: '/problems/two-sum/',
            question: {
              questionFrontendId: '1',
              title: 'Two Sum',
              titleSlug: 'two-sum',
              difficulty: 'Easy',
              isPaidOnly: false,
            },
          },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  const created = await potdMod.getOrSyncLeetCodeDailyProblem({
    adminClient: client,
    userId: 'student-1',
    fetchImpl: okFetch,
    fetchProblemDetail: async () => ({
      platform: 'LEETCODE',
      externalId: 'two-sum',
      slug: 'two-sum',
      title: 'Two Sum',
      statement: '<p>Given an array of integers nums and an integer target...</p>',
      constraints: '2 <= nums.length <= 10^4',
      inputFormat: 'nums, target',
      outputFormat: 'indices',
      examples: [{ input: 'nums = [2,7,11,15], target = 9', output: '[0,1]' }],
      difficulty: 'EASY',
      rating: null,
      tags: ['Array', 'Hash Table'],
      officialUrl: 'https://leetcode.com/problems/two-sum/',
      starterCode: { python: 'class Solution: pass' },
      metadata: { questionId: '1' },
    }),
    bypassCache: true,
  });

  assert.ok(created);
  assert.equal(created.isFallback, false);
  assert.equal(state.problems.length, 1);
  assert.equal(state.testCases.length, 1);
  assert.equal(state.sheetProblems.length, 1);

  // Now simulate LeetCode outage -> should return latest cached row from `leetcode-daily` sheet
  potdMod.clearLeetCodeDailyCache();
  const downFetch = (async () => {
    throw new Error('network down');
  }) as typeof fetch;

  const fallback = await potdMod.getOrSyncLeetCodeDailyProblem({
    adminClient: client,
    userId: 'student-1',
    fetchImpl: downFetch,
    bypassCache: true,
  });

  assert.ok(fallback);
  assert.equal(fallback.isFallback, true);
  assert.equal(fallback.problemId, created.problemId);
  assert.equal(fallback.sheetSlug, 'leetcode-daily');
  assert.equal(state.testCases.length, 1);
});
