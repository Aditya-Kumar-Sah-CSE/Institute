export type BattleScoringMode = 'POINTS' | 'ICPC';

export const PENDING_SUBMISSION_STATUSES = new Set(['QUEUED', 'RUNNING']);
export const NON_PENALTY_WRONG_STATUSES = new Set([
  'ACCEPTED',
  'COMPILATION_ERROR',
  'SYSTEM_ERROR',
  'QUEUED',
  'RUNNING',
]);

export interface BattleSubmissionRecord {
  id?: string;
  student_id: string;
  problem_id: string;
  status: string;
  created_at: string;
  execution_time_ms?: number | null;
}

export interface ProblemAttemptSummary {
  problem_id: string;
  solved: boolean;
  first_ac_at: string | null;
  wrong_attempts_before_ac: number;
  total_attempts: number;
  pending_count: number;
  points_awarded: number;
  penalty_minutes: number;
  last_submitted_at: string | null;
}

export interface ComputedParticipantMetrics {
  student_id: string;
  score: number;
  solved_count: number;
  attempts_count: number;
  pending_count: number;
  penalty_minutes: number;
  first_score_achieved_at: string | null;
  last_accepted_at: string | null;
  last_activity_at: string | null;
  problem_stats: Record<string, ProblemAttemptSummary>;
}

export interface RankableParticipantInput {
  student_id: string;
  score?: number | null;
  solved_count?: number | null;
  attempts_count?: number | null;
  penalty_minutes?: number | null;
  pending_count?: number | null;
  first_score_achieved_at?: string | null;
  last_accepted_at?: string | null;
  last_activity_at?: string | null;
  finished_at?: string | null;
  joined_at?: string | null;
  is_flagged?: boolean | null;
  is_disqualified?: boolean | null;
  team_id?: string | null;
  problem_stats?: Record<string, ProblemAttemptSummary> | null;
  profiles?: any;
  suspicious_paste_count?: number | null;
  tab_switch_count?: number | null;
  focus_loss_count?: number | null;
  devtools_count?: number | null;
  suspicious_log?: string[] | null;
  participation_role?: string | null;
}

export interface RankedStandingParticipant<T extends RankableParticipantInput = RankableParticipantInput> {
  raw: T;
  student_id: string;
  rank: number;
  score: number;
  solved_count: number;
  attempts_count: number;
  penalty_minutes: number;
  pending_count: number;
  first_score_achieved_at: string | null;
  last_accepted_at: string | null;
  last_activity_at: string | null;
  finished_at: string | null;
  joined_at: string | null;
  elapsed_ms: number | null;
  is_flagged: boolean;
  eligible_for_certificate: boolean;
  certificate_tier: 'NONE' | 'PARTICIPATION' | 'WINNER';
  problem_stats: Record<string, ProblemAttemptSummary>;
}

export interface ProblemPerformanceStat {
  problem_id: string;
  title?: string | null;
  difficulty?: string | null;
  points: number;
  total_attempts: number;
  accepted_submissions: number;
  unique_solvers: number;
  pending_submissions: number;
  acceptance_rate: number;
  solve_rate: number;
}

function toTimestampMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function computeElapsedMinutes(startMs: number | null, eventMs: number): number {
  if (startMs === null) return 0;
  return Math.max(0, Math.floor((eventMs - startMs) / 60000));
}

/**
 * Deterministically computes one participant's Points and ICPC metrics from battle submissions
 * strictly bounded by problems belonging to the battle and created before `battleEndTime`.
 */
export function computeParticipantCompetitiveMetrics(args: {
  studentId: string;
  submissions: BattleSubmissionRecord[];
  problemPointsMap: Map<string, number>;
  battleStartTime?: string | null;
  battleEndTime?: string | null;
  scoringMode: BattleScoringMode;
  icpcPenaltyMinutes?: number;
}): ComputedParticipantMetrics {
  const {
    studentId,
    submissions,
    problemPointsMap,
    battleStartTime,
    battleEndTime,
    scoringMode,
    icpcPenaltyMinutes = 20,
  } = args;

  const startMs = toTimestampMs(battleStartTime);
  const endMs = toTimestampMs(battleEndTime);

  const validSubs = submissions
    .filter((sub) => {
      if (sub.student_id !== studentId) return false;
      if (!problemPointsMap.has(sub.problem_id)) return false;
      const subMs = toTimestampMs(sub.created_at);
      if (subMs === null) return false;
      if (endMs !== null && subMs > endMs) return false;
      return true;
    })
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  const byProblem = new Map<string, BattleSubmissionRecord[]>();
  let totalAttempts = 0;
  let totalPending = 0;
  let lastActivityAt: string | null = null;

  for (const sub of validSubs) {
    lastActivityAt = sub.created_at;
    if (PENDING_SUBMISSION_STATUSES.has(sub.status)) {
      totalPending += 1;
    } else {
      totalAttempts += 1;
    }
    const list = byProblem.get(sub.problem_id) || [];
    list.push(sub);
    byProblem.set(sub.problem_id, list);
  }

  const problemStats: Record<string, ProblemAttemptSummary> = {};
  let totalScore = 0;
  let solvedCount = 0;
  let totalPenaltyMinutes = 0;
  let minAcAt: string | null = null;
  let maxAcAt: string | null = null;

  for (const [problemId, pSubs] of byProblem.entries()) {
    const firstAcSub = pSubs.find((s) => s.status === 'ACCEPTED') || null;
    const firstAcMs = firstAcSub ? toTimestampMs(firstAcSub.created_at) : null;
    const pendingOnProblem = pSubs.filter((s) => PENDING_SUBMISSION_STATUSES.has(s.status)).length;
    const judgedOnProblem = pSubs.filter((s) => !PENDING_SUBMISSION_STATUSES.has(s.status));

    let wrongBeforeAc = 0;
    for (const s of judgedOnProblem) {
      const sMs = toTimestampMs(s.created_at) ?? 0;
      if (firstAcMs !== null && sMs >= firstAcMs) break;
      if (!NON_PENALTY_WRONG_STATUSES.has(s.status)) {
        wrongBeforeAc += 1;
      }
    }

    const problemPoints = Number(problemPointsMap.get(problemId) || 0);
    const solved = firstAcSub !== null && firstAcMs !== null;
    let problemPenalty = 0;

    if (solved && firstAcMs !== null && firstAcSub) {
      const baseTimeMinutes = computeElapsedMinutes(startMs, firstAcMs);
      problemPenalty =
        scoringMode === 'ICPC'
          ? baseTimeMinutes + wrongBeforeAc * Math.max(0, icpcPenaltyMinutes)
          : baseTimeMinutes;

      solvedCount += 1;
      totalScore += problemPoints;
      totalPenaltyMinutes += problemPenalty;

      if (!minAcAt || firstAcMs < (toTimestampMs(minAcAt) ?? Number.MAX_SAFE_INTEGER)) {
        minAcAt = firstAcSub.created_at;
      }
      if (!maxAcAt || firstAcMs > (toTimestampMs(maxAcAt) ?? -1)) {
        maxAcAt = firstAcSub.created_at;
      }
    }

    problemStats[problemId] = {
      problem_id: problemId,
      solved,
      first_ac_at: firstAcSub ? firstAcSub.created_at : null,
      wrong_attempts_before_ac: wrongBeforeAc,
      total_attempts: judgedOnProblem.length,
      pending_count: pendingOnProblem,
      points_awarded: solved ? problemPoints : 0,
      penalty_minutes: problemPenalty,
      last_submitted_at: pSubs[pSubs.length - 1]?.created_at || null,
    };
  }

  return {
    student_id: studentId,
    score: totalScore,
    solved_count: solvedCount,
    attempts_count: totalAttempts,
    pending_count: totalPending,
    penalty_minutes: totalPenaltyMinutes,
    first_score_achieved_at: minAcAt,
    last_accepted_at: maxAcAt,
    last_activity_at: lastActivityAt,
    problem_stats: problemStats,
  };
}

function compareNullableAsc(aIso?: string | null, bIso?: string | null): number {
  const aMs = toTimestampMs(aIso);
  const bMs = toTimestampMs(bIso);
  if (aMs !== null && bMs !== null) {
    if (aMs !== bMs) return aMs - bMs;
    return 0;
  }
  if (aMs !== null) return -1;
  if (bMs !== null) return 1;
  return 0;
}

/**
 * Ranks all battle participants deterministically for both POINTS and ICPC contests.
 * - POINTS: higher score -> more solved -> lower penalty -> earlier score completion timestamp -> earlier join
 * - ICPC: more solved -> lower total ICPC penalty -> earlier last accepted timestamp -> earlier join
 */
export function isDisqualifiedParticipant(
  participant:
    | {
        is_disqualified?: boolean | null;
        suspicious_log?: string[] | null;
      }
    | null
    | undefined
): boolean {
  if (!participant) return false;
  if (Boolean(participant.is_disqualified)) return true;
  const logs = Array.isArray(participant.suspicious_log) ? participant.suspicious_log : [];
  return logs.some((entry) => String(entry || '').includes('[DISQUALIFIED]'));
}

export function isExcludedFromBattleLeaderboard(
  participant:
    | {
        student_id?: string | null;
        profiles?: { id?: string | null } | { id?: string | null }[] | null;
        is_flagged?: boolean | null;
        is_disqualified?: boolean | null;
        suspicious_log?: string[] | null;
        participation_role?: string | null;
      }
    | null
    | undefined,
  creatorId?: string | null
): boolean {
  if (!participant) return true;
  const profileObj = Array.isArray(participant.profiles)
    ? participant.profiles[0]
    : participant.profiles;
  const participantId = participant.student_id || profileObj?.id || null;
  if (creatorId && participantId === creatorId) return true;
  if (participant.participation_role === 'CREATOR_PARTICIPANT') return true;
  if (Boolean(participant.is_flagged)) return true;
  if (isDisqualifiedParticipant(participant)) return true;
  return false;
}

export function rankBattleParticipants<T extends RankableParticipantInput>(args: {
  participants: T[];
  scoringMode: BattleScoringMode;
  battleStartTime?: string | null;
  excludeCreatorId?: string | null;
  excludeCreator?: boolean;
  excludeFlagged?: boolean;
}): RankedStandingParticipant<T>[] {
  const {
    participants,
    scoringMode,
    battleStartTime,
    excludeCreatorId = null,
    excludeCreator = true,
    excludeFlagged = true,
  } = args;
  const startMs = toTimestampMs(battleStartTime);

  const competitivePool = participants.filter((p) => {
    if (
      excludeCreator &&
      ((excludeCreatorId && p.student_id === excludeCreatorId) ||
        p.participation_role === 'CREATOR_PARTICIPANT')
    ) {
      return false;
    }
    if (excludeFlagged && (Boolean(p.is_flagged) || isDisqualifiedParticipant(p))) {
      return false;
    }
    return true;
  });

  const sorted = [...competitivePool].sort((a, b) => {
    const aScore = Number(a.score || 0);
    const bScore = Number(b.score || 0);
    const aSolved = Number(a.solved_count ?? (aScore > 0 ? 1 : 0));
    const bSolved = Number(b.solved_count ?? (bScore > 0 ? 1 : 0));
    const aPenalty = Number(a.penalty_minutes || 0);
    const bPenalty = Number(b.penalty_minutes || 0);

    if (scoringMode === 'ICPC') {
      if (bSolved !== aSolved) return bSolved - aSolved;
      if (aPenalty !== bPenalty) return aPenalty - bPenalty;
    } else {
      if (bScore !== aScore) return bScore - aScore;
      if (bSolved !== aSolved) return bSolved - aSolved;
      if (aPenalty !== bPenalty) return aPenalty - bPenalty;
    }

    const aTime = a.last_accepted_at || a.finished_at;
    const bTime = b.last_accepted_at || b.finished_at;
    const timeCmp = compareNullableAsc(aTime, bTime);
    if (timeCmp !== 0) return timeCmp;

    const firstCmp = compareNullableAsc(a.first_score_achieved_at, b.first_score_achieved_at);
    if (firstCmp !== 0) return firstCmp;

    const joinCmp = compareNullableAsc(a.joined_at, b.joined_at);
    if (joinCmp !== 0) return joinCmp;

    return String(a.student_id || '').localeCompare(String(b.student_id || ''));
  });

  return sorted.map((p, index) => {
    const rank = index + 1;
    const score = Number(p.score || 0);
    const solvedCount = Number(p.solved_count ?? 0);
    const isFlagged = Boolean(p.is_flagged);
    const eligible = !isFlagged && solvedCount > 0;
    const tier: 'NONE' | 'PARTICIPATION' | 'WINNER' = !eligible
      ? 'NONE'
      : rank <= 3
        ? 'WINNER'
        : 'PARTICIPATION';

    const refIso = p.last_accepted_at || p.finished_at;
    const refMs = toTimestampMs(refIso);
    const joinMs = toTimestampMs(p.joined_at);
    const baseMs = startMs ?? joinMs;
    const elapsedMs = refMs !== null && baseMs !== null ? Math.max(0, refMs - baseMs) : null;

    return {
      raw: p,
      student_id: p.student_id,
      rank,
      score,
      solved_count: solvedCount,
      attempts_count: Number(p.attempts_count || 0),
      penalty_minutes: Number(p.penalty_minutes || 0),
      pending_count: Number(p.pending_count || 0),
      first_score_achieved_at: p.first_score_achieved_at || null,
      last_accepted_at: p.last_accepted_at || null,
      last_activity_at: p.last_activity_at || p.finished_at || p.joined_at || null,
      finished_at: p.finished_at || p.last_accepted_at || null,
      joined_at: p.joined_at || null,
      elapsed_ms: elapsedMs,
      is_flagged: isFlagged,
      eligible_for_certificate: eligible,
      certificate_tier: tier,
      problem_stats: p.problem_stats || {},
    };
  });
}

/**
 * Computes per-problem performance summary for the Creator Host Dashboard.
 */
export function computeBattleProblemStats(args: {
  problems: Array<{ problem_id: string; points?: number | null; coding_problems?: { id?: string; title?: string; difficulty?: string } | null }>;
  submissions: BattleSubmissionRecord[];
  participantStudentIds?: Set<string>;
  battleEndTime?: string | null;
}): ProblemPerformanceStat[] {
  const { problems, submissions, participantStudentIds, battleEndTime } = args;
  const endMs = toTimestampMs(battleEndTime);
  const totalParticipants = participantStudentIds?.size || 0;

  return problems.map((link) => {
    const pid = link.problem_id || link.coding_problems?.id || '';
    const relevant = submissions.filter((s) => {
      if (s.problem_id !== pid) return false;
      if (participantStudentIds && !participantStudentIds.has(s.student_id)) return false;
      const ms = toTimestampMs(s.created_at);
      if (endMs !== null && ms !== null && ms > endMs) return false;
      return true;
    });

    const judged = relevant.filter((s) => !PENDING_SUBMISSION_STATUSES.has(s.status));
    const pending = relevant.length - judged.length;
    const accepted = judged.filter((s) => s.status === 'ACCEPTED');
    const uniqueSolvers = new Set(accepted.map((s) => s.student_id)).size;
    const acceptanceRate = judged.length > 0 ? Math.round((accepted.length / judged.length) * 100) : 0;
    const solveRate = totalParticipants > 0 ? Math.round((uniqueSolvers / totalParticipants) * 100) : 0;

    return {
      problem_id: pid,
      title: link.coding_problems?.title || null,
      difficulty: link.coding_problems?.difficulty || null,
      points: Number(link.points || 100),
      total_attempts: judged.length,
      accepted_submissions: accepted.length,
      unique_solvers: uniqueSolvers,
      pending_submissions: pending,
      acceptance_rate: acceptanceRate,
      solve_rate: solveRate,
    };
  });
}
