import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import { invalidateBattleAiGuardCache } from '@/features/code-arena/lib/battleAiGuard';
import { hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';

export async function POST(request: Request) {
  const { supabase, user, profile, isInstructor } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required to join battle.' } },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const { joinCode, asParticipant } = body;
    if (!joinCode || typeof joinCode !== 'string') {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_CODE', message: 'Battle code is required.' } },
        { status: 400 }
      );
    }

    const normalizedCode = joinCode.trim().toUpperCase();

    // 1. Resolve battle by join_code
    const { data: battle, error: findError } = await supabase
      .from('coding_battles')
      .select('*')
      .eq('join_code', normalizedCode)
      .maybeSingle();

    if (findError || !battle) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_NOT_FOUND', message: 'Battle not found. Check the code and try again.' } },
        { status: 404 }
      );
    }

    const hydratedBattle = hydrateBattleConfig(battle);
    const now = new Date();
    const isExpired = Boolean(hydratedBattle.end_time && now >= new Date(hydratedBattle.end_time));

    if (['CANCELLED', 'COMPLETED', 'FINALIZING'].includes(hydratedBattle.status) || isExpired) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_ENDED', message: 'Joining is closed because this battle has already ended or been cancelled.' } },
        { status: 403 }
      );
    }

    // 1.5 Batch / Isolation Enforcements
    const isCreator = hydratedBattle.created_by === user.id;
    const isHost = isCreator || isInstructor;
    if (!isHost && hydratedBattle.batch_id && profile?.graduation_period && hydratedBattle.batch_id !== profile.graduation_period) {
      return NextResponse.json(
        { success: false, error: { code: 'BATCH_MISMATCH', message: `This battle is restricted to students of batch: ${hydratedBattle.batch_id}.` } },
        { status: 403 }
      );
    }

    // Creators default to Spectator Host Mode and do NOT auto-register as participants
    if (isCreator && !asParticipant && hydratedBattle.host_mode !== 'PARTICIPANT') {
      return NextResponse.json({
        success: true,
        data: hydratedBattle,
        hostSpectator: true,
      });
    }

    // 2. Check existing participation first so re-joining is idempotent and never resets score
    const { data: existingParticipant } = await supabase
      .from('coding_battle_participants')
      .select('student_id, score')
      .eq('battle_id', hydratedBattle.id)
      .eq('student_id', user.id)
      .maybeSingle();

    if (existingParticipant) {
      return NextResponse.json({
        success: true,
        data: hydratedBattle,
        alreadyJoined: true,
      });
    }

    // 3. Enforce max_participants limit safely under concurrency
    const { count: currentParticipantsCount } = await supabase
      .from('coding_battle_participants')
      .select('student_id', { count: 'exact', head: true })
      .eq('battle_id', hydratedBattle.id);

    const maxLimit = Math.max(1, Number(hydratedBattle.max_participants || 25));
    if ((currentParticipantsCount || 0) >= maxLimit) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_FULL', message: `Battle is full. Maximum ${maxLimit} participants allowed.` } },
        { status: 409 }
      );
    }

    // 4. Insert participant row cleanly (gracefully strip Migration 157 participation_role if absent)
    const adminClient = await getOptionalAdminClient();
    const { result: insertRes } = await executeWithMissingColumnFallback({
      payload: {
        battle_id: hydratedBattle.id,
        student_id: user.id,
        score: 0,
        participation_role: isCreator ? 'CREATOR_PARTICIPANT' : 'PARTICIPANT',
      },
      optionalColumns: ['participation_role'],
      run: async (payload) => {
        const primary = await supabase.from('coding_battle_participants').insert(payload);
        if (
          primary.error &&
          primary.error.code !== '23505' &&
          adminClient &&
          shouldRetryWithAdminClient(primary.error)
        ) {
          return await adminClient.from('coding_battle_participants').insert(payload);
        }
        return primary;
      },
    });
    const joinError = insertRes.error;

    if (joinError) {
      if (joinError.code === '23505') {
        return NextResponse.json({ success: true, data: hydratedBattle, alreadyJoined: true });
      }
      const isCapacityOrRls = joinError.code === '42501';
      return NextResponse.json(
        {
          success: false,
          error: {
            code: isCapacityOrRls ? 'BATTLE_FULL' : 'JOIN_FAILED',
            message: isCapacityOrRls
              ? `Battle could not accept more participants (limit ${maxLimit}).`
              : joinError.message || 'Failed to join battle.',
          },
        },
        { status: isCapacityOrRls ? 409 : 400 }
      );
    }

    invalidateBattleLeaderboardCache(hydratedBattle.id);
    invalidateBattleAiGuardCache(user.id);

    return NextResponse.json({
      success: true,
      data: hydratedBattle,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: err.message || 'Failed to join battle.' } },
      { status: 500 }
    );
  }
}
