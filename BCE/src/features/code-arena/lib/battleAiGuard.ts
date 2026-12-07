import { getOptionalAdminClient } from '@/features/code-arena/server';
import {
  evaluateActiveBattleAiBlock,
  hydrateBattleConfig,
  type ActiveBattleAiBlockResult,
} from './battleConfig';

export { evaluateActiveBattleAiBlock, type ActiveBattleAiBlockResult };

const GUARD_CACHE_TTL_MS = 1500;
const guardCache = new Map<string, { expiresAt: number; result: ActiveBattleAiBlockResult }>();

export function invalidateBattleAiGuardCache(userId?: string): void {
  if (!userId) {
    guardCache.clear();
    return;
  }
  guardCache.delete(userId);
}

/**
 * Server-side guard verifying whether `userId` is currently participating in any LIVE competitive battle
 * with AI assistance disabled, or targeting a LIVE battle's problem/context.
 */
export async function assertActiveBattleAiAllowed(args: {
  userId: string;
  battleId?: string | null;
  problemId?: string | null;
}): Promise<ActiveBattleAiBlockResult> {
  const { userId, battleId } = args;
  if (!userId) return { allowed: true };

  const cacheKey = `${userId}:${battleId || ''}`;
  const cached = guardCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return { allowed: true };
  }

  const nowIso = new Date().toISOString();
  const { data: enrollments } = await adminClient
    .from('coding_battle_participants')
    .select(
      '*, coding_battles!inner(*)'
    )
    .eq('student_id', userId)
    .eq('coding_battles.status', 'LIVE');

  let decision: ActiveBattleAiBlockResult = { allowed: true };
  for (const row of (enrollments || []) as any[]) {
    const battle = Array.isArray(row.coding_battles) ? row.coding_battles[0] : row.coding_battles;
    if (!battle) continue;
    if (battle.end_time && battle.end_time <= nowIso) continue;
    const evalRes = evaluateActiveBattleAiBlock({
      userId,
      battle,
      participant: row,
    });
    if (!evalRes.allowed) {
      decision = evalRes;
      break;
    }
  }

  if (decision.allowed && battleId) {
    const { data: explicitBattle } = await adminClient
      .from('coding_battles')
      .select('*')
      .eq('id', battleId)
      .eq('status', 'LIVE')
      .maybeSingle();

    if (explicitBattle && (!explicitBattle.end_time || explicitBattle.end_time > nowIso)) {
      const config = hydrateBattleConfig(explicitBattle);
      if (config.anti_cheat_config.disable_ai_assistant && explicitBattle.created_by !== userId) {
        decision = {
          allowed: false,
          code: 'BATTLE_AI_DISABLED',
          battleId: explicitBattle.id,
          battleTitle: explicitBattle.title || 'Live Battle',
          message: 'Debuggerzz AI assistance is disabled during active competitive battles.',
        };
      }
    }
  }

  guardCache.set(cacheKey, { expiresAt: Date.now() + GUARD_CACHE_TTL_MS, result: decision });
  return decision;
}
