import crypto from 'node:crypto';
import type {
  BattleFinalizationOutcome,
  FinalizeBattleResult,
} from './battleFinalizer';

export type BattleFinalizerFn = (args: {
  adminClient: any;
  battleId: string;
  forceTimeout?: boolean;
}) => Promise<FinalizeBattleResult>;

export interface CronBattleCandidate {
  id: string;
  status?: string | null;
  end_time?: string | null;
}

export interface CronBattleResultItem {
  battleId: string;
  outcome: BattleFinalizationOutcome | 'ERROR';
  pendingCount?: number;
  error?: string;
}

export interface CronFinalizeSummary {
  success: boolean;
  processed: number;
  finalized: number;
  alreadyFinalized: number;
  waitingForSubmissions: number;
  failed: number;
  results: CronBattleResultItem[];
  server_now: string;
  queryError?: string;
}

/**
 * Constant-time Authorization Bearer verification for cron routes.
 */
export function isValidCronAuthorization(
  authHeader: string | null | undefined,
  cronSecret: string | null | undefined
): boolean {
  const trimmedSecret = (cronSecret || '').trim();
  if (!trimmedSecret || !authHeader) {
    return false;
  }

  const expected = `Bearer ${trimmedSecret}`;
  const actualDigest = crypto.createHash('sha256').update(authHeader, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(actualDigest, expectedDigest);
}

/**
 * Scans expired LIVE and FINALIZING battles and invokes the idempotent, lock-safe finalizer.
 * Isolates per-battle failures so one corrupted battle cannot block finalizing others.
 */
export async function runFinalizeBattlesCron(args: {
  adminClient: any;
  finalizeBattle: BattleFinalizerFn;
  now?: Date;
  limit?: number;
}): Promise<CronFinalizeSummary> {
  const { adminClient, finalizeBattle, now = new Date(), limit = 50 } = args;
  const nowIso = now.toISOString();
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));

  let query = adminClient
    .from('coding_battles')
    .select('id, status, end_time')
    .or(`status.eq.FINALIZING,and(status.eq.LIVE,end_time.lte.${nowIso})`);

  if (typeof query.order === 'function') {
    query = query.order('end_time', { ascending: true });
  }

  const { data: candidates, error } = await query.limit(safeLimit);

  if (error) {
    return {
      success: false,
      processed: 0,
      finalized: 0,
      alreadyFinalized: 0,
      waitingForSubmissions: 0,
      failed: 1,
      results: [],
      server_now: nowIso,
      queryError: error.message || 'Failed to query expired battles',
    };
  }

  const results: CronBattleResultItem[] = [];
  let finalized = 0;
  let alreadyFinalized = 0;
  let waitingForSubmissions = 0;
  let failed = 0;

  for (const battle of (candidates || []) as CronBattleCandidate[]) {
    try {
      const res = await finalizeBattle({ adminClient, battleId: battle.id });
      if (res.outcome === 'FINALIZED') finalized++;
      else if (res.outcome === 'ALREADY_FINALIZED') alreadyFinalized++;
      else if (res.outcome === 'WAITING_FOR_SUBMISSIONS') waitingForSubmissions++;

      results.push({
        battleId: battle.id,
        outcome: res.outcome,
        pendingCount: res.pendingCount,
      });
    } catch (err: any) {
      failed++;
      results.push({
        battleId: battle.id,
        outcome: 'ERROR',
        error: err?.message || 'Battle finalization failed',
      });
    }
  }

  return {
    success: failed === 0,
    processed: results.length,
    finalized,
    alreadyFinalized,
    waitingForSubmissions,
    failed,
    results,
    server_now: nowIso,
  };
}
