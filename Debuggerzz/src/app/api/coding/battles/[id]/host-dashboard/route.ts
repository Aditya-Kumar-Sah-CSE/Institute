import { NextResponse } from 'next/server';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  isExplicitBattleHostOrAdmin,
} from '@/features/code-arena/server';
import { hydrateBattleBranding } from '@/features/code-arena/lib/battleBranding';
import { hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { deriveParticipantAntiCheatStatus } from '@/features/code-arena/lib/battleAntiCheat';
import { paginateList } from '@/features/code-arena/lib/battleService';
import {
  computeBattleProblemStats,
  computeParticipantCompetitiveMetrics,
  isDisqualifiedParticipant,
  isExcludedFromBattleLeaderboard,
  PENDING_SUBMISSION_STATUSES,
  rankBattleParticipants,
  type BattleSubmissionRecord,
} from '@/features/code-arena/lib/scoringEngine';

const ACTIVE_WINDOW_MS = 5 * 60 * 1000;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: battleId } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }, { status: 401 });
  }

  const adminClient = await getOptionalAdminClient();
  const dbClient = adminClient || supabase;

  const { data: rawBattle, error: battleErr } = await dbClient
    .from('coding_battles')
    .select('*, coding_battle_problems(problem_id, points, order_index, coding_problems(id, title, difficulty))')
    .eq('id', battleId)
    .maybeSingle();

  if (battleErr || !rawBattle) {
    return NextResponse.json({ success: false, error: { code: 'NOT_FOUND', message: 'Battle not found' } }, { status: 404 });
  }

  const isHostAdmin = await isExplicitBattleHostOrAdmin({
    client: dbClient,
    battle: rawBattle,
    userId: user.id,
  });

  if (!isHostAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'HOST_ONLY',
          message: 'Host Dashboard and live dynamic leaderboard are restricted exclusively to the battle creator and authorized administrators.',
        },
      },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const pageSize = Math.max(1, Math.min(100, Number(url.searchParams.get('pageSize') || 20)));

  const battle = hydrateBattleConfig(hydrateBattleBranding(rawBattle));
  const now = new Date();
  const nowMs = now.getTime();
  const endMs = battle.end_time ? new Date(battle.end_time).getTime() : null;
  const remainingSeconds =
    battle.status === 'LIVE' && endMs !== null
      ? Math.max(0, Math.floor((endMs - nowMs) / 1000))
      : 0;

  const [{ data: participants }, { data: rawSubs }] = await Promise.all([
    dbClient
      .from('coding_battle_participants')
      .select('*, profiles:student_id(id, full_name:name, avatar_url)')
      .eq('battle_id', battleId),
    dbClient
      .from('coding_submissions')
      .select('id, student_id, problem_id, status, language, created_at')
      .eq('battle_id', battleId)
      .order('created_at', { ascending: true }),
  ]);

  const battleProblems = (rawBattle.coding_battle_problems || []) as any[];
  const problemPointsMap = new Map<string, number>(
    battleProblems.map((bp) => [bp.problem_id, Number(bp.points || 100)])
  );
  const submissions = (rawSubs || []) as BattleSubmissionRecord[];
  const cutoffIso = battle.end_time && nowMs > new Date(battle.end_time).getTime() ? battle.end_time : null;
  const cutoffSubs = cutoffIso
    ? submissions.filter((s) => new Date(s.created_at).getTime() <= new Date(cutoffIso).getTime())
    : submissions;

  const participantList = (participants || []) as any[];
  const participantStudentIds = new Set<string>(participantList.map((p) => p.student_id));
  const relevantSubs = cutoffSubs.filter((s) => participantStudentIds.has(s.student_id));

  const enrichedParticipants = participantList.map((part) => {
    const metrics = computeParticipantCompetitiveMetrics({
      studentId: part.student_id,
      submissions: relevantSubs,
      problemPointsMap,
      battleStartTime: battle.start_time || battle.created_at,
      battleEndTime: cutoffIso,
      scoringMode: battle.scoring_mode,
      icpcPenaltyMinutes: battle.icpc_penalty_minutes,
    });
    const lastSeenIso = metrics.last_activity_at || part.last_activity_at || part.joined_at;
    const isActive = Boolean(
      battle.status === 'LIVE' &&
        lastSeenIso &&
        nowMs - new Date(lastSeenIso).getTime() <= ACTIVE_WINDOW_MS
    );

    return {
      ...part,
      ...metrics,
      is_active: isActive,
      finished_at: metrics.last_accepted_at || part.finished_at || null,
    };
  });

  const ranked = rankBattleParticipants({
    participants: enrichedParticipants,
    scoringMode: battle.scoring_mode,
    battleStartTime: battle.start_time || battle.created_at,
    excludeCreatorId: rawBattle.created_by,
    excludeFlagged: true,
  });

  const paged = paginateList(ranked, page, pageSize);
  const judgedSubmissions = relevantSubs.filter((s) => !PENDING_SUBMISSION_STATUSES.has(s.status));
  const acceptedSubmissions = judgedSubmissions.filter((s) => s.status === 'ACCEPTED');
  const pendingSubmissions = relevantSubs.filter((s) => PENDING_SUBMISSION_STATUSES.has(s.status));
  const solvedPairs = new Set(acceptedSubmissions.map((s) => `${s.student_id}:${s.problem_id}`));
  const studentsWithAtLeastOneSolve = ranked.filter((r) => r.solved_count >= 1).length;
  const activeParticipantsCount = enrichedParticipants.filter((p) => p.is_active).length;

  const mapHostRow = (entry: any, rank: number | null) => {
    const raw = entry.raw ? (entry.raw as any) : entry;
    const prof = Array.isArray(raw.profiles) ? raw.profiles[0] : raw.profiles;
    const acSummary = deriveParticipantAntiCheatStatus({
      participant: raw,
      config: battle.anti_cheat_config,
    });
    const isCreator =
      raw.student_id === rawBattle.created_by || raw.participation_role === 'CREATOR_PARTICIPANT';
    const exclusionReason = isCreator
      ? 'HOST'
      : acSummary.isDisqualified
        ? 'DISQUALIFIED'
        : acSummary.isFlagged
          ? 'FLAGGED'
          : null;

    return {
      rank,
      student_id: entry.student_id,
      name: prof?.full_name || prof?.name || 'Learner',
      avatar_url: prof?.avatar_url || null,
      score: entry.score,
      solved_count: entry.solved_count,
      attempts_count: entry.attempts_count,
      penalty_minutes: entry.penalty_minutes,
      pending_count: entry.pending_count,
      last_activity_at: entry.last_activity_at,
      finished_at: entry.finished_at,
      elapsed_ms: entry.elapsed_ms ?? null,
      is_active: Boolean(raw.is_active),
      is_creator: isCreator,
      exclusion_reason: exclusionReason,
      is_flagged: acSummary.isFlagged,
      is_disqualified: acSummary.isDisqualified || isDisqualifiedParticipant(raw),
      anti_cheat_status: acSummary.status,
      total_violations: acSummary.totalViolations,
      flag_threshold: acSummary.flagThreshold,
      suspicious_paste_count: acSummary.counts.paste,
      tab_switch_count: acSummary.counts.tabSwitch,
      focus_loss_count: acSummary.counts.focusLoss,
      devtools_count: acSummary.counts.devtools,
      suspicious_log: Array.isArray(raw.suspicious_log) ? raw.suspicious_log : [],
    };
  };

  const leadingEntry = ranked[0] && (ranked[0].solved_count > 0 || ranked[0].score > 0)
    ? {
        student_id: ranked[0].student_id,
        name: ranked[0].raw?.profiles?.full_name || ranked[0].raw?.profiles?.name || 'Participant',
        avatar_url: ranked[0].raw?.profiles?.avatar_url || null,
        score: ranked[0].score,
        solved_count: ranked[0].solved_count,
        penalty_minutes: ranked[0].penalty_minutes,
      }
    : null;

  const topThreeRows = ranked.slice(0, 3).map((entry) => mapHostRow(entry, entry.rank));

  const excludedRows = enrichedParticipants
    .filter((part) => isExcludedFromBattleLeaderboard(part, rawBattle.created_by))
    .map((part) => mapHostRow(part, null));

  const problemStats = computeBattleProblemStats({
    problems: battleProblems,
    submissions: relevantSubs,
    participantStudentIds,
    battleEndTime: cutoffIso,
  });

  const rows = paged.items.map((entry) => mapHostRow(entry, entry.rank));

  return NextResponse.json({
    success: true,
    battle: {
      id: battle.id,
      title: battle.title,
      created_by: rawBattle.created_by,
      status: battle.status,
      join_code: battle.join_code,
      start_time: battle.start_time,
      end_time: battle.end_time,
      duration_minutes: battle.duration_minutes,
      remaining_seconds: remainingSeconds,
      host_mode: battle.host_mode,
      scoring_mode: battle.scoring_mode,
      icpc_penalty_minutes: battle.icpc_penalty_minutes,
      anti_cheat_config: battle.anti_cheat_config,
    },
    metrics: {
      total_registered_participants: participantList.length,
      competitive_participants_count: ranked.length,
      excluded_participants_count: excludedRows.length,
      active_participants_count: activeParticipantsCount,
      total_problems: battleProblems.length,
      total_submissions: judgedSubmissions.length,
      total_accepted_submissions: acceptedSubmissions.length,
      pending_submissions_count: pendingSubmissions.length,
      total_problems_solved: solvedPairs.size,
      students_with_at_least_one_solve: studentsWithAtLeastOneSolve,
    },
    leading_student: leadingEntry,
    top_three: topThreeRows,
    excluded_participants: excludedRows,
    winner_announcement:
      battle.status === 'COMPLETED' && topThreeRows.length > 0
        ? {
            champion: topThreeRows[0],
            podium: topThreeRows,
          }
        : null,
    pending_submissions: pendingSubmissions.slice(-20).map((s: any) => ({
      id: s.id,
      student_id: s.student_id,
      problem_id: s.problem_id,
      status: s.status,
      created_at: s.created_at,
    })),
    problem_stats: problemStats,
    leaderboard: rows,
    pagination: {
      page: paged.page,
      pageSize: paged.pageSize,
      total: paged.total,
      totalPages: paged.totalPages,
    },
    server_now: now.toISOString(),
  });
}

