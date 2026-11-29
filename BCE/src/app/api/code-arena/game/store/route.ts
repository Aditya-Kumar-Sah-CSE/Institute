import { NextResponse } from 'next/server';
import { getCodeArenaActor } from '@/features/code-arena/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  STORE_ITEMS,
  STORE_OWN_PREFIX,
  STORE_EQ_PREFIX,
  parseStoreStateFromMilestones,
} from '@/features/code-arena/game/mascotBreakerStore';

async function getOrInitProgressAndCoins(
  adminSb: Awaited<ReturnType<typeof createAdminClient>>,
  userId: string
) {
  let { data: progress } = await adminSb
    .from('breaker_progress')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (!progress) {
    const { data: inserted, error: insertErr } = await adminSb
      .from('breaker_progress')
      .insert({
        user_id: userId,
        unlocked_levels: [1],
        level_scores: {},
        stars: {},
        completed_levels: [],
        highest_wave: 0,
        best_infinite_score: 0,
        daily_streak: 0,
        last_played_date: null,
        current_hearts: 3,
        achievements: [],
        milestones: [],
      })
      .select('*')
      .single();

    if (insertErr) throw new Error(insertErr.message);
    progress = inserted;
  }

  const { data: profile, error: profErr } = await adminSb
    .from('profiles')
    .select('coins, xp, level')
    .eq('id', userId)
    .single();

  if (profErr) throw new Error(profErr.message);

  return { progress, profile };
}

export async function GET() {
  try {
    const { user } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adminSb = await createAdminClient();
    const { progress, profile } = await getOrInitProgressAndCoins(adminSb, user.id);
    const { unlockedIds, equipped } = parseStoreStateFromMilestones(progress.milestones || []);

    return NextResponse.json({
      success: true,
      coins: profile?.coins || 0,
      items: STORE_ITEMS,
      unlockedIds,
      equipped,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load armory store';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const action = body?.action as 'buy' | 'equip';
    const itemId = String(body?.itemId || '');

    const targetItem = STORE_ITEMS.find((item) => item.id === itemId);
    if (!targetItem) {
      return NextResponse.json({ error: 'Store item not found' }, { status: 404 });
    }
    if (action !== 'buy' && action !== 'equip') {
      return NextResponse.json({ error: 'Invalid store action' }, { status: 400 });
    }

    const adminSb = await createAdminClient();
    const { progress, profile } = await getOrInitProgressAndCoins(adminSb, user.id);

    const existingMilestones: string[] = Array.isArray(progress.milestones)
      ? progress.milestones
      : [];
    const { unlockedIds } = parseStoreStateFromMilestones(existingMilestones);
    const alreadyOwned = unlockedIds.includes(targetItem.id);
    let nextCoins = profile?.coins || 0;

    if (action === 'buy') {
      if (!alreadyOwned) {
        if (nextCoins < targetItem.price) {
          return NextResponse.json(
            { error: `Need ${targetItem.price} coins (you have ${nextCoins})` },
            { status: 400 }
          );
        }
        nextCoins = nextCoins - targetItem.price;
        const { error: coinErr } = await adminSb
          .from('profiles')
          .update({ coins: nextCoins })
          .eq('id', user.id);

        if (coinErr) {
          return NextResponse.json({ error: coinErr.message }, { status: 400 });
        }
      }
    } else if (action === 'equip' && !alreadyOwned) {
      return NextResponse.json(
        { error: 'Unlock this item first before equipping it' },
        { status: 400 }
      );
    }

    // Update store unlock + equip tags cleanly while preserving wave milestones
    const eqPrefix = STORE_EQ_PREFIX[targetItem.category];
    const nextMilestones = existingMilestones.filter((m) => !m.startsWith(eqPrefix));
    const ownTag = `${STORE_OWN_PREFIX}${targetItem.id}`;
    if (!nextMilestones.includes(ownTag)) {
      nextMilestones.push(ownTag);
    }
    nextMilestones.push(`${eqPrefix}${targetItem.id}`);

    const { error: saveErr } = await adminSb
      .from('breaker_progress')
      .update({
        milestones: nextMilestones,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);

    if (saveErr) {
      return NextResponse.json({ error: saveErr.message }, { status: 400 });
    }

    const updated = parseStoreStateFromMilestones(nextMilestones);

    return NextResponse.json({
      success: true,
      coins: nextCoins,
      unlockedIds: updated.unlockedIds,
      equipped: updated.equipped,
      purchasedItemId: targetItem.id,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to process store request';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

