import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import { invalidateBattleAiGuardCache } from '@/features/code-arena/lib/battleAiGuard';
import { hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, profile, isInstructor } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const asParticipant = Boolean((body as any)?.asParticipant);

  const { data: rawBattle } = await supabase.from('coding_battles').select('*').eq('id', id).single();
  if (!rawBattle) return NextResponse.json({ error: 'Battle not found.' }, { status: 404 });

  const battle = hydrateBattleConfig(rawBattle);
  const now = new Date();
  const isExpired = Boolean(battle.end_time && now >= new Date(battle.end_time));
  if (!['SCHEDULED', 'LIVE', 'LOBBY'].includes(battle.status) || isExpired) {
    return NextResponse.json({ error: 'Joining period for this battle has closed.' }, { status: 403 });
  }

  const isCreator = battle.created_by === user.id;
  if (!isCreator && !isInstructor && battle.batch_id && battle.batch_id !== profile?.graduation_period) {
    return NextResponse.json({ error: 'You are not eligible to join this battle.' }, { status: 403 });
  }

  if (isCreator && !asParticipant && battle.host_mode !== 'PARTICIPANT') {
    return NextResponse.json(
      { error: 'Battle hosts stay in Spectator Host Mode unless explicitly joining as participant.' },
      { status: 403 }
    );
  }

  const { data: existing } = await supabase
    .from('coding_battle_participants')
    .select('student_id')
    .eq('battle_id', id)
    .eq('student_id', user.id)
    .maybeSingle();
  if (existing) return NextResponse.json({ data: existing, alreadyJoined: true }, { status: 200 });

  const { count } = await supabase
    .from('coding_battle_participants')
    .select('student_id', { count: 'exact', head: true })
    .eq('battle_id', id);
  const maxLimit = battle?.max_participants || 25;
  if ((count || 0) >= maxLimit) {
    return NextResponse.json({ error: `This battle has reached its ${maxLimit} participant limit.` }, { status: 409 });
  }

  const adminClient = await getOptionalAdminClient();
  const { result: insertRes } = await executeWithMissingColumnFallback({
    payload: {
      battle_id: id,
      student_id: user.id,
      score: 0,
      participation_role: isCreator ? 'CREATOR_PARTICIPANT' : 'PARTICIPANT',
    },
    optionalColumns: ['participation_role'],
    run: async (payload) => {
      const primary = await supabase.from('coding_battle_participants').insert(payload).select().single();
      if (primary.error && adminClient && shouldRetryWithAdminClient(primary.error)) {
        return await adminClient.from('coding_battle_participants').insert(payload).select().single();
      }
      return primary;
    },
  });

  const { data, error } = insertRes;
  if (error?.code === '23505') {
    return NextResponse.json({ data: { battle_id: id, student_id: user.id }, alreadyJoined: true }, { status: 200 });
  }
  if (!error) {
    invalidateBattleLeaderboardCache(id);
    invalidateBattleAiGuardCache(user.id);
  }
  return error
    ? NextResponse.json({ error: error.message }, { status: error?.code === '42501' ? 409 : 400 })
    : NextResponse.json({ data }, { status: 201 });
}
