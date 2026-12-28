import { hydrateBattleConfig } from './battleConfig';
import { invalidateBattleLeaderboardCache } from './battleService';
import { executeWithMissingColumnFallback } from './schemaFallback';
import {
  computeParticipantCompetitiveMetrics,
  isExcludedFromBattleLeaderboard,
  PENDING_SUBMISSION_STATUSES,
  rankBattleParticipants,
  type BattleSubmissionRecord,
} from './scoringEngine';

export type BattleFinalizationOutcome =
  | 'FINALIZED'
  | 'ALREADY_FINALIZED'
  | 'WAITING_FOR_SUBMISSIONS'
  | 'NOT_FOUND';

export interface FinalizeBattleResult {
  outcome: BattleFinalizationOutcome;
  pendingCount: number;
  status: string;
}

const FINALIZING_TIMEOUT_MS = 90_000;

function isRpcMissingError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === 'PGRST202' ||
    err.code === '42883' ||
    /finalize_coding_battle|function .* does not exist/i.test(err.message || '')
  );
}

/**
 * Atomically finalizes a coding battle once its contest window has closed (or Host explicitly ends it),
 * waiting until all pre-deadline QUEUED/RUNNING submissions are judged (with a 90s stale-pending guard).
 * Gracefully falls back to TypeScript finalization if Migration 157's PL/pgSQL RPC is not yet deployed.
 */
export async function finalizeBattleIfEligible(args: {
  adminClient: any;
  battleId: string;
  forceTimeout?: boolean;
}): Promise<FinalizeBattleResult> {
  const { adminClient, battleId, forceTimeout = false } = args;

  // 1. Prefer atomic transactional PL/pgSQL RPC when Migration 157 is active
  const rpcRes = await adminClient.rpc('finalize_coding_battle', {
    p_battle_id: battleId,
    p_force_timeout: forceTimeout,
  });

  if (!rpcRes.error && rpcRes.data) {
    const outcome = String(rpcRes.data) as BattleFinalizationOutcome;
    if (outcome === 'FINALIZED' || outcome === 'ALREADY_FINALIZED') {
      invalidateBattleLeaderboardCache(battleId);
    }
    return {
      outcome,
      pendingCount: outcome === 'WAITING_FOR_SUBMISSIONS' ? 1 : 0,
      status:
        outcome === 'FINALIZED' || outcome === 'ALREADY_FINALIZED'
          ? 'COMPLETED'
          : outcome === 'WAITING_FOR_SUBMISSIONS'
            ? 'FINALIZING'
            : 'NOT_FOUND',
    };
  }

  if (rpcRes.error && !isRpcMissingError(rpcRes.error)) {
    console.warn('[FINALIZER] RPC finalize_coding_battle failed, using fallback:', rpcRes.error.message);
  }

  // 2. Fallback TypeScript finalizer (safe even on pre-Migration 157 schemas)
  const { data: rawBattle, error: battleErr } = await adminClient
    .from('coding_battles')
    .select('*')
    .eq('id', battleId)
    .maybeSingle();

  if (battleErr || !rawBattle) {
    return { outcome: 'NOT_FOUND', pendingCount: 0, status: 'NOT_FOUND' };
  }

  const battle = hydrateBattleConfig(rawBattle);
  if (battle.status === 'COMPLETED' && (battle.finalized_at || battle.end_time)) {
    return { outcome: 'ALREADY_FINALIZED', pendingCount: 0, status: 'COMPLETED' };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const endMs = battle.end_time ? new Date(battle.end_time).getTime() : now.getTime();
  const cutoffIso = Number.isFinite(endMs) && endMs <= now.getTime() ? new Date(endMs).toISOString() : nowIso;

  const [{ data: battleProblems }, { data: participants }, { data: rawSubs }] = await Promise.all([
    adminClient.from('coding_battle_problems').select('problem_id, points').eq('battle_id', battleId),
    adminClient
      .from('coding_battle_participants')
      .select('student_id, joined_at, finished_at, is_flagged, participation_role')
      .eq('battle_id', battleId),
    adminClient
      .from('coding_submissions')
      .select('id, student_id, problem_id, status, created_at')
      .eq('battle_id', battleId)
      .lte('created_at', cutoffIso),
  ]);

  const submissions = (rawSubs || []) as BattleSubmissionRecord[];
  const pendingSubs = submissions.filter((s) => PENDING_SUBMISSION_STATUSES.has(s.status));
  const finalizingStartedMs = battle.finalizing_started_at
    ? new Date(battle.finalizing_started_at).getTime()
    : null;
  const timedOutPending =
    forceTimeout ||
    (finalizingStartedMs !== null && now.getTime() - finalizingStartedMs >= FINALIZING_TIMEOUT_MS);

  if (pendingSubs.length > 0 && !timedOutPending) {
    await executeWithMissingColumnFallback({
      payload: {
        status: 'FINALIZING',
        finalizing_started_at: battle.finalizing_started_at || nowIso,
      },
      optionalColumns: ['finalizing_started_at'],
      run: async (payload) => {
        const res = await adminClient
          .from('coding_battles')
          .update(payload)
          .eq('id', battleId)
          .neq('status', 'COMPLETED');
        if (res.error && /coding_battles_status_check/i.test(res.error.message || '')) {
          // Pre-Migration 157 status constraint lacks 'FINALIZING': keep LIVE with past end_time until pending subs clear
          return { error: null };
        }
        return res;
      },
    });
    return { outcome: 'WAITING_FOR_SUBMISSIONS', pendingCount: pendingSubs.length, status: 'FINALIZING' };
  }

  if (pendingSubs.length > 0 && timedOutPending) {
    const staleIds = pendingSubs.map((s) => s.id).filter(Boolean);
    if (staleIds.length > 0) {
      await adminClient
        .from('coding_submissions')
        .update({ status: 'SYSTEM_ERROR', runtime_output: 'Judging timed out during contest finalization.' })
        .in('id', staleIds);
      for (const s of submissions) {
        if (PENDING_SUBMISSION_STATUSES.has(s.status)) s.status = 'SYSTEM_ERROR';
      }
    }
  }

  const problemPointsMap = new Map<string, number>(
    ((battleProblems || []) as any[]).map((bp) => [bp.problem_id, Number(bp.points || 100)])
  );

  const computedList = ((participants || []) as any[]).map((part) => {
    const metrics = computeParticipantCompetitiveMetrics({
      studentId: part.student_id,
      submissions,
      problemPointsMap,
      battleStartTime: battle.start_time || battle.created_at,
      battleEndTime: cutoffIso,
      scoringMode: battle.scoring_mode,
      icpcPenaltyMinutes: battle.icpc_penalty_minutes,
    });
    return {
      ...part,
      ...metrics,
      finished_at: metrics.last_accepted_at || part.finished_at || null,
    };
  });

  const ranked = rankBattleParticipants({
    participants: computedList,
    scoringMode: battle.scoring_mode,
    battleStartTime: battle.start_time || battle.created_at,
    excludeCreatorId: battle.created_by,
    excludeFlagged: true,
  });

  const rankedByStudentId = new Map(ranked.map((entry) => [entry.student_id, entry]));

  for (const part of computedList) {
    const rankedEntry = rankedByStudentId.get(part.student_id);
    const isExcluded = !rankedEntry || isExcludedFromBattleLeaderboard(part, battle.created_by);
    await executeWithMissingColumnFallback({
      payload: {
        score: rankedEntry?.score ?? Number(part.score || 0),
        rank: isExcluded ? null : rankedEntry.rank,
        solved_count: rankedEntry?.solved_count ?? Number(part.solved_count || 0),
        penalty_minutes: rankedEntry?.penalty_minutes ?? Number(part.penalty_minutes || 0),
        attempts_count: rankedEntry?.attempts_count ?? Number(part.attempts_count || 0),
        pending_count: 0,
        first_score_achieved_at: rankedEntry?.first_score_achieved_at ?? part.first_score_achieved_at ?? null,
        last_accepted_at: rankedEntry?.last_accepted_at ?? part.last_accepted_at ?? null,
        problem_stats: rankedEntry?.problem_stats ?? part.problem_stats ?? {},
        finished_at: rankedEntry?.finished_at ?? part.finished_at ?? null,
        eligible_for_certificate: isExcluded ? false : rankedEntry.eligible_for_certificate,
        certificate_tier: isExcluded ? 'NONE' : rankedEntry.certificate_tier,
      },
      optionalColumns: [
        'solved_count',
        'penalty_minutes',
        'attempts_count',
        'pending_count',
        'first_score_achieved_at',
        'last_accepted_at',
        'problem_stats',
        'eligible_for_certificate',
        'certificate_tier',
      ],
      run: (payload) =>
        adminClient
          .from('coding_battle_participants')
          .update(payload)
          .eq('battle_id', battleId)
          .eq('student_id', part.student_id),
    });
  }

  await executeWithMissingColumnFallback({
    payload: {
      status: 'COMPLETED',
      end_time: cutoffIso,
      finalized_at: nowIso,
    },
    optionalColumns: ['finalized_at'],
    run: (payload) =>
      adminClient
        .from('coding_battles')
        .update(payload)
        .eq('id', battleId)
        .neq('status', 'COMPLETED'),
  });

  invalidateBattleLeaderboardCache(battleId);

  // Best-effort durable enqueue of battle results & winner announcement emails (idempotent; non-blocking if migration 168 pending)
  try {
    const { enqueueBattleParticipantsEventEmails } = await import('@/lib/email/battleEmails');
    const rankedParticipants = ranked.map((r) => ({
      student_id: r.student_id,
      rank: r.rank,
      score: r.score,
      solved_count: r.solved_count,
    }));
    await enqueueBattleParticipantsEventEmails({
      adminClient,
      battleId,
      battleTitle: battle.title || 'Coding Battle',
      eventType: 'battle_result',
      joinCode: battle.join_code || null,
      durationMinutes: battle.duration_minutes || null,
      participants: rankedParticipants,
    });
    await enqueueBattleParticipantsEventEmails({
      adminClient,
      battleId,
      battleTitle: battle.title || 'Coding Battle',
      eventType: 'battle_winner',
      joinCode: battle.join_code || null,
      durationMinutes: battle.duration_minutes || null,
      participants: rankedParticipants,
    });
  } catch (err) {
    console.warn('[BATTLE FINALIZE EMAIL] Non-critical enqueue warning:', err);
  }

  return { outcome: 'FINALIZED', pendingCount: 0, status: 'COMPLETED' };
}
