import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  isExplicitBattleHostOrAdmin,
} from '@/features/code-arena/server';
import { invalidateBattleAiGuardCache } from '@/features/code-arena/lib/battleAiGuard';
import { finalizeBattleIfEligible } from '@/features/code-arena/lib/battleFinalizer';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: battleId } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, { status: 401 });
  }

  const adminClient = await getOptionalAdminClient();
  const dbClient = adminClient || supabase;

  const { data: battle } = await dbClient
    .from('coding_battles')
    .select('id, created_by, status')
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
    return NextResponse.json(
      { success: false, error: { code: 'FORBIDDEN', message: 'Only the battle creator or authorized battle administrator can finalize this battle.' } },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const forceTimeout = Boolean((body as any)?.forceTimeout);

  const result = await finalizeBattleIfEligible({
    adminClient: dbClient,
    battleId,
    forceTimeout,
  });

  revalidateTag(`battle-problems-${battleId}`, { expire: 0 });
  invalidateBattleAiGuardCache();

  return NextResponse.json({
    success: true,
    ...result,
    server_now: new Date().toISOString(),
  });
}

