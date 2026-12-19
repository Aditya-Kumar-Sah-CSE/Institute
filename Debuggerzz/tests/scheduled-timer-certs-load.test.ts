/**
 * tests/scheduled-timer-certs-load.test.ts
 * Verifies scheduled battle countdowns, strict creator-only start permission,
 * certificate branding hydration/fallbacks, and 50-100 concurrent user multi-contest
 * leaderboard coalescing & determinism.
 *
 * Run with: node --experimental-strip-types --test tests/scheduled-timer-certs-load.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import type * as BattleUtilsMod from '../src/features/code-arena/utils/battleUtils';
import type * as BrandingMod from '../src/features/code-arena/lib/battleBranding';
import type * as BattleServiceMod from '../src/features/code-arena/lib/battleService';

const {
  resolveBattleStatus,
  isExactBattleCreator,
  isScheduledBattleInFuture,
  formatBattleCountdown,
} = (await import(
  new URL('../src/features/code-arena/utils/battleUtils.ts', import.meta.url).href
)) as typeof BattleUtilsMod;

const {
  encodeBattleBrandingDescription,
  hydrateBattleBranding,
  resolveBattleSignatoryDefaults,
  normalizeCertificateImageHref,
} = (await import(
  new URL('../src/features/code-arena/lib/battleBranding.ts', import.meta.url).href
)) as typeof BrandingMod;

const {
  sortBattleParticipants,
  paginateList,
  getOrComputeBattleLeaderboardCache,
  invalidateBattleLeaderboardCache,
} = (await import(
  new URL('../src/features/code-arena/lib/battleService.ts', import.meta.url).href
)) as typeof BattleServiceMod;

test('isExactBattleCreator allows ONLY battle creator to start while blocking other roles', () => {
  const battle = { created_by: 'creator-user-1' };
  assert.equal(isExactBattleCreator(battle, 'creator-user-1'), true);
  assert.equal(isExactBattleCreator(battle, 'other-admin-user'), false);
  assert.equal(isExactBattleCreator(battle, 'other-superadmin-user'), false);
  assert.equal(isExactBattleCreator(battle, 'other-faculty-user'), false);
  assert.equal(isExactBattleCreator(battle, null), false);
});

test('scheduled battle countdown and early-start detection work cleanly across timestamps', () => {
  const baseNow = Date.parse('2026-12-07T10:00:00.000Z');
  const futureStart = '2026-12-07T11:15:30.000Z';
  const battle = { status: 'SCHEDULED', start_time: futureStart, duration_minutes: 30 };

  assert.equal(resolveBattleStatus(battle, baseNow), 'UPCOMING');
  assert.equal(isScheduledBattleInFuture(battle, baseNow), true);

  const countdown = formatBattleCountdown(futureStart, baseNow);
  assert.equal(countdown.expired, false);
  assert.equal(countdown.label, '01h 15m 30s');

  // At or past scheduled start time: live & no longer future-scheduled
  const afterStart = Date.parse('2026-12-07T11:16:00.000Z');
  assert.equal(resolveBattleStatus(battle, afterStart), 'LIVE');
  assert.equal(isScheduledBattleInFuture(battle, afterStart), false);
});

test('certificate branding metadata survives missing schema-cache columns without polluting description', () => {
  const payload = {
    organizer_name: 'BCE Computer Science Dept',
    organizer_logo: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>',
    instructor_name: 'Dr. Ananya Verma',
    instructor_designation: 'Associate Professor, CSE',
    instructor_signature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
  };

  const encodedDescription = encodeBattleBrandingDescription(
    'Annual Coding Knockout',
    payload,
    ['instructor_name', 'instructor_designation', 'instructor_signature']
  );

  // Simulate DB row where stripped columns returned null/undefined from coding_battles
  const hydrated = hydrateBattleBranding({
    id: 'battle-99',
    title: 'Winter Codefest',
    description: encodedDescription,
    organizer_name: payload.organizer_name,
    organizer_logo: payload.organizer_logo,
    instructor_name: null,
    instructor_designation: null,
    instructor_signature: null,
  });

  assert.equal(hydrated.description, 'Annual Coding Knockout');
  assert.equal(hydrated.instructor_name, 'Dr. Ananya Verma');
  assert.equal(hydrated.instructor_designation, 'Associate Professor, CSE');
  assert.equal(hydrated.instructor_signature, payload.instructor_signature);

  const defaults = resolveBattleSignatoryDefaults(hydrated, { name: 'Ignored Fallback', role: 'instructor' });
  assert.equal(defaults.organizerName, 'BCE Computer Science Dept');
  assert.equal(defaults.instructorName, 'Dr. Ananya Verma');
  assert.equal(defaults.instructorDesignation, 'Associate Professor, CSE');
  assert.equal(defaults.instructorSignature, payload.instructor_signature);

  const svgHref = normalizeCertificateImageHref(payload.organizer_logo);
  assert.ok(svgHref?.startsWith('data:image/svg+xml;charset=utf-8,'));
});

test('multi-contest coalesced leaderboard handles 50 and 100 concurrent readers across 3 simultaneous contests', async () => {
  invalidateBattleLeaderboardCache();
  const contestIds = ['contest-alpha', 'contest-beta', 'contest-gamma'];
  const dbQueryCounts = new Map<string, number>();

  for (const cid of contestIds) dbQueryCounts.set(cid, 0);

  const createContestUsers = (contestId: string, count: number) => {
    const startIso = '2026-12-07T10:00:00.000Z';
    const baseMs = Date.parse(startIso);
    return Array.from({ length: count }, (_, idx) => ({
      student_id: `${contestId}-user-${String(idx + 1).padStart(3, '0')}`,
      score: ((count - idx) % 4) * 50,
      joined_at: new Date(baseMs + idx * 500).toISOString(),
      finished_at: new Date(baseMs + (idx + 1) * 1234).toISOString(),
      profiles: { full_name: `Learner ${idx + 1}`, id: `${contestId}-user-${idx + 1}` },
    }));
  };

  // Run 50 + 100 + 75 = 225 concurrent requests across 3 contests in parallel
  const sizes = [50, 100, 75];
  const requests = contestIds.flatMap((cid, cIdx) => {
    const rawUsers = createContestUsers(cid, sizes[cIdx]);
    return Array.from({ length: sizes[cIdx] }, () =>
      getOrComputeBattleLeaderboardCache(
        cid,
        async () => {
          dbQueryCounts.set(cid, (dbQueryCounts.get(cid) || 0) + 1);
          await new Promise((r) => setTimeout(r, 15));
          return {
            ranked: sortBattleParticipants(rawUsers, '2026-12-07T10:00:00.000Z'),
            battleStartTime: '2026-12-07T10:00:00.000Z',
          };
        },
        2000
      )
    );
  });

  const results = await Promise.all(requests);
  assert.equal(results.length, 225);

  // Coalescing guarantee: each contest triggered AT MOST 1 underlying DB load for 50-100 concurrent readers
  for (const cid of contestIds) {
    assert.equal(dbQueryCounts.get(cid), 1, `Contest ${cid} should coalesce concurrent reads into 1 DB query`);
  }

  // Verify isolation and 20/page pagination for the 100-user contest
  const betaResult = results.find((r) => r.ranked.length === 100);
  assert.ok(betaResult);
  assert.ok(betaResult.ranked.every((r) => r.student_id?.startsWith('contest-beta-')));
  const page5 = paginateList(betaResult.ranked, 5, 20);
  assert.equal(page5.items.length, 20);
  assert.equal(page5.totalPages, 5);
  assert.equal(page5.items[0].rank, 81);
  assert.equal(page5.items[19].rank, 100);

  invalidateBattleLeaderboardCache();
});

