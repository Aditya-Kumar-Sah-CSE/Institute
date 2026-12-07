export type BattleRealtimeConnectionStatus = 'connecting' | 'live' | 'fallback';

export type BattleRealtimeScope =
  | 'battle_state'
  | 'own_submission'
  | 'own_participant'
  | 'standings_unlocked';

export interface RealtimeChangeEnvelope {
  table: 'coding_battles' | 'coding_battle_participants' | 'coding_submissions' | 'coding_battle_final_standings';
  eventType?: string;
  newRow?: Record<string, any> | null;
  oldRow?: Record<string, any> | null;
}

export const HOST_REALTIME_DEBOUNCE_MS = 600;
export const ARENA_REALTIME_DEBOUNCE_MS = 450;

/**
 * Returns polling interval ms while Realtime WebSockets act as primary push layer.
 * Uses infrequent reconciliation when subscribed, faster fallback polling when disconnected.
 */
export function resolveRealtimeFallbackPollMs(
  status: BattleRealtimeConnectionStatus,
  mode: 'host' | 'arena'
): number {
  if (status === 'live') {
    return mode === 'host' ? 20_000 : 25_000;
  }
  return mode === 'host' ? 5_000 : 10_000;
}

/**
 * Determines whether a Realtime payload in the participant/arena view should trigger
 * an authorized backend re-fetch, ensuring non-hosts never react to or leak peer active data.
 */
export function classifyArenaRealtimeEvent(args: {
  envelope: RealtimeChangeEnvelope;
  battleId: string;
  currentUserId?: string | null;
  battleStatus?: string | null;
  isHost: boolean;
}): BattleRealtimeScope[] {
  const { envelope, battleId, currentUserId, battleStatus, isHost } = args;
  const row = envelope.newRow || envelope.oldRow || {};
  const rowBattleId = row.battle_id ?? row.id;

  if (rowBattleId && rowBattleId !== battleId) {
    return [];
  }

  if (envelope.table === 'coding_battles') {
    const scopes: BattleRealtimeScope[] = ['battle_state'];
    const nextStatus = envelope.newRow?.status;
    if (nextStatus === 'COMPLETED' && (envelope.newRow?.finalized_at || battleStatus !== 'COMPLETED')) {
      scopes.push('standings_unlocked');
    }
    return scopes;
  }

  if (envelope.table === 'coding_battle_final_standings') {
    return isHost || battleStatus === 'COMPLETED' ? ['standings_unlocked'] : [];
  }

  if (envelope.table === 'coding_submissions') {
    if (currentUserId && row.student_id === currentUserId) {
      return ['own_submission'];
    }
    return [];
  }

  if (envelope.table === 'coding_battle_participants') {
    const scopes: BattleRealtimeScope[] = [];
    if (currentUserId && row.student_id === currentUserId) {
      scopes.push('own_participant');
    }
    const isPreStartHostLobby =
      isHost &&
      (battleStatus === 'DRAFT' || battleStatus === 'LOBBY' || battleStatus === 'SCHEDULED');

    if (battleStatus === 'COMPLETED' || isPreStartHostLobby) {
      scopes.push('standings_unlocked');
    }
    return scopes;
  }

  return [];
}

/**
 * Coalesces burst updates (e.g. 50-100 simultaneous submissions or batch joins) into
 * bounded backend endpoint refreshes without hammering APIs or losing the tail event.
 */
export function createDebouncedRealtimeTrigger(
  callback: () => void,
  waitMs: number = HOST_REALTIME_DEBOUNCE_MS
): { trigger: () => void; flushNow: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hasQueuedDuringCooldown = false;

  const cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    hasQueuedDuringCooldown = false;
  };

  const invoke = () => {
    timer = null;
    hasQueuedDuringCooldown = false;
    callback();
  };

  const trigger = () => {
    if (timer) {
      hasQueuedDuringCooldown = true;
      return;
    }
    timer = setTimeout(() => {
      if (hasQueuedDuringCooldown) {
        hasQueuedDuringCooldown = false;
        timer = setTimeout(invoke, Math.max(50, Math.floor(waitMs / 2)));
        callback();
        return;
      }
      invoke();
    }, waitMs);
  };

  const flushNow = () => {
    cancel();
    callback();
  };

  return { trigger, flushNow, cancel };
}

