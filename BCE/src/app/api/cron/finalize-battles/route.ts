import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { finalizeBattleIfEligible } from '@/features/code-arena/lib/battleFinalizer';

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized CRON access' }, { status: 401 });
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const nowIso = new Date().toISOString();
  const { data: candidates, error } = await adminClient
    .from('coding_battles')
    .select('id, status, end_time')
    .or(`status.eq.FINALIZING,and(status.eq.LIVE,end_time.lte.${nowIso})`)
    .limit(50);

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  const results: Array<{ battleId: string; outcome: string }> = [];
  for (const battle of candidates || []) {
    const res = await finalizeBattleIfEligible({ adminClient, battleId: battle.id });
    results.push({ battleId: battle.id, outcome: res.outcome });
  }

  return NextResponse.json({
    success: true,
    processed: results.length,
    results,
    server_now: nowIso,
  });
}

