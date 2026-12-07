/**
 * tests/battle-ux-hardening.test.ts
 * Comprehensive verification of Debuggerzz Live Battle UX hardening:
 * 1. Participant Leave Battle API, double-click safety, & participant-only isolation
 * 2. Battle start/end/leave transitions without stale state ping-pong
 * 3. Realtime channel stability & duplicate event deduplication
 * 4. Polling + Realtime latest-request sequence guard (no stale overwrites)
 * 5. Anti-cheat banner above-header placement & zero-layout-shift styling
 * 6. Debuggerzz AI lock across LIVE + FINALIZING (frontend, keyboard, & backend)
 * 7. AI restoration cleanly after leaving or battle completion
 * 8. Server-authoritative anti-cheat thresholds & deduplication
 * 9. Clear distinction between CLEAN, WARNING, FLAGGED, & DISQUALIFIED (no auto-DQ on blur)
 * 10. Mobile responsive header tabs, Leave Battle button, & warning layout
 *
 * Run with: node --experimental-strip-types --test tests/battle-ux-hardening.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type * as StateMachineMod from '../src/features/code-arena/lib/battleStateMachine';
import type * as AntiCheatMod from '../src/features/code-arena/lib/battleAntiCheat';
import type * as BattleConfigMod from '../src/features/code-arena/lib/battleConfig';

const {
  isMonotonicBattleStatusTransition,
  mergeMonotonicBattleState,
  createLatestRequestGuard,
  createEventDeduper,
  isActiveParticipatingBattleStatus,
} = (await import(
  new URL('../src/features/code-arena/lib/battleStateMachine.ts', import.meta.url).href
)) as typeof StateMachineMod;

const {
  mapAntiCheatEventType,
  isAntiCheatEventEnabledForConfig,
  createViolationBurstDeduper,
  deriveParticipantAntiCheatStatus,
  DISQUALIFIED_LOG_PREFIX,
} = (await import(
  new URL('../src/features/code-arena/lib/battleAntiCheat.ts', import.meta.url).href
)) as typeof AntiCheatMod;

const { evaluateActiveBattleAiBlock, normalizeBattleAntiCheatConfig } = (await import(
  new URL('../src/features/code-arena/lib/battleConfig.ts', import.meta.url).href
)) as typeof BattleConfigMod;

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

test('01. Leave Battle route isolates single participant deletion, preserves battle/peers, and supports idempotency', () => {
  const leaveRoute = readSrc('src/app/api/coding/battles/[id]/leave/route.ts');

  assert.match(leaveRoute, /from\('coding_battle_participants'\)\s*\.\s*delete\(\)\s*\.eq\('battle_id', battleId\)\s*\.eq\('student_id', user\.id\)/);
  assert.doesNotMatch(leaveRoute, /from\('coding_battles'\)\s*\.\s*(update|delete)/);
  assert.match(leaveRoute, /alreadyLeft:\s*true/);
  assert.match(leaveRoute, /invalidateBattleLeaderboardCache\(battleId\)/);
  assert.match(leaveRoute, /invalidateBattleAiGuardCache\(user\.id\)/);
  assert.match(leaveRoute, /battle\.status === 'COMPLETED' \|\| battle\.status === 'CANCELLED'/);
});

test('02. Leave Battle confirmation modal and double-click guard exist across Arena and Lobby', () => {
  const modalSrc = readSrc('src/features/code-arena/components/LeaveBattleConfirmModal.tsx');
  const arenaSrc = readSrc('src/features/code-arena/components/BattleArenaClient.tsx');
  const lobbySrc = readSrc('src/features/code-arena/components/BattleLobby.tsx');

  assert.match(modalSrc, /Are you sure you want to leave this battle\?/);
  assert.match(modalSrc, /disabled=\{isLeaving\}/);
  assert.match(arenaSrc, /data-testid="leave-battle-btn"/);
  assert.match(arenaSrc, /leaveInFlightRef\.current \|\| isLeaving/);
  assert.match(arenaSrc, /router\.replace\('\/code-arena'\)/);
  assert.match(lobbySrc, /data-testid="lobby-leave-battle-btn"/);
  assert.doesNotMatch(lobbySrc, /window\.location\.reload\(\)/);
});

test('03. Monotonic state machine blocks stale FINALIZING->LIVE and COMPLETED->LIVE reversals while allowing real extensions', () => {
  const pastEnd = '2026-12-07T10:00:00.000Z';
  const nowAfterEnd = '2026-12-07T10:01:00.000Z';
  const extendedEnd = '2026-12-07T10:30:00.000Z';

  // Forward progression works cleanly
  assert.equal(
    isMonotonicBattleStatusTransition({ currentStatus: 'LOBBY', nextStatus: 'LIVE' }),
    true
  );
  assert.equal(
    isMonotonicBattleStatusTransition({ currentStatus: 'LIVE', nextStatus: 'FINALIZING' }),
    true
  );
  assert.equal(
    isMonotonicBattleStatusTransition({ currentStatus: 'FINALIZING', nextStatus: 'COMPLETED' }),
    true
  );

  // Stale poll claiming LIVE after client entered FINALIZING with expired end_time MUST be rejected
  assert.equal(
    isMonotonicBattleStatusTransition({
      currentStatus: 'FINALIZING',
      nextStatus: 'LIVE',
      nextEndTime: pastEnd,
      serverNowIso: nowAfterEnd,
    }),
    false
  );

  // Genuine host extension into future is permitted
  assert.equal(
    isMonotonicBattleStatusTransition({
      currentStatus: 'FINALIZING',
      nextStatus: 'LIVE',
      nextEndTime: extendedEnd,
      serverNowIso: nowAfterEnd,
    }),
    true
  );

  // COMPLETED is strictly terminal
  assert.equal(
    isMonotonicBattleStatusTransition({
      currentStatus: 'COMPLETED',
      nextStatus: 'FINALIZING',
    }),
    false
  );

  const prev = {
    id: 'b1',
    status: 'FINALIZING',
    end_time: pastEnd,
    coding_battle_problems: [{ id: 'p1' }],
  };
  const staleRes = mergeMonotonicBattleState(
    prev,
    { id: 'b1', status: 'LIVE', end_time: pastEnd },
    nowAfterEnd
  );
  assert.equal(staleRes.rejectedStale, true);
  assert.equal(staleRes.changed, false);
  assert.equal(staleRes.battle.status, 'FINALIZING');

  // Identical payload yields changed: false to avoid spurious rerenders
  const noopRes = mergeMonotonicBattleState(prev, { id: 'b1', status: 'FINALIZING', end_time: pastEnd }, nowAfterEnd);
  assert.equal(noopRes.changed, false);
  assert.equal(noopRes.battle, prev);
});

test('04. Latest-request guard and event deduper prevent out-of-order poll overwrites and duplicate bursts', () => {
  const guard = createLatestRequestGuard();
  const s1 = guard.nextSeq();
  const s2 = guard.nextSeq();

  assert.equal(guard.isCurrent(s1), false);
  assert.equal(guard.isCurrent(s2), true);

  guard.invalidateAll();
  assert.equal(guard.isCurrent(s2), false);

  const deduper = createEventDeduper(1000);
  assert.equal(deduper.shouldProcess('coding_battles:UPDATE:b1:LIVE', 1000), true);
  assert.equal(deduper.shouldProcess('coding_battles:UPDATE:b1:LIVE', 1400), false);
  assert.equal(deduper.shouldProcess('coding_battles:UPDATE:b1:LIVE', 2200), true);

  const rtHook = readSrc('src/features/code-arena/hooks/useBattleRealtime.ts');
  assert.match(rtHook, /battleStatusRef/);
  assert.match(rtHook, /createEventDeduper/);
  assert.match(rtHook, /\[battleId, currentUserId, isTerminal, isHost\]/);
});

test('05. Debuggerzz AI stays strictly locked across LIVE and FINALIZING and restores on leave or COMPLETED', () => {
  const futureEnd = new Date(Date.now() + 300_000).toISOString();
  const pastEnd = new Date(Date.now() - 10_000).toISOString();

  assert.equal(isActiveParticipatingBattleStatus('LIVE'), true);
  assert.equal(isActiveParticipatingBattleStatus('FINALIZING'), true);
  assert.equal(isActiveParticipatingBattleStatus('COMPLETED'), false);

  const blockedLive = evaluateActiveBattleAiBlock({
    userId: 'stu-1',
    battle: { id: 'b1', status: 'LIVE', created_by: 'host-1', end_time: futureEnd },
    participant: { student_id: 'stu-1' },
  });
  assert.equal(blockedLive.allowed, false);
  assert.equal(blockedLive.code, 'BATTLE_AI_DISABLED');

  const blockedFinalizing = evaluateActiveBattleAiBlock({
    userId: 'stu-1',
    battle: { id: 'b1', status: 'FINALIZING', created_by: 'host-1', end_time: pastEnd },
    participant: { student_id: 'stu-1' },
  });
  assert.equal(blockedFinalizing.allowed, false);
  assert.equal(blockedFinalizing.code, 'BATTLE_AI_DISABLED');

  const allowedCompleted = evaluateActiveBattleAiBlock({
    userId: 'stu-1',
    battle: { id: 'b1', status: 'COMPLETED', created_by: 'host-1', end_time: pastEnd },
    participant: { student_id: 'stu-1' },
  });
  assert.equal(allowedCompleted.allowed, true);

  // Left participant has null participant record -> allowed immediately
  const allowedAfterLeave = evaluateActiveBattleAiBlock({
    userId: 'stu-1',
    battle: { id: 'b1', status: 'LIVE', created_by: 'host-1', end_time: futureEnd },
    participant: null,
  });
  assert.equal(allowedAfterLeave.allowed, true);

  const aiGuardSrc = readSrc('src/features/code-arena/lib/battleAiGuard.ts');
  assert.match(aiGuardSrc, /\.in\('coding_battles\.status',\s*\['LIVE',\s*'FINALIZING'\]\)/);
  assert.match(aiGuardSrc, /key\.startsWith\(prefix\)/);

  const navbarSrc = readSrc('src/components/layout/Navbar.tsx');
  assert.match(navbarSrc, /Debuggerzz AI is disabled during live battles\./);
  assert.match(navbarSrc, /<Lock\s+size=\{14\}/);
  assert.match(navbarSrc, /disabled=\{battleAiLocked\}/);

  const sessionCtx = readSrc('src/features/analytics/context/SmartAgentSessionContext.tsx');
  assert.match(sessionCtx, /if \(checkBlocked\(\)\)/);
  assert.match(sessionCtx, /handleRestrictedShortcut/);
});

test('06. Anti-cheat banner renders above header without navbar overlap and avoids layout shift', () => {
  const arenaSrc = readSrc('src/features/code-arena/components/BattleArenaClient.tsx');
  const cssSrc = readSrc('src/features/code-arena/components/CodeArena.css');

  const bannerIdx = arenaSrc.indexOf('data-testid="battle-anticheat-banner"');
  const headerIdx = arenaSrc.indexOf('<header className="code-arena-header-compact">');
  assert(bannerIdx !== -1 && headerIdx !== -1 && bannerIdx < headerIdx, 'Banner slot renders directly above compact battle header');
  assert.doesNotMatch(arenaSrc, /top:\s*'20px'[\s\S]*?zIndex:\s*10000/);

  assert.match(cssSrc, /\.battle-anticheat-banner-slot\s*\{[\s\S]*?min-height:\s*40px/);
  assert.match(cssSrc, /@media screen and \(max-width:\s*768px\)[\s\S]*?\.code-arena-leave-btn/);
});

test('07. Server anti-cheat coalesces duplicate bursts, ignores disabled settings, and never auto-disqualifies on browser events', () => {
  const deduper = createViolationBurstDeduper(2000);

  // Single Alt+Tab triggers tab_switch + blur almost simultaneously -> only 1 recorded
  assert.equal(deduper.shouldRecord({ eventType: 'TAB_SWITCH', eventId: 'e1', nowMs: 1000 }).allowed, true);
  assert.equal(deduper.shouldRecord({ eventType: 'FOCUS_LOSS', eventId: 'e2', nowMs: 1150 }).allowed, false);
  // Retrying same eventId even later is rejected
  assert.equal(deduper.shouldRecord({ eventType: 'TAB_SWITCH', eventId: 'e1', nowMs: 5000 }).allowed, false);

  // F12 opens DevTools and blurs window -> blur within window coalesced into single devtools burst
  const d2 = createViolationBurstDeduper(2000);
  assert.equal(d2.shouldRecord({ eventType: 'DEVTOOLS', eventId: 'd1', nowMs: 1000 }).allowed, true);
  assert.equal(d2.shouldRecord({ eventType: 'FOCUS_LOSS', eventId: 'd2', nowMs: 1200 }).allowed, false);

  const acConfig = normalizeBattleAntiCheatConfig({
    anti_cheat_enabled: true,
    block_external_paste: false,
    track_tab_switches: true,
    tab_switch_threshold: 4,
    fullscreen_required: false,
  });
  assert.equal(isAntiCheatEventEnabledForConfig('PASTE', acConfig), false);
  assert.equal(isAntiCheatEventEnabledForConfig('TAB_SWITCH', acConfig), true);
  assert.equal(isAntiCheatEventEnabledForConfig('FULLSCREEN_EXIT', acConfig), false);

  // Clear -> Warning -> Flagged progression NEVER auto-sets DISQUALIFIED
  const warningSummary = deriveParticipantAntiCheatStatus({
    participant: { tab_switch_count: 2, focus_loss_count: 1, is_flagged: false },
    config: acConfig,
  });
  assert.equal(warningSummary.status, 'WARNING');
  assert.equal(warningSummary.totalViolations, 3);
  assert.equal(warningSummary.isFlagged, false);
  assert.equal(warningSummary.isDisqualified, false);

  const flaggedSummary = deriveParticipantAntiCheatStatus({
    participant: { tab_switch_count: 3, focus_loss_count: 1, is_flagged: true },
    config: acConfig,
  });
  assert.equal(flaggedSummary.status, 'FLAGGED');
  assert.equal(flaggedSummary.isFlagged, true);
  assert.equal(flaggedSummary.isDisqualified, false);

  // Explicit host disqualification sets DISQUALIFIED
  const dqSummary = deriveParticipantAntiCheatStatus({
    participant: {
      tab_switch_count: 4,
      is_flagged: true,
      suspicious_log: [`[2026-12-07T10:15:00.000Z] ${DISQUALIFIED_LOG_PREFIX}: Host disqualified`],
    },
    config: acConfig,
  });
  assert.equal(dqSummary.status, 'DISQUALIFIED');
  assert.equal(dqSummary.isDisqualified, true);
  assert.equal(mapAntiCheatEventType('tab_switch'), 'TAB_SWITCH');
});

test('08. Report activity and host moderation routes enforce authentication, host role, and server-side state', () => {
  const reportRoute = readSrc('src/app/api/coding/battles/[id]/report-activity/route.ts');
  const hostRoute = readSrc('src/app/api/coding/battles/[id]/host-dashboard/route.ts');
  const dqRoute = readSrc('src/app/api/coding/battles/[id]/disqualify/route.ts');
  const hostComp = readSrc('src/features/code-arena/components/BattleHostDashboard.tsx');

  assert.match(reportRoute, /createViolationBurstDeduper/);
  assert.match(reportRoute, /deriveParticipantAntiCheatStatus/);
  assert.match(hostRoute, /deriveParticipantAntiCheatStatus/);
  assert.match(dqRoute, /isExplicitBattleHostOrAdmin/);
  assert.match(dqRoute, /DISQUALIFIED_LOG_PREFIX/);
  assert.match(hostComp, /DISQUALIFIED/);
  assert.match(hostComp, /FLAGGED \(/);
  assert.match(hostComp, /WARNING \(/);
});

test('09. Leaderboard moves accordion chevron to right side with grid-row accordion animation', () => {
  const lbTsx = readSrc('src/features/leaderboard/components/LeaderboardTable.tsx');
  const lbCss = readSrc('src/features/leaderboard/components/Leaderboard.css');

  const colRankBlock = lbTsx.match(/<div className="col-rank">([\s\S]*?)<\/div>/)?.[1] || '';
  assert.doesNotMatch(colRankBlock, /mobile-accordion-btn/, 'Chevron toggle must be removed from left .col-rank column');

  const rowBlock = lbTsx.match(/className=\{`leaderboard-row[\s\S]*?mobile-accordion-panel/)?.[0] || '';
  const xpIdx = rowBlock.indexOf('className="col-xp');
  const btnIdx = rowBlock.indexOf('mobile-accordion-btn');
  assert(xpIdx !== -1 && btnIdx > xpIdx, 'Chevron toggle button must sit on the right end of .leaderboard-row');

  assert.match(lbCss, /\.mobile-accordion-panel\s*\{[\s\S]*?grid-template-rows:\s*0fr/);
  assert.match(lbCss, /\.mobile-accordion-panel\.is-open\s*\{[\s\S]*?grid-template-rows:\s*1fr/);
  assert.match(lbCss, /\.mobile-accordion-btn\.is-open\s+\.mobile-accordion-chevron\s*\{[\s\S]*?rotate\(-90deg\)/);
});

test('10. Code Arena mobile CSS resets column flex-basis gaps, supports 320px-480px widths cleanly, and clears bottom nav', () => {
  const css = readSrc('src/features/code-arena/components/CodeArena.css');

  assert.match(css, /\.arena-heading-group\s*\{[\s\S]*?flex:\s*0\s+0\s+auto/);
  assert.match(css, /\.invitation-left\s*\{[\s\S]*?flex:\s*0\s+0\s+auto/);
  assert.match(css, /\.invitation-input-row\s*\{[\s\S]*?flex:\s*0\s+0\s+auto/);
  assert.match(css, /@media screen and \(max-width:\s*480px\)/);
  assert.match(css, /@media screen and \(max-width:\s*360px\)/);
  assert.match(css, /calc\(8[48]px\s*\+\s*env\(safe-area-inset-bottom/);
});


