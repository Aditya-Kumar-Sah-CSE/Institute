import {
  DEFAULT_EMAIL_TIMEZONE,
  NOTIFICATION_PRIORITY,
  buildDedupKey,
  getLocalDateKey,
  normalizeEmail,
} from './config';
import { isEligibleStudentProfile } from './service';
import type { BattleLifecycleEvent } from './templates';

async function insertBattleQueueRow(args: {
  adminClient: any;
  userId: string;
  email: string;
  battleId: string;
  eventType: BattleLifecycleEvent;
  metadata: Record<string, unknown>;
}): Promise<{ id: string | null; outcome: string }> {
  const dateKey = getLocalDateKey(new Date(), DEFAULT_EMAIL_TIMEZONE);
  const dedupKey = buildDedupKey(args.eventType, args.userId, args.battleId);
  const priority = NOTIFICATION_PRIORITY[args.eventType] ?? 5;

  const basePayload: Record<string, unknown> = {
    user_id: args.userId,
    recipient_email: normalizeEmail(args.email),
    notification_type: args.eventType,
    dedup_key: dedupKey,
    battle_id: args.battleId,
    scheduled_date_ist: dateKey,
    status: 'pending',
    metadata: args.metadata,
  };

  let res = await args.adminClient
    .from('email_delivery_logs')
    .insert({ ...basePayload, priority })
    .select('id')
    .single();

  // Graceful fallback if migration 168 (priority column) not yet applied
  if (res?.error && res.error.code === '42703') {
    res = await args.adminClient
      .from('email_delivery_logs')
      .insert(basePayload)
      .select('id')
      .single();
  }

  if (res?.error) {
    if (res.error.code === '23505') return { id: null, outcome: 'duplicate_skipped' };
    if (res.error.code === '23514' || res.error.code === '42703') {
      console.warn(`[BATTLE EMAIL] Skipping ${args.eventType} enqueue until migration 168 is applied.`);
      return { id: null, outcome: 'migration_168_pending' };
    }
    throw new Error(res.error.message);
  }

  return { id: res?.data?.id || null, outcome: 'enqueued' };
}

/**
 * Durably enqueue a battle registration confirmation email for one student.
 */
export async function enqueueBattleRegistrationEmail(args: {
  adminClient: any;
  userId: string;
  battleId: string;
  battleTitle: string;
  joinCode?: string | null;
  durationMinutes?: number | null;
}): Promise<{ logId: string | null; outcome: string }> {
  const { data: profile } = await args.adminClient
    .from('profiles')
    .select('id, name, email, role, status')
    .eq('id', args.userId)
    .maybeSingle();

  if (!isEligibleStudentProfile(profile)) {
    return { logId: null, outcome: 'non_student_skipped' };
  }

  const email = normalizeEmail(profile.email);
  const { data: prefs } = await args.adminClient
    .from('student_email_preferences')
    .select('unsubscribed_all')
    .eq('user_id', args.userId)
    .maybeSingle();
  if (prefs?.unsubscribed_all === true) {
    return { logId: null, outcome: 'opted_out' };
  }

  const { data: supp } = await args.adminClient
    .from('email_suppressions')
    .select('email')
    .eq('email', email)
    .maybeSingle();
  if (supp) return { logId: null, outcome: 'suppressed' };

  const res = await insertBattleQueueRow({
    adminClient: args.adminClient,
    userId: args.userId,
    email,
    battleId: args.battleId,
    eventType: 'battle_registration',
    metadata: {
      battleId: args.battleId,
      battleTitle: args.battleTitle,
      joinCode: args.joinCode || null,
      durationMinutes: args.durationMinutes || null,
    },
  });
  return { logId: res.id, outcome: res.outcome };
}

/**
 * Durably enqueue lifecycle emails (start, reminder, invitation, result, winner)
 * for participants of a Live Battle. Idempotent via (eventType:userId:battleId).
 */
export async function enqueueBattleParticipantsEventEmails(args: {
  adminClient: any;
  battleId: string;
  battleTitle: string;
  eventType: Exclude<BattleLifecycleEvent, 'battle_registration'>;
  joinCode?: string | null;
  durationMinutes?: number | null;
  participants?: Array<{
    student_id: string;
    rank?: number | null;
    score?: number | null;
    solved_count?: number | null;
  }>;
}): Promise<{ enqueued: number; skipped: number; duplicates: number }> {
  let participants = args.participants ?? [];
  if (!args.participants) {
    const { data } = await args.adminClient
      .from('coding_battle_participants')
      .select('student_id, rank, score, solved_count')
      .eq('battle_id', args.battleId)
      .limit(1000);
    participants = data || [];
  }

  if (participants.length === 0) {
    return { enqueued: 0, skipped: 0, duplicates: 0 };
  }

  // For winner event, target strictly rank #1 participant(s)
  const targetList =
    args.eventType === 'battle_winner'
      ? participants.filter((p) => p.rank === 1)
      : participants;

  const ids = Array.from(new Set(targetList.map((p) => String(p.student_id || '')).filter(Boolean)));
  if (ids.length === 0) return { enqueued: 0, skipped: 0, duplicates: 0 };

  const [{ data: profiles }, { data: prefs }] = await Promise.all([
    args.adminClient
      .from('profiles')
      .select('id, name, email, role, status')
      .in('id', ids)
      .eq('role', 'student'),
    args.adminClient
      .from('student_email_preferences')
      .select('user_id, unsubscribed_all')
      .in('user_id', ids),
  ]);

  const profileMap = new Map<string, any>((profiles || []).map((p: any) => [String(p.id), p]));
  const unsubSet = new Set<string>(
    (prefs || []).filter((r: any) => r.unsubscribed_all === true).map((r: any) => String(r.user_id))
  );

  let enqueued = 0;
  let skipped = 0;
  let duplicates = 0;

  for (const part of targetList) {
    const uid = String(part.student_id || '');
    const prof = profileMap.get(uid);
    if (!isEligibleStudentProfile(prof) || unsubSet.has(uid)) {
      skipped++;
      continue;
    }

    const res = await insertBattleQueueRow({
      adminClient: args.adminClient,
      userId: uid,
      email: prof.email,
      battleId: args.battleId,
      eventType: args.eventType,
      metadata: {
        battleId: args.battleId,
        battleTitle: args.battleTitle,
        joinCode: args.joinCode || null,
        durationMinutes: args.durationMinutes || null,
        rank: typeof part.rank === 'number' ? part.rank : null,
        score: typeof part.score === 'number' ? part.score : null,
        solvedCount: typeof part.solved_count === 'number' ? part.solved_count : null,
      },
    });

    if (res.outcome === 'enqueued') enqueued++;
    else if (res.outcome === 'duplicate_skipped') duplicates++;
    else skipped++;
  }

  return { enqueued, skipped, duplicates };
}

