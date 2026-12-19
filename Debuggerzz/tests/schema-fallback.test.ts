/**
 * tests/schema-fallback.test.ts
 * Verifies PostgREST PGRST204 & Postgres 42703 missing-column detection and retry stripping.
 *
 * Run with: node --experimental-strip-types --test tests/schema-fallback.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import type * as SchemaFallbackMod from '../src/features/code-arena/lib/schemaFallback';

const { extractMissingSchemaColumn, executeWithMissingColumnFallback } = (await import(
  new URL('../src/features/code-arena/lib/schemaFallback.ts', import.meta.url).href
)) as typeof SchemaFallbackMod;

test('extracts missing column name from PostgREST PGRST204 and Postgres 42703 errors', () => {
  assert.equal(
    extractMissingSchemaColumn({
      code: 'PGRST204',
      message: "Could not find the 'instructor_designation' column of 'coding_battles' in the schema cache",
    }),
    'instructor_designation'
  );
  assert.equal(
    extractMissingSchemaColumn({
      code: '42703',
      message: 'column coding_battles.instructor_signature does not exist',
    }),
    'instructor_signature'
  );
  assert.equal(
    extractMissingSchemaColumn({
      code: '42501',
      message: 'new row violates row-level security policy',
    }),
    null
  );
});

test('strips multiple missing optional columns across retries without dropping required fields', async () => {
  const missingCols = new Set(['instructor_designation', 'instructor_name', 'instructor_signature']);
  const seenPayloads: Record<string, any>[] = [];

  const { result, finalPayload, strippedColumns } = await executeWithMissingColumnFallback({
    payload: {
      title: 'Battle #1',
      organizer_name: 'Debuggerzz',
      instructor_name: 'Aditya',
      instructor_designation: 'Lead',
      instructor_signature: 'data:image/png;base64,xxx',
    },
    optionalColumns: ['instructor_name', 'instructor_designation', 'instructor_signature'],
    run: async (payload) => {
      seenPayloads.push(payload);
      for (const key of Object.keys(payload)) {
        if (missingCols.has(key)) {
          return {
            data: null,
            error: {
              code: 'PGRST204',
              message: `Could not find the '${key}' column of 'coding_battles' in the schema cache`,
            },
          };
        }
      }
      return { data: { id: 'b-1', ...payload }, error: null };
    },
  });

  assert.equal(result.error, null);
  assert.equal(seenPayloads.length, 4);
  assert.deepEqual(strippedColumns.sort(), ['instructor_designation', 'instructor_name', 'instructor_signature']);
  assert.deepEqual(finalPayload, { title: 'Battle #1', organizer_name: 'Debuggerzz' });
});

test('does not strip non-optional required columns or mask unrelated DB errors', async () => {
  let calls = 0;
  const { result } = await executeWithMissingColumnFallback({
    payload: { title: 'Battle #2', nonexistent_required: 'x' },
    optionalColumns: ['instructor_name'],
    run: async () => {
      calls++;
      return {
        error: {
          code: 'PGRST204',
          message: "Could not find the 'nonexistent_required' column of 'coding_battles' in the schema cache",
        },
      };
    },
  });

  assert.equal(calls, 1);
  assert.match(result.error?.message || '', /nonexistent_required/);
});

