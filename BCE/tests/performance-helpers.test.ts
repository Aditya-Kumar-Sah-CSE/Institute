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
