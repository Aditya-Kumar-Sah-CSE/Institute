import { NextResponse, after } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { invalidateBattleAiGuardCache } from '@/features/code-arena/lib/battleAiGuard';
import { hydrateBattleBranding } from '@/features/code-arena/lib/battleBranding';
import { hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import { enqueueBattleParticipantsEventEmails } from '@/lib/email/battleEmails';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: battleId } = await params;
    const { supabase, user } = await getCodeArenaActor();

    if (!user) {
      return NextResponse.json(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
        { status: 401 }
      );
    }

    // 1. Fetch battle details to verify ownership & problems count
    const { data: battle, error: battleErr } = await supabase
      .from('coding_battles')
      .select('id, created_by, status, duration_minutes, start_time')
      .eq('id', battleId)
      .single();

    if (battleErr || !battle) {
      return NextResponse.json(
        { success: false, error: { code: 'NOT_FOUND', message: 'Battle not found' } },
        { status: 404 }
      );
    }

    // Creator check: ONLY the exact battle creator can start this battle
    if (battle.created_by !== user.id) {
      return NextResponse.json(
        { success: false, error: { code: 'FORBIDDEN', message: 'Only the battle creator can start this battle.' } },
        { status: 403 }
      );
    }

    const reqBody = await request.json().catch(() => ({}));
    const forceEarly = Boolean((reqBody as any)?.forceEarly);
    const now = new Date();
    if (battle.status === 'SCHEDULED' && battle.start_time && now < new Date(battle.start_time) && !forceEarly) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'EARLY_START_CONFIRM_REQUIRED',
            message: 'Battle is scheduled to start later. Confirm early start to begin immediately.',
          },
          scheduledStartTime: battle.start_time,
        },
        { status: 409 }
      );
    }

    if (battle.status === 'LIVE') {
      return NextResponse.json(
        { success: false, error: { code: 'ALREADY_LIVE', message: 'Battle is already live' } },
        { status: 409 }
      );
    }

    if (battle.status === 'COMPLETED' || battle.status === 'CANCELLED') {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_STATE', message: 'Cannot start a finished or cancelled battle' } },
        { status: 400 }
      );
    }

    // 2. Check if battle has at least one problem
    const { count: problemCount, error: countErr } = await supabase
      .from('coding_battle_problems')
      .select('problem_id', { count: 'exact', head: true })
      .eq('battle_id', battleId);

    if (countErr || !problemCount || problemCount === 0) {
      return NextResponse.json(
        { success: false, error: { code: 'NO_PROBLEMS', message: 'Cannot start battle without at least one problem' } },
        { status: 400 }
      );
    }

    // 3. Server-side atomic start timestamp calculation
    const durationMins = battle.duration_minutes || 30;
    const endTime = new Date(now.getTime() + durationMins * 60 * 1000);

    const { data: updatedBattle, error: updateErr } = await supabase
      .from('coding_battles')
      .update({
        status: 'LIVE',
        start_time: now.toISOString(),
        end_time: endTime.toISOString(),
      })
      .eq('id', battleId)
      .in('status', ['LOBBY', 'SCHEDULED'])
      .select()
      .maybeSingle();

    if (updateErr) {
      console.error('[START BATTLE ERROR]', updateErr);
      return NextResponse.json(
        { success: false, error: { code: 'DATABASE_ERROR', message: 'Failed to start battle' } },
        { status: 500 }
      );
    }

    if (!updatedBattle) {
      return NextResponse.json(
        { success: false, error: { code: 'ALREADY_LIVE', message: 'Battle was already started.' } },
        { status: 409 }
      );
    }

    revalidateTag(`battle-problems-${battleId}`, { expire: 0 });
    invalidateBattleLeaderboardCache(battleId);
    invalidateBattleAiGuardCache();

    // Queue LIVE NOW notification emails asynchronously for registered student participants
    const adminClient = await getOptionalAdminClient();
    if (adminClient) {
      after(async () => {
        try {
          await enqueueBattleParticipantsEventEmails({
            adminClient,
            battleId,
            battleTitle: updatedBattle.title || 'Coding Battle',
            eventType: 'battle_start',
            joinCode: updatedBattle.join_code || null,
            durationMinutes: updatedBattle.duration_minutes || null,
          });
        } catch (err) {
          console.warn('[BATTLE START EMAIL] Non-critical enqueue warning:', err);
        }
      });
    }

    return NextResponse.json({
      success: true,
      battle: hydrateBattleConfig(hydrateBattleBranding(updatedBattle)),
      server_now: now.toISOString(),
    });
  } catch (err: any) {
    console.error('[START BATTLE API EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: { code: 'SERVER_ERROR', message: 'Internal server error' } },
      { status: 500 }
    );
  }
}
