export type BattleHostMode = 'SPECTATOR' | 'PARTICIPANT';
export type BattleScoringMode = 'POINTS' | 'ICPC';

export interface BattleAntiCheatConfig {
  anti_cheat_enabled: boolean;
  block_external_paste: boolean;
  track_tab_switches: boolean;
  tab_switch_threshold: number;
  warning_threshold?: number;
  disable_ai_assistant: boolean;
  fullscreen_required: boolean;
  enable_warnings: boolean;
}

export interface BattleCompetitiveConfig {
  host_mode: BattleHostMode;
  scoring_mode: BattleScoringMode;
  icpc_penalty_minutes: number;
  anti_cheat_config: BattleAntiCheatConfig;
}

const BATTLE_CONFIG_TAG_REGEX = /\s*<!--BCE_BATTLE_CONFIG:([\s\S]*?)-->\s*/g;
const BRANDING_TAG_REGEX = /\s*<!--BCE_BRANDING:([\s\S]*?)-->\s*/g;

export const DEFAULT_BATTLE_ANTI_CHEAT_CONFIG: BattleAntiCheatConfig = {
  anti_cheat_enabled: true,
  block_external_paste: true,
  track_tab_switches: true,
  tab_switch_threshold: 3,
  warning_threshold: 1,
  disable_ai_assistant: true,
  fullscreen_required: false,
  enable_warnings: true,
};

function toBool(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (val === 'true' || val === 1) return true;
  if (val === 'false' || val === 0) return false;
  return fallback;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

/**
 * Normalizes creator-configured anti-cheat flags cleanly across nested objects and legacy camelCase fields.
 */
export function normalizeBattleAntiCheatConfig(input: any): BattleAntiCheatConfig {
  const src = input && typeof input === 'object' ? input : {};
  const enabled = toBool(
    src.anti_cheat_enabled ?? src.antiCheatEnabled,
    DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.anti_cheat_enabled
  );

  if (!enabled) {
    const flagThresh = clampInt(src.tab_switch_threshold ?? src.tabSwitchThreshold, 1, 50, 3);
    return {
      anti_cheat_enabled: false,
      block_external_paste: false,
      track_tab_switches: false,
      tab_switch_threshold: flagThresh,
      warning_threshold: clampInt(src.warning_threshold ?? src.warningThreshold, 1, flagThresh, 1),
      disable_ai_assistant: toBool(src.disable_ai_assistant ?? src.disableAiAssistant, true),
      fullscreen_required: false,
      enable_warnings: false,
    };
  }

  const flagThreshold = clampInt(
    src.tab_switch_threshold ?? src.tabSwitchThreshold,
    1,
    50,
    DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.tab_switch_threshold
  );

  return {
    anti_cheat_enabled: true,
    block_external_paste: toBool(
      src.block_external_paste ?? src.blockExternalPaste ?? src.disable_copy_paste ?? src.disableCopyPaste,
      DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.block_external_paste
    ),
    track_tab_switches: toBool(
      src.track_tab_switches ?? src.trackTabSwitches,
      DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.track_tab_switches
    ),
    tab_switch_threshold: flagThreshold,
    warning_threshold: clampInt(
      src.warning_threshold ?? src.warningThreshold,
      1,
      flagThreshold,
      DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.warning_threshold ?? 1
    ),
    disable_ai_assistant: toBool(
      src.disable_ai_assistant ?? src.disableAiAssistant,
      DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.disable_ai_assistant
    ),
    fullscreen_required: toBool(
      src.fullscreen_required ?? src.fullscreenRequired ?? src.require_fullscreen ?? src.requireFullscreen,
      DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.fullscreen_required
    ),
    enable_warnings: toBool(
      src.enable_warnings ?? src.enableWarnings,
      DEFAULT_BATTLE_ANTI_CHEAT_CONFIG.enable_warnings
    ),
  };
}

/**
 * Normalizes top-level competitive contest configuration (host mode, scoring mode, ICPC penalty, anti-cheat).
 */
export function normalizeBattleConfig(input: any): BattleCompetitiveConfig {
  const src = input && typeof input === 'object' ? input : {};
  const rawHostMode = String(src.host_mode ?? src.hostMode ?? 'SPECTATOR').toUpperCase();
  const host_mode: BattleHostMode = rawHostMode === 'PARTICIPANT' ? 'PARTICIPANT' : 'SPECTATOR';

  const rawScoringMode = String(src.scoring_mode ?? src.scoringMode ?? 'POINTS').toUpperCase();
  const scoring_mode: BattleScoringMode = rawScoringMode === 'ICPC' ? 'ICPC' : 'POINTS';

  const icpc_penalty_minutes = clampInt(
    src.icpc_penalty_minutes ?? src.icpcPenaltyMinutes,
    0,
    120,
    20
  );

  const antiCheatInput =
    src.anti_cheat_config ?? src.antiCheatConfig ?? src;

  return {
    host_mode,
    scoring_mode,
    icpc_penalty_minutes,
    anti_cheat_config: normalizeBattleAntiCheatConfig(antiCheatInput),
  };
}

export function stripBattleConfigFromDescription(description?: string | null): string {
  if (!description || typeof description !== 'string') return '';
  return description.replace(BATTLE_CONFIG_TAG_REGEX, '').trim();
}

export function extractBattleConfigMetadata(description?: string | null): Partial<BattleCompetitiveConfig> {
  if (!description || typeof description !== 'string') return {};
  const matches = Array.from(description.matchAll(BATTLE_CONFIG_TAG_REGEX));
  const last = matches[matches.length - 1];
  if (!last?.[1]) return {};
  try {
    const parsed = JSON.parse(last[1]);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Encodes competitive settings into description metadata while preserving visible text and branding metadata.
 */
export function encodeBattleConfigDescription(
  description: string | null | undefined,
  config: BattleCompetitiveConfig
): string {
  const withoutConfig = stripBattleConfigFromDescription(description);
  const tag = `<!--BCE_BATTLE_CONFIG:${JSON.stringify(config)}-->`;
  return withoutConfig ? `${withoutConfig}\n\n${tag}` : tag;
}

/**
 * Hydrates a battle record with normalized competitive settings from DB columns or description metadata,
 * stripping internal config tags from the user-visible description.
 */
export function hydrateBattleConfig<T extends Record<string, any>>(battle: T): T & BattleCompetitiveConfig {
  if (!battle || typeof battle !== 'object') {
    return battle as T & BattleCompetitiveConfig;
  }

  const rawDesc = typeof battle.description === 'string' ? battle.description : '';
  const descMeta = extractBattleConfigMetadata(rawDesc);

  const mergedConfig = normalizeBattleConfig({
    host_mode: battle.host_mode ?? descMeta.host_mode ?? 'SPECTATOR',
    scoring_mode: battle.scoring_mode ?? descMeta.scoring_mode ?? 'POINTS',
    icpc_penalty_minutes: battle.icpc_penalty_minutes ?? descMeta.icpc_penalty_minutes ?? 20,
    anti_cheat_config: battle.anti_cheat_config ?? descMeta.anti_cheat_config,
  });

  const cleanDescription = rawDesc
    .replace(BATTLE_CONFIG_TAG_REGEX, '')
    .replace(BRANDING_TAG_REGEX, '')
    .trim();

  return {
    ...battle,
    ...mergedConfig,
    description: cleanDescription || null,
  };
}

/**
 * Resolves the violation flagging threshold configured for this battle.
 */
export function getBattleViolationThreshold(config?: Partial<BattleAntiCheatConfig> | null): number {
  const normalized = normalizeBattleAntiCheatConfig(config);
  return Math.max(1, normalized.tab_switch_threshold || 3);
}

export interface ActiveBattleAiBlockResult {
  allowed: boolean;
  code?: 'BATTLE_AI_DISABLED';
  message?: string;
  battleId?: string;
  battleTitle?: string;
}

/**
 * Pure predicate deciding whether an AI request is forbidden during an active competitive battle.
 * Creators acting strictly as spectators are unaffected; active participants (and explicitly
 * participant-mode hosts) are blocked whenever the battle disables Debuggerzz AI.
 */
export function evaluateActiveBattleAiBlock(args: {
  userId: string;
  battle: {
    id: string;
    title?: string | null;
    status?: string | null;
    created_by?: string | null;
    end_time?: string | null;
    start_time?: string | null;
    host_mode?: string | null;
    anti_cheat_config?: any;
    description?: string | null;
  } | null;
  participant?: { student_id?: string | null; participation_role?: string | null } | null;
  nowMs?: number;
}): ActiveBattleAiBlockResult {
  const { userId, battle, participant, nowMs = Date.now() } = args;
  if (!battle || !participant) return { allowed: true };

  if (battle.status !== 'LIVE' && battle.status !== 'FINALIZING') {
    return { allowed: true };
  }

  const endMs = battle.end_time ? new Date(battle.end_time).getTime() : null;
  if (battle.status === 'LIVE' && endMs !== null && Number.isFinite(endMs) && nowMs >= endMs) {
    return { allowed: true };
  }

  const config = hydrateBattleConfig(battle);
  if (!config.anti_cheat_config.disable_ai_assistant) {
    return { allowed: true };
  }

  const isCreator = battle.created_by === userId;
  const isParticipantHost =
    participant.participation_role === 'CREATOR_PARTICIPANT' || config.host_mode === 'PARTICIPANT';

  if (isCreator && !isParticipantHost) {
    return { allowed: true };
  }

  return {
    allowed: false,
    code: 'BATTLE_AI_DISABLED',
    battleId: battle.id,
    battleTitle: battle.title || 'Live Battle',
    message: 'Debuggerzz AI assistance is disabled while participating in an active competitive battle.',
  };
}

export interface BattleParticipationMode {
  teamMode: boolean;
  minTeamSize: number;
  maxTeamSize: number;
  isTeamBattle: boolean;
}

/**
 * Normalizes Solo vs Team battle configuration across client and server.
 * A battle only supports team mode when `team_mode` is true and `max_team_size > 1`.
 */
export function resolveBattleParticipationMode(
  battle: Record<string, any> | null | undefined
): BattleParticipationMode {
  const rawTeamMode = Boolean(battle?.team_mode ?? battle?.teamMode);
  const rawMax = battle?.max_team_size ?? battle?.maxTeamSize;
  const parsedMax =
    rawMax !== undefined && rawMax !== null && Number.isFinite(Number(rawMax))
      ? Math.trunc(Number(rawMax))
      : rawTeamMode
      ? 4
      : 1;

  if (!rawTeamMode || parsedMax <= 1) {
    return {
      teamMode: false,
      minTeamSize: 1,
      maxTeamSize: 1,
      isTeamBattle: false,
    };
  }

  const maxTeamSize = Math.max(2, parsedMax);
  const rawMin = battle?.min_team_size ?? battle?.minTeamSize;
  const parsedMin =
    rawMin !== undefined && rawMin !== null && Number.isFinite(Number(rawMin))
      ? Math.trunc(Number(rawMin))
      : 1;
  const minTeamSize = Math.max(1, Math.min(parsedMin, maxTeamSize));

  return {
    teamMode: true,
    minTeamSize,
    maxTeamSize,
    isTeamBattle: true,
  };
}


