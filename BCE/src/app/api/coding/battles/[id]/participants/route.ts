import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';

export async function POST(_: Request, { params }: { params: Promise<{ id:string }> }) {
  const { id } = await params; const { supabase, user, profile } = await getCodeArenaActor(); if (!user) return NextResponse.json({ error:'Unauthorized' }, { status:401 });
  const { data:battle } = await supabase.from('coding_battles').select('id,status,batch_id,max_participants').eq('id', id).single();
  if (!battle || !['SCHEDULED','LIVE','LOBBY'].includes(battle.status) || (battle.batch_id && battle.batch_id !== profile?.graduation_period)) return NextResponse.json({ error:'You are not eligible to join this battle.' }, { status:403 });
  const { data: existing } = await supabase
    .from('coding_battle_participants')
    .select('student_id')
    .eq('battle_id', id)
    .eq('student_id', user.id)
    .maybeSingle();
  if (existing) return NextResponse.json({ data: existing, alreadyJoined: true }, { status: 200 });
  const { count } = await supabase.from('coding_battle_participants').select('*', { count:'exact', head:true }).eq('battle_id',id);
  const maxLimit = battle?.max_participants || 25;
  if ((count || 0) >= maxLimit) return NextResponse.json({ error:`This battle has reached its ${maxLimit} participant limit.` }, { status:409 });
  let { data, error } = await supabase.from('coding_battle_participants').insert({ battle_id:id, student_id:user.id }).select().single();
  if (error && shouldRetryWithAdminClient(error)) {
    const adminClient = await getOptionalAdminClient();
    if (adminClient) {
      const retry = await adminClient.from('coding_battle_participants').insert({ battle_id:id, student_id:user.id }).select().single();
      data = retry.data;
      error = retry.error;
    }
  }
  if (error?.code === '23505') return NextResponse.json({ data: { battle_id: id, student_id: user.id }, alreadyJoined: true }, { status: 200 });
  if (!error) invalidateBattleLeaderboardCache(id);
  return error ? NextResponse.json({ error:error.message }, { status: error?.code === '42501' ? 409 : 400 }) : NextResponse.json({ data }, { status:201 });
}
