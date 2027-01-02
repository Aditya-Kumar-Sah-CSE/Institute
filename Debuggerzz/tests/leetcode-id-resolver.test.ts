/**
 * tests/leetcode-id-resolver.test.ts
 * Verifies numeric LeetCode problem IDs (e.g. 337 -> house-robber-iii) resolve via GraphQL
 * instead of failing on Cloudflare-blocked /api/problems/all/ and returning fake problem-337 404 URLs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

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

const lcMod = await import('../src/lib/coding-platforms/leetcode');

test('resolveLeetCodeSlugByNumber picks exact frontendQuestionId from GraphQL questionList', async () => {
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    assert.ok(u.includes('/graphql'), 'should query GraphQL first');
    return new Response(
      JSON.stringify({
        data: {
          problemsetQuestionList: {
            questions: [
              { frontendQuestionId: '1337', titleSlug: 'the-k-weakest-rows-in-a-matrix' },
              { frontendQuestionId: '337', titleSlug: 'house-robber-iii' },
            ],
          },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const slug = await lcMod.resolveLeetCodeSlugByNumber('337', mockFetch);
  assert.equal(slug, 'house-robber-iii');
});

test('fetchProblem throws clean error instead of returning fake problem-99999 404 URL', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('blocked', { status: 403 })) as typeof fetch;
  try {
    await assert.rejects(
      () => lcMod.leetcodeAdapter.fetchProblem({ platform: 'LEETCODE', slug: 'problem-99999', rawInput: '99999' }),
      /Could not find LeetCode problem #99999/
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('parseIdentifier extracts house-robber-iii from full description URL', () => {
  const parsed = lcMod.leetcodeAdapter.parseIdentifier('https://leetcode.com/problems/house-robber-iii/description/');
  assert.equal(parsed?.slug, 'house-robber-iii');
});

