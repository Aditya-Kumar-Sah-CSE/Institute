/**
 * tests/polls-resilience.test.ts
 * Verifies poll profile resolution without fragile PostgREST view-FK embeds
 * (`public_profiles` primary + `profiles` fallback) and non-empty error formatting.
 *
 * Run with: node --experimental-strip-types --test tests/polls-resilience.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import type * as PollProfilesMod from '../src/features/courses/lib/pollProfiles';

const {
  attachProfilesToPolls,
  collectPollUserIds,
  fetchProfilesMapByIds,
  formatSupabaseError,
} = (await import(
  new URL('../src/features/courses/lib/pollProfiles.ts', import.meta.url).href
)) as typeof PollProfilesMod;

test('01. formatSupabaseError never serializes empty objects for PostgREST or Error instances', () => {
  assert.equal(
    formatSupabaseError({ code: 'PGRST200', message: 'Missing relationship', hint: 'Use profiles' }),
    '[PGRST200] Missing relationship (Hint: Use profiles)'
  );
  assert.equal(formatSupabaseError(new Error('Network down')), 'Network down');
  assert.equal(formatSupabaseError({}), 'Database query failed');
});

test('02. fetchProfilesMapByIds queries public_profiles first and falls back cleanly to profiles on PGRST205', async () => {
  const mockFallbackClient = {
    from(table: string) {
      return {
        select() {
          return {
            async in(_col: string, ids: string[]) {
              if (table === 'public_profiles') {
                return { data: null, error: { code: 'PGRST205', message: 'Could not find public_profiles' } };
              }
              return {
                data: ids.map((id) => ({ id, name: `Name-${id}`, role: 'student' })),
                error: null,
              };
            },
          };
        },
      };
    },
  };

  const map = await fetchProfilesMapByIds(mockFallbackClient, ['u1', 'u2', 'u1'], { includeRole: true });
  assert.equal(map.size, 2);
  assert.deepEqual(map.get('u1'), { id: 'u1', name: 'Name-u1', role: 'student' });
});

test('03. collectPollUserIds and attachProfilesToPolls hydrate creators and voters accurately', () => {
  const rawPolls = [
    {
      id: 'poll-1',
      created_by: 'prof-1',
      options: [
        {
          id: 'opt-1',
          option_text: 'Yes',
          votes: [{ id: 'v1', user_id: 'stu-1' }],
        },
      ],
    },
  ];

  const ids = collectPollUserIds(rawPolls);
  assert.deepEqual(ids, ['prof-1', 'stu-1']);

  const map = new Map([
    ['prof-1', { id: 'prof-1', name: 'Dr. Sharma' }],
    ['stu-1', { id: 'stu-1', name: 'Ananya' }],
  ]);

  const hydrated = attachProfilesToPolls(rawPolls, map);
  assert.deepEqual(hydrated[0].profiles, { name: 'Dr. Sharma' });
  assert.deepEqual(hydrated[0].options[0].votes[0].profiles, { name: 'Ananya' });
});

