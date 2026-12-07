/**
 * tests/leaderboard-exclusion-and-cert-fix.test.ts
 * Automated regression suite covering:
 * 1. Host / Creator, flagged & disqualified exclusion from competitive rankings & Top 3 podium
 * 2. Battle completion Top 3 podium (Gold/Silver/Bronze), celebration & winner announcement + Host access
 * 3. Final standings locking before COMPLETED + server-authoritative consistency
 * 4. Certificate PGRST116 fix: first download, repeated download, missing certificate,
 *    concurrent duplicate (23505) protection & strict authorization
 *
 * Run with: node --experimental-strip-types --test tests/leaderboard-exclusion-and-cert-fix.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type * as ScoringMod from '../src/features/code-arena/lib/scoringEngine';
import type * as BattleServiceMod from '../src/features/code-arena/lib/battleService';
import type * as CertServiceMod from '../src/features/code-arena/lib/certificateService';
import type * as CertEligMod from '../src/features/code-arena/lib/certificateEligibility';

const {
  computeParticipantCompetitiveMetrics,
  rankBattleParticipants,
  isDisqualifiedParticipant,
  isExcludedFromBattleLeaderboard,
} = (await import(
  new URL('../src/features/code-arena/lib/scoringEngine.ts', import.meta.url).href
)) as typeof ScoringMod;

const {
  sortBattleParticipants,
  shouldRetryWithAdminClient,
} = (await import(
  new URL('../src/features/code-arena/lib/battleService.ts', import.meta.url).href
)) as typeof BattleServiceMod;

const {
  isCertificateSingleRowError,
  findLatestOwnedCertificate,
  persistOwnedCertificate,
} = (await import(
  new URL('../src/features/code-arena/lib/certificateService.ts', import.meta.url).href
)) as typeof CertServiceMod;

const {
  evaluateBattleCertificateEligibility,
} = (await import(
  new URL('../src/features/code-arena/lib/certificateEligibility.ts', import.meta.url).href
)) as typeof CertEligMod;

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

const START = '2026-12-07T10:00:00.000Z';
const END = '2026-12-07T11:00:00.000Z';
const POINTS_MAP = new Map([
  ['p1', 100],
  ['p2', 200],
  ['p3', 300],
]);
const atMin = (m: number) => new Date(new Date(START).getTime() + m * 60_000).toISOString();

// ============================================================================
// PART A: HOST / FLAGGED / DISQUALIFIED EXCLUSION & TOP 3 PODIUM (Tests 1-5)
// ============================================================================

test('01. Battle Creator/Host is excluded from competitive leaderboard & Top 3 podium', () => {
  const hostId = 'host-user-1';
  const submissions = [
    { student_id: hostId, problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(2) },
    { student_id: hostId, problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(4) },
    { student_id: 'stu-1', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(6) },
    { student_id: 'stu-2', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(8) },
    { student_id: 'stu-3', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(12) },
  ];

  const enriched = [
    { student_id: hostId, joined_at: START, participation_role: 'CREATOR_PARTICIPANT', profiles: { id: hostId, full_name: 'Host Creator' } },
    { student_id: 'stu-1', joined_at: START, participation_role: 'PARTICIPANT', profiles: { id: 'stu-1', full_name: 'Alice' } },
    { student_id: 'stu-2', joined_at: START, participation_role: 'PARTICIPANT', profiles: { id: 'stu-2', full_name: 'Bob' } },
    { student_id: 'stu-3', joined_at: START, participation_role: 'PARTICIPANT', profiles: { id: 'stu-3', full_name: 'Charlie' } },
  ].map((p) => ({
    ...p,
    ...computeParticipantCompetitiveMetrics({
      studentId: p.student_id,
      submissions,
      problemPointsMap: POINTS_MAP,
      battleStartTime: START,
      battleEndTime: END,
      scoringMode: 'POINTS',
    }),
  }));

  const ranked = rankBattleParticipants({
    participants: enriched,
    scoringMode: 'POINTS',
    battleStartTime: START,
    excludeCreatorId: hostId,
  });

  assert.equal(ranked.some((r) => r.student_id === hostId), false);
  assert.deepEqual(
    ranked.map((r) => [r.rank, r.student_id, r.certificate_tier]),
    [
      [1, 'stu-1', 'WINNER'],
      [2, 'stu-2', 'WINNER'],
      [3, 'stu-3', 'WINNER'],
    ]
  );

  const sorted = sortBattleParticipants(enriched, START, 'POINTS', { excludeCreatorId: hostId });
  assert.deepEqual(
    sorted.map((r) => [r.rank, r.student_id]),
    [
      [1, 'stu-1'],
      [2, 'stu-2'],
      [3, 'stu-3'],
    ]
  );
});

test('02. Flagged and disqualified participants are excluded while clean contestants shift into Top 3', () => {
  const submissions = [
    { student_id: 'cheater-flag', problem_id: 'p3', status: 'ACCEPTED', created_at: atMin(1) },
    { student_id: 'cheater-dq', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(2) },
    { student_id: 'clean-1', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(7) },
    { student_id: 'clean-2', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(5) },
    { student_id: 'clean-3', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(9) },
    { student_id: 'clean-4', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(14) },
  ];

  const rows = [
    { student_id: 'cheater-flag', joined_at: START, is_flagged: true, suspicious_log: [] },
    { student_id: 'cheater-dq', joined_at: START, is_flagged: false, suspicious_log: ['[2026] [DISQUALIFIED]: Plagiarism'] },
    { student_id: 'clean-1', joined_at: START, is_flagged: false, suspicious_log: [] },
    { student_id: 'clean-2', joined_at: START, is_flagged: false, suspicious_log: [] },
    { student_id: 'clean-3', joined_at: START, is_flagged: false, suspicious_log: [] },
    { student_id: 'clean-4', joined_at: START, is_flagged: false, suspicious_log: [] },
  ].map((p) => ({
    ...p,
    ...computeParticipantCompetitiveMetrics({
      studentId: p.student_id,
      submissions,
      problemPointsMap: POINTS_MAP,
      battleStartTime: START,
      battleEndTime: END,
      scoringMode: 'POINTS',
    }),
  }));

  assert.equal(isDisqualifiedParticipant(rows[1]), true);
  assert.equal(isExcludedFromBattleLeaderboard(rows[0], 'host-1'), true);
  assert.equal(isExcludedFromBattleLeaderboard(rows[1], 'host-1'), true);
  assert.equal(isExcludedFromBattleLeaderboard(rows[2], 'host-1'), false);

  const ranked = rankBattleParticipants({
    participants: rows,
    scoringMode: 'POINTS',
    battleStartTime: START,
    excludeCreatorId: 'host-1',
  });

  assert.deepEqual(
    ranked.map((r) => [r.rank, r.student_id, r.certificate_tier]),
    [
      [1, 'clean-1', 'WINNER'],
      [2, 'clean-2', 'WINNER'],
      [3, 'clean-3', 'WINNER'],
      [4, 'clean-4', 'PARTICIPATION'],
    ]
  );

  // Check ICPC tie-break preservation with excluded flagged competitor
  const icpcSorted = sortBattleParticipants(rows, START, 'ICPC', { excludeCreatorId: 'host-1' });
  assert.deepEqual(icpcSorted.slice(0, 3).map((r) => r.student_id), ['clean-2', 'clean-1', 'clean-3']);
});

test('03. Completed Battle UI renders Top 3 Gold/Silver/Bronze podium, celebration, winner announcement & host access', () => {
  const podiumSrc = readSrc('src/components/shared/LeaderboardPodium.tsx');
  const announcementSrc = readSrc('src/components/shared/BattleWinnerAnnouncement.tsx');
  const hostDashSrc = readSrc('src/features/code-arena/components/BattleHostDashboard.tsx');
  const arenaSrc = readSrc('src/features/code-arena/components/BattleArenaClient.tsx');
  const leaderboardApiSrc = readSrc('src/app/api/coding/battles/[id]/leaderboard/route.ts');
  const hostApiSrc = readSrc('src/app/api/coding/battles/[id]/host-dashboard/route.ts');

  // Gold / Silver / Bronze labels & icons
  assert.match(podiumSrc, /1st Place — Gold/);
  assert.match(podiumSrc, /2nd Place — Silver/);
  assert.match(podiumSrc, /3rd Place — Bronze/);

  // Winner announcement & celebration rendered in both participant view and host dashboard after completion
  assert.match(announcementSrc, /Winner Announcement/);
  assert.match(hostDashSrc, /LeaderboardCelebration/);
  assert.match(hostDashSrc, /BattleWinnerAnnouncement/);
  assert.match(hostDashSrc, /LeaderboardPodium/);
  assert.match(hostDashSrc, /Final Leaderboard/);
  assert.match(hostDashSrc, /Excluded from Competitive Rankings/);
  assert.match(arenaSrc, /BattleWinnerAnnouncement/);
  assert.match(arenaSrc, /excludeCreatorId:\s*battle\?\.created_by/);

  // Standings stay strictly locked before COMPLETED for non-hosts
  assert.match(leaderboardApiSrc, /if\s*\(\s*!isFinalized\s*&&\s*!isHostAdmin\s*\)/);
  assert.match(arenaSrc, /if\s*\(\s*battle\.status\s*!==\s*'COMPLETED'\s*&&\s*!isHost\s*\)/);

  // Host API keeps creator/flagged out of competitive standings while exposing audit table
  assert.match(hostApiSrc, /excludeCreatorId:\s*rawBattle\.created_by/);
  assert.match(hostApiSrc, /excluded_participants:\s*excludedRows/);
  assert.match(hostApiSrc, /winner_announcement/);
});

test('04. Migration 159 enforces SQL creator/flagged/disqualified exclusion & sheet certificate uniqueness without weakening RLS', () => {
  const sql = readSrc('supabase/migrations/159_battle_leaderboard_and_cert_hardening.sql');
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.finalize_coding_battle/);
  assert.match(sql, /part\.student_id = v_battle\.created_by/);
  assert.match(sql, /COALESCE\(part\.is_flagged, FALSE\) = TRUE/);
  assert.match(sql, /\[DISQUALIFIED\]/);
  assert.match(sql, /DELETE FROM public\.coding_battle_final_standings/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_sheet_user_unique/);
  assert.doesNotMatch(sql, /DROP POLICY|DISABLE ROW LEVEL SECURITY|USING\s*\(\s*true\s*\)/i);
});

// ============================================================================
// PART B: CERTIFICATE PGRST116 FIX & AUTHORIZATION REGRESSION (Tests 5-9)
// ============================================================================

type MockCertRow = Record<string, any>;

function createMockCertSupabase(options: {
  rows: MockCertRow[];
  isAdmin?: boolean;
  failStudentUpdateWithPgrst116?: boolean;
  simulate23505OnInsert?: boolean;
}) {
  const rows = options.rows;
  return {
    from(table: string) {
      assert.equal(table, 'certificates');
      const state: {
        filters: Record<string, any>;
        mode: 'select' | 'insert' | 'update';
        payload?: Record<string, any>;
        limitNum?: number;
      } = { filters: {}, mode: 'select' };

      const builder: any = {
        select() {
          return builder;
        },
        update(payload: Record<string, any>) {
          state.mode = 'update';
          state.payload = payload;
          return builder;
        },
        insert(payload: Record<string, any>) {
          state.mode = 'insert';
          state.payload = payload;
          return builder;
        },
        eq(col: string, val: any) {
          state.filters[col] = val;
          return builder;
        },
        order() {
          return builder;
        },
        limit(n: number) {
          state.limitNum = n;
          return builder.exec('list');
        },
        maybeSingle() {
          return builder.exec('maybeSingle');
        },
        single() {
          return builder.exec('single');
        },
        async exec(kind: 'list' | 'maybeSingle' | 'single') {
          if (state.mode === 'insert') {
            if (options.simulate23505OnInsert) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
            }
            const created = {
              id: `cert-${rows.length + 1}`,
              issued_at: new Date().toISOString(),
              ...state.payload,
            };
            rows.push(created);
            return { data: created, error: null };
          }

          if (state.mode === 'update') {
            if (!options.isAdmin && options.failStudentUpdateWithPgrst116) {
              if (kind === 'single') {
                return {
                  data: null,
                  error: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' },
                };
              }
              return { data: null, error: null };
            }
            const idx = rows.findIndex((r) =>
              Object.entries(state.filters).every(([k, v]) => r[k] === v)
            );
            if (idx === -1) {
              return { data: null, error: null };
            }
            rows[idx] = { ...rows[idx], ...state.payload };
            return { data: rows[idx], error: null };
          }

          const matched = rows.filter((r) =>
            Object.entries(state.filters).every(([k, v]) => r[k] === v)
          );
          if (kind === 'list') {
            return {
              data: typeof state.limitNum === 'number' ? matched.slice(0, state.limitNum) : matched,
              error: null,
            };
          }
          if (kind === 'maybeSingle') {
            if (matched.length > 1) {
              return { data: null, error: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' } };
            }
            return { data: matched[0] ?? null, error: null };
          }
          if (matched.length !== 1) {
            return { data: null, error: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' } };
          }
          return { data: matched[0], error: null };
        },
      };
      return builder;
    },
  };
}

test('05. shouldRetryWithAdminClient & isCertificateSingleRowError detect PGRST116 and RLS denials', () => {
  const pgrstErr = { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' };
  assert.equal(isCertificateSingleRowError(pgrstErr), true);
  assert.equal(shouldRetryWithAdminClient(pgrstErr), true);
  assert.equal(shouldRetryWithAdminClient({ code: '42501', message: 'permission denied' }), true);
  assert.equal(shouldRetryWithAdminClient({ code: '23505', message: 'duplicate key' }), false);
});

test('06. Certificate first download and missing certificate lookup avoid PGRST116 cleanly', async () => {
  const sharedRows: MockCertRow[] = [];
  const userClient = createMockCertSupabase({ rows: sharedRows, isAdmin: false, failStudentUpdateWithPgrst116: true });
  const adminClient = createMockCertSupabase({ rows: sharedRows, isAdmin: true });

  // Missing cert check returns null without error
  const missing = await findLatestOwnedCertificate({
    client: adminClient,
    userId: 'stu-1',
    scopeColumn: 'battle_id',
    scopeId: 'battle-1',
  });
  assert.equal(missing.error, null);
  assert.equal(missing.data, null);

  // First download creates single certificate cleanly
  const firstDownload = await persistOwnedCertificate({
    supabase: userClient,
    adminClient,
    userId: 'stu-1',
    scopeColumn: 'battle_id',
    scopeId: 'battle-1',
    existingCert: null,
    insertPayload: {
      user_id: 'stu-1',
      battle_id: 'battle-1',
      certificate_code: 'DBZ-BTL-FIRST',
      xp_earned: 200,
    },
    updatePayload: { xp_earned: 200 },
  });

  assert.equal(firstDownload.error, null);
  assert.equal(firstDownload.data?.certificate_code, 'DBZ-BTL-FIRST');
  assert.equal(sharedRows.length, 1);
});

test('07. Repeated certificate download succeeds without PGRST116 or duplicate rows', async () => {
  const sharedRows: MockCertRow[] = [
    {
      id: 'cert-existing-1',
      user_id: 'stu-1',
      battle_id: 'battle-1',
      certificate_code: 'DBZ-BTL-PERM',
      xp_earned: 100,
      issued_at: '2026-12-07T11:00:00.000Z',
    },
  ];
  const userClient = createMockCertSupabase({ rows: sharedRows, isAdmin: false, failStudentUpdateWithPgrst116: true });
  const adminClient = createMockCertSupabase({ rows: sharedRows, isAdmin: true });

  const existing = await findLatestOwnedCertificate({
    client: adminClient,
    userId: 'stu-1',
    scopeColumn: 'battle_id',
    scopeId: 'battle-1',
  });
  assert.ok(existing.data);

  // Simulate repeated download even when student RLS blocks UPDATE (previously caused PGRST116)
  const repeated = await persistOwnedCertificate({
    supabase: userClient,
    adminClient,
    userId: 'stu-1',
    scopeColumn: 'battle_id',
    scopeId: 'battle-1',
    existingCert: existing.data,
    insertPayload: {},
    updatePayload: { xp_earned: 250, course_rank: 1 },
  });

  assert.equal(repeated.error, null);
  assert.equal(repeated.data?.id, 'cert-existing-1');
  assert.equal(repeated.data?.certificate_code, 'DBZ-BTL-PERM');
  assert.equal(repeated.data?.xp_earned, 250);
  assert.equal(sharedRows.length, 1);

  // Multi-row defensive resilience: if legacy duplicates exist, findLatestOwnedCertificate still never throws PGRST116
  sharedRows.push({
    id: 'cert-existing-dup',
    user_id: 'stu-1',
    battle_id: 'battle-1',
    certificate_code: 'DBZ-BTL-DUP',
    issued_at: '2026-12-07T11:05:00.000Z',
  });
  const latestSafe = await findLatestOwnedCertificate({
    client: adminClient,
    userId: 'stu-1',
    scopeColumn: 'battle_id',
    scopeId: 'battle-1',
  });
  assert.equal(latestSafe.error, null);
  assert.ok(latestSafe.data);
});

test('08. Concurrent certificate generation (23505) gracefully returns existing certificate without error', async () => {
  const sharedRows: MockCertRow[] = [
    {
      id: 'cert-race-1',
      user_id: 'stu-1',
      sheet_id: 'sheet-1',
      certificate_code: 'CS-2026-1207-10-9999',
      issued_at: '2026-12-07T11:00:00.000Z',
    },
  ];
  const userClient = createMockCertSupabase({ rows: sharedRows, isAdmin: false });
  const racedAdmin = createMockCertSupabase({
    rows: sharedRows,
    isAdmin: true,
    simulate23505OnInsert: true,
  });

  const result = await persistOwnedCertificate({
    supabase: userClient,
    adminClient: racedAdmin,
    userId: 'stu-1',
    scopeColumn: 'sheet_id',
    scopeId: 'sheet-1',
    existingCert: null,
    insertPayload: {
      user_id: 'stu-1',
      sheet_id: 'sheet-1',
      certificate_code: 'CS-NEW',
    },
    updatePayload: {},
  });

  assert.equal(result.error, null);
  assert.equal(result.data?.id, 'cert-race-1');
  assert.equal(sharedRows.length, 1);
});

test('09. Certificate endpoints remove unsafe .single() calls and enforce strict participant/authorization checks', () => {
  const battleCertRoute = readSrc('src/app/api/coding/battles/[id]/certificate/route.ts');
  const sheetCertRoute = readSrc('src/app/api/coding/sheets/[id]/certificate/route.ts');
  const certPatchRoute = readSrc('src/app/api/coding/certificates/[id]/route.ts');
  const certPage = readSrc('src/app/(dashboard)/certificates/[id]/page.tsx');
  const coursePage = readSrc('src/app/(dashboard)/courses/[courseId]/page.tsx');
  const courseCertAction = readSrc('src/features/courses/actions/certificates.ts');
  const shareTokenRoute = readSrc('src/app/api/share/[token]/route.ts');

  for (const [name, src] of [
    ['battleCertRoute', battleCertRoute],
    ['sheetCertRoute', sheetCertRoute],
    ['certPatchRoute', certPatchRoute],
    ['certPage', certPage],
    ['coursePage', coursePage],
    ['courseCertAction', courseCertAction],
    ['shareTokenRoute', shareTokenRoute],
  ] as const) {
    assert.doesNotMatch(src, /\.single\(\)/, `${name} must not use unsafe .single()`);
  }

  // Strict authorization preserved for battle certificates
  const outsiderDecision = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', finalized_at: END },
    battleFinalized: true,
    participant: null,
    userId: 'unauthorized-user',
    rank: null,
    solvedCount: 0,
  });
  assert.equal(outsiderDecision.eligible, false);
  assert.equal(outsiderDecision.reasonCode, 'NOT_PARTICIPANT');

  assert.match(battleCertRoute, /status:\s*401/);
  assert.match(battleCertRoute, /status:\s*403/);
  assert.match(sheetCertRoute, /status:\s*401/);
  assert.match(sheetCertRoute, /status:\s*404/);
});

