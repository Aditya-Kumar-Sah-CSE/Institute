import {
  GitHubAuthError,
  GitHubConflictError,
  GitHubPermissionError,
} from './errors';

export interface GitHubConnectionRow {
  id: string;
  user_id: string;
  github_user_id: number;
  github_username: string;
  github_avatar_url: string | null;
  installation_id: number;
  encrypted_user_token?: string | null;
  encrypted_user_refresh_token?: string | null;
  user_token_expires_at?: string | null;
  sync_status: 'idle' | 'syncing' | 'error' | 'revoked';
  last_error: string | null;
  connected_at: string;
  disconnected_at: string | null;
  updated_at: string;
}

export interface GitHubRepositoryRow {
  id: string;
  user_id: string;
  connection_id: string;
  repo_id: number;
  repo_owner: string;
  repo_name: string;
  full_name: string;
  is_private: boolean;
  is_archived?: boolean;
  public_repo_ack_at: string | null;
  default_branch: string;
  root_path: string;
  permissions: Record<string, unknown>;
  is_active: boolean;
  last_commit_sha: string | null;
  last_sync_at: string | null;
}

export interface SafeGitHubConnectionDto {
  connected: boolean;
  githubUsername: string;
  githubAvatarUrl: string | null;
  syncStatus: GitHubConnectionRow['sync_status'];
  lastError: string | null;
  connectedAt: string;
  activeRepository: {
    id: string;
    repoId: number;
    owner: string;
    name: string;
    fullName: string;
    isPrivate: boolean;
    isArchived: boolean;
    publicRepoWarningPending: boolean;
    defaultBranch: string;
    rootPath: string;
    lastCommitSha: string | null;
    lastSyncAt: string | null;
  } | null;
}

export interface BattleEmbargoCandidate {
  id: string;
  status: string;
  end_time: string | null;
}

export function requireAuthenticatedUser<T extends { id?: string | null }>(
  user: T | null | undefined
): T & { id: string } {
  if (!user || !user.id || typeof user.id !== 'string' || !user.id.trim()) {
    throw new GitHubAuthError('Authentication is required to access GitHub solution storage.', 401);
  }
  return user as T & { id: string };
}

/**
 * Enforces strict user isolation for github_connections rows and rejects revoked connections.
 */
export function assertConnectionOwnership(
  actorUserId: string,
  connection: GitHubConnectionRow | null | undefined
): GitHubConnectionRow {
  if (!actorUserId) {
    throw new GitHubAuthError('Authentication is required.', 401);
  }
  if (!connection) {
    throw new GitHubAuthError('No GitHub connection found for this account.', 404);
  }
  if (connection.user_id !== actorUserId) {
    throw new GitHubPermissionError('Cross-user GitHub connection access is forbidden.', 403);
  }
  if (connection.sync_status === 'revoked' || connection.disconnected_at) {
    throw new GitHubAuthError('GitHub connection has been disconnected or revoked. Please reconnect.', 401);
  }
  return connection;
}

/**
 * Enforces strict user isolation for github_repositories rows.
 */
export function assertRepositoryOwnership(
  actorUserId: string,
  repository: GitHubRepositoryRow | null | undefined,
  connection?: GitHubConnectionRow | null
): GitHubRepositoryRow {
  if (!actorUserId) {
    throw new GitHubAuthError('Authentication is required.', 401);
  }
  if (!repository) {
    throw new GitHubPermissionError('Repository is not authorized for this account.', 403);
  }
  if (repository.user_id !== actorUserId) {
    throw new GitHubPermissionError('Cross-user GitHub repository access is forbidden.', 403);
  }
  if (connection && repository.connection_id !== connection.id) {
    throw new GitHubPermissionError('Repository does not belong to the active GitHub connection.', 403);
  }
  return repository;
}

/**
 * Enforces explicit privacy acknowledgment before selecting a public GitHub repository.
 */
export function assertPublicRepoAcknowledged(params: {
  isPrivate: boolean;
  acknowledgePublic?: boolean;
}): void {
  if (!params.isPrivate && params.acknowledgePublic !== true) {
    throw new GitHubConflictError(
      'Public repositories expose pushed solutions to everyone on the internet. Confirm acknowledgment before selecting a public repository.',
      { code: 'PUBLIC_REPO_ACK_REQUIRED', status: 409 }
    );
  }
}

/**
 * Evaluates whether a battle blocks GitHub pushing (server-side embargo rule).
 * Blocks SCHEDULED, LIVE, and non-CANCELLED battles whose end_time is still in the future.
 */
export function isBattleEmbargoActive(
  battle: BattleEmbargoCandidate | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!battle) return false;
  const status = String(battle.status || '').toUpperCase();
  if (status === 'SCHEDULED' || status === 'LIVE') return true;
  if (status !== 'CANCELLED' && battle.end_time) {
    const endMs = Date.parse(battle.end_time);
    if (Number.isFinite(endMs) && nowMs < endMs) {
      return true;
    }
  }
  return false;
}

export function assertNoBattleEmbargo(
  battles: ReadonlyArray<BattleEmbargoCandidate>,
  nowMs: number = Date.now()
): void {
  if (battles.some((b) => isBattleEmbargoActive(b, nowMs))) {
    throw new GitHubConflictError(
      'Solutions associated with scheduled or live battles cannot be pushed to GitHub until the battle ends.',
      { code: 'BATTLE_EMBARGO_ACTIVE', status: 403 }
    );
  }
}

/**
 * Builds an allowlisted frontend-safe DTO.
 * Encrypted user tokens and internal installation IDs are never exposed to the client.
 */
export function toSafeConnectionDto(
  connection: GitHubConnectionRow,
  activeRepo: GitHubRepositoryRow | null
): SafeGitHubConnectionDto {
  return {
    connected: connection.sync_status !== 'revoked' && !connection.disconnected_at,
    githubUsername: connection.github_username,
    githubAvatarUrl: connection.github_avatar_url,
    syncStatus: connection.sync_status,
    lastError: connection.last_error,
    connectedAt: connection.connected_at,
    activeRepository: activeRepo
      ? {
          id: activeRepo.id,
          repoId: activeRepo.repo_id,
          owner: activeRepo.repo_owner,
          name: activeRepo.repo_name,
          fullName: activeRepo.full_name,
          isPrivate: activeRepo.is_private,
          isArchived: Boolean(activeRepo.is_archived),
          publicRepoWarningPending: !activeRepo.is_private && !activeRepo.public_repo_ack_at,
          defaultBranch: activeRepo.default_branch,
          rootPath: activeRepo.root_path,
          lastCommitSha: activeRepo.last_commit_sha,
          lastSyncAt: activeRepo.last_sync_at,
        }
      : null,
  };
}

