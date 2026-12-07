import { NextResponse } from 'next/server';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  shouldRetryWithAdminClient,
} from '@/features/code-arena/server';
import { invalidateBattleAiGuardCache } from '@/features/code-arena/lib/battleAiGuard';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';

/**
 * Removes ONLY the requesting participant's participation row for the battle.
 * Never modifies, cancels, or finalizes `coding_battles` or touches other participants.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: battleId } = await params;
  const { supabase, user } = await getCodeArenaActor();

  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
      { status: 401 }
    );
  }

  try {
    const adminClient = await getOptionalAdminClient();
    const dbClient = adminClient || supabase;

    const { data: battle, error: battleErr } = await dbClient
      .from('coding_battles')
      .select('id, status')
      .eq('id', battleId)
      .maybeSingle();

    if (battleErr || !battle) {
      return NextResponse.json(
        { success: false, error: { code: 'NOT_FOUND', message: 'Battle not found' } },
        { status: 404 }
      );
    }

    if (battle.status === 'COMPLETED' || battle.status === 'CANCELLED') {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'BATTLE_ENDED',
            message: 'Completed or cancelled battles cannot be left retroactively.',
          },
        },
        { status: 409 }
      );
    }

    const { data: existingParticipant } = await dbClient
      .from('coding_battle_participants')
      .select('student_id, team_id')
      .eq('battle_id', battleId)
      .eq('student_id', user.id)
      .maybeSingle();

    if (!existingParticipant) {
      invalidateBattleAiGuardCache(user.id);
      return NextResponse.json({
        success: true,
        left: true,
        alreadyLeft: true,
        battleId,
      });
    }

    const previousTeamId = existingParticipant.team_id || null;

    let deleteRes = await supabase
      .from('coding_battle_participants')
      .delete()
      .eq('battle_id', battleId)
      .eq('student_id', user.id);

    if (deleteRes.error && adminClient && shouldRetryWithAdminClient(deleteRes.error)) {
      deleteRes = await adminClient
        .from('coding_battle_participants')
        .delete()
        .eq('battle_id', battleId)
        .eq('student_id', user.id);
    }

    // Even if RLS denies student self-delete on older policies, allow authoritative withdrawal via adminClient
    if (deleteRes.error && adminClient) {
      deleteRes = await adminClient
        .from('coding_battle_participants')
        .delete()
        .eq('battle_id', battleId)
        .eq('student_id', user.id);
    }

    if (deleteRes.error) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'LEAVE_FAILED',
            message: deleteRes.error.message || 'Unable to leave battle right now.',
          },
        },
        { status: 500 }
      );
    }

    if (previousTeamId) {
      const { count } = await dbClient
        .from('coding_battle_participants')
        .select('student_id', { count: 'exact', head: true })
        .eq('battle_id', battleId)
        .eq('team_id', previousTeamId);

      if (!count || count === 0) {
        await dbClient.from('coding_battle_teams').delete().eq('id', previousTeamId);
      }
    }

    invalidateBattleLeaderboardCache(battleId);
    invalidateBattleAiGuardCache(user.id);

    return NextResponse.json({
      success: true,
      left: true,
      alreadyLeft: false,
      battleId,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'SERVER_ERROR',
          message: err?.message || 'Unexpected error leaving battle.',
        },
      },
      { status: 500 }
    );
  }
}

