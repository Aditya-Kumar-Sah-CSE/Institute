/**
 * tests/testcase-dedupe.test.ts
 * Run with: node --test tests/testcase-dedupe.test.ts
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

const dedupe = await import('../src/features/code-arena/lib/testCaseDedupe');

test('filterNewUniqueTestCases deduplicates within incoming and against existing rows', () => {
  const existing = [
    { input: '1 2', expected_output: '3', is_hidden: false },
  ];
  const incoming = [
    { input: '1 2', expected_output: '3', is_hidden: false },
    { input: '4 5', expected_output: '9', is_hidden: false },
    { input: '4 5', expected_output: '9', is_hidden: false },
    // Same I/O with is_hidden=true is distinct from sample
    { input: '1 2', expected_output: '3', is_hidden: true },
  ];

  const out = dedupe.filterNewUniqueTestCases(incoming, existing);
  assert.equal(out.length, 2);
  assert.equal(out[0].input, '4 5');
  assert.equal(out[1].is_hidden, true);
});

test('prepareSampleTestCasesToInsert preserves existing rows and assigns sequential order_index', () => {
  const existing = [
    { input: 'n = 5', expected_output: '5', is_hidden: false, order_index: 0 },
  ];
  const result = dedupe.prepareSampleTestCasesToInsert(
    'prob-1',
    [
      { input: 'n = 5', output: '5' },
      { input: 'n = 2', output: '1' },
      { input: 'n = 2', output: '1' },
    ],
    existing
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].input, 'n = 2');
  assert.equal(result[0].order_index, 1);
  assert.equal(result[0].sample_name, 'Sample 2');
});

test('syncSampleTestCasesIdempotently prevents duplicate inserts across repeated imports', async () => {
  const dbRows: any[] = [];
  let insertCalls = 0;

  const fakeClient = {
    from() {
      const state: { action: 'select' | 'insert'; payload?: any[] } = { action: 'select' };
      const filters: Array<(r: any) => boolean> = [];
      const builder: any = {
        select() { return builder; },
        eq(col: string, val: any) { filters.push((r) => r[col] === val); return builder; },
        order() { return builder; },
        insert(rows: any[]) {
          state.action = 'insert';
          state.payload = rows;
          return builder;
        },
        then(resolve: any, reject: any) {
          if (state.action === 'insert') {
            insertCalls += 1;
            const created = (state.payload || []).map((r, idx) => ({ id: `tc-${dbRows.length + idx + 1}`, ...r }));
            dbRows.push(...created);
            return Promise.resolve({ data: created, error: null }).then(resolve, reject);
          }
          const matched = dbRows.filter((r) => filters.every((fn) => fn(r)));
          return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };

  const examples = [
    { input: 'nums = [2,7,11,15], target = 9', output: '[0,1]' },
    { input: 'nums = [3,2,4], target = 6', output: '[1,2]' },
  ];

  // 1st import inserts 2 samples
  const first = await dedupe.syncSampleTestCasesIdempotently({
    client: fakeClient,
    problemId: 'prob-two-sum',
    examples,
  });
  assert.equal(first.insertedCount, 2);
  assert.equal(first.skippedCount, 0);
  assert.equal(dbRows.length, 2);
  assert.equal(insertCalls, 1);

  // 2nd import (e.g., incomplete problem re-fetch) inserts 0 duplicates!
  const second = await dedupe.syncSampleTestCasesIdempotently({
    client: fakeClient,
    problemId: 'prob-two-sum',
    examples,
  });
  assert.equal(second.insertedCount, 0);
  assert.equal(second.skippedCount, 2);
  assert.equal(dbRows.length, 2);
  assert.equal(insertCalls, 1);

  // 3rd import with 1 new example inserts ONLY the 1 new row
  const third = await dedupe.syncSampleTestCasesIdempotently({
    client: fakeClient,
    problemId: 'prob-two-sum',
    examples: [...examples, { input: 'nums = [3,3], target = 6', output: '[0,1]' }],
  });
  assert.equal(third.insertedCount, 1);
  assert.equal(third.skippedCount, 2);
  assert.equal(dbRows.length, 3);
  assert.equal(dbRows[2].order_index, 2);
  assert.equal(insertCalls, 2);
});

test('syncSampleTestCasesIdempotently fails closed on read errors and recovers cleanly on 23505 race', async () => {
  let insertAttempted = false;
  const failingReadClient = {
    from() {
      const b: any = {
        select() { return b; },
        eq() { return b; },
        order() { return Promise.resolve({ data: null, error: { message: 'timeout' } }); },
        insert() { insertAttempted = true; return b; },
      };
      return b;
    },
  };
  const readRes = await dedupe.syncSampleTestCasesIdempotently({
    client: failingReadClient,
    problemId: 'prob-1',
    examples: [{ input: '1', output: '1' }],
  });
  assert.equal(insertAttempted, false);
  assert.equal(readRes.insertedCount, 0);

  let reads = 0;
  const existingRow = { id: 'tc-raced', problem_id: 'prob-race', input: '2', expected_output: '4', is_hidden: false, order_index: 0 };
  const raceClient = {
    from() {
      let action: 'select' | 'insert' = 'select';
      const b: any = {
        select() { return b; },
        eq() { return b; },
        order() {
          reads += 1;
          return Promise.resolve({ data: reads === 1 ? [] : [existingRow], error: null });
        },
        insert() { action = 'insert'; return b; },
        then(resolve: any, reject: any) {
          if (action === 'insert') {
            return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return b;
    },
  };
  const raceRes = await dedupe.syncSampleTestCasesIdempotently({
    client: raceClient,
    problemId: 'prob-race',
    examples: [{ input: '2', output: '4' }],
  });
  assert.equal(raceRes.insertedCount, 0);
  assert.equal(raceRes.skippedCount, 1);
  assert.equal(raceRes.savedSamples.length, 1);
  assert.equal(raceRes.savedSamples[0].id, 'tc-raced');
});

