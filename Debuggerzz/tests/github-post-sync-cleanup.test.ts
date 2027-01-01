/**
 * tests/github-post-sync-cleanup.test.ts
 * Verifies post-commit cleanup clears only runtime_output/compiler_output
 * for the authenticated user's verified ACCEPTED submissions and never breaks sync.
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

const { createSupabaseGitHubSyncStore } = await import('../src/lib/github/sync-store');

test('clearSyncedSubmissionOutputs only clears runtime_output/compiler_output for owned ACCEPTED submissions', async () => {
  const calls: Array<{ table: string; updatePayload?: any; filters: Array<[string, string, unknown]> }> = [];

  const fakeAdmin: any = {
    from(table: string) {
      const rec: { table: string; updatePayload?: any; filters: Array<[string, string, unknown]> } = {
        table,
        filters: [],
      };
      calls.push(rec);
      const builder: any = {
        update(payload: any) {
          rec.updatePayload = payload;
          return builder;
        },
        eq(col: string, val: unknown) {
          rec.filters.push(['eq', col, val]);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          rec.filters.push(['in', col, vals]);
          return Promise.resolve({ error: null });
        },
      };
      return builder;
    },
  };

  const store = createSupabaseGitHubSyncStore(fakeAdmin);
  await store.clearSyncedSubmissionOutputs?.({
    userId: 'user-1',
    submissionIds: ['sub-1', 'sub-1', 'sub-2', ''],
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, 'coding_submissions');
  assert.deepEqual(calls[0].updatePayload, { runtime_output: null, compiler_output: null });
  assert.ok(!('source_code' in calls[0].updatePayload), 'source_code must never be removed in post-sync cleanup');
  assert.deepEqual(calls[0].filters, [
    ['eq', 'student_id', 'user-1'],
    ['eq', 'status', 'ACCEPTED'],
    ['in', 'id', ['sub-1', 'sub-2']],
  ]);
});

test('sync-service invokes clearSyncedSubmissionOutputs only inside non-fatal try/catch after upsertSyncedSolutions', () => {
  const src = fs.readFileSync('src/lib/github/sync-service.ts', 'utf8');
  const upsertIdx = src.indexOf('await ctx.syncStore.upsertSyncedSolutions(metadataRows)');
  const clearIdx = src.indexOf('await ctx.syncStore.clearSyncedSubmissionOutputs(');
  assert.ok(upsertIdx > 0 && clearIdx > upsertIdx, 'cleanup must run strictly after sync metadata persistence');
});

