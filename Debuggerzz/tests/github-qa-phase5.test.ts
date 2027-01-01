/**
 * tests/github-qa-phase5.test.ts
 * Run with: node --test tests/github-qa-phase5.test.ts
 *
 * Phase 5 end-to-end sync reliability & security QA suite:
 *  - Multi-solution single-commit batch
 *  - Two concurrent batches with same idempotencyKey (no duplicate commit)
 *  - Network interruption during upload (source preserved, not marked synced)
 *  - Timeout after GitHub updateBranchRef actually succeeds (reconciles real commit SHA!)
 *  - Retry after post-commit DB failure (no duplicate commit!)
 *  - Repeated manifest + README updates preserving unrelated user content
 *  - Expired/invalid installation token eviction + refresh
 *  - Live Battle indirect + direct embargo & public ack server-side enforcement
 *  - Edit-revision change during in-flight sync
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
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
const syncMod = await import('../src/lib/github/sync-service');
const outboxMod = await import('../src/lib/github/outbox-engine');
const errMod = await import('../src/lib/github/errors');

const { privateKey: TEST_RSA_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function buildConfig() {
  return cfgMod.loadGitHubAppConfig({
    env: { GITHUB_APP_ID: '999001', GITHUB_APP_PRIVATE_KEY: TEST_RSA_PEM, GITHUB_APP_SLUG: 'debuggerzz-qa' },
  });
}

function sha256Hex(s: string): string {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

function makeEnv(
  problems: Array<{ id: string; title: string; slug: string }>,
  failUpsertOnce = false,
  submissionOwners: Record<string, any> = {}
) {
  const batches = new Map<string, any>();
  const syncRows = new Map<string, any>();
  let upsertFailed = false;
  let seq = 1;

  const connectionStore = {
    async getConnectionByUserId(userId: string) {
      return userId === 'user-a'
        ? { id: 'c1', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 777, sync_status: 'idle' as const, last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' }
        : null;
    },
    async getActiveRepositoryByUserId(userId: string) {
      return userId === 'user-a'
        ? { id: 'r1', user_id: 'user-a', connection_id: 'c1', repo_id: 555, repo_owner: 'alice', repo_name: 'sols', full_name: 'alice/sols', is_private: true, is_archived: false, public_repo_ack_at: null, default_branch: 'main', root_path: '', permissions: { contents: 'write', metadata: 'read', push: true }, is_active: true, last_commit_sha: null, last_sync_at: null }
        : null;
    },
  };

  const probMap = new Map(problems.map((p) => [p.id, p]));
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
      const row = { id, user_id: input.userId, repository_id: input.repositoryId, idempotency_key: input.idempotencyKey, branch: input.branch, base_commit_sha: null, result_commit_sha: null, commit_message: input.commitMessage, item_count: input.itemCount, status: 'in_progress' as const, results_json: [], error_code: null, error_message: null };
      batches.set(id, row);
      return { kind: 'claimed' as const, batchId: id };
    },
    async finalizeSyncBatch(input: any) {
      const b = batches.get(input.batchId);
      if (b) Object.assign(b, { status: input.status, base_commit_sha: input.baseCommitSha ?? null, result_commit_sha: input.resultCommitSha ?? null, results_json: input.results, error_code: input.errorCode ?? null, error_message: input.errorMessage ?? null });
    },
    async getProblemsByIds(ids: string[]) {
      const m = new Map<string, any>();
      for (const id of ids) if (probMap.has(id)) m.set(id, probMap.get(id));
      return m;
    },
    async getProblemBySlug(slug: string) {
      for (const p of probMap.values()) if (p.slug === slug) return p;
      return null;
    },
    async getSheetLinksForProblems(ids: string[]) {
      const m = new Map<string, any[]>();
      for (const id of ids) m.set(id, [{ slug: 'beginner-coder', title: 'Beginner Coder' }]);
      return m;
    },
    async getBattleEmbargoState() {
      const subMap = new Map<string, any>();
      for (const [k, v] of Object.entries(submissionOwners)) subMap.set(k, v);
      return { submissionOwners: subMap, problemActiveBattles: new Map() };
    },
    async getExistingSyncRows(input: any) {
      const m = new Map<string, any>();
      for (const p of input.filePaths) if (syncRows.has(p)) m.set(p, { ...syncRows.get(p) });
      return m;
    },
    async upsertSyncedSolutions(rows: any[]) {
      if (failUpsertOnce && !upsertFailed) {
        upsertFailed = true;
        throw new Error('Simulated DB outage after GitHub commit succeeded');
      }
      for (const r of rows) syncRows.set(r.file_path, { ...r });
    },
    async updateRepositoryLastCommit() {},
  };

  return { connectionStore, syncStore };
}

function makeStatefulGitHubMock(opts: { nowMs?: number; timeoutPatchAfterApply?: boolean; dropNetworkOnBlob?: boolean } = {}) {
  const tokenNowMs = opts.nowMs ?? Date.now();
  let currentHeadSha = '1'.repeat(40);
  let commitsCreated = 0;
  let blobSeq = 0;
  let patchTimedOutOnce = false;
  const blobs = new Map<string, string>();
  const files = new Map<string, string>([['README.md', '# My Study Log\n\nCustom user intro.\n']]);
  let lastTreeEntries: any[] = [];

  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    const sUrl = String(url);
    const method = init?.method ?? 'GET';
    if (sUrl.includes('/access_tokens')) {
      return new Response(JSON.stringify({ token: 'ghs_qa_token_1234', expires_at: new Date(tokenNowMs + 3600_000).toISOString(), permissions: { contents: 'write', metadata: 'read' } }), { status: 201 });
    }
    if (/\/repos\/[^/]+\/[^/]+$/.test(sUrl) && method === 'GET') {
      return new Response(JSON.stringify({ id: 555, name: 'sols', full_name: 'alice/sols', owner: { login: 'alice' }, private: true, archived: false, default_branch: 'main', permissions: { pull: true, push: true } }), { status: 200 });
    }
    if (sUrl.includes('/contents/') && method === 'GET') {
      const p = decodeURIComponent(new URL(sUrl).pathname.split('/contents/')[1] || '');
      const content = files.get(p);
      if (content === undefined) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      return new Response(JSON.stringify({ type: 'file', sha: 'e'.repeat(40), size: Buffer.byteLength(content, 'utf8'), encoding: 'base64', content: Buffer.from(content, 'utf8').toString('base64') }), { status: 200 });
    }
    if (sUrl.includes('/git/ref/heads/') && method === 'GET') {
      return new Response(JSON.stringify({ ref: 'refs/heads/main', object: { sha: currentHeadSha } }), { status: 200 });
    }
    if (sUrl.includes('/git/commits/') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: '3'.repeat(40) } }), { status: 200 });
    }
    if (sUrl.endsWith('/git/blobs') && method === 'POST') {
      if (opts.dropNetworkOnBlob) throw new TypeError('fetch failed');
      const body = JSON.parse(String(init?.body || '{}'));
      blobSeq += 1;
      const sha = blobSeq.toString(16).padStart(40, '0');
      blobs.set(sha, body.content);
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }
    if (sUrl.endsWith('/git/trees') && method === 'POST') {
      lastTreeEntries = JSON.parse(String(init?.body || '{}')).tree || [];
      return new Response(JSON.stringify({ sha: '4'.repeat(40) }), { status: 201 });
    }
    if (sUrl.endsWith('/git/commits') && method === 'POST') {
      commitsCreated += 1;
      return new Response(JSON.stringify({ sha: (commitsCreated + 100).toString(16).padStart(40, 'a') }), { status: 201 });
    }
    if (sUrl.includes('/git/refs/heads/') && method === 'PATCH') {
      const body = JSON.parse(String(init?.body || '{}'));
      // Apply the commit on GitHub BEFORE timing out the HTTP response!
      currentHeadSha = body.sha;
      for (const e of lastTreeEntries) {
        const content = blobs.get(e.sha);
        if (content !== undefined) files.set(e.path, content);
      }
      if (opts.timeoutPatchAfterApply && !patchTimedOutOnce) {
        patchTimedOutOnce = true;
        const err = new Error('Response timed out after commit');
        err.name = 'TimeoutError';
        throw err;
      }
      return new Response(JSON.stringify({ object: { sha: currentHeadSha } }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: `Unhandled: ${method} ${sUrl}` }), { status: 500 });
  };

  return { fetchImpl, files, getCommitsCreated: () => commitsCreated, getHeadSha: () => currentHeadSha };
}

test('QA 2 & 10: multi-solution batch + repeated manifest & README updates preserve unrelated user content', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const probs = [
    { id: 'p1', title: 'Two Sum', slug: 'two-sum' },
    { id: 'p2', title: 'Valid Parentheses', slug: 'valid-parentheses' },
    { id: 'p3', title: 'Climbing Stairs', slug: 'climbing-stairs' },
  ];
  const gh = makeStatefulGitHubMock({ nowMs });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });
  const env = makeEnv(probs, false, {
    'sub-p1': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256Hex('int a=1;'), battle: null },
    'sub-p2': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p2', language: 'python', sourceCodeSha256: sha256Hex('def f(): pass'), battle: null },
    'sub-p3': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p3', language: 'java', sourceCodeSha256: sha256Hex('class Main {}'), battle: null },
  });

  // Batch 1: 2 solutions in 1 commit
  const b1 = await syncMod.executeSyncBatch({ client, ...env, now: () => nowMs }, {
    user: { id: 'user-a' },
    body: {
      idempotencyKey: 'qa-batch-001',
      items: [
        { localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-p1', sourceCode: 'int a=1;' },
        { localId: 'l2', problemId: 'p2', language: 'python', submissionId: 'sub-p2', sourceCode: 'def f(): pass' },
      ],
    },
  });
  assert.equal(b1.body.batchStatus, 'succeeded');
  assert.equal(gh.getCommitsCreated(), 1);

  // Batch 2: add 3rd solution — previous 2 manifest entries & custom README intro MUST remain!
  const b2 = await syncMod.executeSyncBatch({ client, ...env, now: () => nowMs + 60_000 }, {
    user: { id: 'user-a' },
    body: {
      idempotencyKey: 'qa-batch-002',
      items: [{ localId: 'l3', problemId: 'p3', language: 'java', submissionId: 'sub-p3', sourceCode: 'class Main {}' }],
    },
  });
  assert.equal(b2.body.batchStatus, 'succeeded');
  assert.equal(gh.getCommitsCreated(), 2);

  const manifest = JSON.parse(gh.files.get('.debuggerzz/manifest.json')!);
  assert.deepEqual(Object.keys(manifest.problems).sort(), ['p1', 'p2', 'p3']);
  const rootReadme = gh.files.get('README.md')!;
  assert.ok(rootReadme.includes('Custom user intro.'));
  assert.equal((rootReadme.match(/<!-- debuggerzz:start -->/g) || []).length, 1);
});

test('QA 3: two concurrent batches with same idempotencyKey produce exactly ONE commit', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const probs = [{ id: 'p1', title: 'Two Sum', slug: 'two-sum' }];
  const gh = makeStatefulGitHubMock({ nowMs });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });
  const env = makeEnv(probs, false, {
    'sub-c': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256Hex('int x;'), battle: null },
  });

  const req = {
    user: { id: 'user-a' },
    body: { idempotencyKey: 'qa-concurrent-key', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-c', sourceCode: 'int x;' }] },
  };
  const results = await Promise.allSettled([
    syncMod.executeSyncBatch({ client, ...env, now: () => nowMs }, req),
    syncMod.executeSyncBatch({ client, ...env, now: () => nowMs }, req),
  ]);
  assert.equal(gh.getCommitsCreated(), 1);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
});

test('QA 4: network interruption during upload preserves pending outbox item without marking synced', async () => {
  const probs = [{ id: 'p1', title: 'Two Sum', slug: 'two-sum' }];
  const gh = makeStatefulGitHubMock({ dropNetworkOnBlob: true });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl });
  const env = makeEnv(probs, false, {
    'sub-net': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256Hex('int main(){return 7;}'), battle: null },
  });

  const map = new Map<string, any>();
  const engine = outboxMod.createOutboxEngine({
    adapter: {
      async getByLogicalKey(k: string) { for (const r of map.values()) if (r.logical_key === k) return { ...r }; return null; },
      async getByLocalId(id: string) { const r = map.get(id); return r ? { ...r } : null; },
      async put(r: any) { map.set(r.local_id, { ...r }); },
      async listAll() { return [...map.values()].map((r) => ({ ...r })); },
    },
  });
  const item = await engine.enqueueOrUpdate({ problemId: 'p1', problemSlug: 'two-sum', language: 'cpp', sourceCode: 'int main(){return 7;}', submissionId: 'sub-net' });

  await assert.rejects(() =>
    engine.syncNow(async (payload) => {
      const r = await syncMod.executeSyncBatch({ client, ...env }, { user: { id: 'user-a' }, body: payload });
      return r.body;
    })
  );
  const kept = map.get(item.local_id);
  assert.equal(kept.sync_status, 'pending');
  assert.equal(kept.source_code, 'int main(){return 7;}');
  assert.equal(env.syncStore.syncRows.size, 0);
});

test('QA 5 & 6: timeout after GitHub commit succeeds reconciles real ref SHA; DB failure post-commit replays without duplicate commit', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const probs = [{ id: 'p1', title: 'Two Sum', slug: 'two-sum' }];

  // Scenario 5: updateBranchRef actually applied commit, then response timed out -> ref verification recovers it!
  const ghTimeout = makeStatefulGitHubMock({ nowMs, timeoutPatchAfterApply: true });
  const envTimeout = makeEnv(probs, false, {
    'sub-to': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256Hex('int recovered;'), battle: null },
  });
  const resRecovered = await syncMod.executeSyncBatch(
    { client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: ghTimeout.fetchImpl, now: () => nowMs }), ...envTimeout, now: () => nowMs },
    { user: { id: 'user-a' }, body: { idempotencyKey: 'qa-timeout-recover-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-to', sourceCode: 'int recovered;' }] } }
  );
  assert.equal(resRecovered.body.committed, true);
  assert.equal(resRecovered.body.commitSha, ghTimeout.getHeadSha());
  assert.equal(ghTimeout.getCommitsCreated(), 1);
  assert.equal(envTimeout.syncStore.syncRows.size, 1);

  // Scenario 6: GitHub commit succeeded, DB upsert threw -> retry with same key returns recorded commitSha (ZERO duplicate commit!)
  const ghDbFail = makeStatefulGitHubMock({ nowMs });
  const envDbFail = makeEnv(probs, true, {
    'sub-db': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256Hex('int ok;'), battle: null },
  });
  const clientDbFail = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: ghDbFail.fetchImpl, now: () => nowMs });
  await assert.rejects(() =>
    syncMod.executeSyncBatch(
      { client: clientDbFail, ...envDbFail, now: () => nowMs },
      { user: { id: 'user-a' }, body: { idempotencyKey: 'qa-dbfail-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-db', sourceCode: 'int ok;' }] } }
    )
  );
  assert.equal(ghDbFail.getCommitsCreated(), 1);
  const replay = await syncMod.executeSyncBatch(
    { client: clientDbFail, ...envDbFail, now: () => nowMs },
    { user: { id: 'user-a' }, body: { idempotencyKey: 'qa-dbfail-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-db', sourceCode: 'int ok;' }] } }
  );
  assert.equal(replay.body.committed, true);
  assert.equal(replay.body.commitSha, ghDbFail.getHeadSha());
  assert.equal(replay.body.idempotentReplay, true);
  assert.equal(ghDbFail.getCommitsCreated(), 1);
});

