import { getOptionalAdminClient } from '@/features/code-arena/server';
import {
  evaluateActiveBattleAiBlock,
  hydrateBattleConfig,
  type ActiveBattleAiBlockResult,
} from './battleConfig';
import { finalizeBattleIfEligible } from './battleFinalizer';

export { evaluateActiveBattleAiBlock, type ActiveBattleAiBlockResult };

const GUARD_CACHE_TTL_MS = 1500;
const guardCache = new Map<string, { expiresAt: number; result: ActiveBattleAiBlockResult }>();

export function invalidateBattleAiGuardCache(userId?: string): void {
  if (!userId) {
    guardCache.clear();
    return;
  }
  const prefix = `${userId}:`;
  for (const key of guardCache.keys()) {
    if (key === userId || key.startsWith(prefix)) {
      guardCache.delete(key);
    }
  }
}

/**
 * Server-side guard verifying whether `userId` is currently participating in any LIVE or FINALIZING
 * competitive battle with AI assistance disabled, or targeting an active battle's problem/context.
 */
export async function assertActiveBattleAiAllowed(args: {
  userId: string;
  battleId?: string | null;
  problemId?: string | null;
}): Promise<ActiveBattleAiBlockResult> {
  const { userId, battleId, problemId } = args;
  if (!userId) return { allowed: true };

  const cacheKey = `${userId}:${battleId || ''}:${problemId || ''}`;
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
    .select('*, coding_battles!inner(*)')
    .eq('student_id', userId)
    .in('coding_battles.status', ['LIVE', 'FINALIZING']);

  let decision: ActiveBattleAiBlockResult = { allowed: true };
  for (const row of (enrollments || []) as any[]) {
    let battle = Array.isArray(row.coding_battles) ? row.coding_battles[0] : row.coding_battles;
    if (!battle) continue;

    // If a LIVE battle crossed end_time, attempt finalization so FINALIZING vs COMPLETED is authoritative
    if (battle.status === 'LIVE' && battle.end_time && battle.end_time <= nowIso) {
      const fin = await finalizeBattleIfEligible({ adminClient, battleId: battle.id });
      if (fin.outcome === 'WAITING_FOR_SUBMISSIONS' || fin.status === 'FINALIZING') {
        battle = { ...battle, status: 'FINALIZING' };
      } else if (fin.status === 'COMPLETED') {
        continue;
      }
    }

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

  if (decision.allowed && (battleId || problemId)) {
    let resolvedBattleId = battleId || null;
    if (!resolvedBattleId && problemId) {
      const { data: linked } = await adminClient
        .from('coding_battle_problems')
        .select('battle_id, coding_battles!inner(id, status, created_by)')
        .eq('problem_id', problemId)
        .in('coding_battles.status', ['LIVE', 'FINALIZING'])
        .limit(5);

      for (const link of (linked || []) as any[]) {
        const b = Array.isArray(link.coding_battles) ? link.coding_battles[0] : link.coding_battles;
        if (!b || b.created_by === userId) continue;
        const { data: part } = await adminClient
          .from('coding_battle_participants')
          .select('student_id')
          .eq('battle_id', b.id)
          .eq('student_id', userId)
          .maybeSingle();
        if (part) {
          resolvedBattleId = b.id;
          break;
        }
      }
    }

    if (resolvedBattleId) {
      const { data: explicitBattle } = await adminClient
        .from('coding_battles')
        .select('*')
        .eq('id', resolvedBattleId)
        .in('status', ['LIVE', 'FINALIZING'])
        .maybeSingle();

      if (explicitBattle && (explicitBattle.status === 'FINALIZING' || !explicitBattle.end_time || explicitBattle.end_time > nowIso)) {
        const config = hydrateBattleConfig(explicitBattle);
        const { data: partRow } = await adminClient
          .from('coding_battle_participants')
          .select('student_id, participation_role')
          .eq('battle_id', explicitBattle.id)
          .eq('student_id', userId)
          .maybeSingle();

        const isCreatorSpectator =
          explicitBattle.created_by === userId &&
          partRow?.participation_role !== 'CREATOR_PARTICIPANT' &&
          config.host_mode !== 'PARTICIPANT';

        if (partRow && config.anti_cheat_config.disable_ai_assistant && !isCreatorSpectator) {
          decision = {
            allowed: false,
            code: 'BATTLE_AI_DISABLED',
            battleId: explicitBattle.id,
            battleTitle: explicitBattle.title || 'Live Battle',
            message: 'Debuggerzz AI is disabled during live battles.',
          };
        }
      }
    }
  }

  guardCache.set(cacheKey, { expiresAt: Date.now() + GUARD_CACHE_TTL_MS, result: decision });
  return decision;
}
