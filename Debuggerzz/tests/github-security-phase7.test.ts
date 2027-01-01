/**
 * tests/github-security-phase7.test.ts
 * Run with: node --test tests/github-security-phase7.test.ts
 *
 * Covers Phase 7 security closure:
 *  A. Idempotency & Uncertain Commit Closure
 *     1. Commit succeeds, response times out -> reconciles ref SHA (1 commit)
 *     2. Commit succeeds, DB persistence fails -> replay returns result_commit_sha (1 commit)
 *     3. Server returns 503 on updateBranchRef with failed immediate verify -> COMMIT_OUTCOME_UNCERTAIN,
 *        key preserved (safeToRetryWithNewKey: false), retry reconciles live ref (1 commit!)
 *     4. Raw upstream 502/503/429 without server proof does NOT rotate outbox idempotency_key
 *     5. Definitive pre-commit rejection -> safeToRetryWithNewKey: true & PREVIOUS_BATCH_DID_NOT_COMMIT
 *     6. Retry after confirmed success + concurrent manual/auto sync mutex
 *  B. Strict Server-Side Accepted Submission Verification
 *     1. Missing submissionId -> SUBMISSION_REQUIRED (0 commits)
 *     2. Invalid/nonexistent submissionId -> FORBIDDEN_SUBMISSION (0 commits)
 *     3. Another user's submissionId -> FORBIDDEN_SUBMISSION (0 commits)
 *     4. Rejected (WRONG_ANSWER) & PENDING submission -> SUBMISSION_NOT_ACCEPTED (0 commits)
 *     5. Source code mismatch -> SUBMISSION_MISMATCH (0 commits)
 *     6. Language / problem mismatch -> SUBMISSION_MISMATCH (0 commits)
 *     7. Client-forged status/sourceHash/codeSha256/studentId -> GITHUB_VALIDATION_ERROR (0 commits)
 *     8. Verified ACCEPTED submission succeeds with exact canonical path (1 commit)
 *     9. Direct & indirect Live Battle embargo + alternate route write-bypass audit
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
const outboxMod = await import('../src/lib/github/outbox-engine');
const syncMod = await import('../src/lib/github/sync-service');
const svcMod = await import('../src/lib/github/service');

const { privateKey: TEST_RSA_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function buildConfig() {
  return cfgMod.loadGitHubAppConfig({
    env: {
      GITHUB_APP_ID: '666001',
      GITHUB_APP_PRIVATE_KEY: TEST_RSA_PEM,
      GITHUB_APP_SLUG: 'debuggerzz-phase7',
    },
  });
}

function makeAdapter() {
  const map = new Map<string, any>();
  return {
    map,
    async getByLogicalKey(k: string) { for (const r of map.values()) if (r.logical_key === k) return { ...r }; return null; },
    async getByLocalId(id: string) { const r = map.get(id); return r ? { ...r } : null; },
    async put(r: any) { map.set(r.local_id, { ...r }); },
    async listAll() { return [...map.values()].map((r) => ({ ...r })); },
  };
}

function makeEnv(opts: {
  failUpsertOnce?: boolean;
  submissionOwners?: Record<string, any>;
  problemActiveBattles?: Record<string, any[]>;
} = {}) {
  const batches = new Map<string, any>();
  const syncRows = new Map<string, any>();
  let upsertFailed = false;
  let seq = 1;

  const connectionStore = {
    async getConnectionByUserId(userId: string) {
      return userId === 'user-a'
        ? { id: 'c1', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 900, sync_status: 'idle' as const, last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' }
        : null;
    },
    async getActiveRepositoryByUserId(userId: string) {
      return userId === 'user-a'
        ? { id: 'r1', user_id: 'user-a', connection_id: 'c1', repo_id: 701, repo_owner: 'alice', repo_name: 'sols', full_name: 'alice/sols', is_private: true, is_archived: false, public_repo_ack_at: null, default_branch: 'main', root_path: '', permissions: { contents: 'write', metadata: 'read', push: true }, is_active: true, last_commit_sha: null, last_sync_at: null }
        : null;
    },
  };

  const syncStore = {
    batches,
    syncRows,
    async claimSyncBatch(input: any) {
      for (const b of batches.values()) {
        if (b.user_id === input.userId && b.idempotency_key === input.idempotencyKey) {
          return { kind: 'existing' as const, batch: { ...b } };
        }
      }
      const id = `b-${seq++}`;
      batches.set(id, { id, user_id: input.userId, repository_id: input.repositoryId, idempotency_key: input.idempotencyKey, branch: input.branch, base_commit_sha: null, result_commit_sha: null, commit_message: input.commitMessage, item_count: input.itemCount, status: 'in_progress' as const, results_json: [], error_code: null, error_message: null });
      return { kind: 'claimed' as const, batchId: id };
    },
    async finalizeSyncBatch(input: any) {
      const b = batches.get(input.batchId);
      if (b) Object.assign(b, { status: input.status, base_commit_sha: input.baseCommitSha ?? null, result_commit_sha: input.resultCommitSha ?? null, results_json: input.results, error_code: input.errorCode ?? null, error_message: input.errorMessage ?? null });
    },
    async getProblemsByIds(ids: string[]) {
      const m = new Map<string, any>();
      for (const id of ids) {
        if (id === 'p1') m.set('p1', { id: 'p1', title: 'Two Sum', slug: 'two-sum' });
        if (id === 'p2') m.set('p2', { id: 'p2', title: 'Three Sum', slug: 'three-sum' });
      }
      return m;
    },
    async getProblemBySlug(slug: string) {
      return slug === 'two-sum' ? { id: 'p1', title: 'Two Sum', slug: 'two-sum' } : null;
    },
    async getSheetLinksForProblems(ids: string[]) {
      const m = new Map<string, any[]>();
      for (const id of ids) m.set(id, [{ slug: 'beginner-coder', title: 'Beginner Coder' }]);
      return m;
    },
    async getBattleEmbargoState() {
      const subMap = new Map<string, any>();
      for (const [k, v] of Object.entries(opts.submissionOwners ?? {})) subMap.set(k, v);
      const probMap = new Map<string, any[]>();
      for (const [k, v] of Object.entries(opts.problemActiveBattles ?? {})) probMap.set(k, v);
      return { submissionOwners: subMap, problemActiveBattles: probMap };
    },
    async getExistingSyncRows(input: any) {
      const m = new Map<string, any>();
      for (const p of input.filePaths) if (syncRows.has(p)) m.set(p, { ...syncRows.get(p) });
      return m;
    },
    async upsertSyncedSolutions(rows: any[]) {
      if (opts.failUpsertOnce && !upsertFailed) {
        upsertFailed = true;
        throw new Error('DB outage post-commit');
      }
      for (const r of rows) syncRows.set(r.file_path, { ...r });
    },
    async updateRepositoryLastCommit() {},
  };

  return { connectionStore, syncStore };
}

function makeGitHubMock(opts: {
  nowMs?: number;
  failCommit503Once?: boolean;
  ambiguousPatch503AndVerifyFail?: boolean;
  timeoutPatchAfterApply?: boolean;
} = {}) {
  const tokenNowMs = opts.nowMs ?? Date.now();
  let headSha = '1'.repeat(40);
  let commitsCreated = 0;
  let blobSeq = 0;
  let refReadFailuresRemaining = opts.ambiguousPatch503AndVerifyFail ? 3 : 0;
  let failedCommitOnce = false;
  let ambiguousOnce = false;
  let timedOutOnce = false;

  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    const sUrl = String(url);
    const method = init?.method ?? 'GET';
    if (sUrl.includes('/access_tokens')) {
      return new Response(JSON.stringify({ token: 'ghs_p7_mock', expires_at: new Date(tokenNowMs + 3600_000).toISOString(), permissions: { contents: 'write', metadata: 'read' } }), { status: 201 });
    }
    if (/\/repos\/[^/]+\/[^/]+$/.test(sUrl) && method === 'GET') {
      return new Response(JSON.stringify({ id: 701, name: 'sols', full_name: 'alice/sols', owner: { login: 'alice' }, private: true, archived: false, default_branch: 'main', permissions: { pull: true, push: true } }), { status: 200 });
    }
    if (sUrl.includes('/contents/') && method === 'GET') {
      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    }
    if (sUrl.includes('/git/ref/heads/') && method === 'GET') {
      if (ambiguousOnce && refReadFailuresRemaining > 0) {
        refReadFailuresRemaining -= 1;
        return new Response(JSON.stringify({ message: 'GitHub unavailable' }), { status: 503 });
      }
      return new Response(JSON.stringify({ ref: 'refs/heads/main', object: { sha: headSha } }), { status: 200 });
    }
    if (sUrl.includes('/git/commits/') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: '2'.repeat(40) } }), { status: 200 });
    }
    if (sUrl.endsWith('/git/blobs') && method === 'POST') {
      blobSeq += 1;
      return new Response(JSON.stringify({ sha: blobSeq.toString(16).padStart(40, '0') }), { status: 201 });
    }
    if (sUrl.endsWith('/git/trees') && method === 'POST') {
      return new Response(JSON.stringify({ sha: '3'.repeat(40) }), { status: 201 });
    }
    if (sUrl.endsWith('/git/commits') && method === 'POST') {
      if (opts.failCommit503Once && !failedCommitOnce) {
        failedCommitOnce = true;
        return new Response(JSON.stringify({ message: 'Service unavailable before commit' }), { status: 503 });
      }
      commitsCreated += 1;
      return new Response(JSON.stringify({ sha: (commitsCreated + 20).toString(16).padStart(40, 'd') }), { status: 201 });
    }
    if (sUrl.includes('/git/refs/heads/') && method === 'PATCH') {
      headSha = JSON.parse(String(init?.body || '{}')).sha;
      if (opts.ambiguousPatch503AndVerifyFail && !ambiguousOnce) {
        ambiguousOnce = true;
        return new Response(JSON.stringify({ message: 'Upstream 503 after apply' }), { status: 503 });
      }
      if (opts.timeoutPatchAfterApply && !timedOutOnce) {
        timedOutOnce = true;
        const e = new Error('timeout after apply');
        e.name = 'TimeoutError';
        throw e;
      }
      return new Response(JSON.stringify({ object: { sha: headSha } }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: `Unhandled ${method} ${sUrl}` }), { status: 500 });
  };

  return { fetchImpl, getCommitsCreated: () => commitsCreated, getHeadSha: () => headSha };
}

test('Idempotency 1-3: timeout, post-commit DB failure, and ambiguous 503 after apply reconcile with ZERO duplicate commits', async () => {
  const nowMs = Date.now();
  const code = 'int main(){ return 1; }\n';
  const sub = { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256(code), battle: null };

  // 1. Timeout after apply
  const gh1 = makeGitHubMock({ nowMs, timeoutPatchAfterApply: true });
  const env1 = makeEnv({ submissionOwners: { s1: sub } });
  const r1 = await syncMod.executeSyncBatch(
    { client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh1.fetchImpl, now: () => nowMs }), ...env1, now: () => nowMs },
    { user: { id: 'user-a' }, body: { idempotencyKey: 'p7-idemp-to-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 's1', sourceCode: code }] } }
  );
  assert.equal(r1.body.committed, true);
  assert.equal(r1.body.commitSha, gh1.getHeadSha());
  assert.equal(gh1.getCommitsCreated(), 1);

  // 2. Post-commit DB outage -> replay returns commitSha with 0 duplicate commits
  const gh2 = makeGitHubMock({ nowMs });
  const env2 = makeEnv({ failUpsertOnce: true, submissionOwners: { s2: sub } });
  const c2 = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh2.fetchImpl, now: () => nowMs });
  await assert.rejects(() =>
    syncMod.executeSyncBatch({ client: c2, ...env2, now: () => nowMs }, { user: { id: 'user-a' }, body: { idempotencyKey: 'p7-idemp-db-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 's2', sourceCode: code }] } })
  );
  const r2 = await syncMod.executeSyncBatch({ client: c2, ...env2, now: () => nowMs }, { user: { id: 'user-a' }, body: { idempotencyKey: 'p7-idemp-db-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 's2', sourceCode: code }] } });
  assert.equal(r2.body.committed, true);
  assert.equal(r2.body.commitSha, gh2.getHeadSha());
  assert.equal(gh2.getCommitsCreated(), 1);

  // 3. Ambiguous 503 on updateBranchRef AND immediate verify fails -> locks key as COMMIT_OUTCOME_UNCERTAIN (safeToRetryWithNewKey: false),
  //    retry with SAME key reconciles live GitHub ref and returns commitSha without creating a 2nd commit!
  const gh3 = makeGitHubMock({ nowMs, ambiguousPatch503AndVerifyFail: true });
  const env3 = makeEnv({ submissionOwners: { s3: sub } });
  const c3 = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh3.fetchImpl, now: () => nowMs });
  await assert.rejects(
    () => syncMod.executeSyncBatch({ client: c3, ...env3, now: () => nowMs }, { user: { id: 'user-a' }, body: { idempotencyKey: 'p7-idemp-amb-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 's3', sourceCode: code }] } }),
    (err: any) => err.code === 'COMMIT_OUTCOME_UNCERTAIN' && err.safeToRetryWithNewKey === false
  );
  assert.equal(gh3.getCommitsCreated(), 1);

  const reconciled = await syncMod.executeSyncBatch(
    { client: c3, ...env3, now: () => nowMs + 5_000 },
    { user: { id: 'user-a' }, body: { idempotencyKey: 'p7-idemp-amb-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 's3', sourceCode: code }] } }
  );
  assert.equal(reconciled.body.committed, true);
  assert.equal(reconciled.body.commitSha, gh3.getHeadSha());
  assert.equal(reconciled.body.idempotentReplay, true);
  assert.equal(gh3.getCommitsCreated(), 1);
});

test('Idempotency 4-6: raw 502/503/429 keep key; definitive pre-commit rejection rotates safely; retry after success & shared mutex', async () => {
  const nowMs = Date.now();
  const code = 'print(7)\n';
  const adapter = makeAdapter();
  const engine = outboxMod.createOutboxEngine({ adapter, now: () => nowMs, random: () => 0 });
  const item = await engine.enqueueOrUpdate({ problemId: 'p1', problemSlug: 'two-sum', language: 'python', sourceCode: code, submissionId: 's-py' });
  const origKey = item.idempotency_key;

  // 4. Raw upstream 502, 503, 429 WITHOUT safeToRetryWithNewKey proof MUST preserve idempotency_key!
  for (const status of [502, 503, 429]) {
    const cur = await adapter.getByLocalId(item.local_id);
    await adapter.put({ ...cur, next_retry_at: null });
    await assert.rejects(() =>
      engine.syncNow(async () => {
        const err: any = new Error(`Upstream ${status}`);
        err.status = status;
        err.code = status === 429 ? 'GITHUB_RATE_LIMIT' : 'GITHUB_API_ERROR';
        err.retryable = true;
        throw err;
      })
    );
    const after = await adapter.getByLocalId(item.local_id);
    assert.equal(after.idempotency_key, origKey, `HTTP ${status} without proof must NOT rotate idempotency_key`);
    assert.equal(after.sync_status, 'pending');
    assert.equal(after.source_code, code);
  }

  // 5. Definitive pre-commit 503 sets safeToRetryWithNewKey: true; replaying same key returns PREVIOUS_BATCH_DID_NOT_COMMIT
  const gh = makeGitHubMock({ nowMs, failCommit503Once: true });
  const env = makeEnv({ submissionOwners: { 's-py': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'python', sourceCodeSha256: sha256(code), battle: null } } });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });

  const cur = await adapter.getByLocalId(item.local_id);
  await adapter.put({ ...cur, next_retry_at: null });
  await assert.rejects(
    () =>
      engine.syncNow(async (payload) => {
        const r = await syncMod.executeSyncBatch({ client, ...env, now: () => nowMs }, { user: { id: 'user-a' }, body: payload });
        return r.body;
      }),
    (err: any) => {
      assert.equal(err.safeToRetryWithNewKey, true);
      const body = svcMod.toGitHubErrorResponseBody(err).body as any;
      assert.equal(body.error.safeToRetryWithNewKey, true);
      return true;
    }
  );
  const afterDefFail = await adapter.getByLocalId(item.local_id);
  assert.notEqual(afterDefFail.idempotency_key, origKey, 'Definitive pre-commit rejection must rotate key for next retry');

  // Check PREVIOUS_BATCH_DID_NOT_COMMIT explicitly using the failed batch key
  const failedBatchKey = [...env.syncStore.batches.values()][0].idempotency_key;
  await assert.rejects(
    () => syncMod.executeSyncBatch({ client, ...env, now: () => nowMs }, { user: { id: 'user-a' }, body: { idempotencyKey: failedBatchKey, items: [{ localId: 'l1', problemId: 'p1', language: 'python', submissionId: 's-py', sourceCode: code }] } }),
    (err: any) => err.code === 'PREVIOUS_BATCH_DID_NOT_COMMIT' && err.safeToRetryWithNewKey === true
  );

  // 6. Retry succeeds & concurrent manual + auto sync only executes ONE batch via mutex
  const cur2 = await adapter.getByLocalId(item.local_id);
  await adapter.put({ ...cur2, next_retry_at: null });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const autoRun = engine.syncNow(async (payload) => {
    await gate;
    const r = await syncMod.executeSyncBatch({ client, ...env, now: () => nowMs + 1000 }, { user: { id: 'user-a' }, body: payload });
    return r.body;
  });
  const manualRun = await engine.syncNow(async () => {
    throw new Error('concurrent manual sync must be blocked by single-flight mutex');
  });
  assert.equal(manualRun.ran, false);
  release();
  const autoResult = await autoRun;
  assert.equal(autoResult.response?.batchStatus, 'succeeded');
  const finalCommits = gh.getCommitsCreated();

  // Retry after confirmed success -> zero extra commits
  const noop = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs + 2000 },
    { user: { id: 'user-a' }, body: { idempotencyKey: 'p7-after-success-noop', items: [{ localId: 'l1', problemId: 'p1', language: 'python', submissionId: 's-py', sourceCode: code }] } }
  );
  assert.equal(noop.body.batchStatus, 'noop');
  assert.equal(noop.body.committed, false);
  assert.equal(gh.getCommitsCreated(), finalCommits);
});

test('Accepted submission enforcement blocks missing, invalid, cross-user, rejected, pending, tampered, and forged items; preserves embargo & checks alternate routes', async () => {
  const nowMs = Date.now();
  const validCode = 'int main(){ return 99; }\n';
  const gh = makeGitHubMock({ nowMs });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });
  const env = makeEnv({
    submissionOwners: {
      'sub-bob': { studentId: 'user-b', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256(validCode), battle: null },
      'sub-wa': { studentId: 'user-a', status: 'WRONG_ANSWER', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256(validCode), battle: null },
      'sub-pend': { studentId: 'user-a', status: 'PENDING', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256(validCode), battle: null },
      'sub-ok': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256(validCode), battle: null },
      'sub-direct-embargo': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256(validCode), battle: { id: 'b1', status: 'LIVE', end_time: new Date(nowMs + 3600_000).toISOString() } },
      'sub-indirect-embargo': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p2', language: 'cpp17', sourceCodeSha256: sha256(validCode), battle: null },
    },
    problemActiveBattles: {
      p2: [{ id: 'b2', status: 'SCHEDULED', end_time: new Date(nowMs + 7200_000).toISOString() }],
    },
  });

  // All invalid/unverified items -> ZERO commits!
  const blocked = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'p7-enforce-reject-1',
        items: [
          { localId: 'missing-sub', problemId: 'p1', language: 'cpp', sourceCode: validCode },
          { localId: 'nonexistent-sub', problemId: 'p1', language: 'cpp', submissionId: 'does-not-exist', sourceCode: validCode },
          { localId: 'bob-sub', problemId: 'p1', language: 'cpp', submissionId: 'sub-bob', sourceCode: validCode },
          { localId: 'wa-sub', problemId: 'p1', language: 'cpp', submissionId: 'sub-wa', sourceCode: validCode },
          { localId: 'pend-sub', problemId: 'p1', language: 'cpp', submissionId: 'sub-pend', sourceCode: validCode },
          { localId: 'code-mismatch', problemId: 'p1', language: 'cpp', submissionId: 'sub-ok', sourceCode: 'int tampered;' },
          { localId: 'lang-mismatch', problemId: 'p1', language: 'python', submissionId: 'sub-ok', sourceCode: validCode },
          { localId: 'prob-mismatch', problemId: 'p2', language: 'cpp', submissionId: 'sub-ok', sourceCode: validCode },
          { localId: 'forged-status', problemId: 'p1', language: 'cpp', submissionId: 'sub-wa', sourceCode: validCode, status: 'ACCEPTED' },
          { localId: 'forged-hash', problemId: 'p1', language: 'cpp', submissionId: 'sub-ok', sourceCode: validCode, codeSha256: sha256(validCode) },
          { localId: 'direct-embargo', problemId: 'p1', language: 'cpp', submissionId: 'sub-direct-embargo', sourceCode: validCode },
          { localId: 'indirect-embargo', problemId: 'p2', language: 'cpp', submissionId: 'sub-indirect-embargo', sourceCode: validCode },
        ],
      },
    }
  );
  assert.equal(gh.getCommitsCreated(), 0);
  assert.equal(blocked.body.committed, false);
  const byId = new Map(blocked.body.results.map((r: any) => [r.localId, r]));
  assert.equal(byId.get('missing-sub').errorCode, 'SUBMISSION_REQUIRED');
  assert.equal(byId.get('nonexistent-sub').errorCode, 'FORBIDDEN_SUBMISSION');
  assert.equal(byId.get('bob-sub').errorCode, 'FORBIDDEN_SUBMISSION');
  assert.equal(byId.get('wa-sub').errorCode, 'SUBMISSION_NOT_ACCEPTED');
  assert.equal(byId.get('pend-sub').errorCode, 'SUBMISSION_NOT_ACCEPTED');
  assert.equal(byId.get('code-mismatch').errorCode, 'SUBMISSION_MISMATCH');
  assert.equal(byId.get('lang-mismatch').errorCode, 'SUBMISSION_MISMATCH');
  assert.equal(byId.get('prob-mismatch').errorCode, 'SUBMISSION_MISMATCH');
  assert.equal(byId.get('forged-status').errorCode, 'GITHUB_VALIDATION_ERROR');
  assert.equal(byId.get('forged-hash').errorCode, 'GITHUB_VALIDATION_ERROR');
  assert.equal(byId.get('direct-embargo').errorCode, 'BATTLE_EMBARGO_ACTIVE');
  assert.equal(byId.get('indirect-embargo').errorCode, 'BATTLE_EMBARGO_ACTIVE');

  // Verified ACCEPTED submission succeeds cleanly
  const ok = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'p7-enforce-ok-1',
        items: [{ localId: 'ok', problemId: 'p1', language: 'cpp', submissionId: 'sub-ok', sourceCode: validCode }],
      },
    }
  );
  assert.equal(ok.body.batchStatus, 'succeeded');
  assert.equal(ok.body.committed, true);
  assert.equal(gh.getCommitsCreated(), 1);
  assert.equal(ok.body.results[0].filePath, 'problems/two-sum/solution.cpp');

  // Static bypass check: no other /api/github/* route calls executeSyncBatch or createCommit/updateBranchRef
  const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/app/api/github');
  const routeFiles: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'route.ts') routeFiles.push(full);
    }
  };
  walk(apiDir);
  for (const rf of routeFiles) {
    const rel = path.relative(apiDir, rf).replace(/\\/g, '/');
    const src = await readFile(rf, 'utf8');
    if (rel !== 'sync-batch/route.ts') {
      assert.doesNotMatch(src, /executeSyncBatch|updateBranchRef|createCommit/, `Alternate route ${rel} must not write solutions to GitHub`);
    }
  }
});
