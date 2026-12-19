/**
 * tests/battle-realtime.test.ts
 * Verifies Supabase Realtime architecture for Debuggerzz Live Battle:
 * - Migration 158 publication idempotency, REPLICA IDENTITY FULL, SELECT grants, and non-recursive RLS
 * - Zero FastAPI / Render Transaction Pooler / DATABASE_URL changes
 * - Strict peer isolation in classifyArenaRealtimeEvent before COMPLETED
 * - 50-100 user burst coalescing in createDebouncedRealtimeTrigger
 * - Host-only endpoint refresh & fallback polling intervals
 *
 * Run with: node --experimental-strip-types --test tests/battle-realtime.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type * as BattleRealtimeMod from '../src/features/code-arena/lib/battleRealtime';

const {
  classifyArenaRealtimeEvent,
  createDebouncedRealtimeTrigger,
  resolveRealtimeFallbackPollMs,
} = (await import(
  new URL('../src/features/code-arena/lib/battleRealtime.ts', import.meta.url).href
)) as typeof BattleRealtimeMod;

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

test('01. Migration 158 configures Realtime publication idempotently without touching pooler or exposing unsafe grants', () => {
  const sql = readSrc('supabase/migrations/158_live_battle_realtime_hardening.sql');

  assert.match(sql, /ALTER TABLE public\.coding_battles REPLICA IDENTITY FULL/);
  assert.match(sql, /ALTER TABLE public\.coding_battle_participants REPLICA IDENTITY FULL/);
  assert.match(sql, /ALTER TABLE public\.coding_submissions REPLICA IDENTITY FULL/);
  assert.match(sql, /ALTER TABLE public\.coding_battle_final_standings REPLICA IDENTITY FULL/);

  assert.match(sql, /pg_publication_tables/);
  assert.match(sql, /supabase_realtime/);
  assert.match(sql, /'coding_battles'/);
  assert.match(sql, /'coding_battle_final_standings'/);

  assert.match(sql, /GRANT SELECT ON public\.coding_battles TO authenticated/);
  assert.match(sql, /GRANT SELECT ON public\.coding_battle_participants TO authenticated/);
  assert.match(sql, /GRANT SELECT ON public\.coding_submissions TO authenticated/);
  assert.doesNotMatch(sql, /GRANT\s+(ALL|INSERT|UPDATE|DELETE)\s+ON\s+public\.coding_/i);

  // Non-recursive RLS helper breaks coding_battles <-> coding_battle_participants cycle while preserving 087 param names
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.code_arena_is_battle_participant\(battle_uuid UUID, student_uuid UUID\)/);
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /public\.code_arena_is_battle_participant\(id,\s*auth\.uid\(\)\)/);
});

test('02. Realtime hooks and components stay completely independent from FastAPI DATABASE_URL and never expose service role', () => {
  const hookSrc = readSrc('src/features/code-arena/hooks/useBattleRealtime.ts');
  const hostSrc = readSrc('src/features/code-arena/components/BattleHostDashboard.tsx');
  const arenaSrc = readSrc('src/features/code-arena/components/BattleArenaClient.tsx');
  const battleRouteSrc = readSrc('src/app/api/coding/battles/[id]/route.ts');

  for (const src of [hookSrc, hostSrc, arenaSrc]) {
    assert.doesNotMatch(src, /SUPABASE_SERVICE_ROLE_KEY/);
    assert.doesNotMatch(src, /DATABASE_URL/);
    assert.doesNotMatch(src, /pooler|postgres:\/\//i);
  }

  assert.match(hookSrc, /useBattleHostRealtime/);
  assert.match(hookSrc, /useBattleArenaRealtime/);
  assert.match(hostSrc, /useBattleHostRealtime/);
  assert.match(hostSrc, /\/api\/coding\/battles\/\$\{initialBattle\.id\}\/host-dashboard/);
  assert.match(arenaSrc, /useBattleArenaRealtime/);

  // ?light=1 returns strictly user's own participant row when present
  assert.match(battleRouteSrc, /\.eq\('student_id',\s*user\.id\)/);
});

test('03. classifyArenaRealtimeEvent prevents peer score/submission leaks during LIVE/FINALIZING battles', () => {
  const battleId = 'battle-live-1';
  const me = 'student-me';
  const peer = 'student-peer';

  // Peer submission event MUST NOT trigger anything on participant client
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_submissions',
        newRow: { id: 's1', battle_id: battleId, student_id: peer, status: 'ACCEPTED' },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'LIVE',
      isHost: false,
    }),
    []
  );

  // Own submission event triggers own submission refresh
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_submissions',
        newRow: { id: 's2', battle_id: battleId, student_id: me, status: 'ACCEPTED' },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'LIVE',
      isHost: false,
    }),
    ['own_submission']
  );

  // Peer participant row update during LIVE MUST NOT unlock leaderboard for student
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_battle_participants',
        newRow: { battle_id: battleId, student_id: peer, score: 300 },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'LIVE',
      isHost: false,
    }),
    []
  );

  // Own participant row triggers ONLY own participant refresh during LIVE
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_battle_participants',
        newRow: { battle_id: battleId, student_id: me, score: 100 },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'LIVE',
      isHost: false,
    }),
    ['own_participant']
  );

  // Premature final standings row ignored before COMPLETED for non-hosts
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_battle_final_standings',
        newRow: { battle_id: battleId, student_id: peer, rank: 1 },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'FINALIZING',
      isHost: false,
    }),
    []
  );

  // Unrelated battle ignored
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_battles',
        newRow: { id: 'other-battle', status: 'LIVE' },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'LOBBY',
      isHost: false,
    }),
    []
  );

  // Battle start transition wakes Lobby immediately
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_battles',
        newRow: { id: battleId, status: 'LIVE' },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'LOBBY',
      isHost: false,
    }),
    ['battle_state']
  );

  // Battle COMPLETED transition wakes arena & unlocks final standings fetch
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_battles',
        newRow: { id: battleId, status: 'COMPLETED', finalized_at: '2026-12-07T15:00:00Z' },
      },
      battleId,
      currentUserId: me,
      battleStatus: 'FINALIZING',
      isHost: false,
    }),
    ['battle_state', 'standings_unlocked']
  );

  // Host in LOBBY sees new participant join notification cleanly
  assert.deepEqual(
    classifyArenaRealtimeEvent({
      envelope: {
        table: 'coding_battle_participants',
        newRow: { battle_id: battleId, student_id: peer },
      },
      battleId,
      currentUserId: 'host-1',
      battleStatus: 'LOBBY',
      isHost: true,
    }),
    ['standings_unlocked']
  );
});

test('04. createDebouncedRealtimeTrigger coalesces 100 burst events cleanly and cancels on unmount', async () => {
  let calls = 0;
  const coalescer = createDebouncedRealtimeTrigger(() => {
    calls++;
  }, 40);

  for (let i = 0; i < 100; i++) {
    coalescer.trigger();
  }

  await new Promise((r) => setTimeout(r, 120));
  assert.ok(calls >= 1 && calls <= 2, `Expected 100 burst updates to coalesce to 1-2 refreshes, got ${calls}`);

  const beforeCancel = calls;
  coalescer.trigger();
  coalescer.cancel();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(calls, beforeCancel, 'cancel() must abort any pending scheduled refresh on unmount');
});

test('05. Adaptive polling interval throttles reconciliation when Realtime WebSocket is live', () => {
  assert.equal(resolveRealtimeFallbackPollMs('live', 'host'), 20_000);
  assert.equal(resolveRealtimeFallbackPollMs('fallback', 'host'), 5_000);
  assert.equal(resolveRealtimeFallbackPollMs('connecting', 'host'), 5_000);
  assert.equal(resolveRealtimeFallbackPollMs('live', 'arena'), 25_000);
  assert.equal(resolveRealtimeFallbackPollMs('fallback', 'arena'), 10_000);
});

