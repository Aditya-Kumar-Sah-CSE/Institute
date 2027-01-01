/**
 * tests/github-sync.test.ts
 * Run with: node --test tests/github-sync.test.ts
 *
 * Covers Phase 3:
 * - Outbox engine (offline queue, dedupe, edit-in-flight, retry/backoff, recovery, mutex, failure preservation)
 * - Dexie v2 upgrade schema contract (preserves all 6 v1 stores + adds outbox & cache)
 * - POST /api/github/sync-batch (1-commit Git Data API, manifest, shared sheets, idempotency, conflict retry,
 *   partial validation, empty/unchanged noop, oversized, traversal, permissions, rate limit, timeout, battle embargo)
 * - GET /api/github/solution (single file fetch, ETag 304, missing vs deleted repo, disconnected, unauth)
 * - Migration 20270101183000 static RLS contract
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
const errMod = await import('../src/lib/github/errors');

const { privateKey: TEST_RSA_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function buildConfig() {
  return cfgMod.loadGitHubAppConfig({
    env: {
      GITHUB_APP_ID: '888001',
      GITHUB_APP_PRIVATE_KEY: TEST_RSA_PEM,
      GITHUB_APP_SLUG: 'debuggerzz-test',
    },
  });
}

function createMemoryOutboxAdapter() {
  const map = new Map<string, any>();
  return {
    map,
    async getByLogicalKey(k: string) {
      for (const r of map.values()) if (r.logical_key === k) return { ...r };
      return null;
    },
    async getByLocalId(id: string) {
      const r = map.get(id);
      return r ? { ...r } : null;
    },
    async put(record: any) {
      map.set(record.local_id, { ...record });
    },
    async listAll() {
      return [...map.values()].map((r) => ({ ...r }));
    },
  };
}

function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function acceptedSub(problemId: string, language: string, sourceCode: string, studentId = 'user-a', battle: any = null) {
  return {
    studentId,
    status: 'ACCEPTED',
    problemId,
    language,
    sourceCodeSha256: sha256Hex(sourceCode),
    battle,
  };
}

function createMemorySyncEnv(opts: {
  connection?: any | null;
  activeRepo?: any | null;
  problems?: any[];
  sheetLinks?: Record<string, Array<{ slug: string; title: string }>>;
  submissionOwners?: Record<string, any>;
  problemActiveBattles?: Record<string, any[]>;
  existingSync?: any[];
} = {}) {
  const batches = new Map<string, any>();
  const syncRows = new Map<string, any>();
  for (const s of opts.existingSync ?? []) {
    syncRows.set(s.file_path, { ...s });
  }
  const problems = new Map<string, any>((opts.problems ?? []).map((p) => [p.id, p]));
  let batchSeq = 1;
  let lastRepoCommit: string | null = null;

  const defaultConn = {
    id: 'conn-1',
    user_id: 'user-a',
    github_user_id: 100,
    github_username: 'alice',
    github_avatar_url: null,
    installation_id: 700,
    sync_status: 'idle' as const,
    last_error: null,
    connected_at: '2027-01-01T00:00:00Z',
    disconnected_at: null,
    updated_at: '2027-01-01T00:00:00Z',
  };

  const defaultRepo = {
    id: 'repo-db-1',
    user_id: 'user-a',
    connection_id: 'conn-1',
    repo_id: 555001,
    repo_owner: 'alice',
    repo_name: 'debuggerzz-solutions',
    full_name: 'alice/debuggerzz-solutions',
    is_private: true,
    is_archived: false,
    public_repo_ack_at: null,
    default_branch: 'main',
    root_path: '',
    permissions: { contents: 'write', metadata: 'read', push: true },
    is_active: true,
    last_commit_sha: null,
    last_sync_at: null,
  };

  const connectionStore = {
    async getConnectionByUserId(userId: string) {
      if (opts.connection === null) return null;
      const c = opts.connection ?? defaultConn;
      return c.user_id === userId ? { ...c } : null;
    },
    async getActiveRepositoryByUserId(userId: string) {
      if (opts.activeRepo === null) return null;
      const r = opts.activeRepo ?? defaultRepo;
      return r.user_id === userId && r.is_active ? { ...r } : null;
    },
  };

  const syncStore = {
    batches,
    syncRows,
    getLastRepoCommit: () => lastRepoCommit,

    async claimSyncBatch(input: any) {
      for (const b of batches.values()) {
        if (b.user_id === input.userId && b.idempotency_key === input.idempotencyKey) {
          return { kind: 'existing' as const, batch: { ...b } };
        }
      }
      const id = `batch-${batchSeq++}`;
      const row = {
        id,
        user_id: input.userId,
        repository_id: input.repositoryId,
        idempotency_key: input.idempotencyKey,
        branch: input.branch,
        base_commit_sha: null,
        result_commit_sha: null,
        commit_message: input.commitMessage,
        item_count: input.itemCount,
        status: 'in_progress' as const,
        results_json: [],
        error_code: null,
        error_message: null,
      };
      batches.set(id, row);
      return { kind: 'claimed' as const, batchId: id };
    },
    async finalizeSyncBatch(input: any) {
      const b = batches.get(input.batchId);
      if (b) {
        b.status = input.status;
        b.base_commit_sha = input.baseCommitSha ?? null;
        b.result_commit_sha = input.resultCommitSha ?? null;
        b.results_json = input.results;
        b.error_code = input.errorCode ?? null;
        b.error_message = input.errorMessage ?? null;
      }
    },
    async getProblemsByIds(ids: string[]) {
      const out = new Map<string, any>();
      for (const id of ids) if (problems.has(id)) out.set(id, problems.get(id));
      return out;
    },
    async getProblemBySlug(slug: string) {
      for (const p of problems.values()) if (p.slug === slug) return p;
      return null;
    },
    async getSheetLinksForProblems(ids: string[]) {
      const out = new Map<string, any[]>();
      for (const id of ids) if (opts.sheetLinks?.[id]) out.set(id, opts.sheetLinks[id]);
      return out;
    },
    async getBattleEmbargoState(input: any) {
      const subMap = new Map<string, any>();
      for (const sid of input.submissionIds) {
        if (opts.submissionOwners?.[sid]) subMap.set(sid, opts.submissionOwners[sid]);
      }
      const probMap = new Map<string, any[]>();
      for (const pid of input.problemIds) {
        if (opts.problemActiveBattles?.[pid]) probMap.set(pid, opts.problemActiveBattles[pid]);
      }
      return { submissionOwners: subMap, problemActiveBattles: probMap };
    },
    async getExistingSyncRows(input: any) {
      const out = new Map<string, any>();
      for (const p of input.filePaths) if (syncRows.has(p)) out.set(p, { ...syncRows.get(p) });
      return out;
    },
    async upsertSyncedSolutions(rows: any[]) {
      for (const r of rows) syncRows.set(r.file_path, { ...r });
    },
    async updateRepositoryLastCommit(input: any) {
      lastRepoCommit = input.commitSha;
    },
  };

  return { connectionStore, syncStore };
}

function makeGitDataFetchMock(opts: {
  nowMs?: number;
  emptyRepo?: boolean;
  conflictOnce?: boolean;
  tokenPermissions?: Record<string, string>;
  timeoutOnCommit?: boolean;
  rateLimitOnRef?: boolean;
  existingFiles?: Record<string, { content: string; sha?: string; etag?: string }>;
  repoDeleted?: boolean;
} = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  let refReads = 0;
  let commitsCreated = 0;
  let refUpdates = 0;
  let bootstrapped = false;
  let blobSeq = 0;
  const blobs = new Map<string, string>();
  const trees: any[] = [];
  const calledUrls: string[] = [];

  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    const sUrl = String(url);
    const method = init?.method ?? 'GET';
    calledUrls.push(`${method} ${sUrl}`);

    if (sUrl.includes('/access_tokens')) {
      return new Response(
        JSON.stringify({
          token: 'ghs_sync_test_token_123456',
          expires_at: new Date(nowMs + 3600_000).toISOString(),
          permissions: opts.tokenPermissions ?? { contents: 'write', metadata: 'read' },
        }),
        { status: 201 }
      );
    }

    if (/\/repos\/[^/]+\/[^/]+$/.test(sUrl) && method === 'GET') {
      if (opts.repoDeleted) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          id: 555001,
          name: 'debuggerzz-solutions',
          full_name: 'alice/debuggerzz-solutions',
          owner: { login: 'alice' },
          private: true,
          archived: false,
          default_branch: 'main',
          permissions: { pull: true, push: true },
        }),
        { status: 200 }
      );
    }

    if (sUrl.includes('/contents/README.md') && method === 'PUT') {
      bootstrapped = true;
      return new Response(
        JSON.stringify({ commit: { sha: 'b'.repeat(40) }, content: { sha: 'c'.repeat(40) } }),
        { status: 201 }
      );
    }

    if (sUrl.includes('/contents/') && method === 'GET') {
      if (opts.repoDeleted) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      const urlObj = new URL(sUrl);
      const rawPath = decodeURIComponent(urlObj.pathname.split('/contents/')[1] || '');
      const existing = opts.existingFiles?.[rawPath];
      if (!existing) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      const etag = existing.etag ?? `"etag-${rawPath}"`;
      const reqHeaders = new Headers(init?.headers);
      if (reqHeaders.get('if-none-match') === etag) {
        return new Response(null, { status: 304, headers: { etag } });
      }
      return new Response(
        JSON.stringify({
          type: 'file',
          sha: existing.sha ?? 'e'.repeat(40),
          size: Buffer.byteLength(existing.content, 'utf8'),
          encoding: 'base64',
          content: Buffer.from(existing.content, 'utf8').toString('base64'),
        }),
        { status: 200, headers: { etag } }
      );
    }

    if (sUrl.includes('/git/ref/heads/') && method === 'GET') {
      if (opts.rateLimitOnRef) {
        return new Response(JSON.stringify({ message: 'Rate limit exceeded' }), {
          status: 429,
          headers: { 'retry-after': '45' },
        });
      }
      refReads += 1;
      if (opts.emptyRepo && !bootstrapped) {
        return new Response(JSON.stringify({ message: 'Git Repository is empty.' }), { status: 409 });
      }
      const sha = refReads > 1 && opts.conflictOnce ? '2'.repeat(40) : '1'.repeat(40);
      return new Response(JSON.stringify({ ref: 'refs/heads/main', object: { sha } }), { status: 200 });
    }

    if (sUrl.includes('/git/commits/') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: '3'.repeat(40) } }), { status: 200 });
    }

    if (sUrl.endsWith('/git/blobs') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}'));
      blobSeq += 1;
      const sha = blobSeq.toString(16).padStart(40, '0');
      blobs.set(sha, body.content);
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }

    if (sUrl.endsWith('/git/trees') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}'));
      trees.push(body);
      return new Response(JSON.stringify({ sha: '4'.repeat(40) }), { status: 201 });
    }

    if (sUrl.endsWith('/git/commits') && method === 'POST') {
      if (opts.timeoutOnCommit) {
        const err = new Error('timed out');
        err.name = 'TimeoutError';
        throw err;
      }
      commitsCreated += 1;
      const commitSha = (commitsCreated + 10).toString(16).padStart(40, 'a');
      return new Response(JSON.stringify({ sha: commitSha }), { status: 201 });
    }

    if (sUrl.includes('/git/refs/heads/') && method === 'PATCH') {
      refUpdates += 1;
      if (opts.conflictOnce && refUpdates === 1) {
        return new Response(JSON.stringify({ message: 'Update is not a fast forward' }), { status: 422 });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ object: { sha: body.sha } }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: `Unhandled mock: ${method} ${sUrl}` }), { status: 500 });
  };

  return {
    fetchImpl,
    blobs,
    trees,
    calledUrls,
    getCommitsCreated: () => commitsCreated,
    getRefReads: () => refReads,
    getRefUpdates: () => refUpdates,
  };
}

// ---------------------------------------------------------------------------
// A. Dexie v2 Schema & Outbox Engine Tests
// ---------------------------------------------------------------------------

test('Dexie v2 schema preserves all v1 stores verbatim and adds outbox + solution cache', async () => {
  const src = await readFile(new URL('../src/lib/cache/offlineDb.ts', import.meta.url), 'utf8');
  assert.match(src, /this\.version\(1\)\.stores\(/);
  assert.match(src, /this\.version\(2\)/);
  for (const storeName of ['conversations', 'messages', 'courses', 'lessons', 'outbox', 'user_preferences']) {
    const matches = src.match(new RegExp(`\\b${storeName}:`, 'g')) || [];
    assert.ok(matches.length >= 2, `Store "${storeName}" must remain present in both v1 and v2 schemas`);
  }
  assert.match(src, /github_solution_outbox:/);
  assert.match(src, /github_solution_cache:/);
  assert.match(src, /preservePendingOutbox/);
});

test('outbox handles offline enqueue, dedupe update, edit-in-flight, refresh recovery, backoff, and mutex', async () => {
  let nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const adapter = createMemoryOutboxAdapter();
  const engine = outboxMod.createOutboxEngine({
    adapter,
    now: () => nowMs,
    random: () => 0.5,
    maxRetries: 3,
    baseBackoffMs: 1_000,
  });

  // Offline creation + duplicate update reuses logical entry and merges sheet slugs
  const r1 = await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'Two Sum!',
    language: 'cpp',
    sourceCode: 'int main(){}',
    sheetSlugs: ['beginner-coder'],
  });
  const r2 = await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'two-sum',
    language: 'cpp17',
    sourceCode: 'int main(){ return 0; }',
    sheetSlugs: ['dsa-company-roadmap-520'],
  });
  assert.equal(r1.local_id, r2.local_id);
  assert.equal(r2.language, 'cpp17');
  assert.deepEqual(r2.sheet_slugs, ['beginner-coder', 'dsa-company-roadmap-520']);
  assert.equal(adapter.map.size, 1);

  // Backoff grows exponentially with bounded jitter
  const b1 = outboxMod.computeBackoffMs(1, { baseMs: 1_000, maxMs: 30_000, random: () => 0.5 });
  const b2 = outboxMod.computeBackoffMs(2, { baseMs: 1_000, maxMs: 30_000, random: () => 0.5 });
  assert.equal(b1, 1125);
  assert.equal(b2, 2250);

  // Failed sync preserves pending source code and schedules backoff
  await assert.rejects(() =>
    engine.syncNow(async () => {
      const err: any = new Error('Network offline');
      err.code = 'NETWORK_ERROR';
      throw err;
    })
  );
  const afterFail = await adapter.getByLocalId(r1.local_id);
  assert.equal(afterFail.sync_status, 'pending');
  assert.equal(afterFail.source_code, 'int main(){ return 0; }');
  assert.equal(afterFail.retry_count, 1);
  assert.ok(afterFail.next_retry_at > nowMs);

  // Advance past backoff + simulate concurrent sync attempt + edit during in-flight commit
  nowMs += 5_000;
  let release!: () => void;
  const barrier = new Promise<void>((res) => (release = res));

  const firstRun = engine.syncNow(async (payload) => {
    assert.match(payload.idempotencyKey, /^[A-Za-z0-9._:-]{8,128}$/);
    await barrier;
    return {
      success: true,
      batchStatus: 'succeeded',
      committed: true,
      commitSha: 'a'.repeat(40),
      results: [{ localId: r1.local_id, problemId: 'p1', language: 'cpp17', status: 'synced', commitSha: 'a'.repeat(40) }],
    };
  });

  // Concurrent run blocked cleanly
  const secondRun = await engine.syncNow(async () => {
    throw new Error('must not run concurrently');
  });
  assert.equal(secondRun.ran, false);

  // Edit while syncing -> must stay pending after commit returns!
  await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'two-sum',
    language: 'cpp17',
    sourceCode: 'int main(){ return 42; }',
  });
  release();
  await firstRun;

  const afterEditInFlight = await adapter.getByLocalId(r1.local_id);
  assert.equal(afterEditInFlight.sync_status, 'pending');
  assert.equal(afterEditInFlight.source_code, 'int main(){ return 42; }');

  // Refresh/crash recovery restores stuck syncing records to pending
  await adapter.put({ ...afterEditInFlight, sync_status: 'syncing' });
  const recovered = await engine.recoverStuckSyncing();
  assert.equal(recovered, 1);
  assert.equal((await adapter.getByLocalId(r1.local_id)).sync_status, 'pending');

  // Missing server confirmation never marks synced
  await engine.syncNow(async () => ({
    success: true,
    batchStatus: 'succeeded',
    committed: true,
    commitSha: 'a'.repeat(40),
    results: [],
  }));
  assert.equal((await adapter.getByLocalId(r1.local_id)).sync_status, 'pending');
});

// ---------------------------------------------------------------------------
// B. POST /api/github/sync-batch Tests
// ---------------------------------------------------------------------------

test('sync-batch commits 1 atomic batch, builds canonical manifest + shared sheet READMEs, preserves user notes, and replays idempotently', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const mockGh = makeGitDataFetchMock({
    nowMs,
    existingFiles: {
      'README.md': { content: '# My Custom Notes\n\nPersonal study log.\n' },
    },
  });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: mockGh.fetchImpl, now: () => nowMs });
  const sampleCode = '#include <iostream>\nint main(){}\n';
  const env = createMemorySyncEnv({
    problems: [{ id: 'p1', title: 'Two Sum', slug: 'two-sum' }],
    sheetLinks: {
      p1: [
        { slug: 'beginner-coder', title: 'Beginner Coder' },
        { slug: 'dsa-company-roadmap-520', title: 'DSA for Freshers' },
      ],
    },
    submissionOwners: { 'sub-p1-cpp': acceptedSub('p1', 'cpp17', sampleCode) },
  });

  const res = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-idemp-001',
        items: [
          { localId: 'l1', problemId: 'p1', problemSlug: 'two-sum', language: 'cpp', submissionId: 'sub-p1-cpp', sourceCode: sampleCode },
        ],
      },
    }
  );

  assert.equal(res.body.batchStatus, 'succeeded');
  assert.equal(res.body.committed, true);
  assert.equal(mockGh.getCommitsCreated(), 1);

  // Canonical single code path + manifest + root README + 2 sheet READMEs
  const treePaths = mockGh.trees[0].tree.map((e: any) => e.path).sort();
  assert.deepEqual(treePaths, [
    '.debuggerzz/manifest.json',
    'README.md',
    'problems/two-sum/solution.cpp',
    'sheets/beginner-coder/README.md',
    'sheets/dsa-company-roadmap-520/README.md',
  ]);

  // Custom user notes outside markers preserved!
  const rootReadmeBlob = [...mockGh.blobs.values()].find((v) => v.includes('Personal study log.'));
  assert.ok(rootReadmeBlob && rootReadmeBlob.includes('<!-- debuggerzz:start -->'));

  // Supabase stores metadata ONLY (never source_code!)
  const stored = env.syncStore.syncRows.get('problems/two-sum/solution.cpp');
  assert.ok(stored);
  assert.equal(stored.language, 'cpp17');
  assert.equal('source_code' in stored, false);

  // Duplicate idempotencyKey replays cached response with ZERO extra commits
  const replay = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-idemp-001',
        items: [
          { localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-p1-cpp', sourceCode: sampleCode },
        ],
      },
    }
  );
  assert.equal(replay.body.idempotentReplay, true);
  assert.equal(replay.body.commitSha, res.body.commitSha);
  assert.equal(mockGh.getCommitsCreated(), 1);

  // New batch with unchanged code -> noop, ZERO commits
  const noop = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-idemp-002',
        items: [
          { localId: 'l1', problemId: 'p1', language: 'cpp17', submissionId: 'sub-p1-cpp', sourceCode: sampleCode },
        ],
      },
    }
  );
  assert.equal(noop.body.batchStatus, 'noop');
  assert.equal(noop.body.committed, false);
  assert.equal(mockGh.getCommitsCreated(), 1);
});

test('sync-batch validates auth, empty batch, cross-user access, forbidden fields, oversized payload, slug/lang/traversal, and partial success', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const mockGh = makeGitDataFetchMock({ nowMs });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: mockGh.fetchImpl, now: () => nowMs });
  const env = createMemorySyncEnv({
    problems: [{ id: 'p-valid', title: 'Valid', slug: 'valid-problem' }],
    submissionOwners: {
      'sub-bob': { studentId: 'user-b', battle: null },
      'sub-good-py': acceptedSub('p-valid', 'python', 'print(1)\n'),
    },
  });

  // Invalid auth & empty batch & forbidden client fields & oversized batch
  await assert.rejects(() => syncMod.executeSyncBatch({ client, ...env }, { user: null, body: { idempotencyKey: 'batch-0001', items: [{}] } }), errMod.GitHubAuthError);
  await assert.rejects(() => syncMod.executeSyncBatch({ client, ...env }, { user: { id: 'user-a' }, body: { idempotencyKey: 'batch-0001', items: [] } }), errMod.GitHubValidationError);
  await assert.rejects(() => syncMod.executeSyncBatch({ client, ...env }, { user: { id: 'user-a' }, body: { idempotencyKey: 'batch-0001', repoUrl: 'https://github.com/x/y', items: [{}] } }), errMod.GitHubValidationError);
  await assert.rejects(
    () =>
      syncMod.executeSyncBatch(
        { client, ...env },
        {
          user: { id: 'user-a' },
          body: {
            idempotencyKey: 'batch-big-1',
            items: Array.from({ length: 8 }, (_, i) => ({
              localId: `l${i}`,
              problemId: 'p-valid',
              language: 'cpp',
              sourceCode: 'x'.repeat(200_000),
            })),
          },
        }
      ),
    (err: any) => err.status === 413
  );

  // Cross-user repository access denied
  const bobEnv = createMemorySyncEnv({
    connection: { id: 'c-a', user_id: 'user-a', installation_id: 700, sync_status: 'idle' },
  });
  await assert.rejects(
    () => syncMod.executeSyncBatch({ client, ...bobEnv }, { user: { id: 'user-b' }, body: { idempotencyKey: 'batch-cross-1', items: [{ localId: 'x', problemId: 'p-valid', language: 'cpp', sourceCode: 'a' }] } }),
    errMod.GitHubAuthError
  );

  // Partial validation batch: bad problem, traversal slug, unsupported lang, oversized source, cross-user submission, + 1 valid item
  const partial = await syncMod.executeSyncBatch(
    { client, ...env },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-partial-1',
        items: [
          { localId: 'bad-prob', problemId: 'nonexistent', language: 'cpp', sourceCode: 'int x;' },
          { localId: 'trav', problemId: 'p-valid', problemSlug: '../evil', language: 'cpp', sourceCode: 'int x;' },
          { localId: 'bad-lang', problemId: 'p-valid', language: 'mcq_single', sourceCode: 'A' },
          { localId: 'big-src', problemId: 'p-valid', language: 'cpp', sourceCode: 'a'.repeat(200_001) },
          { localId: 'cross-sub', problemId: 'p-valid', language: 'cpp', submissionId: 'sub-bob', sourceCode: 'int x;' },
          { localId: 'good', problemId: 'p-valid', language: 'python', submissionId: 'sub-good-py', sourceCode: 'print(1)\n' },
        ],
      },
    }
  );

  assert.equal(partial.body.batchStatus, 'partial');
  assert.equal(partial.body.success, false);
  assert.equal(partial.body.committed, true);
  assert.equal(mockGh.getCommitsCreated(), 1);
  const byId = new Map(partial.body.results.map((r: any) => [r.localId, r]));
  assert.equal(byId.get('bad-prob').errorCode, 'INVALID_PROBLEM');
  assert.equal(byId.get('trav').errorCode, 'PATH_TRAVERSAL');
  assert.equal(byId.get('bad-lang').errorCode, 'INVALID_LANGUAGE');
  assert.equal(byId.get('big-src').errorCode, 'OVERSIZED_SOURCE');
  assert.equal(byId.get('cross-sub').errorCode, 'FORBIDDEN_SUBMISSION');
  assert.equal(byId.get('good').status, 'synced');
});

test('sync-batch enforces Live Battle embargo server-side (cannot bypass by omitting battleId or forging status)', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const mockGh = makeGitDataFetchMock({ nowMs });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: mockGh.fetchImpl, now: () => nowMs });
  const env = createMemorySyncEnv({
    problems: [{ id: 'p-live', title: 'Live Battle Problem', slug: 'live-battle-prob' }],
    submissionOwners: {
      'sub-live-ok': acceptedSub('p-live', 'cpp17', 'int main(){}'),
    },
    problemActiveBattles: {
      'p-live': [{ id: 'b-1', status: 'SCHEDULED', end_time: new Date(nowMs + 3600_000).toISOString() }],
    },
  });

  // Attempt to bypass with client-supplied battleStatus -> rejected per-item with ZERO commits!
  const bypassRes = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-bypass-1',
        items: [{ localId: 'l1', problemId: 'p-live', language: 'cpp', submissionId: 'sub-live-ok', sourceCode: 'int main(){}', battleStatus: 'COMPLETED' }],
      },
    }
  );
  assert.equal(bypassRes.body.committed, false);
  assert.equal(bypassRes.body.batchStatus, 'partial');
  assert.equal(bypassRes.body.results[0].status, 'failed');
  assert.equal(bypassRes.body.results[0].errorCode, 'GITHUB_VALIDATION_ERROR');
  assert.equal(mockGh.getCommitsCreated(), 0);
  // Even checking exact item failure:
  const res = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-embargo-1',
        items: [{ localId: 'l1', problemId: 'p-live', language: 'cpp', submissionId: 'sub-live-ok', sourceCode: 'int main(){}' }],
      },
    }
  );
  assert.equal(res.body.committed, false);
  assert.equal(mockGh.getCommitsCreated(), 0);
  assert.equal(res.body.results[0].status, 'embargoed');
  assert.equal(res.body.results[0].errorCode, 'BATTLE_EMBARGO_ACTIVE');
  assert.equal(res.body.results[0].retryable, true);
});

test('sync-batch handles empty repo bootstrap, 422 conflict retry, timeout, rate limit, and missing write permission', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const prob = { id: 'p1', title: 'Two Sum', slug: 'two-sum' };
  const subMap = { 'sub-a': acceptedSub('p1', 'cpp17', 'int a;') };

  // Empty repo bootstrap succeeds
  const emptyGh = makeGitDataFetchMock({ nowMs, emptyRepo: true });
  const emptyRes = await syncMod.executeSyncBatch(
    { client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: emptyGh.fetchImpl, now: () => nowMs }), ...createMemorySyncEnv({ problems: [prob], submissionOwners: subMap }), now: () => nowMs },
    { user: { id: 'user-a' }, body: { idempotencyKey: 'batch-empty-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-a', sourceCode: 'int a;' }] } }
  );
  assert.equal(emptyRes.body.committed, true);

  // Concurrent branch conflict (422) retries once and succeeds!
  const confGh = makeGitDataFetchMock({ nowMs, conflictOnce: true });
  const confRes = await syncMod.executeSyncBatch(
    { client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: confGh.fetchImpl, now: () => nowMs }), ...createMemorySyncEnv({ problems: [prob], submissionOwners: subMap }), now: () => nowMs },
    { user: { id: 'user-a' }, body: { idempotencyKey: 'batch-conf-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-a', sourceCode: 'int a;' }] } }
  );
  assert.equal(confRes.body.batchStatus, 'succeeded');
  assert.equal(confGh.getRefUpdates(), 2);

  // Timeout preserves sync store untouched
  const toEnv = createMemorySyncEnv({ problems: [prob], submissionOwners: subMap });
  const toGh = makeGitDataFetchMock({ nowMs, timeoutOnCommit: true });
  await assert.rejects(
    () => syncMod.executeSyncBatch({ client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: toGh.fetchImpl, now: () => nowMs }), ...toEnv, now: () => nowMs }, { user: { id: 'user-a' }, body: { idempotencyKey: 'batch-to-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-a', sourceCode: 'int a;' }] } }),
    (err: any) => err.code === 'GITHUB_TIMEOUT'
  );
  assert.equal(toEnv.syncStore.syncRows.size, 0);

  // Rate limit
  const rlGh = makeGitDataFetchMock({ nowMs, rateLimitOnRef: true });
  await assert.rejects(
    () => syncMod.executeSyncBatch({ client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: rlGh.fetchImpl, now: () => nowMs }), ...createMemorySyncEnv({ problems: [prob], submissionOwners: subMap }), now: () => nowMs }, { user: { id: 'user-a' }, body: { idempotencyKey: 'batch-rl-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-a', sourceCode: 'int a;' }] } }),
    errMod.GitHubRateLimitError
  );

  // Missing write permission
  const roGh = makeGitDataFetchMock({ nowMs, tokenPermissions: { contents: 'read', metadata: 'read' } });
  await assert.rejects(
    () => syncMod.executeSyncBatch({ client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: roGh.fetchImpl, now: () => nowMs }), ...createMemorySyncEnv({ problems: [prob], submissionOwners: subMap }), now: () => nowMs }, { user: { id: 'user-a' }, body: { idempotencyKey: 'batch-ro-1', items: [{ localId: 'l1', problemId: 'p1', language: 'cpp', submissionId: 'sub-a', sourceCode: 'int a;' }] } }),
    errMod.GitHubPermissionError
  );
});

// ---------------------------------------------------------------------------
// C. GET /api/github/solution Tests
// ---------------------------------------------------------------------------

test('GET /api/github/solution fetches single file, supports ETag 304, handles missing/deleted/disconnected/unauth', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const gh = makeGitDataFetchMock({
    nowMs,
    existingFiles: {
      'problems/two-sum/solution.py': { content: 'def solve(): return 1\n', etag: '"v1-etag"' },
    },
  });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });
  const env = createMemorySyncEnv({ problems: [{ id: 'p1', title: 'Two Sum', slug: 'two-sum' }] });

  // Successful single-file retrieval (never lists/downloads full repo)
  const res = await syncMod.executeGetSolution(
    { client, ...env },
    { user: { id: 'user-a' }, problemSlug: 'two-sum', language: 'py' }
  );
  assert.equal(res.status, 200);
  assert.equal((res as any).body.data.sourceCode, 'def solve(): return 1\n');
  assert.equal(res.etag, '"v1-etag"');
  assert.ok(!gh.calledUrls.some((u) => u.includes('recursive=1') || u.includes('/zipball') || u.includes('/tarball')));
  assert.ok(!JSON.stringify((res as any).body).includes('ghs_'));

  // Conditional ETag -> 304 Not Modified
  const res304 = await syncMod.executeGetSolution(
    { client, ...env },
    { user: { id: 'user-a' }, problemId: 'p1', language: 'python', ifNoneMatch: '"v1-etag"' }
  );
  assert.equal(res304.status, 304);

  // Missing file (repo still exists)
  await assert.rejects(
    () => syncMod.executeGetSolution({ client, ...env }, { user: { id: 'user-a' }, problemId: 'p1', language: 'java' }),
    /Solution file not found/
  );

  // Deleted repo
  const delGh = makeGitDataFetchMock({ nowMs, repoDeleted: true });
  await assert.rejects(
    () =>
      syncMod.executeGetSolution(
        { client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: delGh.fetchImpl, now: () => nowMs }), ...env },
        { user: { id: 'user-a' }, problemId: 'p1', language: 'python' }
      ),
    /repository no longer exists/
  );

  // Disconnected account
  const discEnv = createMemorySyncEnv({ connection: null, problems: [{ id: 'p1', title: 'Two Sum', slug: 'two-sum' }] });
  await assert.rejects(
    () => syncMod.executeGetSolution({ client, ...discEnv }, { user: { id: 'user-a' }, problemId: 'p1', language: 'python' }),
    errMod.GitHubAuthError
  );

  // Unauthorized user
  await assert.rejects(
    () => syncMod.executeGetSolution({ client, ...env }, { user: null, problemId: 'p1', language: 'python' }),
    errMod.GitHubAuthError
  );
});

// ---------------------------------------------------------------------------
// D. Migration 20270101183000 Static Contract Test
// ---------------------------------------------------------------------------

test('migration 20270101183000 enforces owner-only SELECT RLS, idempotency, no source_code, and zero 170-178 deps', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20270101183000_github_sync_batches.sql', import.meta.url),
    'utf8'
  );
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.github_sync_batches/i);
  assert.match(sql, /UNIQUE \(user_id, idempotency_key\)/i);
  assert.match(sql, /FOREIGN KEY \(repository_id, user_id\)/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.github_sync_batches FROM PUBLIC, anon, authenticated;/i);
  assert.match(sql, /USING \(\(SELECT auth\.uid\(\)\) = user_id\)/i);
  assert.doesNotMatch(sql, /\bsource_code\b/i);
  assert.doesNotMatch(sql, /\b(is_staff|is_super_admin|security_audit_logs|rate_limit_counters)\b/i);
});

