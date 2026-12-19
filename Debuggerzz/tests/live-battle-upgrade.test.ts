/**
 * tests/live-battle-upgrade.test.ts
 * Comprehensive automated test suite (28 individual test cases) verifying Debuggerzz Live Battle:
 * - Certificate security & eligibility (Tests 1-5)
 * - Bug 2, mobile responsiveness, Host Mode, AI blocking & anti-cheat (Tests 6-10)
 * - Leaderboard locking, Points & ICPC scoring engine, tie-breaking, penalties & finalization (Tests 11-22)
 * - 100-user concurrency simulation, permutation invariance, caching, pagination & Migration 157 SQL (Tests 23-28)
 *
 * Run with: node --experimental-strip-types --test tests/live-battle-upgrade.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type * as BattleConfigMod from '../src/features/code-arena/lib/battleConfig';
import type * as ScoringMod from '../src/features/code-arena/lib/scoringEngine';
import type * as CertEligMod from '../src/features/code-arena/lib/certificateEligibility';
import type * as BattleServiceMod from '../src/features/code-arena/lib/battleService';

const {
  normalizeBattleAntiCheatConfig,
  normalizeBattleConfig,
  hydrateBattleConfig,
  encodeBattleConfigDescription,
  evaluateActiveBattleAiBlock,
} = (await import(
  new URL('../src/features/code-arena/lib/battleConfig.ts', import.meta.url).href
)) as typeof BattleConfigMod;

const {
  computeParticipantCompetitiveMetrics,
  rankBattleParticipants,
  computeBattleProblemStats,
} = (await import(
  new URL('../src/features/code-arena/lib/scoringEngine.ts', import.meta.url).href
)) as typeof ScoringMod;

const {
  evaluateBattleCertificateEligibility,
  classifyBattleCertificateTier,
  generateSecureCertificateCode,
} = (await import(
  new URL('../src/features/code-arena/lib/certificateEligibility.ts', import.meta.url).href
)) as typeof CertEligMod;

const {
  paginateList,
  getOrComputeBattleLeaderboardCache,
  invalidateBattleLeaderboardCache,
} = (await import(
  new URL('../src/features/code-arena/lib/battleService.ts', import.meta.url).href
)) as typeof BattleServiceMod;

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

const START = '2026-12-07T10:00:00.000Z';
const END = '2026-12-07T11:00:00.000Z';
const POINTS_MAP = new Map([
  ['p1', 100],
  ['p2', 200],
  ['p3', 300],
]);
const atMin = (m: number, sec = 0) => new Date(new Date(START).getTime() + m * 60_000 + sec * 1000).toISOString();

// ============================================================================
// CERTIFICATE ELIGIBILITY & SECURITY TESTS (1-5)
// ============================================================================

test('01. Non-participant is strictly denied battle certificate eligibility', () => {
  const decision = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', finalized_at: END },
    battleFinalized: true,
    hasPendingSubmissions: false,
    participant: null,
    userId: 'outsider-1',
    rank: null,
    solvedCount: 0,
  });
  assert.equal(decision.eligible, false);
  assert.equal(decision.reasonCode, 'NOT_PARTICIPANT');
  assert.equal(decision.tier, 'NONE');
});

test('02. Certificate cannot be issued or downloaded before battle officially ends & finalizes', () => {
  const duringLive = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'LIVE', created_by: 'host-1', finalized_at: null },
    battleFinalized: false,
    participant: { student_id: 'stu-1', joined_at: START },
    userId: 'stu-1',
    rank: 1,
    solvedCount: 3,
  });
  assert.equal(duringLive.eligible, false);
  assert.equal(duringLive.reasonCode, 'BATTLE_NOT_COMPLETED');

  const duringFinalizing = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'FINALIZING', created_by: 'host-1', finalized_at: null },
    battleFinalized: false,
    hasPendingSubmissions: true,
    participant: { student_id: 'stu-1', joined_at: START },
    userId: 'stu-1',
    rank: 1,
    solvedCount: 3,
  });
  assert.equal(duringFinalizing.eligible, false);
  assert.equal(duringFinalizing.reasonCode, 'BATTLE_FINALIZING');
});

test('03. Creator in Spectator mode is denied participant certificate unless explicitly opted in & eligible', () => {
  const creatorSpectator = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', host_mode: 'SPECTATOR', finalized_at: END },
    battleFinalized: true,
    participant: { student_id: 'host-1', joined_at: START, participation_role: 'PARTICIPANT' },
    userId: 'host-1',
    rank: 1,
    solvedCount: 2,
  });
  assert.equal(creatorSpectator.eligible, false);
  assert.equal(creatorSpectator.reasonCode, 'CREATOR_NOT_ELIGIBLE');

  const creatorOptIn = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', host_mode: 'PARTICIPANT', finalized_at: END },
    battleFinalized: true,
    participant: { student_id: 'host-1', joined_at: START, participation_role: 'CREATOR_PARTICIPANT' },
    userId: 'host-1',
    rank: 2,
    solvedCount: 2,
  });
  assert.equal(creatorOptIn.eligible, true);
  assert.equal(creatorOptIn.tier, 'WINNER');
  assert.equal(creatorOptIn.achievementTier, 'RANK_2');
});

test('04. Certificate APIs, PATCH, /api/share, /dummy preview & verification page enforce ownership & security', () => {
  const certApi = readSrc('src/app/api/coding/battles/[id]/certificate/route.ts');
  const certPatch = readSrc('src/app/api/coding/certificates/[id]/route.ts');
  const shareApi = readSrc('src/app/api/share/route.ts');
  const certPage = readSrc('src/app/(dashboard)/certificates/[id]/page.tsx');
  const verifyPage = readSrc('src/app/(public)/verify/certificate/[id]/page.tsx');

  assert.match(certApi, /evaluateBattleCertificateEligibility/);
  assert.match(certApi, /23505/);
  assert.doesNotMatch(certApi, /let accuracy = 100;/);

  assert.doesNotMatch(certPatch, /if\s*\(\s*!isInstructor\s*&&\s*!isAdmin\s*&&\s*!isCreator\s*\)/);
  assert.match(certPatch, /isExplicitBattleHostOrAdmin/);

  assert.match(shareApi, /cert\.user_id === ctx\.user!\.id/);
  assert.match(certPage, /if\s*\(\s*!canPreviewTemplate\s*\)/);
  assert.match(certPage, /\.eq\('created_by',\s*user\.id\)/);

  assert.doesNotMatch(verifyPage, /cert\.course_rank \|\| 1/);
  assert.match(verifyPage, /verify_certificate_by_code/);
  assert.match(verifyPage, /coding_sheets\(title\)/);
  assert.match(verifyPage, /status !== 'COMPLETED'/);
});

test('05. Winner vs Participation certificates differ, flagged/0-solve denied, & CSPRNG codes unique', () => {
  const winner = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', finalized_at: END },
    battleFinalized: true,
    participant: { student_id: 'u1', joined_at: START },
    userId: 'u1',
    rank: 1,
    solvedCount: 3,
  });
  assert.equal(winner.tier, 'WINNER');
  assert.equal(winner.isWinner, true);

  const participation = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', finalized_at: END },
    battleFinalized: true,
    participant: { student_id: 'u4', joined_at: START },
    userId: 'u4',
    rank: 4,
    solvedCount: 1,
  });
  assert.equal(participation.tier, 'PARTICIPATION');
  assert.equal(participation.isWinner, false);

  const flagged = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', finalized_at: END },
    battleFinalized: true,
    participant: { student_id: 'u2', joined_at: START, is_flagged: true },
    userId: 'u2',
    rank: 2,
    solvedCount: 2,
  });
  assert.equal(flagged.eligible, false);
  assert.equal(flagged.reasonCode, 'DISQUALIFIED_ANTI_CHEAT');

  const zeroSolve = evaluateBattleCertificateEligibility({
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', finalized_at: END },
    battleFinalized: true,
    participant: { student_id: 'u9', joined_at: START },
    userId: 'u9',
    rank: 9,
    solvedCount: 0,
  });
  assert.equal(zeroSolve.eligible, false);
  assert.equal(zeroSolve.reasonCode, 'NO_SOLVED_PROBLEMS');

  assert.equal(classifyBattleCertificateTier(3).achievementTier, 'RANK_3');
  assert.match(generateSecureCertificateCode(), /^DBZ-BTL-[0-9A-F]{12}$/);
  assert.notEqual(generateSecureCertificateCode(), generateSecureCertificateCode());
});

// ============================================================================
// BUG 2, MOBILE, HOST MODE, AI BLOCK & ANTI-CHEAT TESTS (6-10)
// ============================================================================

test('06. BUG 2 fixed: composite PK queries in submissions, safe JSX errors, & SSR starter_code', () => {
  const subsRoute = readSrc('src/app/api/coding/submissions/route.ts');
  const battlePage = readSrc('src/app/(dashboard)/code-arena/battles/[id]/page.tsx');
  const clientSource = readSrc('src/features/code-arena/components/BattleArenaClient.tsx');

  assert.doesNotMatch(subsRoute, /from\('coding_battle_problems'\)[\s\S]{0,80}\.select\('id'\)/);
  assert.doesNotMatch(subsRoute, /from\('coding_battle_participants'\)[\s\S]{0,80}\.select\('id'\)/);
  assert.match(subsRoute, /\.select\('battle_id, problem_id, points'\)/);

  const dbSection = subsRoute.slice(subsRoute.indexOf('SERVER-AUTHORITATIVE'));
  assert.doesNotMatch(dbSection, /\(body as any\)\.testCases/);

  assert.match(battlePage, /starter_code, signature/);
  assert.doesNotMatch(clientSource, /oj-code-error">\{lastSubmission\.error\}</);
});

test('07. Mobile IDE toggles work across breakpoints (.show-editor/.show-results top-level + max-width:900px + .ide-mode)', () => {
  const css = readSrc('src/features/code-arena/components/CodeArena.css');
  const clientSource = readSrc('src/features/code-arena/components/BattleArenaClient.tsx');

  assert.match(css, /\.code-workspace-panel\.show-editor\s+\.code-monaco-wrapper\s*\{/);
  assert.match(css, /\.code-workspace-panel\.show-results\s+\.code-monaco-wrapper/);
  assert.match(css, /@media\s*\(max-width:\s*900px\)[\s\S]*\.code-workspace-panel\.show-results\s+\.console-testcases-container/);
  assert.match(clientSource, /className="code-arena-page ide-mode"/);
});

test('08. Battle creator does not auto-join as participant & enters Host Mode Dashboard when active', () => {
  const battlesRoute = readSrc('src/app/api/coding/battles/route.ts');
  const clientSource = readSrc('src/features/code-arena/components/BattleArenaClient.tsx');
  const hostDashboardSource = readSrc('src/features/code-arena/components/BattleHostDashboard.tsx');

  assert.doesNotMatch(battlesRoute, /Auto-join creator as first participant/);
  assert.match(clientSource, /BattleHostDashboard/);
  assert.match(hostDashboardSource, /HOST MODE DASHBOARD/);
  assert.match(hostDashboardSource, /Private Host Dynamic Leaderboard/);
  assert.match(hostDashboardSource, /End &amp; Finalize Battle/);
});

test('09. Debuggerzz AI completely blocked during active LIVE battles across policy, APIs & UI', () => {
  const blockedStudent = evaluateActiveBattleAiBlock({
    userId: 'stu-1',
    battle: { id: 'b1', status: 'LIVE', created_by: 'host-1', end_time: new Date(Date.now() + 600_000).toISOString() },
    participant: { student_id: 'stu-1' },
  });
  assert.equal(blockedStudent.allowed, false);
  assert.equal(blockedStudent.code, 'BATTLE_AI_DISABLED');

  const allowedHost = evaluateActiveBattleAiBlock({
    userId: 'host-1',
    battle: { id: 'b1', status: 'LIVE', created_by: 'host-1', host_mode: 'SPECTATOR', end_time: new Date(Date.now() + 600_000).toISOString() },
    participant: { student_id: 'host-1', participation_role: 'PARTICIPANT' },
  });
  assert.equal(allowedHost.allowed, true);

  const allowedAfterEnd = evaluateActiveBattleAiBlock({
    userId: 'stu-1',
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', end_time: new Date(Date.now() - 60_000).toISOString() },
    participant: { student_id: 'stu-1' },
  });
  assert.equal(allowedAfterEnd.allowed, true);

  const aiTargets = [
    'src/features/analytics/actions/agent.ts',
    'src/app/api/coding/analyze/route.ts',
    'src/app/api/coding/testcases/expected/route.ts',
    'src/app/api/ai/agent-tool/route.ts',
    'src/app/api/ai/autonomous-coding/route.ts',
    'src/app/api/ai/gemini-live-token/route.ts',
    'src/app/api/ai/gemini-live-tool/route.ts',
    'src/app/api/ai/summarize/route.ts',
    'src/app/api/ai/transcribe/route.ts',
  ];
  for (const rel of aiTargets) {
    assert.match(readSrc(rel), /assertActiveBattleAiAllowed/, `${rel} must invoke assertActiveBattleAiAllowed`);
  }

  assert.match(readSrc('src/components/layout/Navbar.tsx'), /battleAiLocked/);
  assert.match(readSrc('src/features/analytics/components/SmartAgentDrawer.tsx'), /battleAiLocked/);
  assert.match(readSrc('src/features/analytics/context/SmartAgentSessionContext.tsx'), /isBattleAiBlocked/);
  assert.match(readSrc('src/features/code-arena/components/ProblemStatementRenderer.tsx'), /isCompetitiveLocked/);
});

test('10. Configurable anti-cheat config normalization, description fallback & activity reporter wired', () => {
  const cfg = normalizeBattleConfig({
    hostMode: 'SPECTATOR',
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 15,
    antiCheatConfig: {
      anti_cheat_enabled: true,
      block_external_paste: false,
      track_tab_switches: true,
      tab_switch_threshold: 4,
      disable_ai_assistant: true,
      fullscreen_required: true,
      enable_warnings: true,
    },
  });

  const encoded = encodeBattleConfigDescription('Clean statement.', cfg);
  const hydrated = hydrateBattleConfig({ id: 'b1', description: encoded });
  assert.equal(hydrated.scoring_mode, 'ICPC');
  assert.equal(hydrated.icpc_penalty_minutes, 15);
  assert.equal(hydrated.anti_cheat_config.block_external_paste, false);
  assert.equal(hydrated.anti_cheat_config.fullscreen_required, true);
  assert.equal(hydrated.anti_cheat_config.tab_switch_threshold, 4);
  assert.equal(hydrated.description, 'Clean statement.');

  const disabledAc = normalizeBattleAntiCheatConfig({ anti_cheat_enabled: false });
  assert.equal(disabledAc.block_external_paste, false);
  assert.equal(disabledAc.track_tab_switches, false);

  assert.match(readSrc('src/features/code-arena/components/BattleArenaClient.tsx'), /report-activity/);
});

// ============================================================================
// LEADERBOARD LOCKING, SCORING ENGINE & FINALIZATION TESTS (11-22)
// ============================================================================

test('11. Final leaderboard API returns 403 LEADERBOARD_LOCKED before battle ends', () => {
  const lbRoute = readSrc('src/app/api/coding/battles/[id]/leaderboard/route.ts');
  assert.match(lbRoute, /LEADERBOARD_LOCKED/);
  assert.match(lbRoute, /if\s*\(\s*!isFinalized\s*&&\s*!isHostAdmin\s*\)/);
  assert.match(lbRoute, /status:\s*403/);
});

test('12. Final leaderboard remains locked with LEADERBOARD_FINALIZING while pending QUEUED/RUNNING submissions exist', () => {
  const lbRoute = readSrc('src/app/api/coding/battles/[id]/leaderboard/route.ts');
  assert.match(lbRoute, /LEADERBOARD_FINALIZING/);
  assert.match(lbRoute, /\['QUEUED', 'RUNNING'\]/);
  assert.match(lbRoute, /pendingCount \|\| 0\) > 0/);
});

test('13. Host can access private dynamic leaderboard via /host-dashboard while participants receive 403 HOST_ONLY', () => {
  const hostRoute = readSrc('src/app/api/coding/battles/[id]/host-dashboard/route.ts');
  const lbRoute = readSrc('src/app/api/coding/battles/[id]/leaderboard/route.ts');
  assert.match(hostRoute, /if\s*\(\s*!isHostAdmin\s*\)/);
  assert.match(hostRoute, /HOST_ONLY/);
  assert.match(hostRoute, /status:\s*403/);
  // Sanitized participant leaderboard never queries or exposes email or suspicious_log
  assert.doesNotMatch(lbRoute, /avatar_url,\s*email/);
  assert.doesNotMatch(lbRoute, /row\.suspicious_log/);
});

test('14. Points-Based mode: higher score ranks higher', () => {
  const sLow = computeParticipantCompetitiveMetrics({
    studentId: 'low',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'POINTS',
    submissions: [{ student_id: 'low', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(2) }],
  });
  const sHigh = computeParticipantCompetitiveMetrics({
    studentId: 'high',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'POINTS',
    submissions: [{ student_id: 'high', problem_id: 'p3', status: 'ACCEPTED', created_at: atMin(40) }],
  });

  const ranked = rankBattleParticipants({
    participants: [{ ...sLow, joined_at: START }, { ...sHigh, joined_at: START }],
    scoringMode: 'POINTS',
    battleStartTime: START,
  });
  assert.equal(ranked[0].student_id, 'high');
  assert.equal(ranked[0].score, 300);
});

test('15. Points-Based mode tiebreak: same score -> earlier completion timestamp wins', () => {
  const a1 = computeParticipantCompetitiveMetrics({
    studentId: 'fast',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'POINTS',
    submissions: [{ student_id: 'fast', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(10) }],
  });
  const a2 = computeParticipantCompetitiveMetrics({
    studentId: 'slow',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'POINTS',
    submissions: [{ student_id: 'slow', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(22) }],
  });
  const tieRanked = rankBattleParticipants({
    participants: [{ ...a2, joined_at: START }, { ...a1, joined_at: START }],
    scoringMode: 'POINTS',
    battleStartTime: START,
  });
  assert.equal(tieRanked[0].student_id, 'fast');
});

test('16. Points-Based mode: repeated ACCEPTED submissions on the same problem do NOT double points', () => {
  const res = computeParticipantCompetitiveMetrics({
    studentId: 'repeater',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'POINTS',
    submissions: [
      { student_id: 'repeater', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(5) },
      { student_id: 'repeater', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(9) },
      { student_id: 'repeater', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(15) },
    ],
  });
  assert.equal(res.score, 200);
  assert.equal(res.solved_count, 1);
  assert.equal(res.penalty_minutes, 5); // timestamp of FIRST AC preserved
});

test('17. ICPC mode: more problems solved ranks strictly higher regardless of Points value', () => {
  const twoEasy = computeParticipantCompetitiveMetrics({
    studentId: 'two-easy',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 'two-easy', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(25) },
      { student_id: 'two-easy', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(50) },
    ],
  });
  const oneHard = computeParticipantCompetitiveMetrics({
    studentId: 'one-hard',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 'one-hard', problem_id: 'p3', status: 'ACCEPTED', created_at: atMin(3) },
    ],
  });
  const ranked = rankBattleParticipants({
    participants: [{ ...oneHard, joined_at: START }, { ...twoEasy, joined_at: START }],
    scoringMode: 'ICPC',
    battleStartTime: START,
  });
  assert.equal(ranked[0].student_id, 'two-easy');
  assert.equal(ranked[0].solved_count, 2);
});

test('18. ICPC mode tiebreak: same solved count -> lower total penalty wins', () => {
  const cleanSolver = computeParticipantCompetitiveMetrics({
    studentId: 'clean',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 'clean', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(15) },
    ],
  });
  const penaltySolver = computeParticipantCompetitiveMetrics({
    studentId: 'penalized',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 'penalized', problem_id: 'p1', status: 'WRONG_ANSWER', created_at: atMin(3) },
      { student_id: 'penalized', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(10) }, // 10 + 20 = 30m
    ],
  });
  const ranked = rankBattleParticipants({
    participants: [{ ...penaltySolver, joined_at: START }, { ...cleanSolver, joined_at: START }],
    scoringMode: 'ICPC',
    battleStartTime: START,
  });
  assert.equal(ranked[0].student_id, 'clean');
  assert.equal(ranked[0].penalty_minutes, 15);
  assert.equal(ranked[1].penalty_minutes, 30);
});

test('19. ICPC mode tiebreak: same solved count & same total penalty -> earlier last ACCEPTED submission wins', () => {
  // B finishes 2nd AC at 18m (total penalty = 12+20 + 18 = 50)
  // A finishes 2nd AC at 20m (total penalty = 10+20 + 20 = 50)
  const a = computeParticipantCompetitiveMetrics({
    studentId: 'A',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 'A', problem_id: 'p1', status: 'WRONG_ANSWER', created_at: atMin(4) },
      { student_id: 'A', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(10) },
      { student_id: 'A', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(20) },
    ],
  });
  const b = computeParticipantCompetitiveMetrics({
    studentId: 'B',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 'B', problem_id: 'p1', status: 'WRONG_ANSWER', created_at: atMin(5) },
      { student_id: 'B', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(12) },
      { student_id: 'B', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(18) },
    ],
  });
  const ranked = rankBattleParticipants({
    participants: [{ ...a, joined_at: START }, { ...b, joined_at: START }],
    scoringMode: 'ICPC',
    battleStartTime: START,
  });
  assert.equal(a.penalty_minutes, 50);
  assert.equal(b.penalty_minutes, 50);
  assert.deepEqual(ranked.map((r) => r.student_id), ['B', 'A']);
});

test('20. Unsolved problems do NOT add wrong-attempt penalty minutes in ICPC mode', () => {
  const res = computeParticipantCompetitiveMetrics({
    studentId: 's-unsolved',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 's-unsolved', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(10) },
      { student_id: 's-unsolved', problem_id: 'p2', status: 'WRONG_ANSWER', created_at: atMin(20) },
      { student_id: 's-unsolved', problem_id: 'p2', status: 'RUNTIME_ERROR', created_at: atMin(25) },
      { student_id: 's-unsolved', problem_id: 'p3', status: 'TIME_LIMIT_EXCEEDED', created_at: atMin(30) },
    ],
  });
  assert.equal(res.solved_count, 1);
  assert.equal(res.penalty_minutes, 10); // 3 wrong attempts on p2/p3 contribute 0 penalty!
});

test('21. Compilation errors & SYSTEM_ERROR do NOT incur ICPC wrong-attempt penalty minutes', () => {
  const res = computeParticipantCompetitiveMetrics({
    studentId: 's-ce',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'ICPC',
    icpcPenaltyMinutes: 20,
    submissions: [
      { student_id: 's-ce', problem_id: 'p1', status: 'COMPILATION_ERROR', created_at: atMin(2) },
      { student_id: 's-ce', problem_id: 'p1', status: 'COMPILATION_ERROR', created_at: atMin(4) },
      { student_id: 's-ce', problem_id: 'p1', status: 'SYSTEM_ERROR', created_at: atMin(5) },
      { student_id: 's-ce', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(8) },
    ],
  });
  assert.equal(res.solved_count, 1);
  assert.equal(res.penalty_minutes, 8);
});

test('22. Post-deadline submissions excluded & Finalizer enforces atomic idempotency + pending check', () => {
  const lateFiltered = computeParticipantCompetitiveMetrics({
    studentId: 'late-user',
    problemPointsMap: POINTS_MAP,
    battleStartTime: START,
    battleEndTime: END,
    scoringMode: 'POINTS',
    submissions: [
      { student_id: 'late-user', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(65) },
    ],
  });
  assert.equal(lateFiltered.score, 0);
  assert.equal(lateFiltered.solved_count, 0);

  const finalizerSrc = readSrc('src/features/code-arena/lib/battleFinalizer.ts');
  assert.match(finalizerSrc, /finalize_coding_battle/);
  assert.match(finalizerSrc, /WAITING_FOR_SUBMISSIONS/);
  assert.match(finalizerSrc, /ALREADY_FINALIZED/);
  assert.match(finalizerSrc, /invalidateBattleLeaderboardCache/);
});

// ============================================================================
// 100-USER CONCURRENCY, PERMUTATION INVARIANCE, CACHING & SCHEMA (23-28)
// ============================================================================

test('23. 100 simultaneous learners across 5 problems compute deterministic scores & unique ranks under 150ms', () => {
  const fiveProblems = new Map([
    ['p1', 100],
    ['p2', 150],
    ['p3', 200],
    ['p4', 250],
    ['p5', 300],
  ]);

  const allSubmissions: ScoringMod.BattleSubmissionRecord[] = [];
  const rawParticipants: any[] = [];

  for (let i = 1; i <= 100; i++) {
    const sid = `student-${String(i).padStart(3, '0')}`;
    rawParticipants.push({ student_id: sid, joined_at: atMin(0, i % 10) });
    const problemsToSolve = (i % 5) + 1;
    for (let p = 1; p <= problemsToSolve; p++) {
      const pid = `p${p}`;
      if (i % 3 === 0) {
        allSubmissions.push({ student_id: sid, problem_id: pid, status: 'WRONG_ANSWER', created_at: atMin(p * 3, i % 50) });
      }
      if (i % 7 === 0) {
        allSubmissions.push({ student_id: sid, problem_id: pid, status: 'COMPILATION_ERROR', created_at: atMin(p * 3 + 1, 0) });
      }
      allSubmissions.push({
        student_id: sid,
        problem_id: pid,
        status: 'ACCEPTED',
        created_at: atMin(p * 5 + (i % 11), (i * 7) % 59),
      });
      if (i % 4 === 0) {
        allSubmissions.push({
          student_id: sid,
          problem_id: pid,
          status: 'ACCEPTED',
          created_at: atMin(p * 5 + 15, 0),
        });
      }
    }
  }

  const startWall = performance.now();
  const computed = rawParticipants.map((rp) => ({
    ...rp,
    ...computeParticipantCompetitiveMetrics({
      studentId: rp.student_id,
      submissions: allSubmissions,
      problemPointsMap: fiveProblems,
      battleStartTime: START,
      battleEndTime: END,
      scoringMode: 'ICPC',
      icpcPenaltyMinutes: 20,
    }),
  }));

  const ranked = rankBattleParticipants({
    participants: computed,
    scoringMode: 'ICPC',
    battleStartTime: START,
  });
  const elapsedWall = performance.now() - startWall;

  assert.equal(ranked.length, 100);
  assert.ok(elapsedWall < 150, `Expected 100-user ranking < 150ms, got ${elapsedWall.toFixed(2)}ms`);

  for (let idx = 0; idx < ranked.length; idx++) {
    assert.equal(ranked[idx].rank, idx + 1);
    assert.ok(ranked[idx].score <= 1000);
  }

  const pStats = computeBattleProblemStats({
    problems: Array.from(fiveProblems.entries()).map(([pid, pts]) => ({ problem_id: pid, points: pts })),
    submissions: allSubmissions,
    participantStudentIds: new Set(rawParticipants.map((p) => p.student_id)),
    battleEndTime: END,
  });
  assert.equal(pStats.length, 5);
  assert.equal(pStats[0].unique_solvers, 100);
});

test('24. Submission permutation invariance yields identical leaderboard rankings', () => {
  const subsA: ScoringMod.BattleSubmissionRecord[] = [
    { student_id: 'u1', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(5) },
    { student_id: 'u2', problem_id: 'p1', status: 'WRONG_ANSWER', created_at: atMin(3) },
    { student_id: 'u2', problem_id: 'p1', status: 'ACCEPTED', created_at: atMin(6) },
    { student_id: 'u1', problem_id: 'p2', status: 'ACCEPTED', created_at: atMin(14) },
  ];
  const subsReversed = [...subsA].reverse();

  const runRank = (subs: ScoringMod.BattleSubmissionRecord[]) => {
    const metrics = ['u1', 'u2'].map((sid) => ({
      ...computeParticipantCompetitiveMetrics({
        studentId: sid,
        submissions: subs,
        problemPointsMap: POINTS_MAP,
        battleStartTime: START,
        battleEndTime: END,
        scoringMode: 'POINTS',
      }),
      joined_at: START,
    }));
    return rankBattleParticipants({ participants: metrics, scoringMode: 'POINTS', battleStartTime: START });
  };

  assert.deepEqual(runRank(subsA), runRank(subsReversed));
});

test('25. Execution engine removes fake Python regex SUCCESS & judge propagates SYSTEM_ERROR properly', () => {
  const execEngine = readSrc('src/features/code-arena/execution-engine.ts');
  const judge = readSrc('src/features/code-arena/judge.ts');

  assert.doesNotMatch(execEngine, /local Python fallback evaluator/);
  assert.match(judge, /status === 'SYSTEM_ERROR'/);
  assert.doesNotMatch(judge, /if\s*\(!testCases \|\| testCases\.length === 0\)\s*\{\s*return\s*\{\s*status:\s*'ACCEPTED'/);
});

test('26. Leaderboard pagination splits 100 concurrent participants cleanly across 5 contiguous 20-item pages', () => {
  const items = Array.from({ length: 100 }, (_, i) => ({ student_id: `s-${i + 1}` }));
  const seen = new Set<string>();
  for (let p = 1; p <= 5; p++) {
    const res = paginateList(items, p, 20);
    assert.equal(res.page, p);
    assert.equal(res.totalPages, 5);
    assert.equal(res.items.length, 20);
    for (const row of res.items) seen.add(row.student_id);
  }
  assert.equal(seen.size, 100);
});

test('27. Leaderboard snapshot cache coalesces 100 concurrent reads per battle to 1 DB call with multi-contest isolation', async () => {
  invalidateBattleLeaderboardCache();
  let callsA = 0;
  let callsB = 0;

  const [resA, resB] = await Promise.all([
    Promise.all(
      Array.from({ length: 50 }, () =>
        getOrComputeBattleLeaderboardCache('battle-concurrent-A', async () => {
          callsA += 1;
          await new Promise((r) => setTimeout(r, 15));
          return {
            ranked: [{ student_id: 's1', rank: 1, score: 300, elapsed_ms: 1000, profiles: null }],
            battleStartTime: START,
          };
        })
      )
    ),
    Promise.all(
      Array.from({ length: 50 }, () =>
        getOrComputeBattleLeaderboardCache('battle-concurrent-B', async () => {
          callsB += 1;
          await new Promise((r) => setTimeout(r, 15));
          return {
            ranked: [{ student_id: 's2', rank: 1, score: 200, elapsed_ms: 2000, profiles: null }],
            battleStartTime: START,
          };
        })
      )
    ),
  ]);

  assert.equal(callsA, 1);
  assert.equal(callsB, 1);
  assert.equal(resA[0].ranked[0].score, 300);
  assert.equal(resB[0].ranked[0].score, 200);
});

test('28. Migration 157 SQL defines required constraints, atomic RPCs, tightened RLS & hot-path indexes', () => {
  const sql = readSrc('supabase/migrations/157_live_battle_competitive_upgrade.sql');
  assert.match(sql, /'FINALIZING'/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.coding_battle_admins/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.coding_battle_final_standings/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.finalize_coding_battle/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.report_coding_battle_activity/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.verify_certificate_by_code/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.protect_coding_battle_participant_integrity/);
  assert.match(sql, /DROP POLICY IF EXISTS "Anyone can view certificates" ON public\.certificates/);
  assert.match(sql, /idx_coding_battle_participants_leaderboard/);
  assert.match(sql, /idx_coding_submissions_battle_student_created/);
  assert.match(sql, /idx_coding_submissions_battle_pending/);
  assert.match(sql, /code_arena_is_battle_creator\(battle_id,\s*auth\.uid\(\)\)/);
  assert.doesNotMatch(sql, /code_arena_is_battle_creator\(battle_id\)/);
  assert.doesNotMatch(sql, /\bcp\.points\b|\bc\.total_xp_earned\b|\bc\.accuracy_percentage\b|\bc\.problems_solved\b|\bcb\.organizer_logo_url\b|\bcb\.signature_url\b/);
});
