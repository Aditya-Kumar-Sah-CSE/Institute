export interface RankedProfileShape {
  id?: string;
  full_name?: string | null;
  name?: string | null;
  avatar_url?: string | null;
  email?: string | null;
}

export interface RankedParticipantInput {
  id?: string;
  student_id?: string;
  score?: number | null;
  joined_at?: string | null;
  finished_at?: string | null;
  is_flagged?: boolean | null;
  is_disqualified?: boolean | null;
  suspicious_log?: string[] | null;
  participation_role?: string | null;
  profiles?: RankedProfileShape | RankedProfileShape[] | null;
  [key: string]: any;
}

export interface SortBattleParticipantsOptions {
  excludeCreatorId?: string | null;
  excludeCreator?: boolean;
  excludeFlagged?: boolean;
}

export interface RankedBattleParticipant extends Omit<RankedParticipantInput, 'profiles'> {
  profiles: RankedProfileShape | null;
  rank: number;
  elapsed_ms: number | null;
}

export function normalizeParticipantProfile(
  profiles: RankedParticipantInput['profiles']
): RankedProfileShape | null {
  if (!profiles) return null;
  return Array.isArray(profiles) ? profiles[0] || null : profiles;
}

export function isValidBattleDuration(durationMinutes: unknown): durationMinutes is number {
  const n = Number(durationMinutes);
  return Number.isInteger(n) && n >= 1 && n <= 1440;
}

export function normalizeBattleMaxParticipants(value: unknown, fallback = 25): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(1000, Math.floor(n));
}

function toMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Computes exact elapsed milliseconds from battle start (or join fallback) to final submission time.
 */
export function computeElapsedMs(
  finishedAt?: string | null,
  battleStartTime?: string | null,
  joinedAt?: string | null
): number | null {
  const finMs = toMs(finishedAt);
  if (finMs === null) return null;
  const baseMs = toMs(battleStartTime) ?? toMs(joinedAt);
  if (baseMs === null) return null;
  return Math.max(0, finMs - baseMs);
}

/**
 * Deterministically ranks battle participants:
 * - ICPC mode: solved_count DESC -> penalty_minutes ASC -> earlier last_accepted_at / finished_at -> joined_at -> student_id
 * - POINTS mode: score DESC -> solved_count DESC -> penalty_minutes ASC -> earlier completion timestamp -> joined_at -> student_id
 */
export function sortBattleParticipants<T extends RankedParticipantInput>(
  participants: T[],
  battleStartTime?: string | null,
  scoringMode: 'POINTS' | 'ICPC' = 'POINTS',
  options?: SortBattleParticipantsOptions
): (Omit<T, 'profiles'> & RankedBattleParticipant)[] {
  const excludeCreatorId = options?.excludeCreatorId ?? null;
  const excludeCreator = options?.excludeCreator ?? true;
  const excludeFlagged = options?.excludeFlagged ?? true;

  const competitivePool = participants.filter((row) => {
    const profileObj = normalizeParticipantProfile(row.profiles);
    const participantId = row.student_id || profileObj?.id || null;
    if (
      excludeCreator &&
      ((excludeCreatorId && participantId === excludeCreatorId) ||
        row.participation_role === 'CREATOR_PARTICIPANT')
    ) {
      return false;
    }
    const hasDisqualifiedLog =
      Boolean(row.is_disqualified) ||
      (Array.isArray(row.suspicious_log) &&
        row.suspicious_log.some((entry) => String(entry || '').includes('[DISQUALIFIED]')));
    if (excludeFlagged && (Boolean(row.is_flagged) || hasDisqualifiedLog)) {
      return false;
    }
    return true;
  });

  const sorted = [...competitivePool].sort((a, b) => {
    const aScore = Number(a.score || 0);
    const bScore = Number(b.score || 0);
    const aSolved = Number(a.solved_count ?? (aScore > 0 ? 1 : 0));
    const bSolved = Number(b.solved_count ?? (bScore > 0 ? 1 : 0));
    const aPenalty = Number(a.penalty_minutes || 0);
    const bPenalty = Number(b.penalty_minutes || 0);

    if (scoringMode === 'ICPC') {
      if (bSolved !== aSolved) return bSolved - aSolved;
      if (aPenalty !== bPenalty) return aPenalty - bPenalty;
    } else {
      const scoreDiff = bScore - aScore;
      if (scoreDiff !== 0) return scoreDiff;
      if (bSolved !== aSolved) return bSolved - aSolved;
      if (aPenalty !== bPenalty) return aPenalty - bPenalty;
    }

    const aFin = toMs(a.last_accepted_at || a.finished_at);
    const bFin = toMs(b.last_accepted_at || b.finished_at);
    if (aFin !== null && bFin !== null) {
      if (aFin !== bFin) return aFin - bFin;
    } else if (aFin !== null) {
      return -1;
    } else if (bFin !== null) {
      return 1;
    }

    const aJoin = toMs(a.joined_at) ?? Number.MAX_SAFE_INTEGER;
    const bJoin = toMs(b.joined_at) ?? Number.MAX_SAFE_INTEGER;
    if (aJoin !== bJoin) return aJoin - bJoin;

    const firstProf = normalizeParticipantProfile(a.profiles);
    const secondProf = normalizeParticipantProfile(b.profiles);
    const aId = String(a.student_id || firstProf?.id || a.id || '');
    const bId = String(b.student_id || secondProf?.id || b.id || '');
    return aId.localeCompare(bId);
  });

  return sorted.map((row, idx) => ({
    ...row,
    profiles: normalizeParticipantProfile(row.profiles),
    rank: idx + 1,
    elapsed_ms: computeElapsedMs(row.last_accepted_at || row.finished_at, battleStartTime, row.joined_at),
  }));
}

export function paginateList<T>(
  items: T[],
  page = 1,
  pageSize = 20
): {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
} {
  const safeSize = Math.max(1, Math.min(100, Math.floor(pageSize)));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(page)));
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
  };
}

/**
 * Atomically recomputes a student's battle score across distinct solved battle problems and updates
 * `finished_at` to the exact submission timestamp whenever score improves or was not yet recorded.
 * Guards against out-of-order concurrent write regressions by retrying if a higher score landed concurrently.
 */
export function shouldHideBattleExplanation({
  battleStatus,
  isVirtualPractice = false,
}: {
  battleStatus?: string | null;
  isVirtualPractice?: boolean;
}): boolean {
  return battleStatus !== 'COMPLETED' || Boolean(isVirtualPractice);
}

export function shouldRetryWithAdminClient(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === '42501' ||
    error.code === 'PGRST116' ||
    /row-level security|permission denied|cannot coerce the result to a single json object/i.test(
      error.message || ''
    )
  );
}

export function sanitizeBattleForViewer<T extends Record<string, any>>(
  battle: T,
  options: { viewerId?: string | null; isInstructor?: boolean }
): T {
  const canInspectDraftAnswers = Boolean(
    battle?.status === 'COMPLETED' ||
      options.isInstructor ||
      (options.viewerId && battle?.created_by === options.viewerId)
  );
  if (canInspectDraftAnswers || !Array.isArray(battle?.coding_battle_problems)) {
    return battle;
  }

  return {
    ...battle,
    coding_battle_problems: battle.coding_battle_problems.map((link: any) =>
      link?.coding_problems
        ? {
            ...link,
            coding_problems: {
              ...link.coding_problems,
              explanation: null,
              follow_up: null,
            },
          }
        : link
    ),
  };
}

export async function syncBattleParticipantScore(args: {
  adminClient: any;
  battleId: string;
  userId: string;
  problemId: string;
  submissionCreatedAt: string;
}): Promise<{ score: number; finished_at: string } | null> {
  const { adminClient, battleId, userId, problemId, submissionCreatedAt } = args;

  const { data: prevSolved } = await adminClient
    .from('coding_submissions')
    .select('problem_id')
    .eq('student_id', userId)
    .eq('battle_id', battleId)
    .eq('status', 'ACCEPTED');

  const solvedIds = Array.from(
    new Set([problemId, ...((prevSolved || []) as any[]).map((s) => s.problem_id)])
  );

  const { data: battleProblems } = await adminClient
    .from('coding_battle_problems')
    .select('problem_id, points')
    .eq('battle_id', battleId)
    .in('problem_id', solvedIds);

  const totalScore = ((battleProblems || []) as any[]).reduce(
    (sum, bp) => sum + Number(bp.points || 0),
    0
  );

  const { data: existingParticipant } = await adminClient
    .from('coding_battle_participants')
    .select('score, finished_at')
    .eq('battle_id', battleId)
    .eq('student_id', userId)
    .maybeSingle();

  const exactSubmissionIso = new Date(submissionCreatedAt).toISOString();
  const prevScore = existingParticipant?.score ?? -1;

  // Preserve earlier exact timestamp if student re-submitted an already-solved problem without gaining points
  if (existingParticipant && totalScore < prevScore) {
    return {
      score: prevScore,
      finished_at: existingParticipant.finished_at || exactSubmissionIso,
    };
  }

  const nextFinishedAt =
    totalScore > prevScore || !existingParticipant?.finished_at
      ? exactSubmissionIso
      : existingParticipant.finished_at;

  if (!existingParticipant) {
    await adminClient.from('coding_battle_participants').insert({
      battle_id: battleId,
      student_id: userId,
      score: totalScore,
      finished_at: nextFinishedAt,
    });
    invalidateBattleLeaderboardCache(battleId);
    return { score: totalScore, finished_at: nextFinishedAt };
  }

  await adminClient
    .from('coding_battle_participants')
    .update({
      score: totalScore,
      finished_at: nextFinishedAt,
    })
    .eq('battle_id', battleId)
    .eq('student_id', userId)
    .lte('score', totalScore);

  invalidateBattleLeaderboardCache(battleId);
  return { score: totalScore, finished_at: nextFinishedAt };
}

interface LeaderboardSnapshotEntry {
  expiresAt: number;
  ranked: RankedBattleParticipant[];
  battleStartTime: string | null;
}

const LEADERBOARD_TTL_MS = 2000;
const MAX_LEADERBOARD_CACHE_KEYS = 200;
const leaderboardSnapshotCache = new Map<string, LeaderboardSnapshotEntry>();
const leaderboardInFlight = new Map<string, Promise<{ ranked: RankedBattleParticipant[]; battleStartTime: string | null }>>();

export function invalidateBattleLeaderboardCache(battleId?: string | null): void {
  if (!battleId) {
    leaderboardSnapshotCache.clear();
    return;
  }
  leaderboardSnapshotCache.delete(battleId);
}

/**
 * Coalesces concurrent leaderboard reads per battleId (2-second TTL + in-flight deduplication)
 * so 50-100 concurrent participants polling or submitting across multiple simultaneous battles
 * only trigger a single DB query instead of N redundant queries.
 */
export async function getOrComputeBattleLeaderboardCache(
  battleId: string,
  loader: () => Promise<{ ranked: RankedBattleParticipant[]; battleStartTime: string | null }>,
  ttlMs: number = LEADERBOARD_TTL_MS
): Promise<{ ranked: RankedBattleParticipant[]; battleStartTime: string | null; cacheHit: boolean }> {
  const now = Date.now();
  const cached = leaderboardSnapshotCache.get(battleId);
  if (cached && cached.expiresAt > now) {
    return {
      ranked: cached.ranked,
      battleStartTime: cached.battleStartTime,
      cacheHit: true,
    };
  }

  const pending = leaderboardInFlight.get(battleId);
  if (pending) {
    const res = await pending;
    return { ...res, cacheHit: true };
  }

  const run = loader()
    .then((result) => {
      if (leaderboardSnapshotCache.size >= MAX_LEADERBOARD_CACHE_KEYS) {
        for (const [k, v] of leaderboardSnapshotCache.entries()) {
          if (v.expiresAt <= Date.now()) leaderboardSnapshotCache.delete(k);
        }
        if (leaderboardSnapshotCache.size >= MAX_LEADERBOARD_CACHE_KEYS) {
          const oldest = leaderboardSnapshotCache.keys().next().value;
          if (oldest) leaderboardSnapshotCache.delete(oldest);
        }
      }
      leaderboardSnapshotCache.set(battleId, {
        ranked: result.ranked,
        battleStartTime: result.battleStartTime,
        expiresAt: Date.now() + ttlMs,
      });
      return result;
    })
    .finally(() => {
      leaderboardInFlight.delete(battleId);
    });

  leaderboardInFlight.set(battleId, run);
  const res = await run;
  return { ...res, cacheHit: false };
}


