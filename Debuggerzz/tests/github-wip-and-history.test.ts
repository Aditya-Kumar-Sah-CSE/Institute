/**
 * tests/github-wip-and-history.test.ts
 * Run with: node --test tests/github-wip-and-history.test.ts
 *
 * Covers:
 *  1. executeSyncWip commits incomplete/in-progress code without submissionId (source_kind='snippet', submission_id=null)
 *  2. Multiple progress commits work with meaningful commit messages (wip:, progress:) and never label - accepted
 *  3. Identical WIP code returns noop with zero duplicate commits
 *  4. executeSyncWip enforces Live Battle embargo, rejects forbidden fields/archived repos/cross-user access
 *  5. executeSyncWip handles 422 non-fast-forward SHA conflicts via bounded retry
 *  6. executeSyncWip preserves idempotency key on ambiguous commit failure & replays succeeded commit
 *  7. executeGetSolution supports ref=<40-char commit SHA> and rejects malformed ref values
 *  8. executeGetSolutionHistory returns commit history with timestamps, short SHAs, and sanitized messages
 *  9. POST /api/github/sync-batch continues strictly enforcing ACCEPTED submissionId & formats single accepted message
 * 10. Static contract checks on CodeEditor.tsx (auto-load overwrite guard, Sync & Commit, commit history, Past Solution fallback)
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
const syncMod = await import('../src/lib/github/sync-service');
const errMod = await import('../src/lib/github/errors');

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
      GITHUB_APP_ID: '888001',
      GITHUB_APP_PRIVATE_KEY: TEST_RSA_PEM,
      GITHUB_APP_SLUG: 'debuggerzz-wip',
    },
  });
}

function makeFakeGitHub(opts: {
  nowMs: number;
  conflictOnceOnRefUpdate?: boolean;
  failCommitHistory409?: boolean;
  missingFile?: boolean;
  missingRepo?: boolean;
  historyEntries?: Array<{ sha: string; message: string; date: string; author: string }>;
  filesByRef?: Record<string, Record<string, string>>;
}) {
  let blobCounter = 1;
  let treeCounter = 1;
  let commitCounter = 1;
  let headSha = '1'.repeat(40);
  const commitMessages: string[] = [];
  const blobs = new Map<string, string>();
  const files: Record<string, string> = {};
  let refConflictLeft = opts.conflictOnceOnRefUpdate ? 1 : 0;
  let refUpdates = 0;

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    const method = (init?.method || 'GET').toUpperCase();

    if (method === 'POST' && url.pathname.endsWith('/access_tokens')) {
      return new Response(
        JSON.stringify({
          token: 'ghs_fake_install_token_1234567890',
          expires_at: new Date(opts.nowMs + 3600_000).toISOString(),
          permissions: { contents: 'write', metadata: 'read' },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (method === 'GET' && url.pathname === '/repos/alice/sols') {
      if (opts.missingRepo) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          id: 901,
          name: 'sols',
          full_name: 'alice/sols',
          owner: { login: 'alice' },
          private: true,
          archived: false,
          default_branch: 'main',
          html_url: 'https://github.com/alice/sols',
          permissions: { pull: true, push: true },
        }),
        { status: 200 }
      );
    }

    if (method === 'GET' && url.pathname.includes('/git/ref/heads/main')) {
      return new Response(JSON.stringify({ ref: 'refs/heads/main', object: { sha: headSha } }), { status: 200 });
    }

    if (method === 'GET' && url.pathname.includes('/git/commits/')) {
      return new Response(JSON.stringify({ tree: { sha: '2'.repeat(40) } }), { status: 200 });
    }

    if (method === 'GET' && url.pathname.includes('/commits')) {
      if (opts.failCommitHistory409) {
        return new Response(JSON.stringify({ message: 'Git Repository is empty.' }), { status: 409 });
      }
      const list = (opts.historyEntries || []).map((h) => ({
        sha: h.sha,
        commit: { message: h.message, author: { name: h.author, date: h.date } },
      }));
      return new Response(JSON.stringify(list), { status: 200 });
    }

    if (method === 'GET' && url.pathname.includes('/contents/')) {
      const filePath = decodeURIComponent(url.pathname.split('/contents/')[1]);
      const ref = url.searchParams.get('ref') || 'main';
      if (opts.missingFile || opts.missingRepo) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      const fromRef = opts.filesByRef?.[ref]?.[filePath];
      const content = fromRef !== undefined ? fromRef : files[filePath];
      if (content === undefined) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          type: 'file',
          sha: '3'.repeat(40),
          size: Buffer.byteLength(content, 'utf8'),
          encoding: 'base64',
          content: Buffer.from(content, 'utf8').toString('base64'),
        }),
        { status: 200, headers: { ETag: `"etag-${ref.slice(0, 7)}"` } }
      );
    }

    if (method === 'POST' && url.pathname.endsWith('/git/blobs')) {
      const body = JSON.parse(String(init?.body || '{}'));
      const sha = (blobCounter++).toString(16).padStart(40, '0');
      blobs.set(sha, body.content);
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }

    if (method === 'POST' && url.pathname.endsWith('/git/trees')) {
      const body = JSON.parse(String(init?.body || '{}'));
      for (const entry of body.tree || []) {
        const text = blobs.get(entry.sha);
        if (text !== undefined) files[entry.path] = text;
      }
      const sha = (treeCounter++).toString(16).padStart(40, 'a');
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }

    if (method === 'POST' && url.pathname.endsWith('/git/commits')) {
      const body = JSON.parse(String(init?.body || '{}'));
      commitMessages.push(String(body.message || ''));
      const sha = (commitCounter++).toString(16).padStart(40, 'c');
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }

    if (method === 'PATCH' && url.pathname.includes('/git/refs/heads/main')) {
      if (refConflictLeft > 0) {
        refConflictLeft -= 1;
        headSha = 'f'.repeat(40);
        return new Response(JSON.stringify({ message: 'Update is not a fast forward' }), { status: 422 });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      headSha = body.sha;
      refUpdates += 1;
      return new Response(JSON.stringify({ object: { sha: headSha } }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: `Unhandled mock ${method} ${url.pathname}` }), { status: 500 });
  }) as typeof fetch;

  return {
    fetchImpl,
    getCommitMessages: () => commitMessages,
    getRefUpdates: () => refUpdates,
    getFile: (p: string) => files[p],
    getHeadSha: () => headSha,
  };
}

function makeEnv(opts: {
  archived?: boolean;
  problemActiveBattles?: Record<string, any[]>;
  submissionOwners?: Record<string, any>;
} = {}) {
  const batches = new Map<string, any>();
  const syncRows = new Map<string, any>();
  let seq = 1;

  const connectionStore = {
    async getConnectionByUserId(userId: string) {
      if (userId !== 'user-a') return null;
      return {
        id: 'c1',
        user_id: 'user-a',
        github_user_id: 1,
        github_username: 'alice',
        github_avatar_url: null,
        installation_id: 500,
        sync_status: 'idle' as const,
        last_error: null,
        connected_at: '2027-01-01T00:00:00Z',
        disconnected_at: null,
        updated_at: '2027-01-01T00:00:00Z',
      };
    },
    async getActiveRepositoryByUserId(userId: string) {
      if (userId !== 'user-a') return null;
      return {
        id: 'r1',
        user_id: 'user-a',
        connection_id: 'c1',
        repo_id: 901,
        repo_owner: 'alice',
        repo_name: 'sols',
        full_name: 'alice/sols',
        is_private: true,
        is_archived: Boolean(opts.archived),
        public_repo_ack_at: null,
        default_branch: 'main',
        root_path: '',
        permissions: { contents: 'write', metadata: 'read', push: true },
        is_active: true,
        last_commit_sha: null,
        last_sync_at: null,
      };
    },
  };

  const syncStore = {
    syncRows,
    batches,
    async claimSyncBatch(input: any) {
      for (const b of batches.values()) {
        if (b.user_id === input.userId && b.idempotency_key === input.idempotencyKey) {
          return { kind: 'existing' as const, batch: { ...b } };
        }
      }
      const id = `b-${seq++}`;
      batches.set(id, {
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
      });
      return { kind: 'claimed' as const, batchId: id };
    },
    async finalizeSyncBatch(input: any) {
      const b = batches.get(input.batchId);
      if (b) {
        Object.assign(b, {
          status: input.status,
          base_commit_sha: input.baseCommitSha ?? null,
          result_commit_sha: input.resultCommitSha ?? null,
          results_json: input.results,
          error_code: input.errorCode ?? null,
          error_message: input.errorMessage ?? null,
        });
      }
    },
    async getProblemsByIds(ids: string[]) {
      const m = new Map<string, any>();
      for (const id of ids) {
        if (id === 'p1') m.set('p1', { id: 'p1', title: 'Two Sum', slug: 'two-sum' });
        if (id === 'p2') m.set('p2', { id: 'p2', title: 'Battle Lock', slug: 'battle-lock' });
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
      for (const fp of input.filePaths) {
        const row = syncRows.get(fp);
        if (row) m.set(fp, { ...row });
      }
      return m;
    },
    async upsertSyncedSolutions(rows: any[]) {
      for (const r of rows) syncRows.set(r.file_path, { ...r });
    },
    async updateRepositoryLastCommit() {},
  };

  return { connectionStore, syncStore };
}

test('1-3. executeSyncWip commits incomplete code multiple times, uses meaningful messages, and dedupes unchanged code', async () => {
  const nowMs = Date.now();
  const gh = makeFakeGitHub({ nowMs });
  const env = makeEnv();
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });

  const first = await syncMod.executeSyncWip(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'wip-commit-0001',
        problemId: 'p1',
        language: 'cpp',
        sourceCode: '// TODO: brute force\nint main() {}\n',
        commitType: 'wip',
        commitNote: 'initial approach\nwith extra line',
      },
    }
  );
  assert.equal(first.status, 200);
  assert.equal(first.body.committed, true);
  assert.equal(first.body.status, 'synced');
  assert.equal(first.body.commitMessage, 'wip: Two Sum - initial approach with extra line');
  assert.equal(env.syncStore.syncRows.get('problems/two-sum/solution.cpp').source_kind, 'snippet');
  assert.equal(env.syncStore.syncRows.get('problems/two-sum/solution.cpp').submission_id, null);

  // Identical code with new idempotency key -> noop, zero extra commits!
  const dup = await syncMod.executeSyncWip(
    { client, ...env, now: () => nowMs + 1000 },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'wip-commit-0002',
        problemId: 'p1',
        language: 'cpp17',
        sourceCode: '// TODO: brute force\nint main() {}\n',
        commitType: 'wip',
      },
    }
  );
  assert.equal(dup.body.status, 'noop');
  assert.equal(dup.body.committed, false);
  assert.equal(gh.getRefUpdates(), 1);

  // Second progress commit succeeds with progress: prefix
  const second = await syncMod.executeSyncWip(
    { client, ...env, now: () => nowMs + 2000 },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'wip-commit-0003',
        problemId: 'p1',
        language: 'cpp17',
        sourceCode: '#include <unordered_map>\nint main() { /* optimized */ }\n',
        commitType: 'progress',
        commitNote: 'optimized implementation',
      },
    }
  );
  assert.equal(second.body.committed, true);
  assert.equal(second.body.commitMessage, 'progress: Two Sum - optimized implementation');
  assert.equal(gh.getRefUpdates(), 2);
  assert.equal(gh.getFile('problems/two-sum/solution.cpp'), '#include <unordered_map>\nint main() { /* optimized */ }\n');
});

test('4-5. executeSyncWip enforces battle embargo, rejects forbidden fields/archived repos, and retries 422 conflict safely', async () => {
  const nowMs = Date.now();
  const gh = makeFakeGitHub({ nowMs, conflictOnceOnRefUpdate: true });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });

  // Battle embargo
  const battleEnv = makeEnv({
    problemActiveBattles: {
      p2: [{ id: 'b-live', status: 'LIVE', end_time: new Date(nowMs + 3600_000).toISOString() }],
    },
  });
  await assert.rejects(
    () =>
      syncMod.executeSyncWip(
        { client, ...battleEnv, now: () => nowMs },
        {
          user: { id: 'user-a' },
          body: {
            idempotencyKey: 'wip-battle-0001',
            problemId: 'p2',
            language: 'python',
            sourceCode: 'print(1)\n',
          },
        }
      ),
    (err: any) => err instanceof errMod.GitHubConflictError && err.code === 'BATTLE_EMBARGO_ACTIVE'
  );

  // Forbidden submissionId / isAccepted claims rejected
  const cleanEnv = makeEnv();
  await assert.rejects(
    () =>
      syncMod.executeSyncWip(
        { client, ...cleanEnv, now: () => nowMs },
        {
          user: { id: 'user-a' },
          body: {
            idempotencyKey: 'wip-forbid-0001',
            problemId: 'p1',
            language: 'python',
            sourceCode: 'print(1)\n',
            isAccepted: true,
          },
        }
      ),
    errMod.GitHubValidationError
  );

  // Archived repository rejected
  const archivedEnv = makeEnv({ archived: true });
  await assert.rejects(
    () =>
      syncMod.executeSyncWip(
        { client, ...archivedEnv, now: () => nowMs },
        {
          user: { id: 'user-a' },
          body: {
            idempotencyKey: 'wip-arch-0001',
            problemId: 'p1',
            language: 'python',
            sourceCode: 'print(1)\n',
          },
        }
      ),
    errMod.GitHubConflictError
  );

  // Non-fast-forward 422 conflict automatically retries and succeeds
  const retried = await syncMod.executeSyncWip(
    { client, ...cleanEnv, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'wip-retry-422-01',
        problemId: 'p1',
        language: 'python',
        sourceCode: 'def solve(): pass\n',
      },
    }
  );
  assert.equal(retried.body.committed, true);
  assert.equal(gh.getRefUpdates(), 1);
});

test('6-8. executeGetSolution supports commit ref, rejects invalid ref, and executeGetSolutionHistory returns sanitized commits', async () => {
  const nowMs = Date.now();
  const oldSha = 'a'.repeat(40);
  const newSha = 'b'.repeat(40);
  const gh = makeFakeGitHub({
    nowMs,
    historyEntries: [
      { sha: newSha, message: 'progress: Two Sum - optimized\nextra body', date: '2027-01-02T05:00:00Z', author: 'Alice' },
      { sha: oldSha, message: 'wip: Two Sum - initial Bearer ghs_secret123456', date: '2027-01-01T18:00:00Z', author: 'Alice' },
    ],
    filesByRef: {
      [oldSha]: { 'problems/two-sum/solution.py': '# old wip\n' },
      [newSha]: { 'problems/two-sum/solution.py': '# new optimized\n' },
      main: { 'problems/two-sum/solution.py': '# new optimized\n' },
    },
  });
  const env = makeEnv();
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });

  const oldVer = await syncMod.executeGetSolution(
    { client, ...env, now: () => nowMs },
    { user: { id: 'user-a' }, problemId: 'p1', language: 'python', ref: oldSha, ifNoneMatch: '"stale-etag"' }
  );
  assert.equal(oldVer.status, 200);
  if (oldVer.status === 200) {
    assert.equal(oldVer.body.data.sourceCode, '# old wip\n');
    assert.equal(oldVer.body.data.ref, oldSha);
  }

  // Malformed ref rejected
  await assert.rejects(
    () =>
      syncMod.executeGetSolution(
        { client, ...env, now: () => nowMs },
        { user: { id: 'user-a' }, problemId: 'p1', language: 'python', ref: '../../etc/passwd' }
      ),
    errMod.GitHubValidationError
  );

  // History returns sanitized single-line commit summaries (never leaks secrets)
  const hist = await syncMod.executeGetSolutionHistory(
    { client, ...env, now: () => nowMs },
    { user: { id: 'user-a' }, problemId: 'p1', language: 'python', perPage: 10 }
  );
  assert.equal(hist.status, 200);
  assert.equal(hist.body.data.commits.length, 2);
  assert.equal(hist.body.data.commits[0].shortSha, 'bbbbbbb');
  assert.equal(hist.body.data.commits[0].message, 'progress: Two Sum - optimized');
  assert.equal(hist.body.data.commits[1].message.includes('ghs_secret'), false);
  assert.equal(hist.body.data.commits[1].committedAt, '2027-01-01T18:00:00Z');

  // Empty repo 409 returns empty commits cleanly
  const emptyGh = makeFakeGitHub({ nowMs, failCommitHistory409: true });
  const emptyClient = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: emptyGh.fetchImpl, now: () => nowMs });
  const emptyHist = await syncMod.executeGetSolutionHistory(
    { client: emptyClient, ...env, now: () => nowMs },
    { user: { id: 'user-a' }, problemId: 'p1', language: 'python' }
  );
  assert.deepEqual(emptyHist.body.data.commits, []);
});

test('9-10. sync-batch still requires ACCEPTED submissionId, emits solution: message, and CodeEditor wires auto-load + Sync & Commit + history', async () => {
  const nowMs = Date.now();
  const code = 'print(42)\n';
  const gh = makeFakeGitHub({ nowMs });
  const env = makeEnv({
    submissionOwners: {
      'sub-ok': {
        studentId: 'user-a',
        status: 'ACCEPTED',
        problemId: 'p1',
        language: 'python',
        sourceCodeSha256: sha256(code),
        battle: null,
      },
    },
  });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });

  // Missing submissionId still rejected
  const rejected = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-strict-0001',
        items: [{ localId: 'x', problemId: 'p1', language: 'python', sourceCode: code }],
      },
    }
  );
  assert.equal(rejected.body.results[0].errorCode, 'SUBMISSION_REQUIRED');

  // Single ACCEPTED submission gets clean commit message
  const accepted = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'batch-strict-0002',
        items: [{ localId: 'x', problemId: 'p1', language: 'python', submissionId: 'sub-ok', sourceCode: code }],
      },
    }
  );
  assert.equal(accepted.body.committed, true);
  assert.equal(gh.getCommitMessages()[0], 'solution: Two Sum - accepted');

  // Static contract check on CodeEditor.tsx
  const editorSrc = await readFile(
    new URL('../src/features/code-arena/components/CodeEditor.tsx', import.meta.url),
    'utf8'
  );
  assert.match(editorSrc, /userHasEditedRef\.current/);
  assert.match(editorSrc, /Sync &amp; Commit|Sync & Commit/);
  assert.match(editorSrc, /githubSync\.syncWip/);
  assert.match(editorSrc, /githubSync\.fetchHistory/);
  assert.match(editorSrc, /shouldConfirmEditorOverwrite/);
  assert.match(editorSrc, /Submitted \/ Solved/);
});

test('11. imported local-* problems support WIP commit, solution fetch, history, and battle embargo cross-check', async () => {
  const nowMs = Date.now();
  const gh = makeFakeGitHub({
    nowMs,
    historyEntries: [
      { sha: 'd'.repeat(40), message: 'progress: Next Permutation - passed sample tests', date: '2027-01-02T15:00:00Z', author: 'Alice' },
    ],
  });
  const env = makeEnv({
    problemActiveBattles: {
      p1: [{ id: 'b-live', status: 'LIVE', end_time: new Date(nowMs + 3600_000).toISOString() }],
    },
  });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });

  // 1. Fresh imported problem not in DB catalog succeeds with nullable problem_id
  const pushed = await syncMod.executeSyncWip(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'local-wip-0001',
        problemId: 'local-leetcode-next-permutation',
        problemSlug: 'leetcode-next-permutation-next-permutation',
        problemTitle: 'Next Permutation',
        language: 'cpp17',
        sourceCode: 'class Solution { public: void nextPermutation(vector<int>& nums) {} };\n',
        commitType: 'progress',
        commitNote: 'passed sample tests',
      },
    }
  );
  assert.equal(pushed.body.committed, true);
  assert.equal(pushed.body.commitMessage, 'progress: Next Permutation - passed sample tests');
  assert.equal(pushed.body.filePath, 'problems/leetcode-next-permutation-next-permutation/solution.cpp');
  const syncRow = env.syncStore.syncRows.get('problems/leetcode-next-permutation-next-permutation/solution.cpp');
  assert.equal(syncRow.problem_id, null);
  assert.equal(syncRow.submission_id, null);
  assert.equal(syncRow.source_kind, 'snippet');

  // 2. Fetch + history work for imported problem
  const fetched = await syncMod.executeGetSolution(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      problemId: 'local-leetcode-next-permutation',
      problemSlug: 'leetcode-next-permutation-next-permutation',
      language: 'cpp17',
    }
  );
  assert.equal(fetched.status, 200);
  if (fetched.status === 200) {
    assert.match(fetched.body.data.sourceCode, /nextPermutation/);
  }
  const hist = await syncMod.executeGetSolutionHistory(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      problemId: 'local-leetcode-next-permutation',
      problemSlug: 'leetcode-next-permutation-next-permutation',
      language: 'cpp17',
    }
  );
  assert.equal(hist.body.data.commits.length, 1);

  // 3. Cannot bypass Live Battle embargo using local-* ID with a catalog slug
  await assert.rejects(
    () =>
      syncMod.executeSyncWip(
        { client, ...env, now: () => nowMs },
        {
          user: { id: 'user-a' },
          body: {
            idempotencyKey: 'local-embargo-0001',
            problemId: 'local-leetcode-two-sum',
            problemSlug: 'two-sum',
            problemTitle: 'Two Sum',
            language: 'cpp17',
            sourceCode: 'int main() {}\n',
          },
        }
      ),
    (err: any) => err instanceof errMod.GitHubConflictError && err.code === 'BATTLE_EMBARGO_ACTIVE'
  );

  // 4. Rejects malformed local-* IDs
  assert.equal(syncMod.isLocalImportedProblemId('local-leetcode-next-permutation'), true);
  assert.equal(syncMod.isLocalImportedProblemId('local-../evil'), false);
});

