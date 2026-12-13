'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { getIstDateKey, getIstDayWindow, getLevelFromXP } from '@/lib/utils';
import { XP_VALUES } from '@/lib/constants';

export async function checkBadges(userId: string) {
  const adminSb = await createAdminClient();
  await adminSb.rpc('evaluate_student_badges', { p_student_id: userId });
}

export async function updateStreak(userId: string): Promise<{
  streakDays: number;
  totalActiveDays: number;
  awardedToday: boolean;
}> {
  const adminSb = await createAdminClient();

  const { data: profile } = await adminSb
    .from('profiles')
    .select('last_active_at, streak_days, total_active_days, xp')
    .eq('id', userId)
    .single();
  if (!profile) {
    return { streakDays: 0, totalActiveDays: 0, awardedToday: false };
  }

  const now = new Date();
  const { todayKey, yesterdayKey } = getIstDayWindow(now);
  const lastActiveKey = profile.last_active_at ? getIstDateKey(profile.last_active_at) : null;

  const currentStreak = Number(profile.streak_days) || 0;
  const currentTotalDays = Number(profile.total_active_days) || 0;

  // Already recorded activity today (IST) with a valid positive streak
  if (lastActiveKey === todayKey && currentStreak >= 1) {
    return { streakDays: currentStreak, totalActiveDays: currentTotalDays, awardedToday: false };
  }

  let newStreak = 1;
  let newTotalActiveDays = currentTotalDays + 1;
  let shouldAwardStreakXP = true;

  if (lastActiveKey === todayKey) {
    // First fix for legacy row that had streak_days = 0 on today's timestamp
    newStreak = 1;
    newTotalActiveDays = Math.max(1, currentTotalDays);
    shouldAwardStreakXP = false;
  } else if (lastActiveKey === yesterdayKey) {
    // Continuous day streak!
    newStreak = currentStreak + 1;
  }

  const nextXp = shouldAwardStreakXP
    ? (Number(profile.xp) || 0) + XP_VALUES.DAILY_STREAK
    : Number(profile.xp) || 0;

  await adminSb
    .from('profiles')
    .update({
      last_active_at: now.toISOString(),
      streak_days: newStreak,
      total_active_days: newTotalActiveDays,
      ...(shouldAwardStreakXP
        ? {
            xp: nextXp,
            level: getLevelFromXP(nextXp),
          }
        : {}),
    })
    .eq('id', userId);

  if (shouldAwardStreakXP) {
    await adminSb.from('xp_log').insert({
      user_id: userId,
      action: `Daily Streak (Day ${newStreak})`,
      xp_amount: XP_VALUES.DAILY_STREAK,
      source_type: 'streak',
    });
  }

  await checkBadges(userId);
  return {
    streakDays: newStreak,
    totalActiveDays: newTotalActiveDays,
    awardedToday: shouldAwardStreakXP,
  };
}

export async function getUnseenBadges() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  // Avoid running checkBadges on every fetchUnseen to prevent heavy DB load.
  // checkBadges is already invoked on daily login streak update and major achievements.

  const { data: unseen } = await supabase
    .from('user_badges')
    .select(`
      id,
      badges (
        id,
        name,
        icon,
        description
      )
    `)
    .eq('user_id', user.id)
    .eq('is_seen', false);

  return unseen || [];
}

export async function markBadgesSeen(userBadgeIds: string[]) {
  const supabase = await createClient();
  const adminSb = await createAdminClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !userBadgeIds.length) return;

  await adminSb
    .from('user_badges')
    .update({ is_seen: true })
    .in('id', userBadgeIds)
    .eq('user_id', user.id);
}

export async function syncDailyStreakAction(): Promise<{
  streakDays: number;
  totalActiveDays: number;
  awardedToday: boolean;
}> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { streakDays: 0, totalActiveDays: 0, awardedToday: false };
  }
  return updateStreak(user.id);
}
