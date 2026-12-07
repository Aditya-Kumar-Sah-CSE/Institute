export type BattleLifecycleStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'LOBBY'
  | 'LIVE'
  | 'FINALIZING'
  | 'COMPLETED'
  | 'CANCELLED';

const STATUS_STAGE_ORDER: Record<string, number> = {
  DRAFT: 0,
  SCHEDULED: 1,
  LOBBY: 2,
  LIVE: 3,
  FINALIZING: 4,
  COMPLETED: 5,
  CANCELLED: 5,
};

export function getBattleStageOrder(status?: string | null): number {
  if (!status) return -1;
  return STATUS_STAGE_ORDER[status] ?? -1;
}

/**
 * Prevents stale polls or delayed Realtime events from reverting battle lifecycle states
 * (for example, flipping FINALIZING back to LIVE right after local timer expiry, or
 * leaving COMPLETED/CANCELLED). A FINALIZING -> LIVE transition is permitted ONLY if
 * an explicit server payload proves the contest end_time is still in the future.
 */
export function isMonotonicBattleStatusTransition(args: {
  currentStatus?: string | null;
  nextStatus?: string | null;
  nextEndTime?: string | null;
  nextFinalizedAt?: string | null;
  serverNowIso?: string | null;
}): boolean {
  const { currentStatus, nextStatus, nextEndTime, nextFinalizedAt, serverNowIso } = args;
  if (!nextStatus) return false;
  if (!currentStatus) return true;
  if (currentStatus === nextStatus) return true;

  if (currentStatus === 'COMPLETED' || currentStatus === 'CANCELLED') {
    return false;
  }

  const currentRank = getBattleStageOrder(currentStatus);
  const nextRank = getBattleStageOrder(nextStatus);
  if (currentRank < 0 || nextRank < 0) {
    return true;
  }

  if (nextRank > currentRank) {
    return true;
  }

  // Allow FINALIZING -> LIVE ONLY if server explicitly extended end_time into the future
  if (currentStatus === 'FINALIZING' && nextStatus === 'LIVE' && nextEndTime && !nextFinalizedAt) {
    const endMs = new Date(nextEndTime).getTime();
    const refNowMs = serverNowIso ? new Date(serverNowIso).getTime() : Date.now();
    if (Number.isFinite(endMs) && Number.isFinite(refNowMs) && endMs > refNowMs + 2000) {
      return true;
    }
  }

  return false;
}

export interface BattleMergeResult<T extends Record<string, any>> {
  battle: T;
  changed: boolean;
  rejectedStale: boolean;
}

/**
 * Merges incoming light poll or Realtime updates into battle state monotonically and
 * returns `changed: false` when all tracked fields are identical so React avoids noisy re-renders.
 */
export function mergeMonotonicBattleState<T extends Record<string, any>>(
  prev: T,
  incoming: Record<string, any> | null | undefined,
  serverNowIso?: string | null
): BattleMergeResult<T> {
  if (!prev || !incoming || typeof incoming !== 'object') {
    return { battle: prev, changed: false, rejectedStale: false };
  }

  const nextStatus = typeof incoming.status === 'string' ? incoming.status : prev.status;
  const canAcceptStatus = isMonotonicBattleStatusTransition({
    currentStatus: prev.status,
    nextStatus,
    nextEndTime: incoming.end_time ?? prev.end_time ?? null,
    nextFinalizedAt: incoming.finalized_at ?? prev.finalized_at ?? null,
    serverNowIso,
  });

  if (!canAcceptStatus) {
    return { battle: prev, changed: false, rejectedStale: true };
  }

  const merged: Record<string, any> = {
    ...prev,
    ...incoming,
    status: nextStatus,
  };

  // Preserve rich initial relations when light polls omit them
  if (prev.coding_battle_problems && !incoming.coding_battle_problems) {
    merged.coding_battle_problems = prev.coding_battle_problems;
  }
  if (prev.profiles && !incoming.profiles) {
    merged.profiles = prev.profiles;
  }

  const keyFields: string[] = [
    'status',
    'start_time',
    'end_time',
    'finalized_at',
    'finalizing_started_at',
    'duration_minutes',
    'host_mode',
    'scoring_mode',
    'icpc_penalty_minutes',
    'title',
  ];

  const changed =
    keyFields.some((k) => ((prev as Record<string, any>)[k] ?? null) !== (merged[k] ?? null)) ||
    JSON.stringify(prev.anti_cheat_config ?? null) !== JSON.stringify(merged.anti_cheat_config ?? null);

  if (!changed) {
    return { battle: prev, changed: false, rejectedStale: false };
  }

  return { battle: merged as T, changed: true, rejectedStale: false };
}

/**
 * Sequence guard preventing slow out-of-order HTTP responses from overwriting newer UI state.
 */
export function createLatestRequestGuard() {
  let latestSeq = 0;
  let invalidated = false;

  return {
    nextSeq(): number {
      latestSeq += 1;
      return latestSeq;
    },
    isCurrent(seq: number): boolean {
      return !invalidated && seq === latestSeq;
    },
    invalidateAll(): void {
      invalidated = true;
      latestSeq += 1;
    },
    reset(): void {
      invalidated = false;
    },
  };
}

/**
 * Deduplicates rapid repeated event notifications (Realtime + overlapping listeners) by fingerprint.
 */
export function createEventDeduper(windowMs = 1500) {
  const seen = new Map<string, number>();

  return {
    shouldProcess(key: string, nowMs = Date.now()): boolean {
      const prevTs = seen.get(key);
      if (prevTs !== undefined && nowMs - prevTs < windowMs) {
        return false;
      }
      seen.set(key, nowMs);
      if (seen.size > 200) {
        for (const [k, ts] of seen.entries()) {
          if (nowMs - ts >= windowMs) {
            seen.delete(k);
          }
        }
      }
      return true;
    },
    clear(): void {
      seen.clear();
    },
  };
}

export function isActiveParticipatingBattleStatus(status?: string | null): boolean {
  return status === 'LIVE' || status === 'FINALIZING';
}

