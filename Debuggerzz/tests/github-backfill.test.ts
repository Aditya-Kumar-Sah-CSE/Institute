/**
 * tests/github-backfill.test.ts
 * Run with: node --test tests/github-backfill.test.ts
 *
 * Covers 1-click historical ACCEPTED solution backfill:
 *  - Deduplicates repeated ACCEPTED submissions to latest per (problem_id, canonical language)
 *  - Skips MCQ and unsupported languages
 *  - Skips already-synced unchanged rows (noop with 0 commits)
 *  - Skips active Live Battle embargoed problems
 *  - Chunks cleanly into <= batchSize atomic commits via executeSyncBatch
 *  - Never pushes overlapping sheet problems as duplicate code files
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const { privateKey: TEST_RSA_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function sha256(s: string): string {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

function makeGitHubMock(nowMs: number) {
  let headSha = '1'.repeat(40);
  let commitsCreated = 0;
  let blobSeq = 0;
  const trees: any[] = [];
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const m = init?.method ?? 'GET';
    if (u.includes('/access_tokens')) {
      return new Response(JSON.stringify({ token: 'ghs_bf_test', expires_at: new Date(nowMs + 3600_000).toISOString(), permissions: { contents: 'write', metadata: 'read' } }), { status: 201 });
    }
    if (/\/repos\/[^/]+\/[^/]+$/.test(u) && m === 'GET') {
      return new Response(JSON.stringify({ id: 500, name: 'dsa', full_name: 'alice/dsa', owner: { login: 'alice' }, private: true, archived: false, default_branch: 'main', permissions: { pull: false, push: false } }), { status: 200 });
    }
    if (u.includes('/contents/') && m === 'GET') return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    if (u.includes('/git/ref/heads/') && m === 'GET') return new Response(JSON.stringify({ ref: 'refs/heads/main', object: { sha: headSha } }), { status: 200 });
    if (u.includes('/git/commits/') && m === 'GET') return new Response(JSON.stringify({ tree: { sha: '2'.repeat(40) } }), { status: 200 });
    if (u.endsWith('/git/blobs') && m === 'POST') return new Response(JSON.stringify({ sha: (++blobSeq).toString(16).padStart(40, '0') }), { status: 201 });
    if (u.endsWith('/git/trees') && m === 'POST') { trees.push(JSON.parse(String(init?.body || '{}'))); return new Response(JSON.stringify({ sha: '3'.repeat(40) }), { status: 201 }); }
    if (u.endsWith('/git/commits') && m === 'POST') { commitsCreated += 1; return new Response(JSON.stringify({ sha: (commitsCreated + 10).toString(16).padStart(40, 'e') }), { status: 201 }); }
    if (u.includes('/git/refs/heads/') && m === 'PATCH') { headSha = JSON.parse(String(init?.body || '{}')).sha; return new Response(JSON.stringify({ object: { sha: headSha } }), { status: 200 }); }
    return new Response(JSON.stringify({ message: `Unhandled ${m} ${u}` }), { status: 500 });
  };
  return { fetchImpl, trees, getCommitsCreated: () => commitsCreated };
}

test('backfill deduplicates latest ACCEPTED, skips MCQ/already-synced/embargoed, batches atomically, and becomes noop', async () => {
  const nowMs = Date.now();
  const gh = makeGitHubMock(nowMs);
  const cfg = cfgMod.loadGitHubAppConfig({ env: { GITHUB_APP_ID: '12345', GITHUB_APP_PRIVATE_KEY: TEST_RSA_PEM, GITHUB_APP_SLUG: 'dbz-bf' } });
  const client = new cliMod.GitHubApiClient({ config: cfg, fetchImpl: gh.fetchImpl, now: () => nowMs });

  const submissions = [
    { id: 's1-new', problem_id: 'p1', language: 'cpp17', source_code: '// latest p1\nint main(){return 2;}', created_at: '2027-01-01T10:00:00Z' },
    { id: 's1-old', problem_id: 'p1', language: 'cpp', source_code: '// old p1\nint main(){return 1;}', created_at: '2026-12-01T10:00:00Z' },
    { id: 's2', problem_id: 'p2', language: 'python', source_code: 'print(2)\n', created_at: '2027-01-01T09:00:00Z' },
    { id: 's3-emb', problem_id: 'p3', language: 'java', source_code: 'class A{}', created_at: '2027-01-01T08:00:00Z' },
    { id: 's-mcq', problem_id: 'p4', language: 'mcq_single', source_code: '0', created_at: '2027-01-01T07:00:00Z' },
  ];

  const batches = new Map<string, any>();
  const syncRows = new Map<string, any>();
  let seq = 1;
  const ctx = {
    client,
    now: () => nowMs,
    connectionStore: {
      async getConnectionByUserId(userId: string) {
        return userId === 'user-a' ? { id: 'c1', user_id: 'user-a', github_user_id: 1, github_username: 'alice', github_avatar_url: null, installation_id: 99, sync_status: 'idle' as const, last_error: null, connected_at: '2027-01-01T00:00:00Z', disconnected_at: null, updated_at: '2027-01-01T00:00:00Z' } : null;
      },
      async getActiveRepositoryByUserId(userId: string) {
        return userId === 'user-a' ? { id: 'r1', user_id: 'user-a', connection_id: 'c1', repo_id: 500, repo_owner: 'alice', repo_name: 'dsa', full_name: 'alice/dsa', is_private: true, is_archived: false, public_repo_ack_at: null, default_branch: 'main', root_path: '', permissions: { contents: 'write', metadata: 'read', push: true }, is_active: true, last_commit_sha: null, last_sync_at: null } : null;
      },
    },
    syncStore: {
      async claimSyncBatch(input: any) {
        for (const b of batches.values()) if (b.user_id === input.userId && b.idempotency_key === input.idempotencyKey) return { kind: 'existing' as const, batch: { ...b } };
        const id = `b-${seq++}`;
        batches.set(id, { id, user_id: input.userId, repository_id: input.repositoryId, idempotency_key: input.idempotencyKey, branch: input.branch, base_commit_sha: null, result_commit_sha: null, commit_message: input.commitMessage, item_count: input.itemCount, status: 'in_progress' as const, results_json: [], error_code: null, error_message: null });
        return { kind: 'claimed' as const, batchId: id };
      },
      async finalizeSyncBatch(input: any) { const b = batches.get(input.batchId); if (b) Object.assign(b, { status: input.status, base_commit_sha: input.baseCommitSha ?? null, result_commit_sha: input.resultCommitSha ?? null, results_json: input.results, error_code: input.errorCode ?? null, error_message: input.errorMessage ?? null }); },
      async getProblemsByIds() {
        return new Map([
          ['p1', { id: 'p1', title: 'Two Sum', slug: 'two-sum' }],
          ['p2', { id: 'p2', title: 'Valid Parens', slug: 'valid-parens' }],
          ['p3', { id: 'p3', title: 'Battle Prob', slug: 'battle-prob' }],
        ]);
      },
      async getProblemBySlug() { return null; },
      async getSheetLinksForProblems() {
        return new Map([
          ['p1', [{ slug: 'beginner-coder', title: 'Beginner Coder' }, { slug: 'dsa-for-freshers', title: 'DSA for Freshers' }]],
          ['p2', [{ slug: 'beginner-coder', title: 'Beginner Coder' }]],
        ]);
      },
      async getBattleEmbargoState() {
        const subMap = new Map<string, any>();
        for (const s of submissions) {
          subMap.set(s.id, { studentId: 'user-a', status: 'ACCEPTED', problemId: s.problem_id, language: s.language, sourceCodeSha256: sha256(s.source_code), battle: null });
        }
        return {
          submissionOwners: subMap,
          problemActiveBattles: new Map([['p3', [{ id: 'btl-1', status: 'LIVE', end_time: new Date(nowMs + 3600_000).toISOString() }]]]),
        };
      },
      async getExistingSyncRows(input: any) {
        const m = new Map<string, any>();
        for (const p of input.filePaths) if (syncRows.has(p)) m.set(p, { ...syncRows.get(p) });
        return m;
      },
      async upsertSyncedSolutions(rows: any[]) { for (const r of rows) syncRows.set(r.file_path, { ...r }); },
      async updateRepositoryLastCommit() {},
    },
    backfillStore: {
      async listAcceptedSubmissions() { return submissions; },
      async listSyncedRowsForRepository() {
        return [...syncRows.values()].map((r) => ({ problem_id: r.problem_id, language: r.language, code_sha256: r.code_sha256, sync_status: r.sync_status }));
      },
    },
  };

  // Dry run reports 3 unique code problems (MCQ excluded), 1 embargoed, 2 ready to push
  const dry = await syncMod.executeBackfillSolvedSolutions(ctx, { user: { id: 'user-a' }, dryRun: true });
  assert.equal(dry.body.totalAcceptedUnique, 3);
  assert.equal(dry.body.embargoed, 1);
  assert.equal(dry.body.remaining, 2);
  assert.equal(gh.getCommitsCreated(), 0);

  // Batch size = 1 pushes 1 atomic commit (p1 only, canonical single file shared across 2 sheets)
  const b1 = await syncMod.executeBackfillSolvedSolutions(ctx, { user: { id: 'user-a' }, batchSize: 1 });
  assert.equal(b1.body.syncedInBatch, 1);
  assert.equal(b1.body.remaining, 1);
  assert.equal(gh.getCommitsCreated(), 1);
  const paths1 = gh.trees[0].tree.map((e: any) => e.path).filter((p: string) => p.startsWith('problems/'));
  assert.deepEqual(paths1, ['problems/two-sum/solution.cpp']);

  // Second batch pushes p2
  const b2 = await syncMod.executeBackfillSolvedSolutions(ctx, { user: { id: 'user-a' }, batchSize: 1 });
  assert.equal(b2.body.syncedInBatch, 1);
  assert.equal(b2.body.remaining, 0);
  assert.equal(gh.getCommitsCreated(), 2);

  // Re-run is a clean noop with ZERO extra commits
  const b3 = await syncMod.executeBackfillSolvedSolutions(ctx, { user: { id: 'user-a' }, batchSize: 25 });
  assert.equal(b3.body.batchStatus, 'noop');
  assert.equal(b3.body.remaining, 0);
  assert.equal(gh.getCommitsCreated(), 2);
});
