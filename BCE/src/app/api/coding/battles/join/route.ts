import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';

export async function POST(request: Request) {
  const { supabase, user } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required to join battle.' } },
      { status: 401 }
    );
  }

  try {
    const { joinCode } = await request.json();
    if (!joinCode || typeof joinCode !== 'string') {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_CODE', message: 'Battle code is required.' } },
        { status: 400 }
      );
    }

    const normalizedCode = joinCode.trim().toUpperCase();

    // 1. Resolve battle by join_code or UUID id
    let query = supabase
      .from('coding_battles')
      .select('id, title, description, status, duration_minutes, join_code, visibility, created_by, created_at, batch_id, max_participants')
      .eq('join_code', normalizedCode);

    const { data: battle, error: findError } = await query.maybeSingle();

    if (findError || !battle) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_NOT_FOUND', message: 'Battle not found. Check the code and try again.' } },
        { status: 404 }
      );
    }

    if (battle.status === 'CANCELLED') {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_ENDED', message: 'This battle has been cancelled.' } },
        { status: 400 }
      );
    }

    // 1.5 Batch / Isolation Enforcements
    const actor = await getCodeArenaActor();
    const profile = actor.profile;
    const isHost = battle.created_by === user.id || actor.isInstructor;
    if (!isHost && battle.batch_id && profile?.graduation_period && battle.batch_id !== profile.graduation_period) {
      return NextResponse.json(
        { success: false, error: { code: 'BATCH_MISMATCH', message: `This battle is restricted to students of batch: ${battle.batch_id}.` } },
        { status: 403 }
      );
    }

    // 2. Check existing participation first so re-joining is idempotent and never resets score
    const { data: existingParticipant } = await supabase
      .from('coding_battle_participants')
      .select('student_id, score')
      .eq('battle_id', battle.id)
      .eq('student_id', user.id)
      .maybeSingle();

    if (existingParticipant) {
      return NextResponse.json({
        success: true,
        data: battle,
        alreadyJoined: true,
      });
    }

    // 3. Enforce max_participants limit safely under concurrency
    const { count: currentParticipantsCount } = await supabase
      .from('coding_battle_participants')
      .select('student_id', { count: 'exact', head: true })
      .eq('battle_id', battle.id);

    const maxLimit = Math.max(1, Number(battle.max_participants || 25));
    if ((currentParticipantsCount || 0) >= maxLimit) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_FULL', message: `Battle is full. Maximum ${maxLimit} participants allowed.` } },
        { status: 409 }
      );
    }

    // 4. Insert participant row atomically (allow any authenticated admin/dev/superadmin/faculty/student to join)
    const adminClient = await getOptionalAdminClient();
    let { error: joinError } = await supabase.from('coding_battle_participants').insert({
      battle_id: battle.id,
      student_id: user.id,
      score: 0,
    });

    if (joinError && adminClient && shouldRetryWithAdminClient(joinError) && currentParticipantsCount !== null && (currentParticipantsCount || 0) < maxLimit) {
      const retry = await adminClient.from('coding_battle_participants').insert({
        battle_id: battle.id,
        student_id: user.id,
        score: 0,
      });
      joinError = retry.error;
    }

    if (joinError) {
      // Unique constraint (23505) on concurrent double-tap join: treat as idempotent success
      if (joinError.code === '23505') {
        return NextResponse.json({ success: true, data: battle, alreadyJoined: true });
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

    invalidateBattleLeaderboardCache(battle.id);

    return NextResponse.json({
      success: true,
      data: battle,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: err.message || 'Failed to join battle.' } },
      { status: 500 }
    );
  }
}
