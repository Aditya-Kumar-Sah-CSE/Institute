import { hydrateBattleConfig } from './battleConfig';
import { invalidateBattleLeaderboardCache } from './battleService';
import { executeWithMissingColumnFallback } from './schemaFallback';
import {
  computeParticipantCompetitiveMetrics,
  type BattleSubmissionRecord,
} from './scoringEngine';

/**
 * Recomputes a participant's complete competitive contest state (score, solved_count,
 * penalty_minutes, attempts_count, problem_stats, last_accepted_at, finished_at) from DB submissions
 * bounded strictly to battle problems and battle end_time.
 * Safe both with Migration 157 columns and on pre-Migration 157 schemas via schema fallback.
 */
export async function syncCompetitiveParticipantStats(args: {
  adminClient: any;
  battleId: string;
  userId: string;
  submissionCreatedAt: string;
}): Promise<{
  score: number;
  solved_count: number;
  penalty_minutes: number;
  attempts_count: number;
  finished_at: string | null;
} | null> {
  const { adminClient, battleId, userId, submissionCreatedAt } = args;

  const [{ data: rawBattle }, { data: battleProblems }, { data: subs }, { data: existingParticipant }] =
    await Promise.all([
      adminClient.from('coding_battles').select('*').eq('id', battleId).maybeSingle(),
      adminClient.from('coding_battle_problems').select('problem_id, points').eq('battle_id', battleId),
      adminClient
        .from('coding_submissions')
        .select('id, student_id, problem_id, status, created_at')
        .eq('battle_id', battleId)
        .eq('student_id', userId),
      adminClient
        .from('coding_battle_participants')
        .select('student_id, score, finished_at')
        .eq('battle_id', battleId)
        .eq('student_id', userId)
        .maybeSingle(),
    ]);

  if (!rawBattle || !existingParticipant) {
    return null;
  }

  const battle = hydrateBattleConfig(rawBattle);
  const problemPointsMap = new Map<string, number>(
    ((battleProblems || []) as any[]).map((bp) => [bp.problem_id, Number(bp.points || 100)])
  );

  const metrics = computeParticipantCompetitiveMetrics({
    studentId: userId,
    submissions: (subs || []) as BattleSubmissionRecord[],
    problemPointsMap,
    battleStartTime: battle.start_time || battle.created_at,
    battleEndTime: battle.end_time || null,
    scoringMode: battle.scoring_mode,
    icpcPenaltyMinutes: battle.icpc_penalty_minutes,
  });

  const finishedAt =
    metrics.last_accepted_at ||
    existingParticipant.finished_at ||
    (metrics.score > 0 ? new Date(submissionCreatedAt).toISOString() : null);

  await executeWithMissingColumnFallback({
    payload: {
      score: metrics.score,
      solved_count: metrics.solved_count,
      penalty_minutes: metrics.penalty_minutes,
      attempts_count: metrics.attempts_count,
      pending_count: metrics.pending_count,
      first_score_achieved_at: metrics.first_score_achieved_at,
      last_accepted_at: metrics.last_accepted_at,
      last_activity_at: metrics.last_activity_at || new Date(submissionCreatedAt).toISOString(),
      problem_stats: metrics.problem_stats,
      finished_at: finishedAt,
    },
    optionalColumns: [
      'solved_count',
      'penalty_minutes',
      'attempts_count',
      'pending_count',
      'first_score_achieved_at',
      'last_accepted_at',
      'last_activity_at',
      'problem_stats',
    ],
    run: (payload) =>
      adminClient
        .from('coding_battle_participants')
        .update(payload)
        .eq('battle_id', battleId)
        .eq('student_id', userId),
  });

  invalidateBattleLeaderboardCache(battleId);
  return {
    score: metrics.score,
    solved_count: metrics.solved_count,
    penalty_minutes: metrics.penalty_minutes,
    attempts_count: metrics.attempts_count,
    finished_at: finishedAt,
  };
}

