/**
 * Utility functions for real-time battle status, creator permissions, and scheduled countdowns.
 */

export function resolveBattleStatus(battle: any, nowMs: number = Date.now()): 'LIVE' | 'UPCOMING' | 'COMPLETED' | 'CANCELLED' {
  if (!battle) return 'UPCOMING';
  if (battle.status === 'CANCELLED') return 'CANCELLED';
  if (battle.status === 'COMPLETED') return 'COMPLETED';

  const startTime = battle.start_time ? new Date(battle.start_time).getTime() : null;
  const durationMs = (battle.duration_minutes || 30) * 60 * 1000;
  const endTime = battle.end_time
    ? new Date(battle.end_time).getTime()
    : startTime
    ? startTime + durationMs
    : null;

  if (startTime && Number.isFinite(startTime)) {
    if (nowMs < startTime) {
      return 'UPCOMING';
    }
    if (endTime && nowMs > endTime) {
      return 'COMPLETED';
    }
    if (nowMs >= startTime && (!endTime || nowMs <= endTime)) {
      return 'LIVE';
    }
  }

  if (battle.status === 'LIVE') return 'LIVE';
  if (battle.status === 'COMPLETED') return 'COMPLETED';
  return 'UPCOMING';
}

export function isExactBattleCreator(
  battle: { created_by?: string | null } | null | undefined,
  userId?: string | null
): boolean {
  return Boolean(userId && battle?.created_by && battle.created_by === userId);
}

export function isScheduledBattleInFuture(
  battle: { status?: string | null; start_time?: string | null } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!battle?.start_time) return false;
  if (battle.status === 'LIVE' || battle.status === 'COMPLETED' || battle.status === 'CANCELLED') {
    return false;
  }
  const startMs = new Date(battle.start_time).getTime();
  return Number.isFinite(startMs) && startMs > nowMs;
}

export interface BattleCountdownResult {
  expired: boolean;
  totalMs: number;
  label: string;
  parts: {
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
  };
}

export function formatBattleCountdown(targetIso?: string | null, nowMs: number = Date.now()): BattleCountdownResult {
  if (!targetIso) {
    return { expired: true, totalMs: 0, label: '00m 00s', parts: { days: 0, hours: 0, minutes: 0, seconds: 0 } };
  }

  const targetMs = new Date(targetIso).getTime();
  if (!Number.isFinite(targetMs)) {
    return { expired: true, totalMs: 0, label: '00m 00s', parts: { days: 0, hours: 0, minutes: 0, seconds: 0 } };
  }

  const diffMs = Math.max(0, targetMs - nowMs);
  if (diffMs <= 0) {
    return { expired: true, totalMs: 0, label: 'Starting now', parts: { days: 0, hours: 0, minutes: 0, seconds: 0 } };
  }

  const totalSecs = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSecs / 86400);
  const hours = Math.floor((totalSecs % 86400) / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;

  const pad = (v: number) => String(v).padStart(2, '0');
  const label =
    days > 0
      ? `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`
      : hours > 0
      ? `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`
      : `${pad(minutes)}m ${pad(seconds)}s`;

  return {
    expired: false,
    totalMs: diffMs,
    label,
    parts: { days, hours, minutes, seconds },
  };
}

export function formatScheduledStartLocal(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
