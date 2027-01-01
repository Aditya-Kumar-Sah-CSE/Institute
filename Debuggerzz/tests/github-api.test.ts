/**
 * tests/github-api.test.ts
 * Run with: node --test tests/github-api.test.ts
 *
 * Covers all 16 required Phase 2 API & security scenarios plus:
 * - Archived repo blocking
 * - Arbitrary repo URL & client userId/installationId rejection
 * - Installation ownership spoofing prevention
 * - Push webhook conflict flagging
 * - Middleware exemption & migration 20270101182000 RLS contract
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const registerHooksFn = (nodeModule as unknown as {
  registerHooks?: (hooks: {
    resolve: (
      specifier: string,
      context: { parentURL?: string },
      nextResolve: (spec: string, ctx: { parentURL?: string }) => unknown
    ) => unknown;
  }) => void;
}).registerHooks;

registerHooksFn?.({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file://') &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      const parentPath = fileURLToPath(context.parentURL);
      const candidate = path.resolve(path.dirname(parentPath), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const cfgMod = await import('../src/lib/github/config');
const cliMod = await import('../src/lib/github/client');
const svcMod = await import('../src/lib/github/service');
const errMod = await import('../src/lib/github/errors');
const encMod = await import('../src/lib/security/encryption');

const { privateKey: TEST_RSA_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const TEST_ENC_SECRET = crypto.randomBytes(32).toString('base64');
const TEST_WEBHOOK_SECRET = 'gh-webhook-secret-value-123456';
const CALLBACK_URI = 'https://institute-ashen.vercel.app/api/github/callback';

function buildTestConfig() {
  return cfgMod.loadGitHubAppConfig({
    env: {
      GITHUB_APP_ID: '777001',
      GITHUB_APP_PRIVATE_KEY: TEST_RSA_PEM,
      GITHUB_APP_SLUG: 'debuggerzz-dev',
      GITHUB_CLIENT_ID: 'Iv1.testclientid',
      GITHUB_CLIENT_SECRET: 'test-client-secret-value',
      GITHUB_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    },
    requireAppSlug: true,
    requireOAuth: true,
    requireWebhookSecret: true,
  });
}

function createMemoryStore(initial: {
  connections?: any[];
  repos?: any[];
  syncRows?: any[];
} = {}) {
  const states = new Map<string, any>();
  const connections = new Map<string, any>((initial.connections ?? []).map((c) => [c.id, { ...c }]));
  const repos = new Map<string, any>((initial.repos ?? []).map((r) => [r.id, { ...r }]));
  const syncRows = [...(initial.syncRows ?? []).map((s) => ({ ...s }))];
  const deliveries = new Set<string>();
  let seq = 1;

  const store = {
    states,
    connections,
    repos,
    syncRows,
    deliveries,

    async createInstallState(input: any) {
      states.set(input.stateHash, {
        state_hash: input.stateHash,
        user_id: input.userId,
        return_to: input.returnTo,
        expires_at: input.expiresAtIso,
        consumed_at: null,
      });
    },
    async consumeInstallStateAtomic(input: any) {
      const row = states.get(input.stateHash);
      if (!row) return null;
      if (row.user_id !== input.userId) return null;
      if (row.consumed_at !== null) return null;
      if (Date.parse(row.expires_at) <= Date.parse(input.nowIso)) return null;
      row.consumed_at = input.nowIso;
      return { ...row };
    },
    async getConnectionByUserId(userId: string) {
      for (const c of connections.values()) if (c.user_id === userId) return { ...c };
      return null;
    },
    async getConnectionByInstallationId(installationId: number) {
      for (const c of connections.values()) if (c.installation_id === installationId) return { ...c };
      return null;
    },
    async upsertConnection(input: any) {
      const existing = await store.getConnectionByUserId(input.userId);
      const id = existing?.id ?? `conn-${seq++}`;
      const row = {
        id,
        user_id: input.userId,
        github_user_id: input.githubUserId,
        github_username: input.githubUsername,
        github_avatar_url: input.githubAvatarUrl,
        installation_id: input.installationId,
        encrypted_user_token: input.encryptedUserToken,
        encrypted_user_refresh_token: input.encryptedUserRefreshToken,
        user_token_expires_at: input.userTokenExpiresAt,
        sync_status: 'idle' as 'idle' | 'syncing' | 'error' | 'revoked',
        last_error: null,
        connected_at: '2027-01-01T12:00:00Z',
        disconnected_at: null,
        updated_at: '2027-01-01T12:00:00Z',
      };
      connections.set(id, row);
      return { ...row };
    },
    async revokeConnection(input: any) {
      const c = connections.get(input.connectionId);
      if (c) {
        c.sync_status = 'revoked';
        c.disconnected_at = input.nowIso;
        c.encrypted_user_token = null;
        c.encrypted_user_refresh_token = null;
        c.user_token_expires_at = null;
        c.last_error = input.reason;
      }
    },
    async setConnectionSyncStatus(input: any) {
      const c = connections.get(input.connectionId);
      if (c) {
        c.sync_status = input.syncStatus;
        c.last_error = input.lastError;
      }
    },
    async getActiveRepositoryByUserId(userId: string) {
      for (const r of repos.values()) if (r.user_id === userId && r.is_active) return { ...r };
      return null;
    },
    async getRepositoryByConnectionAndRepoId(connectionId: string, repoId: number) {
      for (const r of repos.values()) if (r.connection_id === connectionId && r.repo_id === repoId) return { ...r };
      return null;
    },
    async upsertActiveRepository(input: any) {
      for (const r of repos.values()) {
        if (r.user_id === input.userId && r.repo_id !== input.repoId) r.is_active = false;
      }
      let existing: any = null;
      for (const r of repos.values()) {
        if (r.user_id === input.userId && r.repo_id === input.repoId) existing = r;
      }
      const id = existing?.id ?? `repo-${seq++}`;
      const row = {
        id,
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
        last_commit_sha: existing?.last_commit_sha ?? null,
        last_sync_at: existing?.last_sync_at ?? null,
      };
      repos.set(id, row);
      return { ...row };
    },
    async deactivateRepositories(input: any) {
      for (const r of repos.values()) {
        if (r.connection_id !== input.connectionId) continue;
        if (!input.repoIds || input.repoIds.includes(r.repo_id)) {
          r.is_active = false;
        }
      }
    },
    async updateRepositoryFromWebhook(input: any) {
      for (const r of repos.values()) {
        if (r.connection_id === input.connectionId && r.repo_id === input.repoId) {
          Object.assign(r, input.patch);
        }
      }
    },
    async countSolutionSyncStatuses(userId: string) {
      let syncedCount = 0;
      let pendingCount = 0;
      for (const s of syncRows) {
        if (s.user_id !== userId) continue;
        if (s.sync_status === 'synced') syncedCount += 1;
        else pendingCount += 1;
      }
      return { syncedCount, pendingCount };
    },
    async markSyncedPathsConflict(input: any) {
      let flagged = 0;
      for (const s of syncRows) {
        if (
          s.user_id === input.userId &&
          s.repository_id === input.repositoryId &&
          s.sync_status === 'synced' &&
          input.filePaths.includes(s.file_path) &&
          s.commit_sha !== input.remoteCommitSha
        ) {
          s.sync_status = 'conflict';
          flagged += 1;
        }
      }
      return flagged;
    },
    async recordWebhookDelivery(input: any) {
      if (deliveries.has(input.deliveryId)) return { isDuplicate: true };
      deliveries.add(input.deliveryId);
      return { isDuplicate: false };
    },
  };
  return store;
}

function makeGitHubFetchMock(opts: {
  userId?: number;
  login?: string;
  installIds?: number[];
  repos?: any[];
  tokenPermissions?: Record<string, string>;
  branchStatus?: number;
  rateLimitOnList?: boolean;
  timeoutOnList?: boolean;
  nowMs?: number;
}) {
  const nowMs = opts.nowMs ?? Date.UTC(2027, 0, 1, 12, 0, 0);
  return async (url: string | URL | Request, _init?: RequestInit) => {
    const sUrl = String(url);
    if (sUrl.includes('/login/oauth/access_token')) {
      return new Response(
        JSON.stringify({ access_token: 'ghu_mock_user_token_12345', expires_in: 28800 }),
        { status: 200 }
      );
    }
    if (sUrl.endsWith('/user')) {
      return new Response(
        JSON.stringify({ id: opts.userId ?? 4200, login: opts.login ?? 'alice', avatar_url: null }),
        { status: 200 }
      );
    }
    if (sUrl.includes('/user/installations')) {
      const ids = opts.installIds ?? [9001];
      return new Response(
        JSON.stringify({ total_count: ids.length, installations: ids.map((id) => ({ id })) }),
        { status: 200 }
      );
    }
    if (sUrl.includes('/access_tokens')) {
      return new Response(
        JSON.stringify({
          token: 'ghs_mock_install_token_abcdef',
          expires_at: new Date(nowMs + 3600_000).toISOString(),
          permissions: opts.tokenPermissions ?? { contents: 'write', metadata: 'read' },
        }),
        { status: 201 }
      );
    }
    if (sUrl.includes('/installation/repositories')) {
      if (opts.timeoutOnList) {
        const err = new Error('aborted');
        err.name = 'TimeoutError';
        throw err;
      }
      if (opts.rateLimitOnList) {
        return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
          status: 429,
          headers: { 'retry-after': '60' },
        });
      }
      const list = opts.repos ?? [];
      return new Response(JSON.stringify({ total_count: list.length, repositories: list }), { status: 200 });
    }
    if (sUrl.includes('/git/ref/heads/')) {
      const st = opts.branchStatus ?? 200;
      if (st !== 200) {
        return new Response(JSON.stringify({ message: st === 409 ? 'Git Repository is empty.' : 'Not Found' }), { status: st });
      }
      return new Response(
        JSON.stringify({ ref: 'refs/heads/main', object: { sha: 'a'.repeat(40) } }),
        { status: 200 }
      );
    }
    if (/\/repos\/[^/]+\/[^/]+$/.test(sUrl)) {
      const repoName = sUrl.split('/').pop();
      const match = (opts.repos ?? []).find((r) => r.name === repoName);
      if (!match) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      return new Response(JSON.stringify(match), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Unhandled mock route' }), { status: 500 });
  };
}

function makeCtx(store: any, fetchImpl: any, nowMs = Date.UTC(2027, 0, 1, 12, 0, 0)) {
  const config = buildTestConfig();
  const client = new cliMod.GitHubApiClient({ config, fetchImpl, now: () => nowMs });
  return {
    config,
    client,
    store,
    now: () => nowMs,
    isProduction: true,
    encrypt: (plain: string, options?: { aad?: string }) => {
      const prev = process.env.ENCRYPTION_SECRET;
      process.env.ENCRYPTION_SECRET = TEST_ENC_SECRET;
      try {
        return encMod.encryptKey(plain, options);
      } finally {
        if (prev === undefined) delete process.env.ENCRYPTION_SECRET;
        else process.env.ENCRYPTION_SECRET = prev;
      }
    },
  };
}

function signWebhook(body: string, secret = TEST_WEBHOOK_SECRET): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
}

// ---------------------------------------------------------------------------
// Scenarios 1–6: Install Flow, State Security, Replay, Cancel, Unauth
// ---------------------------------------------------------------------------

test('1. successful installation binds encrypted token to user, avoids classic OAuth scope, and clears cookies', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const store = createMemoryStore();
  const ctx = makeCtx(store, makeGitHubFetchMock({ userId: 4200, login: 'alice', installIds: [9001], nowMs }), nowMs);

  const install = await svcMod.executeGitHubInstall(ctx, { user: { id: 'user-a' }, returnTo: '/code-arena/profile' });
  assert.ok(install.redirectUrl.startsWith('https://github.com/apps/debuggerzz-dev/installations/new?state='));
  assert.ok(!install.redirectUrl.includes('scope=repo'));
  const stateCookie = install.cookies.find((c) => c.name === svcMod.GITHUB_INSTALL_STATE_COOKIE)!;
  assert.equal(stateCookie.httpOnly, true);
  assert.equal(stateCookie.secure, true);
  assert.equal(stateCookie.sameSite, 'lax');

  const cb = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-a' },
    searchParams: new URLSearchParams({ state: stateCookie.value, installation_id: '9001', code: 'valid-code' }),
    cookieState: stateCookie.value,
    cookieReturnTo: '/code-arena/profile',
    callbackRedirectUri: CALLBACK_URI,
  });

  assert.equal(cb.status, 'connected');
  assert.equal(cb.redirectPath, '/code-arena/profile?github_status=connected');
  assert.ok(cb.cookies.every((c) => c.maxAge === 0));

  const stored = await store.getConnectionByUserId('user-a');
  assert.ok(stored);
  assert.ok(stored.encrypted_user_token.startsWith('v2:'));
  assert.equal(stored.github_username, 'alice');

  // Connection GET never returns credentials or installation_id
  const dto = await svcMod.executeGetConnection({ store }, { user: { id: 'user-a' } });
  assert.equal(dto.connected, true);
  assert.equal('encrypted_user_token' in dto, false);
  assert.equal('installation_id' in dto, false);
});

test('2-4. invalid state, expired state, replayed callback, and cross-user state swap are rejected', async () => {
  let nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const store = createMemoryStore();
  const ctx = makeCtx(store, makeGitHubFetchMock({ installIds: [9001], nowMs }), nowMs);
  ctx.now = () => nowMs;

  const install = await svcMod.executeGitHubInstall(ctx, { user: { id: 'user-a' }, returnTo: 'https://evil.example' });
  const state = install.cookies.find((c) => c.name === svcMod.GITHUB_INSTALL_STATE_COOKIE)!.value;
  // Open redirect neutralized
  const retCookie = install.cookies.find((c) => c.name === svcMod.GITHUB_INSTALL_RETURN_COOKIE)!.value;
  assert.equal(retCookie, '/settings/profile');

  // 2. Invalid/mismatched state
  const bad = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-a' },
    searchParams: new URLSearchParams({ state: 'f'.repeat(64), installation_id: '9001', code: 'c' }),
    cookieState: state,
    callbackRedirectUri: CALLBACK_URI,
  });
  assert.equal(bad.status, 'error');
  assert.equal(bad.errorCode, 'invalid_state');

  // Cross-user state consumption rejected
  const cross = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-b' },
    searchParams: new URLSearchParams({ state, installation_id: '9001', code: 'c' }),
    cookieState: state,
    callbackRedirectUri: CALLBACK_URI,
  });
  assert.equal(cross.status, 'error');
  assert.equal(cross.errorCode, 'expired_or_replayed_state');

  // 3. Expired state rejected
  const installExp = await svcMod.executeGitHubInstall(ctx, { user: { id: 'user-a' } });
  const expState = installExp.cookies.find((c) => c.name === svcMod.GITHUB_INSTALL_STATE_COOKIE)!.value;
  nowMs += 11 * 60 * 1000;
  const expired = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-a' },
    searchParams: new URLSearchParams({ state: expState, installation_id: '9001', code: 'c' }),
    cookieState: expState,
    callbackRedirectUri: CALLBACK_URI,
  });
  assert.equal(expired.status, 'error');
  assert.equal(expired.errorCode, 'expired_or_replayed_state');

  // 4. First valid callback succeeds, replay of exact same state fails
  const installOk = await svcMod.executeGitHubInstall(ctx, { user: { id: 'user-a' } });
  const okState = installOk.cookies.find((c) => c.name === svcMod.GITHUB_INSTALL_STATE_COOKIE)!.value;
  const first = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-a' },
    searchParams: new URLSearchParams({ state: okState, installation_id: '9001', code: 'c' }),
    cookieState: okState,
    callbackRedirectUri: CALLBACK_URI,
  });
  assert.equal(first.status, 'connected');
  const replay = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-a' },
    searchParams: new URLSearchParams({ state: okState, installation_id: '9001', code: 'c' }),
    cookieState: okState,
    callbackRedirectUri: CALLBACK_URI,
  });
  assert.equal(replay.status, 'error');
  assert.equal(replay.errorCode, 'expired_or_replayed_state');
});

test('5. cancelled authorization and spoofed installation_id are handled safely', async () => {
  const store = createMemoryStore();
  const ctx = makeCtx(store, makeGitHubFetchMock({ installIds: [1111] }));

  const install = await svcMod.executeGitHubInstall(ctx, { user: { id: 'user-a' } });
  const state = install.cookies.find((c) => c.name === svcMod.GITHUB_INSTALL_STATE_COOKIE)!.value;

  const cancelled = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-a' },
    searchParams: new URLSearchParams({ state, error: 'access_denied' }),
    cookieState: state,
    callbackRedirectUri: CALLBACK_URI,
  });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.redirectPath, '/settings/profile?github_status=cancelled');

  // Spoofed installation_id not owned by authenticated GitHub user
  const install2 = await svcMod.executeGitHubInstall(ctx, { user: { id: 'user-a' } });
  const state2 = install2.cookies.find((c) => c.name === svcMod.GITHUB_INSTALL_STATE_COOKIE)!.value;
  const spoofed = await svcMod.executeGitHubCallback(ctx, {
    user: { id: 'user-a' },
    searchParams: new URLSearchParams({ state: state2, installation_id: '9999', code: 'valid-code' }),
    cookieState: state2,
    callbackRedirectUri: CALLBACK_URI,
  });
  assert.equal(spoofed.status, 'error');
  assert.equal(spoofed.errorCode, 'installation_ownership_failed');
});

test('6-7. unauthorized user and cross-user repository access are blocked', async () => {
  const privRepo = {
    id: 101,
    name: 'alice-sols',
    full_name: 'alice/alice-sols',
    owner: { login: 'alice' },
    private: true,
    archived: false,
    default_branch: 'main',
    permissions: { pull: true, push: true },
  };
  const store = createMemoryStore({
    connections: [
      { id: 'c-a', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 501, sync_status: 'idle', last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' },
      { id: 'c-b', user_id: 'user-b', github_user_id: 2, github_username: 'bob', github_avatar_url: null, installation_id: 502, sync_status: 'idle', last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' },
    ],
  });

  // 6. Unauthorized
  const ctx = makeCtx(store, makeGitHubFetchMock({ repos: [privRepo] }));
  await assert.rejects(() => svcMod.executeGitHubInstall(ctx, { user: null }), errMod.GitHubAuthError);
  await assert.rejects(() => svcMod.executeListRepositories(ctx, { user: null }), errMod.GitHubAuthError);
  await assert.rejects(() => svcMod.executeSelectRepository(ctx, { user: null, body: { repoId: 101 } }), errMod.GitHubAuthError);
  await assert.rejects(() => svcMod.executeGetConnection({ store }, { user: null }), errMod.GitHubAuthError);

  // 7. User B cannot select User A's repo (not in Bob's installation)
  const bobCtx = makeCtx(store, makeGitHubFetchMock({ repos: [] }));
  await assert.rejects(
    () => svcMod.executeSelectRepository(bobCtx, { user: { id: 'user-b' }, body: { repoId: 101 } }),
    errMod.GitHubPermissionError
  );

  // Arbitrary repoUrl / client installationId / userId rejected
  await assert.rejects(
    () => svcMod.executeSelectRepository(ctx, { user: { id: 'user-a' }, body: { repoId: 101, repoUrl: 'https://github.com/evil/x' } }),
    errMod.GitHubValidationError
  );
  await assert.rejects(
    () => svcMod.executeSelectRepository(ctx, { user: { id: 'user-a' }, body: { repoId: 101, installationId: 999 } }),
    errMod.GitHubValidationError
  );
});

// ---------------------------------------------------------------------------
// Scenarios 8–11: Private/Public, Missing Write, Archived, Invalid Branch
// ---------------------------------------------------------------------------

test('8-11. private repo, public ack, missing write, archived repo, and invalid branch checks', async () => {
  const privRepo = { id: 201, name: 'priv', full_name: 'alice/priv', owner: { login: 'alice' }, private: true, archived: false, default_branch: 'main', permissions: { pull: true, push: true } };
  const pubRepo = { id: 202, name: 'pub', full_name: 'alice/pub', owner: { login: 'alice' }, private: false, archived: false, default_branch: 'main', permissions: { pull: true, push: true } };
  const archRepo = { id: 203, name: 'arch', full_name: 'alice/arch', owner: { login: 'alice' }, private: true, archived: true, default_branch: 'main', permissions: { pull: true, push: true } };
  const roRepo = { id: 204, name: 'ro', full_name: 'alice/ro', owner: { login: 'alice' }, private: true, archived: false, default_branch: 'main', permissions: { pull: true, push: false } };

  const store = createMemoryStore({
    connections: [
      { id: 'c-a', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 601, sync_status: 'idle', last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' },
    ],
  });

  // 8. Private repo succeeds without ack
  const okCtx = makeCtx(store, makeGitHubFetchMock({ repos: [privRepo, pubRepo, archRepo, roRepo] }));
  const privRes = await svcMod.executeSelectRepository(okCtx, { user: { id: 'user-a' }, body: { repoId: 201 } });
  assert.equal(privRes.activeRepository?.isPrivate, true);

  // 9. Public repo blocked without ack, allowed with explicit acknowledgePublic: true
  await assert.rejects(
    () => svcMod.executeSelectRepository(okCtx, { user: { id: 'user-a' }, body: { repoId: 202 } }),
    (err: any) => err.code === 'PUBLIC_REPO_ACK_REQUIRED' && err.status === 409
  );
  const pubRes = await svcMod.executeSelectRepository(okCtx, { user: { id: 'user-a' }, body: { repoId: 202, acknowledgePublic: true } });
  assert.equal(pubRes.activeRepository?.isPrivate, false);
  assert.equal(pubRes.activeRepository?.publicRepoWarningPending, false);

  // Archived repo blocked
  await assert.rejects(
    () => svcMod.executeSelectRepository(okCtx, { user: { id: 'user-a' }, body: { repoId: 203 } }),
    errMod.GitHubConflictError
  );

  // 10. Real GitHub App contract: legacy repo.permissions.{pull,push}=false still succeeds when
  //     the minted installation token grants contents:write; contents:read-only is rejected!
  const legacyFalseCtx = makeCtx(store, makeGitHubFetchMock({ repos: [roRepo], tokenPermissions: { contents: 'write', metadata: 'read' } }));
  const listedLegacy = await svcMod.executeListRepositories(legacyFalseCtx, { user: { id: 'user-a' } });
  assert.equal(listedLegacy.repositories[0].permissions.push, true);
  const selectedLegacy = await svcMod.executeSelectRepository(legacyFalseCtx, { user: { id: 'user-a' }, body: { repoId: 204 } });
  assert.equal(selectedLegacy.activeRepository?.repoId, 204);

  const roTokenCtx = makeCtx(store, makeGitHubFetchMock({ repos: [privRepo], tokenPermissions: { contents: 'read', metadata: 'read' } }));
  const listedRo = await svcMod.executeListRepositories(roTokenCtx, { user: { id: 'user-a' } });
  assert.equal(listedRo.repositories[0].permissions.push, false);
  await assert.rejects(
    () => svcMod.executeSelectRepository(roTokenCtx, { user: { id: 'user-a' }, body: { repoId: 201 } }),
    errMod.GitHubPermissionError
  );

  // 11. Invalid branch rejected
  const badBranchCtx = makeCtx(store, makeGitHubFetchMock({ repos: [privRepo], branchStatus: 404 }));
  await assert.rejects(
    () => svcMod.executeSelectRepository(badBranchCtx, { user: { id: 'user-a' }, body: { repoId: 201, branch: 'missing-branch' } }),
    errMod.GitHubValidationError
  );
});

// ---------------------------------------------------------------------------
// Scenarios 12–16: Webhooks, Disconnect Preservation, Rate Limit & Timeout
// ---------------------------------------------------------------------------

test('12-14. deleted installation, duplicate webhook, invalid signature, and push conflict detection', async () => {
  const store = createMemoryStore({
    connections: [
      { id: 'c-a', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 801, sync_status: 'idle', last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' },
    ],
    repos: [
      { id: 'r-a', user_id: 'user-a', connection_id: 'c-a', repo_id: 301, repo_owner: 'alice', repo_name: 'sols', full_name: 'alice/sols', is_private: true, is_archived: false, public_repo_ack_at: null, default_branch: 'main', root_path: '', permissions: {}, is_active: true, last_commit_sha: '1'.repeat(40), last_sync_at: null },
    ],
    syncRows: [
      { id: 's-1', user_id: 'user-a', repository_id: 'r-a', file_path: 'problems/two-sum/solution.cpp', commit_sha: '1'.repeat(40), sync_status: 'synced' },
      { id: 's-2', user_id: 'user-a', repository_id: 'r-a', file_path: 'problems/add-two/solution.py', commit_sha: null, sync_status: 'pending' },
    ],
  });
  const ctx = makeCtx(store, makeGitHubFetchMock({}));

  // 14. Invalid signature rejected with 401
  const pushBody = JSON.stringify({
    installation: { id: 801 },
    repository: { id: 301 },
    ref: 'refs/heads/main',
    after: '2'.repeat(40),
    commits: [{ modified: ['problems/two-sum/solution.cpp'] }],
  });
  const badSig = await svcMod.executeWebhookEvent(ctx, {
    rawBody: pushBody,
    signatureHeader: signWebhook(pushBody, 'wrong-secret-value-1234'),
    eventHeader: 'push',
    deliveryHeader: 'deliv-1',
  });
  assert.equal(badSig.status, 401);

  // Push webhook marks externally modified file as conflict & ignores duplicate
  const pushRes = await svcMod.executeWebhookEvent(ctx, {
    rawBody: pushBody,
    signatureHeader: signWebhook(pushBody),
    eventHeader: 'push',
    deliveryHeader: 'deliv-push-1',
  });
  assert.equal(pushRes.status, 200);
  assert.equal(pushRes.body.conflictsFlagged, 1);
  assert.equal(store.syncRows[0].sync_status, 'conflict');

  // 13. Duplicate delivery is idempotent
  const dupRes = await svcMod.executeWebhookEvent(ctx, {
    rawBody: pushBody,
    signatureHeader: signWebhook(pushBody),
    eventHeader: 'push',
    deliveryHeader: 'deliv-push-1',
  });
  assert.equal(dupRes.status, 200);
  assert.equal(dupRes.body.duplicate, true);

  // 12. Deleted installation revokes connection, deactivates repo, preserves synced & pending rows
  const delBody = JSON.stringify({ action: 'deleted', installation: { id: 801 } });
  const delRes = await svcMod.executeWebhookEvent(ctx, {
    rawBody: delBody,
    signatureHeader: signWebhook(delBody),
    eventHeader: 'installation',
    deliveryHeader: 'deliv-del-1',
  });
  assert.equal(delRes.status, 200);
  const connAfter = await store.getConnectionByUserId('user-a');
  assert.equal(connAfter.sync_status, 'revoked');
  assert.equal(store.repos.get('r-a').is_active, false);
  assert.equal(store.syncRows.length, 2); // Nothing deleted!
});

test('disconnect preserves synced & pending solutions cleanly', async () => {
  const store = createMemoryStore({
    connections: [
      { id: 'c-a', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 802, encrypted_user_token: 'v2:tok', sync_status: 'idle', last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' },
    ],
    repos: [
      { id: 'r-a', user_id: 'user-a', connection_id: 'c-a', repo_id: 302, repo_owner: 'alice', repo_name: 'sols', full_name: 'alice/sols', is_private: true, is_archived: false, public_repo_ack_at: null, default_branch: 'main', root_path: '', permissions: {}, is_active: true, last_commit_sha: null, last_sync_at: null },
    ],
    syncRows: [
      { id: 's-1', user_id: 'user-a', repository_id: 'r-a', file_path: 'problems/a/solution.cpp', sync_status: 'synced' },
      { id: 's-2', user_id: 'user-a', repository_id: 'r-a', file_path: 'problems/b/solution.cpp', sync_status: 'pending' },
    ],
  });

  const res = await svcMod.executeDisconnectConnection({ store }, { user: { id: 'user-a' } });
  assert.equal(res.disconnected, true);
  assert.deepEqual(res.preserved, { syncedSolutionsCount: 1, pendingSolutionsCount: 1 });
  const conn = await store.getConnectionByUserId('user-a');
  assert.equal(conn.encrypted_user_token, null);
  assert.equal(store.syncRows.length, 2);
});

test('15-16. GitHub API rate limit and timeout propagate as sanitized typed errors', async () => {
  const store = createMemoryStore({
    connections: [
      { id: 'c-a', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 803, sync_status: 'idle', last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' },
    ],
  });

  const rlCtx = makeCtx(store, makeGitHubFetchMock({ rateLimitOnList: true }));
  await assert.rejects(
    () => svcMod.executeListRepositories(rlCtx, { user: { id: 'user-a' } }),
    (err: any) => err instanceof errMod.GitHubRateLimitError && err.status === 429 && err.retryAfterSeconds === 60
  );

  const toCtx = makeCtx(store, makeGitHubFetchMock({ timeoutOnList: true }));
  await assert.rejects(
    () => svcMod.executeListRepositories(toCtx, { user: { id: 'user-a' } }),
    (err: any) => err instanceof errMod.GitHubError && err.code === 'GITHUB_TIMEOUT'
  );
});

test('middleware exempts ONLY /api/github/webhooks and migration 20270101182000 locks state/webhooks server-only', async () => {
  const mw = await readFile(new URL('../src/lib/supabase/middleware.ts', import.meta.url), 'utf8');
  assert.match(mw, /pathname === '\/api\/github\/webhooks'/);
  assert.doesNotMatch(mw, /pathname\.startsWith\('\/api\/github/);
  assert.doesNotMatch(mw, /\/api\/github\/(install|callback|repositories|connection)/);

  const sql = await readFile(
    new URL('../supabase/migrations/20270101182000_github_oauth_and_webhook_state.sql', import.meta.url),
    'utf8'
  );
  assert.match(sql, /REVOKE ALL ON TABLE public\.github_install_states FROM PUBLIC, anon, authenticated;/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.github_webhook_deliveries FROM PUBLIC, anon, authenticated;/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;/i);
  assert.doesNotMatch(sql, /\bsource_code\b/i);
});
