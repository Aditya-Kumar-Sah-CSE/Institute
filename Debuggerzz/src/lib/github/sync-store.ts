import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BattleEmbargoCandidate } from './authorization';
import { GitHubError } from './errors';
import type { SyncBatchItemResult } from './outbox-engine';

export interface DbProblemInfo {
  id: string;
  title: string;
  slug: string;
}

export interface DbSheetRef {
  slug: string;
  title: string;
}

export interface DbSyncBatchRow {
  id: string;
  user_id: string;
  repository_id: string;
  idempotency_key: string;
  branch: string;
  base_commit_sha: string | null;
  result_commit_sha: string | null;
  commit_message: string;
  item_count: number;
  status: 'in_progress' | 'succeeded' | 'partial' | 'noop' | 'conflict' | 'failed';
  results_json: SyncBatchItemResult[];
  error_code: string | null;
  error_message: string | null;
}

export interface ExistingSyncRow {
  id: string;
  file_path: string;
  blob_sha: string | null;
  commit_sha: string | null;
  code_sha256: string | null;
  sync_status: string;
}

export interface SyncMetadataWriteRow {
  user_id: string;
  repository_id: string;
  problem_id: string | null;
  submission_id: string | null;
  source_kind: 'submission' | 'sql_sheet' | 'roadmap_sheet' | 'tcs_sheet' | 'snippet';
  language: string;
  file_path: string;
  blob_sha: string;
  commit_sha: string;
  code_sha256: string;
  size_bytes: number;
  sync_status: 'synced';
  idempotency_key: string | null;
  synced_at: string;
}

export interface VerifiedSubmissionInfo {
  studentId: string;
  status?: string;
  problemId?: string;
  language?: string;
  sourceCodeSha256?: string;
  battle: BattleEmbargoCandidate | null;
}

export interface BattleEmbargoLookupResult {
  submissionOwners: Map<string, VerifiedSubmissionInfo>;
  problemActiveBattles: Map<string, BattleEmbargoCandidate[]>;
}

export interface GitHubSyncStore {
  claimSyncBatch(input: {
    userId: string;
    repositoryId: string;
    idempotencyKey: string;
    branch: string;
    commitMessage: string;
    itemCount: number;
  }): Promise<{ kind: 'claimed'; batchId: string } | { kind: 'existing'; batch: DbSyncBatchRow }>;

  finalizeSyncBatch(input: {
    batchId: string;
    status: DbSyncBatchRow['status'];
    baseCommitSha?: string | null;
    resultCommitSha?: string | null;
    results: SyncBatchItemResult[];
    errorCode?: string | null;
    errorMessage?: string | null;
    completedAtIso: string;
  }): Promise<void>;

  getProblemsByIds(problemIds: string[]): Promise<Map<string, DbProblemInfo>>;
  getProblemBySlug(slug: string): Promise<DbProblemInfo | null>;
  getSheetLinksForProblems(problemIds: string[]): Promise<Map<string, DbSheetRef[]>>;
  getBattleEmbargoState(input: {
    userId: string;
    problemIds: string[];
    submissionIds: string[];
  }): Promise<BattleEmbargoLookupResult>;

  getExistingSyncRows(input: {
    userId: string;
    repositoryId: string;
    filePaths: string[];
  }): Promise<Map<string, ExistingSyncRow>>;

  upsertSyncedSolutions(rows: SyncMetadataWriteRow[]): Promise<void>;
  updateRepositoryLastCommit(input: {
    repositoryId: string;
    commitSha: string;
    syncedAtIso: string;
  }): Promise<void>;
  /** Clears verbose runtime/compiler outputs strictly after confirmed GitHub commit (never deletes rows or source_code). */
  clearSyncedSubmissionOutputs?(input: {
    userId: string;
    submissionIds: string[];
  }): Promise<void>;
}

const BATCH_COLS =
  'id, user_id, repository_id, idempotency_key, branch, base_commit_sha, result_commit_sha, commit_message, item_count, status, results_json, error_code, error_message';

export interface BackfillAcceptedSubmissionRow {
  id: string;
  problem_id: string;
  language: string;
  source_code: string;
  created_at: string;
}

export interface BackfillExistingSyncRow {
  problem_id: string | null;
  language: string;
  code_sha256: string | null;
  sync_status: string;
}

export interface GitHubBackfillStore {
  listAcceptedSubmissions(userId: string): Promise<BackfillAcceptedSubmissionRow[]>;
  listSyncedRowsForRepository(input: {
    userId: string;
    repositoryId: string;
  }): Promise<BackfillExistingSyncRow[]>;
}

export function createSupabaseGitHubBackfillStore(adminClient: SupabaseClient): GitHubBackfillStore {
  return {
    async listAcceptedSubmissions(userId) {
      const { data, error } = await adminClient
        .from('coding_submissions')
        .select('id, problem_id, language, source_code, created_at')
        .eq('student_id', userId)
        .eq('status', 'ACCEPTED')
        .order('created_at', { ascending: false })
        .limit(1000);

      if (error) {
        throw new GitHubError('Failed to load past accepted submissions.', { status: 500, cause: error });
      }
      return (data || []) as BackfillAcceptedSubmissionRow[];
    },

    async listSyncedRowsForRepository(input) {
      const { data, error } = await adminClient
        .from('github_solution_sync')
        .select('problem_id, language, code_sha256, sync_status')
        .eq('user_id', input.userId)
        .eq('repository_id', input.repositoryId)
        .eq('sync_status', 'synced');

      if (error) {
        throw new GitHubError('Failed to load synced GitHub solution records.', { status: 500, cause: error });
      }
      return (data || []) as BackfillExistingSyncRow[];
    },
  };
}

export function createSupabaseGitHubSyncStore(adminClient: SupabaseClient): GitHubSyncStore {
  return {
    async claimSyncBatch(input) {
      const { data, error } = await adminClient
        .from('github_sync_batches')
        .insert({
          user_id: input.userId,
          repository_id: input.repositoryId,
          idempotency_key: input.idempotencyKey,
          branch: input.branch,
          commit_message: input.commitMessage.slice(0, 1000),
          item_count: input.itemCount,
          status: 'in_progress',
        })
        .select('id')
        .single();

      if (!error && data?.id) {
        return { kind: 'claimed', batchId: String(data.id) };
      }

      if (error?.code === '23505') {
        const { data: existing, error: readErr } = await adminClient
          .from('github_sync_batches')
          .select(BATCH_COLS)
          .eq('user_id', input.userId)
          .eq('idempotency_key', input.idempotencyKey)
          .single();

        if (readErr || !existing) {
          throw new GitHubError('Failed to retrieve existing idempotent batch record.', { status: 500, cause: readErr });
        }
        return { kind: 'existing', batch: existing as DbSyncBatchRow };
      }

      throw new GitHubError('Failed to register GitHub sync batch.', { status: 500, cause: error });
    },

    async finalizeSyncBatch(input) {
      const { error } = await adminClient
        .from('github_sync_batches')
        .update({
          status: input.status,
          base_commit_sha: input.baseCommitSha ?? null,
          result_commit_sha: input.resultCommitSha ?? null,
          results_json: input.results,
          error_code: input.errorCode ?? null,
          error_message: input.errorMessage ? input.errorMessage.slice(0, 300) : null,
          completed_at: input.completedAtIso,
        })
        .eq('id', input.batchId);

      if (error) {
        throw new GitHubError('Failed to update GitHub sync batch record.', { status: 500, cause: error });
      }
    },

    async getProblemsByIds(problemIds) {
      const map = new Map<string, DbProblemInfo>();
      const unique = Array.from(new Set(problemIds.filter(Boolean)));
      if (unique.length === 0) return map;

      const { data, error } = await adminClient
        .from('coding_problems')
        .select('id, title, slug')
        .in('id', unique);

      if (error) {
        throw new GitHubError('Failed to validate problems against database.', { status: 500, cause: error });
      }
      for (const row of data || []) {
        if (row.id && row.slug) {
          map.set(String(row.id), {
            id: String(row.id),
            title: String(row.title || row.slug),
            slug: String(row.slug),
          });
        }
      }
      return map;
    },

    async getProblemBySlug(slug) {
      const { data, error } = await adminClient
        .from('coding_problems')
        .select('id, title, slug')
        .eq('slug', slug)
        .maybeSingle();

      if (error) {
        throw new GitHubError('Failed to look up problem by slug.', { status: 500, cause: error });
      }
      if (!data?.id || !data?.slug) return null;
      return {
        id: String(data.id),
        title: String(data.title || data.slug),
        slug: String(data.slug),
      };
    },

    async getSheetLinksForProblems(problemIds) {
      const map = new Map<string, DbSheetRef[]>();
      const unique = Array.from(new Set(problemIds.filter(Boolean)));
      if (unique.length === 0) return map;

      const { data, error } = await adminClient
        .from('coding_sheet_problems')
        .select('problem_id, coding_sheets(slug, title)')
        .in('problem_id', unique);

      if (error) {
        throw new GitHubError('Failed to load sheet mappings for problems.', { status: 500, cause: error });
      }

      for (const row of data || []) {
        const sheet = Array.isArray((row as any).coding_sheets)
          ? (row as any).coding_sheets[0]
          : (row as any).coding_sheets;
        if (!row.problem_id || !sheet?.slug) continue;
        const list = map.get(String(row.problem_id)) ?? [];
        if (!list.some((s) => s.slug === sheet.slug)) {
          list.push({ slug: String(sheet.slug), title: String(sheet.title || sheet.slug) });
        }
        map.set(String(row.problem_id), list);
      }
      return map;
    },

    async getBattleEmbargoState(input) {
      const submissionOwners = new Map<string, VerifiedSubmissionInfo>();
      const problemActiveBattles = new Map<string, BattleEmbargoCandidate[]>();

      const uniqueSubs = Array.from(new Set(input.submissionIds.filter(Boolean)));
      if (uniqueSubs.length > 0) {
        const { data: subs, error: subErr } = await adminClient
          .from('coding_submissions')
          .select('id, student_id, problem_id, language, status, source_code, battle_id, coding_battles(id, status, end_time)')
          .in('id', uniqueSubs);

        if (subErr) {
          throw new GitHubError('Failed to verify submission battle status.', { status: 500, cause: subErr });
        }

        for (const s of subs || []) {
          const b = Array.isArray((s as any).coding_battles)
            ? (s as any).coding_battles[0]
            : (s as any).coding_battles;
          const rawSource = typeof (s as any).source_code === 'string' ? (s as any).source_code : '';
          // Compare SHA-256 in memory only; raw source_code is never persisted in GitHub tables.
          const sourceCodeSha256 =
            typeof (s as any).source_code === 'string'
              ? crypto.createHash('sha256').update(rawSource, 'utf8').digest('hex')
              : undefined;
          submissionOwners.set(String(s.id), {
            studentId: String(s.student_id),
            status: typeof (s as any).status === 'string' ? String((s as any).status) : undefined,
            problemId: typeof (s as any).problem_id === 'string' ? String((s as any).problem_id) : undefined,
            language: typeof (s as any).language === 'string' ? String((s as any).language) : undefined,
            sourceCodeSha256,
            battle: b
              ? { id: String(b.id), status: String(b.status), end_time: b.end_time ? String(b.end_time) : null }
              : null,
          });
        }
      }

      const uniqueProbs = Array.from(new Set(input.problemIds.filter(Boolean)));
      if (uniqueProbs.length > 0) {
        // Indirect embargo check: finds any battle the user joined containing these problems,
        // even if the client omitted battle_id or submission_id.
        const { data: participantRows, error: partErr } = await adminClient
          .from('coding_battle_participants')
          .select('battle_id')
          .eq('student_id', input.userId);

        if (partErr) {
          throw new GitHubError('Failed to check active battle participation.', { status: 500, cause: partErr });
        }

        const joinedBattleIds = Array.from(
          new Set((participantRows || []).map((r: any) => String(r.battle_id)).filter(Boolean))
        );

        if (joinedBattleIds.length > 0) {
          const { data: bpRows, error: bpErr } = await adminClient
            .from('coding_battle_problems')
            .select('problem_id, coding_battles(id, status, end_time)')
            .in('battle_id', joinedBattleIds)
            .in('problem_id', uniqueProbs);

          if (bpErr) {
            throw new GitHubError('Failed to check live battle problem embargoes.', { status: 500, cause: bpErr });
          }

          for (const row of bpRows || []) {
            const b = Array.isArray((row as any).coding_battles)
              ? (row as any).coding_battles[0]
              : (row as any).coding_battles;
            if (!row.problem_id || !b?.id) continue;
            const pid = String(row.problem_id);
            const list = problemActiveBattles.get(pid) ?? [];
            list.push({
              id: String(b.id),
              status: String(b.status),
              end_time: b.end_time ? String(b.end_time) : null,
            });
            problemActiveBattles.set(pid, list);
          }
        }
      }

      return { submissionOwners, problemActiveBattles };
    },

    async getExistingSyncRows(input) {
      const map = new Map<string, ExistingSyncRow>();
      if (input.filePaths.length === 0) return map;

      const { data, error } = await adminClient
        .from('github_solution_sync')
        .select('id, file_path, blob_sha, commit_sha, code_sha256, sync_status')
        .eq('user_id', input.userId)
        .eq('repository_id', input.repositoryId)
        .in('file_path', input.filePaths);

      if (error) {
        throw new GitHubError('Failed to read existing GitHub sync metadata.', { status: 500, cause: error });
      }
      for (const row of data || []) {
        map.set(String(row.file_path), row as ExistingSyncRow);
      }
      return map;
    },

    async upsertSyncedSolutions(rows) {
      if (rows.length === 0) return;
      const { error } = await adminClient
        .from('github_solution_sync')
        .upsert(rows, { onConflict: 'user_id,repository_id,file_path' });

      if (error) {
        throw new GitHubError('Failed to persist GitHub sync metadata after commit.', { status: 500, cause: error });
      }
    },

    async updateRepositoryLastCommit(input) {
      const { error } = await adminClient
        .from('github_repositories')
        .update({
          last_commit_sha: input.commitSha,
          last_sync_at: input.syncedAtIso,
        })
        .eq('id', input.repositoryId);

      if (error) {
        throw new GitHubError('Failed to update repository last commit SHA.', { status: 500, cause: error });
      }
    },

    async clearSyncedSubmissionOutputs(input) {
      const uniqueIds = Array.from(new Set(input.submissionIds.filter(Boolean)));
      if (uniqueIds.length === 0) return;

      const { error } = await adminClient
        .from('coding_submissions')
        .update({
          runtime_output: null,
          compiler_output: null,
        })
        .eq('student_id', input.userId)
        .eq('status', 'ACCEPTED')
        .in('id', uniqueIds);

      if (error) {
        throw new GitHubError('Failed to clear outputs for synced submissions.', { status: 500, cause: error });
      }
    },
  };
}

