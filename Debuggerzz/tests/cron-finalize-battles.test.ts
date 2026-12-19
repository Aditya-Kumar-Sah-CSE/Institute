/**
 * tests/cron-finalize-battles.test.ts
 * Verifies free GitHub Actions cron migration for expired Live Battle finalization:
 * - vercel.json removes sub-daily finalize-battles cron while preserving daily crons & API endpoint
 * - .github/workflows/finalize-battles.yml configures every-5-minute schedule, workflow_dispatch, Bearer auth, secret masking, and retries
 * - isValidCronAuthorization validates CRON_SECRET safely
 * - runFinalizeBattlesCron discovers & idempotently finalizes expired LIVE / FINALIZING battles,
 *   defers when submissions are QUEUED/RUNNING, handles timeouts, and reports per-battle failures cleanly.
 *
 * Run with: node --experimental-strip-types --test tests/cron-finalize-battles.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type * as CronFinalizeMod from '../src/features/code-arena/lib/cronFinalizeBattles';
import type * as ScoringMod from '../src/features/code-arena/lib/scoringEngine';

const {
  isValidCronAuthorization,
  runFinalizeBattlesCron,
} = (await import(
  new URL('../src/features/code-arena/lib/cronFinalizeBattles.ts', import.meta.url).href
)) as typeof CronFinalizeMod;

const {
  computeParticipantCompetitiveMetrics,
  rankBattleParticipants,
} = (await import(
  new URL('../src/features/code-arena/lib/scoringEngine.ts', import.meta.url).href
)) as typeof ScoringMod;

interface MockBattleRow {
  id: string;
  status: string;
  start_time: string;
  end_time: string;
  finalized_at: string | null;
  finalizing_started_at: string | null;
  scoring_mode: 'POINTS' | 'ICPC';
  icpc_penalty_minutes: number;
}

interface MockSubmissionRow {
  id: string;
  battle_id: string;
  student_id: string;
  problem_id: string;
  status: string;
  created_at: string;
}

interface MockParticipantRow {
  battle_id: string;
  student_id: string;
  joined_at: string;
  finished_at: string | null;
  is_flagged: boolean;
  participation_role: string;
  score: number;
  rank: number | null;
  solved_count: number;
}

function createInMemoryCronDb(seed: {
  battles: MockBattleRow[];
  problems?: Array<{ battle_id: string; problem_id: string; points: number }>;
  participants?: MockParticipantRow[];
  submissions?: MockSubmissionRow[];
  forceRpcMissing?: boolean;
  throwOnBattleId?: string;
}) {
  const state = {
    battles: seed.battles.map((b) => ({ ...b })),
    problems: (seed.problems || []).map((p) => ({ ...p })),
    participants: (seed.participants || []).map((p) => ({ ...p })),
    submissions: (seed.submissions || []).map((s) => ({ ...s })),
  };

  let capturedOrFilter = '';

  const adminClient = {
    async rpc(fnName: string, params: Record<string, any>) {
      if (fnName === 'finalize_coding_battle') {
        if (seed.throwOnBattleId && params.p_battle_id === seed.throwOnBattleId) {
          throw new Error('Simulated transient DB error');
        }
        if (seed.forceRpcMissing) {
          return { data: null, error: { code: 'PGRST202', message: 'function finalize_coding_battle does not exist' } };
        }
        const battle = state.battles.find((b) => b.id === params.p_battle_id);
        if (!battle) return { data: 'NOT_FOUND', error: null };
        if (battle.status === 'COMPLETED' && battle.finalized_at) {
          return { data: 'ALREADY_FINALIZED', error: null };
        }
        const pending = state.submissions.filter(
          (s) => s.battle_id === battle.id && (s.status === 'QUEUED' || s.status === 'RUNNING')
        );
        if (pending.length > 0 && !params.p_force_timeout) {
          battle.status = 'FINALIZING';
          battle.finalizing_started_at = battle.finalizing_started_at || new Date().toISOString();
          return { data: 'WAITING_FOR_SUBMISSIONS', error: null };
        }
        battle.status = 'COMPLETED';
        battle.finalized_at = new Date().toISOString();
        return { data: 'FINALIZED', error: null };
      }
      return { data: null, error: { message: `Unexpected rpc ${fnName}` } };
    },
    from(table: string) {
      const filters: Array<(row: any) => boolean> = [];
      let orExpr = '';
      let maxRows = 1000;
      let orderField: string | null = null;
      let orderAsc = true;
      let op: 'select' | 'update' = 'select';
      let updatePayload: Record<string, any> | null = null;

      const execute = async () => {
        const rows =
          table === 'coding_battles'
            ? state.battles
            : table === 'coding_battle_problems'
              ? state.problems
              : table === 'coding_battle_participants'
                ? state.participants
                : table === 'coding_submissions'
                  ? state.submissions
                  : [];

        const matches = (row: any) => {
          if (!filters.every((fn) => fn(row))) return false;
          if (!orExpr) return true;
          const m = orExpr.match(/status\.eq\.FINALIZING,and\(status\.eq\.LIVE,end_time\.lte\.([^)]+)\)/);
          if (m) {
            const cutoff = Date.parse(m[1]);
            return row.status === 'FINALIZING' || (row.status === 'LIVE' && Date.parse(row.end_time) <= cutoff);
          }
          return true;
        };

        if (op === 'update' && updatePayload) {
          for (const row of rows) {
            if (matches(row)) Object.assign(row, updatePayload);
          }
          return { data: null, error: null };
        }

        let matched = rows.filter(matches);
        if (orderField) {
          matched = [...matched].sort((a: any, b: any) => {
            const diff = String(a[orderField!] || '').localeCompare(String(b[orderField!] || ''));
            return orderAsc ? diff : -diff;
          });
        }
        return { data: matched.slice(0, maxRows), error: null };
      };

      const builder: any = {
        select() {
          op = 'select';
          return builder;
        },
        update(payload: Record<string, any>) {
          op = 'update';
          updatePayload = payload;
          return builder;
        },
        eq(col: string, val: any) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        neq(col: string, val: any) {
          filters.push((r) => r[col] !== val);
          return builder;
        },
        lte(col: string, val: any) {
          const valMs = Date.parse(String(val));
          filters.push((r) => (Number.isFinite(valMs) ? Date.parse(String(r[col])) <= valMs : r[col] <= val));
          return builder;
        },
        in(col: string, vals: any[]) {
          const set = new Set(vals);
          filters.push((r) => set.has(r[col]));
          return builder;
        },
        or(expr: string) {
          orExpr = expr;
          capturedOrFilter = expr;
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderField = col;
          orderAsc = opts?.ascending !== false;
          return builder;
        },
        limit(n: number) {
          maxRows = n;
          return builder;
        },
        async maybeSingle() {
          const res = await execute();
          return { data: res.data?.[0] || null, error: null };
        },
        then(onFulfilled: any, onRejected: any) {
          return execute().then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
  };

  const createFinalizer = () => async ({
    adminClient: client,
    battleId,
    forceTimeout = false,
  }: {
    adminClient: any;
    battleId: string;
    forceTimeout?: boolean;
  }) => {
    const rpcRes = await client.rpc('finalize_coding_battle', {
      p_battle_id: battleId,
      p_force_timeout: forceTimeout,
    });
    if (!rpcRes.error && rpcRes.data) {
      const outcome = String(rpcRes.data) as any;
      return {
        outcome,
        pendingCount: outcome === 'WAITING_FOR_SUBMISSIONS' ? 1 : 0,
        status: outcome === 'FINALIZED' || outcome === 'ALREADY_FINALIZED' ? 'COMPLETED' : 'FINALIZING',
      };
    }

    const battle = state.battles.find((b) => b.id === battleId);
    if (!battle) return { outcome: 'NOT_FOUND' as const, pendingCount: 0, status: 'NOT_FOUND' };
    if (battle.status === 'COMPLETED' && battle.finalized_at) {
      return { outcome: 'ALREADY_FINALIZED' as const, pendingCount: 0, status: 'COMPLETED' };
    }
    const subs = state.submissions.filter((s) => s.battle_id === battleId);
    const pending = subs.filter((s) => s.status === 'QUEUED' || s.status === 'RUNNING');
    if (pending.length > 0 && !forceTimeout) {
      battle.status = 'FINALIZING';
      battle.finalizing_started_at = battle.finalizing_started_at || new Date().toISOString();
      return { outcome: 'WAITING_FOR_SUBMISSIONS' as const, pendingCount: pending.length, status: 'FINALIZING' };
    }

    const pointsMap = new Map(
      state.problems.filter((p) => p.battle_id === battleId).map((p) => [p.problem_id, p.points])
    );
    const parts = state.participants.filter((p) => p.battle_id === battleId);
    const enriched = parts.map((p) => ({
      ...p,
      ...computeParticipantCompetitiveMetrics({
        studentId: p.student_id,
        submissions: subs,
        problemPointsMap: pointsMap,
        battleStartTime: battle.start_time,
        battleEndTime: battle.end_time,
        scoringMode: battle.scoring_mode,
        icpcPenaltyMinutes: battle.icpc_penalty_minutes,
      }),
    }));
    const ranked = rankBattleParticipants({
      participants: enriched,
      scoringMode: battle.scoring_mode,
      battleStartTime: battle.start_time,
    });
    for (const r of ranked) {
      const target = state.participants.find((p) => p.battle_id === battleId && p.student_id === r.student_id);
      if (target) {
        target.score = r.score;
        target.rank = r.rank;
        target.solved_count = r.solved_count;
      }
    }
    battle.status = 'COMPLETED';
    battle.finalized_at = new Date().toISOString();
    return { outcome: 'FINALIZED' as const, pendingCount: 0, status: 'COMPLETED' };
  };

  return {
    adminClient,
    state,
    finalizeBattle: createFinalizer(),
    getCapturedOrFilter: () => capturedOrFilter,
  };
}

test('01. vercel.json removes sub-daily finalize-battles cron while preserving daily crons & API route', () => {
  const bceVercel = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
  const bcePaths = (bceVercel.crons || []).map((c: any) => c.path);
  assert.equal(bcePaths.includes('/api/cron/finalize-battles'), false);
  for (const cron of bceVercel.crons || []) {
    assert.doesNotMatch(cron.schedule, /^\*\//, 'vercel.json must not contain sub-hourly cron schedules');
  }
  assert.equal(bcePaths.includes('/api/cron/nptel/sync'), true);
  assert.equal(bcePaths.includes('/api/cron/cleanup-pending-users'), true);

  const rootVercelPath = path.resolve('..', 'vercel.json');
  if (fs.existsSync(rootVercelPath)) {
    const rootVercel = JSON.parse(fs.readFileSync(rootVercelPath, 'utf8'));
    const rootPaths = (rootVercel.crons || []).map((c: any) => c.path);
    assert.equal(rootPaths.includes('/api/cron/finalize-battles'), false);
  }

  const routeSrc = fs.readFileSync(path.resolve('src/app/api/cron/finalize-battles/route.ts'), 'utf8');
  assert.match(routeSrc, /isValidCronAuthorization/);
  assert.match(routeSrc, /runFinalizeBattlesCron/);
  assert.match(routeSrc, /finalizeBattleIfEligible/);
});

test('02. GitHub Actions workflow configures 5-min schedule, workflow_dispatch, Bearer auth & retry safety', () => {
  const workflowPath = path.resolve('..', '.github', 'workflows', 'finalize-battles.yml');
  assert.equal(fs.existsSync(workflowPath), true, '.github/workflows/finalize-battles.yml must exist at repo root');

  const yml = fs.readFileSync(workflowPath, 'utf8');
  assert.match(yml, /schedule:\s*\r?\n\s*-\s*cron:\s*['"]\*\/5 \* \* \* \*['"]/);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /secrets\.CRON_SECRET/);
  assert.match(yml, /Authorization:\s*Bearer/);
  assert.match(yml, /::add-mask::/);
  assert.match(yml, /\/api\/cron\/finalize-battles/);
  assert.match(yml, /max_attempts=3/);
  assert.match(yml, /exit 1/);
  assert.doesNotMatch(yml, /curl[^\n]*-v\b/, 'Must never enable verbose curl output that leaks auth headers');
  assert.doesNotMatch(yml, /set\s+-x/, 'Must never enable bash xtrace in secret-bearing steps');
});

test('03. isValidCronAuthorization verifies Bearer CRON_SECRET in constant time', () => {
  assert.equal(isValidCronAuthorization('Bearer my-super-secret-token', 'my-super-secret-token'), true);
  assert.equal(isValidCronAuthorization('Bearer wrong-token', 'my-super-secret-token'), false);
  assert.equal(isValidCronAuthorization('Basic my-super-secret-token', 'my-super-secret-token'), false);
  assert.equal(isValidCronAuthorization('Bearer my-super-secret', 'my-super-secret-token'), false);
  assert.equal(isValidCronAuthorization(null, 'my-super-secret-token'), false);
  assert.equal(isValidCronAuthorization('Bearer anything', ''), false);
  assert.equal(isValidCronAuthorization('Bearer anything', undefined), false);
});

test('04. runFinalizeBattlesCron finalizes expired LIVE battles idempotently and skips active ones', async () => {
  const now = new Date('2026-12-07T15:00:00.000Z');
  const db = createInMemoryCronDb({
    forceRpcMissing: true,
    battles: [
      {
        id: 'battle-expired-live',
        status: 'LIVE',
        start_time: '2026-12-07T14:00:00.000Z',
        end_time: '2026-12-07T14:55:00.000Z',
        finalized_at: null,
        finalizing_started_at: null,
        scoring_mode: 'POINTS',
        icpc_penalty_minutes: 20,
      },
      {
        id: 'battle-still-live',
        status: 'LIVE',
        start_time: '2026-12-07T14:40:00.000Z',
        end_time: '2026-12-07T15:20:00.000Z',
        finalized_at: null,
        finalizing_started_at: null,
        scoring_mode: 'POINTS',
        icpc_penalty_minutes: 20,
      },
    ],
    problems: [{ battle_id: 'battle-expired-live', problem_id: 'prob-1', points: 100 }],
    participants: [
      {
        battle_id: 'battle-expired-live',
        student_id: 'stu-1',
        joined_at: '2026-12-07T14:01:00.000Z',
        finished_at: null,
        is_flagged: false,
        participation_role: 'PARTICIPANT',
        score: 0,
        rank: null,
        solved_count: 0,
      },
    ],
    submissions: [
      {
        id: 'sub-1',
        battle_id: 'battle-expired-live',
        student_id: 'stu-1',
        problem_id: 'prob-1',
        status: 'ACCEPTED',
        created_at: '2026-12-07T14:15:00.000Z',
      },
    ],
  });

  const firstRun = await runFinalizeBattlesCron({
    adminClient: db.adminClient,
    finalizeBattle: db.finalizeBattle,
    now,
  });
  assert.equal(firstRun.success, true);
  assert.equal(firstRun.processed, 1);
  assert.equal(firstRun.finalized, 1);
  assert.equal(firstRun.results[0].battleId, 'battle-expired-live');
  assert.equal(firstRun.results[0].outcome, 'FINALIZED');
  assert.match(db.getCapturedOrFilter(), /status\.eq\.FINALIZING,and\(status\.eq\.LIVE,end_time\.lte\./);

  const expiredBattle = db.state.battles.find((b) => b.id === 'battle-expired-live')!;
  const liveBattle = db.state.battles.find((b) => b.id === 'battle-still-live')!;
  assert.equal(expiredBattle.status, 'COMPLETED');
  assert.ok(expiredBattle.finalized_at);
  assert.equal(liveBattle.status, 'LIVE');
  assert.equal(db.state.participants[0].score, 100);
  assert.equal(db.state.participants[0].rank, 1);

  // Safe idempotent retry: COMPLETED battle is no longer scanned or re-mutated
  const secondRun = await runFinalizeBattlesCron({
    adminClient: db.adminClient,
    finalizeBattle: db.finalizeBattle,
    now,
  });
  assert.equal(secondRun.success, true);
  assert.equal(secondRun.processed, 0);
});

test('05. Pending QUEUED/RUNNING submissions defer to FINALIZING and finalize cleanly once judged', async () => {
  const now = new Date('2026-12-07T15:00:00.000Z');
  const db = createInMemoryCronDb({
    battles: [
      {
        id: 'battle-pending',
        status: 'LIVE',
        start_time: '2026-12-07T14:00:00.000Z',
        end_time: '2026-12-07T14:58:00.000Z',
        finalized_at: null,
        finalizing_started_at: null,
        scoring_mode: 'ICPC',
        icpc_penalty_minutes: 20,
      },
    ],
    submissions: [
      {
        id: 'sub-q',
        battle_id: 'battle-pending',
        student_id: 'stu-1',
        problem_id: 'prob-1',
        status: 'QUEUED',
        created_at: '2026-12-07T14:57:00.000Z',
      },
    ],
  });

  const pendingPass = await runFinalizeBattlesCron({
    adminClient: db.adminClient,
    finalizeBattle: db.finalizeBattle,
    now,
  });
  assert.equal(pendingPass.success, true);
  assert.equal(pendingPass.waitingForSubmissions, 1);
  assert.equal(pendingPass.finalized, 0);
  assert.equal(db.state.battles[0].status, 'FINALIZING');

  // Once submission finishes judging, next cron pass finalizes cleanly
  db.state.submissions[0].status = 'ACCEPTED';
  const finalPass = await runFinalizeBattlesCron({
    adminClient: db.adminClient,
    finalizeBattle: db.finalizeBattle,
    now: new Date('2026-12-07T15:05:00.000Z'),
  });
  assert.equal(finalPass.success, true);
  assert.equal(finalPass.finalized, 1);
  assert.equal(db.state.battles[0].status, 'COMPLETED');
});

test('06. Per-battle failure isolates error, finalizes remaining battles, and signals HTTP failure for retry', async () => {
  const now = new Date('2026-12-07T15:00:00.000Z');
  const db = createInMemoryCronDb({
    throwOnBattleId: 'battle-err',
    battles: [
      {
        id: 'battle-err',
        status: 'LIVE',
        start_time: '2026-12-07T14:00:00.000Z',
        end_time: '2026-12-07T14:40:00.000Z',
        finalized_at: null,
        finalizing_started_at: null,
        scoring_mode: 'POINTS',
        icpc_penalty_minutes: 20,
      },
      {
        id: 'battle-ok',
        status: 'FINALIZING',
        start_time: '2026-12-07T14:00:00.000Z',
        end_time: '2026-12-07T14:50:00.000Z',
        finalized_at: null,
        finalizing_started_at: '2026-12-07T14:51:00.000Z',
        scoring_mode: 'POINTS',
        icpc_penalty_minutes: 20,
      },
    ],
  });

  const res = await runFinalizeBattlesCron({
    adminClient: db.adminClient,
    finalizeBattle: db.finalizeBattle,
    now,
  });
  assert.equal(res.success, false);
  assert.equal(res.failed, 1);
  assert.equal(res.finalized, 1);
  assert.equal(res.processed, 2);
  assert.equal(db.state.battles.find((b) => b.id === 'battle-ok')?.status, 'COMPLETED');
});

