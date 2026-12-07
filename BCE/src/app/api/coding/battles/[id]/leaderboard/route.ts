import { NextResponse } from 'next/server';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  isExplicitBattleHostOrAdmin,
} from '@/features/code-arena/server';
import { hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { finalizeBattleIfEligible } from '@/features/code-arena/lib/battleFinalizer';
import {
  getOrComputeBattleLeaderboardCache,
  paginateList,
  sortBattleParticipants,
} from '@/features/code-arena/lib/battleService';
import { isDisqualifiedParticipant } from '@/features/code-arena/lib/scoringEngine';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const adminClient = await getOptionalAdminClient();
  const dbClient = adminClient || supabase;

  const { data: rawBattle, error: battleErr } = await dbClient
    .from('coding_battles')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (battleErr || !rawBattle) {
    return NextResponse.json({ success: false, error: 'Battle not found' }, { status: 404 });
  }

  let battle = hydrateBattleConfig(rawBattle);
  const now = new Date();
  const endPassed = Boolean(battle.end_time && now >= new Date(battle.end_time));

  // If end time passed while LIVE or FINALIZING, attempt idempotent finalization
  if ((battle.status === 'LIVE' && endPassed) || battle.status === 'FINALIZING') {
    await finalizeBattleIfEligible({ adminClient: dbClient, battleId: id });
    const { data: reloaded } = await dbClient
      .from('coding_battles')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (reloaded) {
      battle = hydrateBattleConfig(reloaded);
    }
  }

  const isHostAdmin = await isExplicitBattleHostOrAdmin({
    client: dbClient,
    battle,
    userId: user.id,
  });

  // Check if any pre-deadline submissions remain queued/running
  const { count: pendingCount } = await dbClient
    .from('coding_submissions')
    .select('id', { count: 'exact', head: true })
    .eq('battle_id', id)
    .in('status', ['QUEUED', 'RUNNING']);

  const hasFinalizedCol = 'finalized_at' in rawBattle;
  const isFinalized =
    battle.status === 'COMPLETED' &&
    (hasFinalizedCol ? Boolean((rawBattle as any).finalized_at) : (pendingCount || 0) === 0);

  // Strict Phase 4 lock: final leaderboard is completely hidden from non-hosts until COMPLETED + finalized + 0 pending
  if (!isFinalized && !isHostAdmin) {
    return NextResponse.json(
      {
        success: false,
        locked: true,
        code: battle.status === 'FINALIZING' || (pendingCount || 0) > 0 ? 'LEADERBOARD_FINALIZING' : 'LEADERBOARD_LOCKED',
        status: battle.status,
        pendingSubmissions: pendingCount || 0,
        error:
          battle.status === 'FINALIZING' || (pendingCount || 0) > 0
            ? 'Contest results are currently finalizing while remaining submissions are judged.'
            : 'Leaderboard is locked during the live battle and will unlock once the battle ends and results are finalized.',
        server_now: now.toISOString(),
      },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const pageParam = searchParams.get('page');
  const pageSizeParam = searchParams.get('pageSize');

  try {
    const snapshot = await getOrComputeBattleLeaderboardCache(id, async () => {
      const { data, error } = await dbClient
        .from('coding_battle_participants')
        .select('*, profiles:student_id(id, full_name:name, avatar_url)')
        .eq('battle_id', id);

      if (error) {
        throw new Error(error.message);
      }

      // Sanitize sensitive anti-cheat logs/email out of participant leaderboard snapshot
      // and exclude battle host, flagged, and disqualified contestants from rankings
      const sanitizedRows = (data || []).map((row: any) => ({
        student_id: row.student_id,
        score: Number(row.score || 0),
        solved_count: Number(row.solved_count ?? (Number(row.score || 0) > 0 ? 1 : 0)),
        penalty_minutes: Number(row.penalty_minutes || 0),
        attempts_count: Number(row.attempts_count || 0),
        joined_at: row.joined_at || null,
        finished_at: row.last_accepted_at || row.finished_at || null,
        last_accepted_at: row.last_accepted_at || row.finished_at || null,
        is_flagged: Boolean(row.is_flagged),
        is_disqualified: isDisqualifiedParticipant(row),
        participation_role: row.participation_role || 'PARTICIPANT',
        team_id: row.team_id || null,
        profiles: Array.isArray(row.profiles) ? row.profiles[0] || null : row.profiles || null,
      }));

      return {
        ranked: sortBattleParticipants(sanitizedRows, battle.start_time || null, battle.scoring_mode, {
          excludeCreatorId: battle.created_by,
          excludeFlagged: true,
        }),
        battleStartTime: battle.start_time || null,
      };
    });

    const ranked = snapshot.ranked;
    const topThree = ranked.slice(0, 3);
    const pageSize = Math.max(1, Math.min(100, Number(pageSizeParam || 20)));
    const page = pageParam ? Math.max(1, Number(pageParam)) : 1;
    const paged = paginateList(ranked, page, pageSize);
    const champion = isFinalized ? topThree[0] || null : null;

    return NextResponse.json({
      success: true,
      finalized: isFinalized,
      scoring_mode: battle.scoring_mode,
      icpc_penalty_minutes: battle.icpc_penalty_minutes,
      participants: pageParam ? paged.items : ranked,
      paginatedParticipants: paged.items,
      topThree,
      winnerAnnouncement: champion
        ? {
            student_id: champion.student_id,
            name: champion.profiles?.full_name || champion.profiles?.name || 'Champion',
            score: champion.score ?? 0,
            solved_count: champion.solved_count ?? 0,
            top_three: topThree.map((entry: any) => ({
              rank: entry.rank,
              student_id: entry.student_id,
              name: entry.profiles?.full_name || entry.profiles?.name || 'Participant',
              score: entry.score ?? 0,
              solved_count: entry.solved_count ?? 0,
            })),
          }
        : null,
      pagination: {
        page: paged.page,
        pageSize: paged.pageSize,
        total: paged.total,
        totalPages: paged.totalPages,
      },
      battleStartTime: snapshot.battleStartTime,
      cached: snapshot.cacheHit,
      server_now: now.toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load leaderboard' }, { status: 400 });
  }
}
