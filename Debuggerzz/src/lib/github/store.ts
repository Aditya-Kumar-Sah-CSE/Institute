import type { SupabaseClient } from '@supabase/supabase-js';
import type { GitHubConnectionRow, GitHubRepositoryRow } from './authorization';
import { GitHubConflictError, GitHubError } from './errors';

export interface InstallStateRow {
  state_hash: string;
  user_id: string;
  return_to: string;
  expires_at: string;
  consumed_at: string | null;
}

export interface SolutionCounts {
  syncedCount: number;
  pendingCount: number;
}

export interface GitHubStorageStore {
  createInstallState(input: {
    stateHash: string;
    userId: string;
    returnTo: string;
    expiresAtIso: string;
  }): Promise<void>;
  /**
   * Atomically consumes an unexpired, unconsumed state bound strictly to userId.
   * Returns null if missing, expired, already consumed (replay), or bound to another user.
   */
  consumeInstallStateAtomic(input: {
    stateHash: string;
    userId: string;
    nowIso: string;
  }): Promise<InstallStateRow | null>;

  getConnectionByUserId(userId: string): Promise<GitHubConnectionRow | null>;
  getConnectionByInstallationId(installationId: number): Promise<GitHubConnectionRow | null>;
  upsertConnection(input: {
    userId: string;
    githubUserId: number;
    githubUsername: string;
    githubAvatarUrl: string | null;
    installationId: number;
    encryptedUserToken: string | null;
    encryptedUserRefreshToken: string | null;
    userTokenExpiresAt: string | null;
  }): Promise<GitHubConnectionRow>;
  revokeConnection(input: {
    connectionId: string;
    reason: string;
    nowIso: string;
  }): Promise<void>;
  setConnectionSyncStatus(input: {
    connectionId: string;
    syncStatus: GitHubConnectionRow['sync_status'];
    lastError: string | null;
  }): Promise<void>;

  getActiveRepositoryByUserId(userId: string): Promise<GitHubRepositoryRow | null>;
  getRepositoryByConnectionAndRepoId(connectionId: string, repoId: number): Promise<GitHubRepositoryRow | null>;
  upsertActiveRepository(input: {
    userId: string;
    connectionId: string;
    repoId: number;
    repoOwner: string;
    repoName: string;
    fullName: string;
    isPrivate: boolean;
    isArchived: boolean;
    publicRepoAckAt: string | null;
    defaultBranch: string;
    rootPath: string;
    permissions: Record<string, unknown>;
  }): Promise<GitHubRepositoryRow>;
  deactivateRepositories(input: {
    connectionId: string;
    repoIds?: number[];
  }): Promise<void>;
  updateRepositoryFromWebhook(input: {
    connectionId: string;
    repoId: number;
    patch: Partial<{
      repo_owner: string;
      repo_name: string;
      full_name: string;
      is_private: boolean;
      is_archived: boolean;
      public_repo_ack_at: string | null;
      last_commit_sha: string;
      last_sync_at: string;
      is_active: boolean;
    }>;
  }): Promise<void>;

  countSolutionSyncStatuses(userId: string): Promise<SolutionCounts>;
  markSyncedPathsConflict(input: {
    userId: string;
    repositoryId: string;
    filePaths: string[];
    remoteCommitSha: string;
  }): Promise<number>;

  /**
   * Records a GitHub webhook delivery ID atomically for idempotent processing.
   * Returns { isDuplicate: true } when the delivery ID was already recorded.
   */
  recordWebhookDelivery(input: {
    deliveryId: string;
    eventType: string;
    action: string | null;
    installationId: number | null;
    repositoryId: number | null;
  }): Promise<{ isDuplicate: boolean }>;
}

const CONNECTION_COLS =
  'id, user_id, github_user_id, github_username, github_avatar_url, installation_id, encrypted_user_token, encrypted_user_refresh_token, user_token_expires_at, sync_status, last_error, connected_at, disconnected_at, updated_at';
const REPO_COLS =
  'id, user_id, connection_id, repo_id, repo_owner, repo_name, full_name, is_private, is_archived, public_repo_ack_at, default_branch, root_path, permissions, is_active, last_commit_sha, last_sync_at';

/**
 * Production Supabase service-role implementation of GitHubStorageStore.
 * Must only ever be constructed with a server-side admin client.
 */
export function createSupabaseGitHubStore(adminClient: SupabaseClient): GitHubStorageStore {
  return {
    async createInstallState(input) {
      const { error } = await adminClient.from('github_install_states').insert({
        state_hash: input.stateHash,
        user_id: input.userId,
        return_to: input.returnTo,
        expires_at: input.expiresAtIso,
      });
      if (error) {
        throw new GitHubError('Failed to initialize GitHub installation state.', { status: 500, cause: error });
      }
    },

    async consumeInstallStateAtomic(input) {
      const { data, error } = await adminClient
        .from('github_install_states')
        .update({ consumed_at: input.nowIso })
        .eq('state_hash', input.stateHash)
        .eq('user_id', input.userId)
        .is('consumed_at', null)
        .gt('expires_at', input.nowIso)
        .select('state_hash, user_id, return_to, expires_at, consumed_at')
        .maybeSingle();

      if (error) {
        throw new GitHubError('Failed to validate GitHub installation state.', { status: 500, cause: error });
      }
      return (data as InstallStateRow | null) ?? null;
    },

    async getConnectionByUserId(userId) {
      const { data, error } = await adminClient
        .from('github_connections')
        .select(CONNECTION_COLS)
        .eq('user_id', userId)
        .maybeSingle();
      if (error) {
        throw new GitHubError('Failed to load GitHub connection.', { status: 500, cause: error });
      }
      return (data as GitHubConnectionRow | null) ?? null;
    },

    async getConnectionByInstallationId(installationId) {
      const { data, error } = await adminClient
        .from('github_connections')
        .select(CONNECTION_COLS)
        .eq('installation_id', installationId)
        .maybeSingle();
      if (error) {
        throw new GitHubError('Failed to load GitHub installation connection.', { status: 500, cause: error });
      }
      return (data as GitHubConnectionRow | null) ?? null;
    },

    async upsertConnection(input) {
      const { data, error } = await adminClient
        .from('github_connections')
        .upsert(
          {
            user_id: input.userId,
            github_user_id: input.githubUserId,
            github_username: input.githubUsername,
            github_avatar_url: input.githubAvatarUrl,
            installation_id: input.installationId,
            encrypted_user_token: input.encryptedUserToken,
            encrypted_user_refresh_token: input.encryptedUserRefreshToken,
            user_token_expires_at: input.userTokenExpiresAt,
            sync_status: 'idle',
            last_error: null,
            disconnected_at: null,
            connected_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        )
        .select(CONNECTION_COLS)
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new GitHubConflictError('This GitHub account or installation is already linked to another Debuggerzz account.');
        }
        throw new GitHubError('Failed to save GitHub connection.', { status: 500, cause: error });
      }
      return data as GitHubConnectionRow;
    },

    async revokeConnection(input) {
      const { error } = await adminClient
        .from('github_connections')
        .update({
          sync_status: 'revoked',
          disconnected_at: input.nowIso,
          encrypted_user_token: null,
          encrypted_user_refresh_token: null,
          user_token_expires_at: null,
          last_error: input.reason.slice(0, 300),
        })
        .eq('id', input.connectionId);

      if (error) {
        throw new GitHubError('Failed to disconnect GitHub connection.', { status: 500, cause: error });
      }
    },

    async setConnectionSyncStatus(input) {
      const { error } = await adminClient
        .from('github_connections')
        .update({
          sync_status: input.syncStatus,
          last_error: input.lastError ? input.lastError.slice(0, 300) : null,
        })
        .eq('id', input.connectionId);
      if (error) {
        throw new GitHubError('Failed to update GitHub connection status.', { status: 500, cause: error });
      }
    },

    async getActiveRepositoryByUserId(userId) {
      const { data, error } = await adminClient
        .from('github_repositories')
        .select(REPO_COLS)
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();
      if (error) {
        throw new GitHubError('Failed to load active GitHub repository.', { status: 500, cause: error });
      }
      return (data as GitHubRepositoryRow | null) ?? null;
    },

    async getRepositoryByConnectionAndRepoId(connectionId, repoId) {
      const { data, error } = await adminClient
        .from('github_repositories')
        .select(REPO_COLS)
        .eq('connection_id', connectionId)
        .eq('repo_id', repoId)
        .maybeSingle();
      if (error) {
        throw new GitHubError('Failed to load GitHub repository metadata.', { status: 500, cause: error });
      }
      return (data as GitHubRepositoryRow | null) ?? null;
    },

    async upsertActiveRepository(input) {
      // Deactivate any previous active repo for this user so the partial unique index stays satisfied.
      const { error: deactErr } = await adminClient
        .from('github_repositories')
        .update({ is_active: false })
        .eq('user_id', input.userId)
        .eq('is_active', true)
        .neq('repo_id', input.repoId);
      if (deactErr) {
        throw new GitHubError('Failed to update previous active GitHub repository.', { status: 500, cause: deactErr });
      }

      const { data, error } = await adminClient
        .from('github_repositories')
        .upsert(
          {
            user_id: input.userId,
            connection_id: input.connectionId,
            repo_id: input.repoId,
            repo_owner: input.repoOwner,
            repo_name: input.repoName,
            full_name: input.fullName,
            is_private: input.isPrivate,
            is_archived: input.isArchived,
            public_repo_ack_at: input.publicRepoAckAt,
            default_branch: input.defaultBranch,
            root_path: input.rootPath,
            permissions: input.permissions,
            is_active: true,
          },
          { onConflict: 'user_id,repo_id' }
        )
        .select(REPO_COLS)
        .single();

      if (error) {
        throw new GitHubError('Failed to save selected GitHub repository.', { status: 500, cause: error });
      }
      return data as GitHubRepositoryRow;
    },

    async deactivateRepositories(input) {
      let query = adminClient
        .from('github_repositories')
        .update({ is_active: false })
        .eq('connection_id', input.connectionId);
      if (input.repoIds && input.repoIds.length > 0) {
        query = query.in('repo_id', input.repoIds);
      }
      const { error } = await query;
      if (error) {
        throw new GitHubError('Failed to deactivate GitHub repositories.', { status: 500, cause: error });
      }
    },

    async updateRepositoryFromWebhook(input) {
      const { error } = await adminClient
        .from('github_repositories')
        .update(input.patch)
        .eq('connection_id', input.connectionId)
        .eq('repo_id', input.repoId);
      if (error) {
        throw new GitHubError('Failed to update GitHub repository metadata.', { status: 500, cause: error });
      }
    },

    async countSolutionSyncStatuses(userId) {
      const [{ count: syncedCount }, { count: pendingCount }] = await Promise.all([
        adminClient
          .from('github_solution_sync')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('sync_status', 'synced'),
        adminClient
          .from('github_solution_sync')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .in('sync_status', ['pending', 'syncing', 'conflict', 'failed', 'embargoed']),
      ]);

      return {
        syncedCount: Number(syncedCount ?? 0),
        pendingCount: Number(pendingCount ?? 0),
      };
    },

    async markSyncedPathsConflict(input) {
      if (input.filePaths.length === 0) return 0;
      const { data, error } = await adminClient
        .from('github_solution_sync')
        .update({
          sync_status: 'conflict',
          error_code: 'REMOTE_MODIFIED',
          error_message: 'File was modified or removed directly on GitHub.',
        })
        .eq('user_id', input.userId)
        .eq('repository_id', input.repositoryId)
        .eq('sync_status', 'synced')
        .in('file_path', input.filePaths)
        .neq('commit_sha', input.remoteCommitSha)
        .select('id');

      if (error) {
        throw new GitHubError('Failed to flag conflicting GitHub solution records.', { status: 500, cause: error });
      }
      return Array.isArray(data) ? data.length : 0;
    },

    async recordWebhookDelivery(input) {
      const { error } = await adminClient.from('github_webhook_deliveries').insert({
        delivery_id: input.deliveryId,
        event_type: input.eventType,
        action: input.action,
        installation_id: input.installationId,
        repository_id: input.repositoryId,
      });

      if (error) {
        if (error.code === '23505') {
          return { isDuplicate: true };
        }
        throw new GitHubError('Failed to record GitHub webhook delivery.', { status: 500, cause: error });
      }
      return { isDuplicate: false };
    },
  };
}

