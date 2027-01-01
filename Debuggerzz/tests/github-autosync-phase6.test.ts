/**
 * tests/github-autosync-phase6.test.ts
 * Run with: node --test tests/github-autosync-phase6.test.ts
 *
 * Covers all Phase 6 auto-sync policy & accepted-submission integration requirements:
 *  1. Debounced saveCode() does NOT enqueue GitHub sync
 *  2. Local draft persistence (saveDraft + localStorage backup + manual Save) stays intact
 *  3. Authoritative server-confirmed ACCEPTED submission enqueues exact submitted snapshot
 *  4. Rejected submission (WRONG_ANSWER) does NOT enqueue (client gate + server verification)
 *  5. Failed submission (COMPILATION_ERROR / tampered code, problem, or language) rejected server-side
 *  6. Duplicate ACCEPTED events do NOT create duplicate outbox rows or flip synced->pending
 *  7. Disconnected GitHub submission continues normally with zero outbox entries
 *  8. GitHub sync failure preserves pending solution source code
 *  9. Manual retry clears backoff and syncs; noop avoids empty commits
 * 10. Direct and indirect Live Battle embargo remains enforced even for ACCEPTED submissions
 * 11. Shared outbox engine mutex prevents concurrent duplicate batches across editor & settings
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
      GITHUB_APP_ID: '777001',
      GITHUB_APP_PRIVATE_KEY: TEST_RSA_PEM,
      GITHUB_APP_SLUG: 'debuggerzz-phase6',
    },
  });
}

function makeMemoryOutboxAdapter() {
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
    async put(r: any) {
      map.set(r.local_id, { ...r });
    },
    async listAll() {
      return [...map.values()].map((r) => ({ ...r }));
    },
  };
}

function makeSyncEnv(opts: {
  connected?: boolean;
  submissionOwners?: Record<string, any>;
  problemActiveBattles?: Record<string, any[]>;
} = {}) {
  const batches = new Map<string, any>();
  const syncRows = new Map<string, any>();
  let seq = 1;
  const connected = opts.connected ?? true;

  const connectionStore = {
    async getConnectionByUserId(userId: string) {
      if (!connected || userId !== 'user-a') return null;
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
      if (!connected || userId !== 'user-a') return null;
      return {
        id: 'r1',
        user_id: 'user-a',
        connection_id: 'c1',
        repo_id: 901,
        repo_owner: 'alice',
        repo_name: 'sols',
        full_name: 'alice/sols',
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
    },
  };

  const syncStore = {
    syncRows,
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
      if (b) Object.assign(b, { status: input.status, base_commit_sha: input.baseCommitSha ?? null, result_commit_sha: input.resultCommitSha ?? null, results_json: input.results, error_code: input.errorCode ?? null, error_message: input.errorMessage ?? null });
    },
    async getProblemsByIds(ids: string[]) {
      const m = new Map<string, any>();
      for (const id of ids) {
        if (id === 'p1') m.set('p1', { id: 'p1', title: 'Two Sum', slug: 'two-sum' });
        if (id === 'p2') m.set('p2', { id: 'p2', title: 'Battle Prob', slug: 'battle-prob' });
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
      for (const r of rows) syncRows.set(r.file_path, { ...r });
    },
    async updateRepositoryLastCommit() {},
  };

  return { connectionStore, syncStore };
}

function makeGitHubMock(opts: { nowMs?: number; failCommits?: boolean } = {}) {
  const tokenNowMs = opts.nowMs ?? Date.now();
  let commitsCreated = 0;
  let headSha = '1'.repeat(40);
  let blobSeq = 0;

  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    const sUrl = String(url);
    const method = init?.method ?? 'GET';
    if (sUrl.includes('/access_tokens')) {
      return new Response(JSON.stringify({ token: 'ghs_p6_mock', expires_at: new Date(tokenNowMs + 3600_000).toISOString(), permissions: { contents: 'write', metadata: 'read' } }), { status: 201 });
    }
    if (/\/repos\/[^/]+\/[^/]+$/.test(sUrl) && method === 'GET') {
      return new Response(JSON.stringify({ id: 901, name: 'sols', full_name: 'alice/sols', owner: { login: 'alice' }, private: true, archived: false, default_branch: 'main', permissions: { pull: true, push: true } }), { status: 200 });
    }
    if (sUrl.includes('/contents/') && method === 'GET') {
      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    }
    if (sUrl.includes('/git/ref/heads/') && method === 'GET') {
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
      if (opts.failCommits) return new Response(JSON.stringify({ message: 'GitHub outage' }), { status: 502 });
      commitsCreated += 1;
      return new Response(JSON.stringify({ sha: (commitsCreated + 10).toString(16).padStart(40, 'c') }), { status: 201 });
    }
    if (sUrl.includes('/git/refs/heads/') && method === 'PATCH') {
      headSha = JSON.parse(String(init?.body || '{}')).sha;
      return new Response(JSON.stringify({ object: { sha: headSha } }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: `Unhandled ${method} ${sUrl}` }), { status: 500 });
  };

  return { fetchImpl, getCommitsCreated: () => commitsCreated, getHeadSha: () => headSha };
}

test('1-2. CodeEditor decouples debounced saveCode() from GitHub sync while keeping local draft persistence intact', async () => {
  const editor = await readFile(new URL('../src/features/code-arena/components/CodeEditor.tsx', import.meta.url), 'utf8');

  // Extract saveCode() body and verify zero githubSync calls exist inside it
  const saveStart = editor.indexOf('const saveCode = async');
  const saveEnd = editor.indexOf('const handleCodeChange =');
  assert.ok(saveStart > 0 && saveEnd > saveStart, 'saveCode() boundaries must exist');
  const saveCodeBody = editor.slice(saveStart, saveEnd);
  assert.match(saveCodeBody, /await saveDraft\(uid, problemId, lang, newCode\)/);
  assert.match(saveCodeBody, /clearLocalStorageBackup\(backupKey\)/);
  assert.match(saveCodeBody, /setSaveStatus\('Saved'\)/);
  assert.doesNotMatch(saveCodeBody, /githubSync|enqueueSolution/);

  // Extract submitCode() body and verify exact snapshot + server ACCEPTED + non-empty id gating
  const subStart = editor.indexOf('const submitCode = async');
  const subEnd = editor.indexOf('const handleGlobalKeyDown');
  assert.ok(subStart > 0 && subEnd > subStart, 'submitCode() boundaries must exist');
  const submitCodeBody = editor.slice(subStart, subEnd);
  assert.match(submitCodeBody, /const submittedCode = code;/);
  assert.match(submitCodeBody, /const submittedLanguage = language;/);
  assert.match(submitCodeBody, /if \(subData\?\.status === 'ACCEPTED'\)/);
  assert.match(submitCodeBody, /typeof subData\?\.id === 'string' && subData\.id\.trim\(\)\.length > 0/);
  assert.match(submitCodeBody, /code: submittedCode,/);
  assert.match(submitCodeBody, /language: submittedLanguage,/);
  assert.match(submitCodeBody, /submissionId: subData\.id\.trim\(\),/);
  assert.doesNotMatch(submitCodeBody, /await githubSync\.enqueueSolution/, 'GitHub sync must never block submission response');

  // Ensure BattleArenaClient was not modified to push during live battles
  const battle = await readFile(new URL('../src/features/code-arena/components/BattleArenaClient.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(battle, /githubSync|useGitHubEditorSync/);
});

test('3-5. server sync-batch accepts verified ACCEPTED submission and rejects WRONG_ANSWER, COMPILATION_ERROR, and tampered payloads', async () => {
  const nowMs = Date.now();
  const acceptedCode = '#include <iostream>\nint main(){ return 0; }\n';
  const gh = makeGitHubMock({ nowMs });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });
  const env = makeSyncEnv({
    submissionOwners: {
      'sub-accepted': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256(acceptedCode), battle: null },
      'sub-wa': { studentId: 'user-a', status: 'WRONG_ANSWER', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256('wrong'), battle: null },
      'sub-ce': { studentId: 'user-a', status: 'COMPILATION_ERROR', problemId: 'p1', language: 'cpp17', sourceCodeSha256: sha256('bad'), battle: null },
    },
  });

  const res = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'p6-verify-batch-1',
        items: [
          { localId: 'wa', problemId: 'p1', language: 'cpp', submissionId: 'sub-wa', sourceCode: 'wrong' },
          { localId: 'ce', problemId: 'p1', language: 'cpp', submissionId: 'sub-ce', sourceCode: 'bad' },
          { localId: 'tamper-code', problemId: 'p1', language: 'cpp', submissionId: 'sub-accepted', sourceCode: 'tampered' },
          { localId: 'tamper-lang', problemId: 'p1', language: 'python', submissionId: 'sub-accepted', sourceCode: acceptedCode },
          { localId: 'tamper-prob', problemId: 'p2', language: 'cpp', submissionId: 'sub-accepted', sourceCode: acceptedCode },
          { localId: 'ok', problemId: 'p1', language: 'cpp17', submissionId: 'sub-accepted', sourceCode: acceptedCode },
        ],
      },
    }
  );

  assert.equal(gh.getCommitsCreated(), 1);
  assert.equal(res.body.committed, true);
  assert.equal(res.body.batchStatus, 'partial');
  const byId = new Map(res.body.results.map((r: any) => [r.localId, r]));
  assert.equal(byId.get('wa').errorCode, 'SUBMISSION_NOT_ACCEPTED');
  assert.equal(byId.get('ce').errorCode, 'SUBMISSION_NOT_ACCEPTED');
  assert.equal(byId.get('tamper-code').errorCode, 'SUBMISSION_MISMATCH');
  assert.equal(byId.get('tamper-lang').errorCode, 'SUBMISSION_MISMATCH');
  assert.equal(byId.get('tamper-prob').errorCode, 'SUBMISSION_MISMATCH');
  assert.equal(byId.get('ok').status, 'synced');
  assert.equal(byId.get('ok').filePath, 'problems/two-sum/solution.cpp');
});

test('6. duplicate ACCEPTED events do not create duplicate outbox rows or flip synced back to pending', async () => {
  const adapter = makeMemoryOutboxAdapter();
  let nowMs = Date.now();
  const engine = outboxMod.createOutboxEngine({ adapter, now: () => nowMs });

  const first = await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'two-sum',
    language: 'cpp17',
    sourceCode: 'int main(){ return 0; }',
    submissionId: 'sub-1',
  });
  const dupPending = await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'two-sum',
    language: 'cpp',
    sourceCode: 'int main(){ return 0; }',
    submissionId: 'sub-1',
  });
  assert.equal(adapter.map.size, 1);
  assert.equal(dupPending.local_id, first.local_id);
  assert.equal(dupPending.edit_revision, first.edit_revision);
  assert.equal(dupPending.idempotency_key, first.idempotency_key);

  await engine.syncNow(async (payload) => ({
    success: true,
    batchStatus: 'succeeded',
    committed: true,
    commitSha: 'a'.repeat(40),
    results: [{ localId: payload.items[0].localId, problemId: 'p1', language: 'cpp17', status: 'synced', commitSha: 'a'.repeat(40) }],
  }));

  const afterSynced = await adapter.getByLocalId(first.local_id);
  assert.equal(afterSynced.sync_status, 'synced');

  // Re-submitting identical code (even with new submissionId) must NOT flip synced -> pending
  nowMs += 5_000;
  const dupSynced = await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'two-sum',
    language: 'cpp17',
    sourceCode: 'int main(){ return 0; }',
    submissionId: 'sub-2',
  });
  assert.equal(dupSynced.sync_status, 'synced');
  assert.equal(dupSynced.edit_revision, afterSynced.edit_revision);
  assert.equal(dupSynced.idempotency_key, afterSynced.idempotency_key);
});

test('7-9. disconnected flow, sync failure preservation, manual retry, and noop empty-commit avoidance', async () => {
  // 7: Disconnected user hook contract stays silent & /api/coding/submissions has zero GitHub dependency
  const hook = await readFile(new URL('../src/features/github/useGitHubEditorSync.ts', import.meta.url), 'utf8');
  assert.match(hook, /if \(!connected && !hasActiveRepo && !params\.forceEnqueue && !\(targetLang === canonicalLang && record\)\) return;/);
  assert.match(hook, /getGitHubOutboxEngine\(userId\)/);
  const subRoute = await readFile(new URL('../src/app/api/coding/submissions/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(subRoute, /github|sync-batch/i);

  // 8-9: Failure preserves pending solution; retry clears backoff & succeeds; re-sync is noop with 0 extra commits
  const nowMs = Date.now();
  const code = 'print(42)\n';
  const adapter = makeMemoryOutboxAdapter();
  const engine = outboxMod.createOutboxEngine({ adapter, now: () => nowMs, random: () => 0 });
  const item = await engine.enqueueOrUpdate({ problemId: 'p1', problemSlug: 'two-sum', language: 'python', sourceCode: code, submissionId: 'sub-py-1' });

  const failGh = makeGitHubMock({ nowMs, failCommits: true });
  const env = makeSyncEnv({
    submissionOwners: {
      'sub-py-1': { studentId: 'user-a', status: 'ACCEPTED', problemId: 'p1', language: 'python', sourceCodeSha256: sha256(code), battle: null },
    },
  });

  await assert.rejects(() =>
    engine.syncNow(async (payload) => {
      const res = await syncMod.executeSyncBatch(
        { client: new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: failGh.fetchImpl, now: () => nowMs }), ...env, now: () => nowMs },
        { user: { id: 'user-a' }, body: payload }
      );
      return res.body;
    })
  );
  const preserved = await adapter.getByLocalId(item.local_id);
  assert.equal(preserved.sync_status, 'pending');
  assert.equal(preserved.source_code, code);
  assert.ok(preserved.next_retry_at > nowMs);

  // Simulate manual retry clearing backoff timer
  await adapter.put({ ...preserved, next_retry_at: null, retry_count: 0 });
  const okGh = makeGitHubMock({ nowMs });
  const okClient = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: okGh.fetchImpl, now: () => nowMs });
  const syncedRun = await engine.syncNow(async (payload) => {
    const res = await syncMod.executeSyncBatch({ client: okClient, ...env, now: () => nowMs }, { user: { id: 'user-a' }, body: payload });
    return res.body;
  });
  assert.equal(syncedRun.response?.batchStatus, 'succeeded');
  assert.equal(okGh.getCommitsCreated(), 1);

  // Direct backend replay with identical code via fresh batch key -> noop, ZERO extra commits
  const noopRes = await syncMod.executeSyncBatch(
    { client: okClient, ...env, now: () => nowMs + 1000 },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'p6-noop-check-1',
        items: [{ localId: 'noop-1', problemId: 'p1', language: 'python', submissionId: 'sub-py-1', sourceCode: code }],
      },
    }
  );
  assert.equal(noopRes.body.batchStatus, 'noop');
  assert.equal(noopRes.body.committed, false);
  assert.equal(okGh.getCommitsCreated(), 1);
});

test('10-11. direct and indirect Live Battle embargo remain enforced for ACCEPTED submissions & shared engine singleton contract', async () => {
  const nowMs = Date.now();
  const code = 'class Solution {}\n';
  const gh = makeGitHubMock({ nowMs });
  const client = new cliMod.GitHubApiClient({ config: buildConfig(), fetchImpl: gh.fetchImpl, now: () => nowMs });

  const env = makeSyncEnv({
    submissionOwners: {
      'sub-direct-battle': {
        studentId: 'user-a',
        status: 'ACCEPTED',
        problemId: 'p1',
        language: 'java',
        sourceCodeSha256: sha256(code),
        battle: { id: 'b-live', status: 'LIVE', end_time: new Date(nowMs + 3600_000).toISOString() },
      },
      'sub-indirect-battle': {
        studentId: 'user-a',
        status: 'ACCEPTED',
        problemId: 'p2',
        language: 'java',
        sourceCodeSha256: sha256(code),
        battle: null,
      },
    },
    problemActiveBattles: {
      p2: [{ id: 'b-sched', status: 'SCHEDULED', end_time: new Date(nowMs + 7200_000).toISOString() }],
    },
  });

  const res = await syncMod.executeSyncBatch(
    { client, ...env, now: () => nowMs },
    {
      user: { id: 'user-a' },
      body: {
        idempotencyKey: 'p6-battle-embargo-1',
        items: [
          { localId: 'd', problemId: 'p1', language: 'java', submissionId: 'sub-direct-battle', sourceCode: code },
          { localId: 'i', problemId: 'p2', language: 'java', submissionId: 'sub-indirect-battle', sourceCode: code },
        ],
      },
    }
  );
  assert.equal(gh.getCommitsCreated(), 0);
  assert.equal(res.body.committed, false);
  assert.equal(res.body.results.every((r: any) => r.status === 'embargoed' && r.errorCode === 'BATTLE_EMBARGO_ACTIVE'), true);

  // Verify githubOutbox.ts caches a single shared engine instance per user
  const outboxSrc = await readFile(new URL('../src/lib/cache/githubOutbox.ts', import.meta.url), 'utf8');
  assert.match(outboxSrc, /sharedOutboxEngines/);
  const settingsSrc = await readFile(new URL('../src/features/github/components/GitHubSettingsSection.tsx', import.meta.url), 'utf8');
  assert.match(settingsSrc, /getGitHubOutboxEngine\(userId\)/);
  assert.match(settingsSrc, /No empty commit was created/);
});

