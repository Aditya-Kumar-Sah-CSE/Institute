import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import { paginateList, sortBattleParticipants } from '@/features/code-arena/lib/battleService';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const pageParam = searchParams.get('page');
  const pageSizeParam = searchParams.get('pageSize');

  const [{ data: battle }, initialPartRes] = await Promise.all([
    supabase.from('coding_battles').select('start_time, duration_minutes').eq('id', id).maybeSingle(),
    supabase
      .from('coding_battle_participants')
      .select('*, profiles:student_id(full_name:name, avatar_url, email)')
      .eq('battle_id', id)
      .order('score', { ascending: false })
      .order('finished_at', { ascending: true, nullsFirst: false }),
  ]);

  let { data, error } = initialPartRes;
  if (error && shouldRetryWithAdminClient(error)) {
    const adminClient = await getOptionalAdminClient();
    if (adminClient) {
      const retry = await adminClient
        .from('coding_battle_participants')
        .select('*, profiles:student_id(full_name:name, avatar_url, email)')
        .eq('battle_id', id)
        .order('score', { ascending: false })
        .order('finished_at', { ascending: true, nullsFirst: false });
      data = retry.data;
      error = retry.error;
    }
  }

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }

  const ranked = sortBattleParticipants(data || [], battle?.start_time || null);
  const topThree = ranked.slice(0, 3);

  const pageSize = Math.max(1, Math.min(100, Number(pageSizeParam || 20)));
  const page = pageParam ? Math.max(1, Number(pageParam)) : 1;
  const paged = paginateList(ranked, page, pageSize);

  return NextResponse.json({
    success: true,
    participants: pageParam ? paged.items : ranked,
    paginatedParticipants: paged.items,
    topThree,
    pagination: {
      page: paged.page,
      pageSize: paged.pageSize,
      total: paged.total,
      totalPages: paged.totalPages,
    },
    battleStartTime: battle?.start_time || null,
    server_now: new Date().toISOString(),
  });
}
