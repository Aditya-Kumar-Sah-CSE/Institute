import { NextResponse } from 'next/server';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  isExplicitBattleHostOrAdmin,
} from '@/features/code-arena/server';
import { DISQUALIFIED_LOG_PREFIX } from '@/features/code-arena/lib/battleAntiCheat';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import {
  isExcludedFromBattleLeaderboard,
  rankBattleParticipants,
} from '@/features/code-arena/lib/scoringEngine';

/**
 * Host/Admin moderation endpoint distinguishing manual disqualification vs clearing flags.
 * Browser events never trigger automatic disqualification; only an authorized host/admin can
 * explicitly disqualify or clear a participant's anti-cheat status.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: battleId } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }, { status: 401 });
  }

  try {
    const body = await request.json();
    const studentId = String(body?.studentId || '').trim();
    const action = String(body?.action || '').toLowerCase();
    const reason = String(body?.reason || '').trim().slice(0, 140);

    if (!studentId || !['disqualify', 'clear_flag'].includes(action)) {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_INPUT', message: 'Valid studentId and action required.' } },
        { status: 400 }
      );
    }

    const adminClient = await getOptionalAdminClient();
    const dbClient = adminClient || supabase;

    const { data: battle } = await dbClient
      .from('coding_battles')
      .select('id, created_by, status, start_time, created_at, scoring_mode')
      .eq('id', battleId)
      .maybeSingle();

    if (!battle) {
      return NextResponse.json({ success: false, error: { code: 'NOT_FOUND', message: 'Battle not found' } }, { status: 404 });
    }

    const isHostAdmin = await isExplicitBattleHostOrAdmin({
      client: dbClient,
      battle,
      userId: user.id,
    });

    if (!isHostAdmin) {
      return NextResponse.json({ success: false, error: { code: 'FORBIDDEN', message: 'Host authorization required.' } }, { status: 403 });
    }

    const { data: participant } = await dbClient
      .from('coding_battle_participants')
      .select('student_id, is_flagged, suspicious_log')
      .eq('battle_id', battleId)
      .eq('student_id', studentId)
      .maybeSingle();

    if (!participant) {
      return NextResponse.json({ success: false, error: { code: 'PARTICIPANT_NOT_FOUND', message: 'Participant not found' } }, { status: 404 });
    }

    const currentLog = Array.isArray(participant.suspicious_log) ? participant.suspicious_log : [];
    const nowIso = new Date().toISOString();

    if (action === 'disqualify') {
      const nextEntry = `[${nowIso}] ${DISQUALIFIED_LOG_PREFIX}: ${reason || 'Disqualified by host after review'}`;
      const { error: updateErr } = await dbClient
        .from('coding_battle_participants')
        .update({
          is_flagged: true,
          eligible_for_certificate: false,
          certificate_tier: 'NONE',
          suspicious_log: [...currentLog.filter((l: string) => !l.includes(DISQUALIFIED_LOG_PREFIX)).slice(-49), nextEntry],
        })
        .eq('battle_id', battleId)
        .eq('student_id', studentId);

      if (updateErr) {
        return NextResponse.json({ success: false, error: { message: updateErr.message } }, { status: 500 });
      }
    } else {
      const cleanedLog = currentLog.filter((l: string) => !l.includes(DISQUALIFIED_LOG_PREFIX));
      const { error: updateErr } = await dbClient
        .from('coding_battle_participants')
        .update({
          is_flagged: false,
          suspicious_log: cleanedLog,
        })
        .eq('battle_id', battleId)
        .eq('student_id', studentId);

      if (updateErr) {
        return NextResponse.json({ success: false, error: { message: updateErr.message } }, { status: 500 });
      }
    }

    // Keep finalized competitive ranks and snapshot synchronized after post-contest moderation
    if (battle.status === 'COMPLETED') {
      const { data: allParticipants } = await dbClient
        .from('coding_battle_participants')
        .select('*')
        .eq('battle_id', battleId);

      const ranked = rankBattleParticipants({
        participants: (allParticipants || []) as any[],
        scoringMode: battle.scoring_mode === 'ICPC' ? 'ICPC' : 'POINTS',
        battleStartTime: battle.start_time || battle.created_at,
        excludeCreatorId: battle.created_by,
        excludeFlagged: true,
      });
      const rankedMap = new Map(ranked.map((r) => [r.student_id, r]));

      for (const row of (allParticipants || []) as any[]) {
        const entry = rankedMap.get(row.student_id);
        const excluded = !entry || isExcludedFromBattleLeaderboard(row, battle.created_by);
        await dbClient
          .from('coding_battle_participants')
          .update({
            rank: excluded ? null : entry.rank,
            eligible_for_certificate: excluded ? false : entry.eligible_for_certificate,
            certificate_tier: excluded ? 'NONE' : entry.certificate_tier,
          })
          .eq('battle_id', battleId)
          .eq('student_id', row.student_id);

        if (excluded) {
          await dbClient
            .from('coding_battle_final_standings')
            .delete()
            .eq('battle_id', battleId)
            .eq('student_id', row.student_id);
        } else {
          await dbClient
            .from('coding_battle_final_standings')
            .upsert(
              {
                battle_id: battleId,
                student_id: entry.student_id,
                rank: entry.rank,
                score: entry.score,
                solved_count: entry.solved_count,
                attempts_count: entry.attempts_count,
                penalty_minutes: entry.penalty_minutes,
                first_score_achieved_at: entry.first_score_achieved_at,
                last_accepted_at: entry.last_accepted_at,
                problem_stats: entry.problem_stats || {},
                is_flagged: false,
                eligible_for_certificate: entry.eligible_for_certificate,
                certificate_tier: entry.certificate_tier,
              },
              { onConflict: 'battle_id,student_id' }
            );
        }
      }
    }

    invalidateBattleLeaderboardCache(battleId);
    return NextResponse.json({ success: true, action, studentId });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { message: err?.message || 'Unexpected moderation error' } },
      { status: 500 }
    );
  }
}

