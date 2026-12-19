import type { BattleAntiCheatConfig } from './battleConfig';

export type AntiCheatEventType =
  | 'PASTE'
  | 'TAB_SWITCH'
  | 'FOCUS_LOSS'
  | 'FULLSCREEN_EXIT'
  | 'DEVTOOLS';

export type AntiCheatClientEventType =
  | 'paste'
  | 'tab_switch'
  | 'focus_loss'
  | 'fullscreen_exit'
  | 'devtools';

export type ParticipantAntiCheatStatus = 'CLEAN' | 'WARNING' | 'FLAGGED' | 'DISQUALIFIED';

export interface ParsedViolationEntry {
  raw: string;
  timestamp: string | null;
  eventType: string;
  detail: string;
}

export interface ParticipantAntiCheatSummary {
  status: ParticipantAntiCheatStatus;
  totalViolations: number;
  flagThreshold: number;
  warningThreshold: number;
  isFlagged: boolean;
  isDisqualified: boolean;
  counts: {
    paste: number;
    tabSwitch: number;
    focusLoss: number;
    devtools: number;
  };
  logs: ParsedViolationEntry[];
}

export const DISQUALIFIED_LOG_PREFIX = '[DISQUALIFIED]';

const CLIENT_TO_CANONICAL_EVENT: Record<string, AntiCheatEventType> = {
  paste: 'PASTE',
  tab_switch: 'TAB_SWITCH',
  focus_loss: 'FOCUS_LOSS',
  fullscreen_exit: 'FULLSCREEN_EXIT',
  devtools: 'DEVTOOLS',
};

export function mapAntiCheatEventType(raw?: string | null): AntiCheatEventType | null {
  if (!raw) return null;
  return CLIENT_TO_CANONICAL_EVENT[raw.trim().toLowerCase()] ?? null;
}

/**
 * Checks whether a given telemetry category is actively monitored according to battle settings.
 */
export function isAntiCheatEventEnabledForConfig(
  eventType: AntiCheatEventType,
  config: BattleAntiCheatConfig
): boolean {
  if (!config.anti_cheat_enabled) return false;
  if (eventType === 'PASTE') return Boolean(config.block_external_paste);
  if (eventType === 'TAB_SWITCH' || eventType === 'FOCUS_LOSS') {
    return Boolean(config.track_tab_switches);
  }
  if (eventType === 'FULLSCREEN_EXIT') {
    return Boolean(config.fullscreen_required);
  }
  if (eventType === 'DEVTOOLS') return true;
  return false;
}

/**
 * Coalesces correlated browser events into a single dedupe bucket so switching tabs
 * (`blur` + `visibilitychange`) or opening DevTools (`F12` + `blur`) never inflates counts.
 */
export function resolveAntiCheatCoalesceGroup(eventType: AntiCheatEventType): string {
  switch (eventType) {
    case 'TAB_SWITCH':
    case 'FOCUS_LOSS':
    case 'FULLSCREEN_EXIT':
      return 'attention_shift';
    case 'DEVTOOLS':
      return 'devtools';
    case 'PASTE':
      return 'paste';
    default:
      return eventType;
  }
}

export function createViolationBurstDeduper(windowMs = 2000) {
  const lastByGroup = new Map<string, number>();
  const seenEventIds = new Map<string, number>();

  return {
    shouldRecord(args: {
      eventType: AntiCheatEventType;
      eventId?: string | null;
      nowMs?: number;
    }): { allowed: boolean; reason?: 'duplicate_event_id' | 'coalesced_burst' } {
      const nowMs = args.nowMs ?? Date.now();
      const eventId = args.eventId?.trim();
      if (eventId) {
        const seenAt = seenEventIds.get(eventId);
        if (seenAt !== undefined && nowMs - seenAt < 60_000) {
          return { allowed: false, reason: 'duplicate_event_id' };
        }
        seenEventIds.set(eventId, nowMs);
        if (seenEventIds.size > 300) {
          for (const [id, ts] of seenEventIds.entries()) {
            if (nowMs - ts >= 60_000) seenEventIds.delete(id);
          }
        }
      }

      const group = resolveAntiCheatCoalesceGroup(args.eventType);
      const lastGroupTs = lastByGroup.get(group);
      // DevTools keydown often causes immediate window blur; treat blur within window as same burst
      const attentionShiftTs =
        group === 'attention_shift' ? lastByGroup.get('devtools') : undefined;
      const effectiveLastTs =
        lastGroupTs !== undefined && attentionShiftTs !== undefined
          ? Math.max(lastGroupTs, attentionShiftTs)
          : lastGroupTs ?? attentionShiftTs;

      if (effectiveLastTs !== undefined && nowMs - effectiveLastTs < windowMs) {
        return { allowed: false, reason: 'coalesced_burst' };
      }

      lastByGroup.set(group, nowMs);
      return { allowed: true };
    },
    reset(): void {
      lastByGroup.clear();
      seenEventIds.clear();
    },
  };
}

export function parseSuspiciousLogEntry(entry: string): ParsedViolationEntry {
  const raw = String(entry || '').trim();
  const match = raw.match(/^\[([^\]]+)\]\s*([A-Z_]+)(?::\s*(.*))?$/);
  if (match) {
    return {
      raw,
      timestamp: match[1] || null,
      eventType: match[2] || 'EVENT',
      detail: match[3] || '',
    };
  }
  return {
    raw,
    timestamp: null,
    eventType: raw.includes(DISQUALIFIED_LOG_PREFIX) ? 'DISQUALIFIED' : 'NOTICE',
    detail: raw,
  };
}

/**
 * Authoritatively derives Clear / Warning / Flagged / Disqualified status from persisted participant fields.
 * Browser events (tab switches, blur, paste, fullscreen exit, devtools) can set WARNING or FLAGGED,
 * NEVER auto-disqualifying participants. DISQUALIFIED requires an explicit server/host action record.
 */
export function deriveParticipantAntiCheatStatus(args: {
  participant: {
    suspicious_paste_count?: number | null;
    tab_switch_count?: number | null;
    focus_loss_count?: number | null;
    devtools_count?: number | null;
    total_violations?: number | null;
    is_flagged?: boolean | null;
    is_disqualified?: boolean | null;
    suspicious_log?: string[] | null;
  } | null | undefined;
  config?: Partial<BattleAntiCheatConfig> | null;
  battle?: Record<string, any> | null;
}): ParticipantAntiCheatSummary {
  const resolvedConfig = args.config || (args.battle?.anti_cheat_config as Partial<BattleAntiCheatConfig> | undefined);
  const rawFlagThresh = Number(resolvedConfig?.tab_switch_threshold ?? 3);
  const flagThreshold = Math.max(1, Math.min(50, Number.isFinite(rawFlagThresh) ? Math.floor(rawFlagThresh) : 3));
  const rawWarnThresh = Number(resolvedConfig?.warning_threshold ?? 1);
  const warningThreshold = Math.max(
    1,
    Math.min(flagThreshold, Number.isFinite(rawWarnThresh) ? Math.floor(rawWarnThresh) : 1)
  );

  const p = args.participant || {};
  const paste = Math.max(0, Number(p.suspicious_paste_count || 0));
  const tabSwitch = Math.max(0, Number(p.tab_switch_count || 0));
  const focusLoss = Math.max(0, Number(p.focus_loss_count || 0));
  const devtools = Math.max(0, Number(p.devtools_count || 0));
  const computedTotal = paste + tabSwitch + focusLoss + devtools;
  const totalViolations = Math.max(computedTotal, Number(p.total_violations || 0));

  const rawLogs = Array.isArray(p.suspicious_log) ? p.suspicious_log : [];
  const logs = rawLogs.map(parseSuspiciousLogEntry);

  const hasExplicitDisqualify =
    Boolean(p.is_disqualified) ||
    rawLogs.some((line) => typeof line === 'string' && line.includes(DISQUALIFIED_LOG_PREFIX));

  const isFlagged = Boolean(p.is_flagged) || totalViolations >= flagThreshold;

  let status: ParticipantAntiCheatStatus = 'CLEAN';
  if (hasExplicitDisqualify) {
    status = 'DISQUALIFIED';
  } else if (isFlagged) {
    status = 'FLAGGED';
  } else if (totalViolations >= warningThreshold) {
    status = 'WARNING';
  }

  return {
    status,
    totalViolations,
    flagThreshold,
    warningThreshold,
    isFlagged: isFlagged || hasExplicitDisqualify,
    isDisqualified: hasExplicitDisqualify,
    counts: {
      paste,
      tabSwitch,
      focusLoss,
      devtools,
    },
    logs,
  };
}
