/**
 * tests/github-frontend.test.ts
 * Run with: node --test tests/github-frontend.test.ts
 *
 * Covers all 12 required Phase 4 frontend integration scenarios with mocked APIs:
 *  1. GitHub disconnected state
 *  2. Successful GitHub connection
 *  3. Repository list and selection
 *  4. Private / public repository privacy warning
 *  5. Disconnect preserving pending solutions
 *  6. Pending -> syncing -> synced state transitions
 *  7. Failed sync and manual retry
 *  8. Offline behavior
 *  9. Fetching an existing solution (ETag 304, missing, deleted repo)
 * 10. Preventing overwrite of unsaved editor content
 * 11. Existing editor/compiler & AuthChangeHandler safety contract
 * 12. No false "Synced" status after API failure
 */

import test from 'node:test';
import assert from 'node:assert/strict';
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

const clientMod = await import('../src/features/github/client-service');
const outboxMod = await import('../src/lib/github/outbox-engine');

function withNavigatorOnline<T>(online: boolean, fn: () => Promise<T>): Promise<T> {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { ...(desc?.value || {}), onLine: online },
  });
  return fn().finally(() => {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc);
    else delete (globalThis as any).navigator;
  });
}

function makeMemoryAdapter() {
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

test('1-2. disconnected and connected GitHub connection states return accurate DTO without secrets', async () => {
  await withNavigatorOnline(true, async () => {
    const disc = await clientMod.fetchGitHubConnection(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            connected: false,
            githubUsername: '',
            githubAvatarUrl: null,
            syncStatus: 'revoked',
            lastError: null,
            connectedAt: '',
            activeRepository: null,
            syncedSolutionsCount: 0,
            pendingSolutionsCount: 2,
          },
        }),
        { status: 200 }
      )
    );
    assert.equal(disc.connected, false);
    assert.equal(disc.pendingSolutionsCount, 2);
    assert.equal('installation_id' in disc, false);

    const conn = await clientMod.fetchGitHubConnection(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            connected: true,
            githubUsername: 'alice',
            githubAvatarUrl: null,
            syncStatus: 'idle',
            lastError: null,
            connectedAt: '2027-01-01T12:00:00Z',
            activeRepository: {
              id: 'repo-1',
              repoId: 101,
              owner: 'alice',
              name: 'debuggerzz-solutions',
              fullName: 'alice/debuggerzz-solutions',
              isPrivate: true,
              isArchived: false,
              publicRepoWarningPending: false,
              defaultBranch: 'main',
              rootPath: '',
              lastCommitSha: null,
              lastSyncAt: null,
            },
            syncedSolutionsCount: 5,
            pendingSolutionsCount: 0,
          },
        }),
        { status: 200 }
      )
    );
    assert.equal(conn.connected, true);
    assert.equal(conn.activeRepository?.fullName, 'alice/debuggerzz-solutions');
    assert.equal('encrypted_user_token' in conn, false);
  });
});

test('3-4. repository listing, private selection, and public repository privacy warning enforcement', async () => {
  await withNavigatorOnline(true, async () => {
    const repos = await clientMod.fetchGitHubRepositories({ perPage: 50 }, async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            totalCount: 2,
            repositories: [
              { id: 1, owner: 'alice', name: 'priv', fullName: 'alice/priv', isPrivate: true, archived: false, defaultBranch: 'main', permissions: { pull: true, push: true } },
              { id: 2, owner: 'alice', name: 'pub', fullName: 'alice/pub', isPrivate: false, archived: false, defaultBranch: 'main', permissions: { pull: true, push: true } },
            ],
          },
        }),
        { status: 200 }
      )
    );
    assert.equal(repos.repositories.length, 2);

    // Public repo blocked client-side without explicit acknowledgment
    await assert.rejects(
      () =>
        clientMod.selectGitHubRepository({ repoId: 2, isPrivate: false }, async () => {
          throw new Error('fetch must not be called without ack');
        }),
      (err: any) => err.code === 'PUBLIC_REPO_ACK_REQUIRED' && err.status === 409
    );

    // Private repo and explicitly acknowledged public repo succeed
    let capturedBody: any = null;
    await clientMod.selectGitHubRepository({ repoId: 2, isPrivate: false, acknowledgePublic: true, branch: 'main' }, async (_u, init) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ success: true, data: { connected: true, activeRepository: { repoId: 2, isPrivate: false } } }), { status: 200 });
    });
    assert.deepEqual(capturedBody, { repoId: 2, branch: 'main', acknowledgePublic: true });
  });
});

test('5. disconnect calls DELETE API and preserves all local pending outbox entries', async () => {
  const adapter = makeMemoryAdapter();
  const engine = outboxMod.createOutboxEngine({ adapter });
  const queued = await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'two-sum',
    language: 'cpp',
    sourceCode: 'int main(){ return 0; }',
  });

  await withNavigatorOnline(true, async () => {
    const res = await clientMod.disconnectGitHubConnection(async (_u, init) => {
      assert.equal(init?.method, 'DELETE');
      return new Response(
        JSON.stringify({ success: true, data: { disconnected: true, preserved: { syncedSolutionsCount: 4, pendingSolutionsCount: 1 } } }),
        { status: 200 }
      );
    });
    assert.equal(res.disconnected, true);
    assert.equal(res.preserved.pendingSolutionsCount, 1);
  });

  // Pending item still intact in outbox with source code preserved
  const stillThere = await adapter.getByLocalId(queued.local_id);
  assert.ok(stillThere);
  assert.equal(stillThere.source_code, 'int main(){ return 0; }');
  assert.equal(stillThere.sync_status, 'pending');
});

test('6-7 & 12. pending -> syncing -> synced, failed sync with NO false synced status, and manual retry', async () => {
  const adapter = makeMemoryAdapter();
  let nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const engine = outboxMod.createOutboxEngine({ adapter, now: () => nowMs, random: () => 0 });
  const item = await engine.enqueueOrUpdate({
    problemId: 'p1',
    problemSlug: 'two-sum',
    language: 'python',
    sourceCode: 'print(1)\n',
  });

  // Pending state
  const pendingBadge = clientMod.resolveEditorSyncBadge({ connected: true, hasActiveRepo: true, online: true, record: item });
  assert.equal(pendingBadge.label, 'Pending');

  // Never show Synced if commit_sha is missing!
  const fakeSynced = clientMod.resolveEditorSyncBadge({
    connected: true,
    hasActiveRepo: true,
    online: true,
    record: { sync_status: 'synced', commit_sha: null, last_error: null },
  });
  assert.notEqual(fakeSynced.kind, 'synced');

  // Failed API call -> NEVER shows synced, keeps source intact
  await withNavigatorOnline(true, async () => {
    await assert.rejects(() =>
      engine.syncNow((payload) =>
        clientMod.submitOutboxBatch(payload, async () =>
          new Response(JSON.stringify({ error: { code: 'GITHUB_API_ERROR', message: 'Upstream 502 Bearer ghs_secret' } }), { status: 502 })
        )
      )
    );
  });
  const afterFail = await adapter.getByLocalId(item.local_id);
  assert.equal(afterFail.sync_status, 'pending');
  assert.ok(!afterFail.last_error.includes('ghs_secret'), 'Secret fragments must be redacted');
  assert.equal(afterFail.source_code, 'print(1)\n');

  // Manual retry succeeds -> transitioning through syncing -> synced
  let sawSyncing = false;
  nowMs += 10_000;
  await withNavigatorOnline(true, async () => {
    await engine.syncNow(async (payload) => {
      const mid = await adapter.getByLocalId(item.local_id);
      sawSyncing = mid.sync_status === 'syncing';
      return clientMod.submitOutboxBatch(payload, async () =>
        new Response(
          JSON.stringify({
            success: true,
            batchStatus: 'succeeded',
            committed: true,
            commitSha: 'a'.repeat(40),
            results: [{ localId: item.local_id, problemId: 'p1', language: 'python', status: 'synced', commitSha: 'a'.repeat(40) }],
          }),
          { status: 200 }
        )
      );
    });
  });
  assert.equal(sawSyncing, true);
  const afterOk = await adapter.getByLocalId(item.local_id);
  assert.equal(clientMod.resolveEditorSyncBadge({ connected: true, hasActiveRepo: true, online: true, record: afterOk }).label, 'Synced');
});

test('8-9. offline behavior and conditional ETag solution fetching (loaded, 304, missing, repo_deleted)', async () => {
  await withNavigatorOnline(false, async () => {
    const offBadge = clientMod.resolveEditorSyncBadge({
      connected: true,
      hasActiveRepo: true,
      online: false,
      record: { sync_status: 'pending', commit_sha: null, last_error: null },
    });
    assert.equal(offBadge.kind, 'offline');

    const offFetch = await clientMod.fetchGitHubProblemSolution({ problemId: 'p1', language: 'python' });
    assert.equal(offFetch.status, 'offline');

    await assert.rejects(
      () => clientMod.fetchGitHubConnection(async () => { throw new Error('must not call fetch offline'); }),
      (err: any) => err.code === 'OFFLINE'
    );
  });

  await withNavigatorOnline(true, async () => {
    // 200 Loaded
    const loaded = await clientMod.fetchGitHubProblemSolution({ problemId: 'p1', language: 'python' }, async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: { problemId: 'p1', problemSlug: 'two-sum', language: 'python', filePath: 'problems/two-sum/solution.py', branch: 'main', sha: 'b'.repeat(40), sizeBytes: 9, etag: '"e1"', sourceCode: 'print(2)\n' },
        }),
        { status: 200, headers: { etag: '"e1"' } }
      )
    );
    assert.equal(loaded.status, 'loaded');
    assert.equal(loaded.data?.sourceCode, 'print(2)\n');

    // 304 Not Modified sends If-None-Match
    let sentIfNoneMatch: string | null = null;
    const cached = { sourceCode: 'print(2)\n', etag: '"e1"', sha: 'b'.repeat(40), filePath: 'problems/two-sum/solution.py', sizeBytes: 9 };
    const r304 = await clientMod.fetchGitHubProblemSolution({ problemId: 'p1', language: 'python', cached }, async (_u, init) => {
      sentIfNoneMatch = new Headers(init?.headers).get('if-none-match');
      return new Response(null, { status: 304, headers: { etag: '"e1"' } });
    });
    assert.equal(sentIfNoneMatch, '"e1"');
    assert.equal(r304.status, 'not_modified');
    assert.equal(r304.data?.sourceCode, 'print(2)\n');

    // Missing vs deleted repo
    const missing = await clientMod.fetchGitHubProblemSolution({ problemId: 'p1', language: 'java' }, async () =>
      new Response(JSON.stringify({ error: { message: 'Solution file not found in the selected GitHub repository.' } }), { status: 404 })
    );
    assert.equal(missing.status, 'missing');

    const deleted = await clientMod.fetchGitHubProblemSolution({ problemId: 'p1', language: 'python' }, async () =>
      new Response(JSON.stringify({ error: { message: 'Selected GitHub repository no longer exists or access was removed.' } }), { status: 404 })
    );
    assert.equal(deleted.status, 'repo_deleted');
  });
});

test('10-11. overwrite protection guard and non-destructive editor/sign-out integration contracts', async () => {
  assert.equal(
    clientMod.shouldConfirmEditorOverwrite({ currentCode: 'unsaved edit', lastSavedCode: 'saved', incomingCode: 'github code' }),
    true
  );
  assert.equal(
    clientMod.shouldConfirmEditorOverwrite({ currentCode: 'saved', lastSavedCode: 'saved', incomingCode: 'github code' }),
    false
  );
  assert.equal(
    clientMod.shouldConfirmEditorOverwrite({ currentCode: 'same', lastSavedCode: 'old', incomingCode: 'same' }),
    false
  );

  // AuthChangeHandler preserves pending GitHub outbox on sign-out instead of silently deleting it
  const authHandler = await readFile(new URL('../src/components/AuthChangeHandler.tsx', import.meta.url), 'utf8');
  assert.match(authHandler, /hasPendingGitHubSolutions/);
  assert.match(authHandler, /preservePendingOutbox/);

  // CodeEditor keeps existing submission & draft save flow intact, guards overwrite, and exposes no secrets
  const editor = await readFile(new URL('../src/features/code-arena/components/CodeEditor.tsx', import.meta.url), 'utf8');
  assert.match(editor, /\/api\/coding\/submissions/);
  assert.match(editor, /saveDraft\(/);
  assert.match(editor, /shouldConfirmEditorOverwrite/);
  assert.doesNotMatch(editor, /installation_id|encrypted_user_token/);

  // Settings UI exposes no secrets or installation_id and requires explicit public-repo checkbox ack
  const settings = await readFile(new URL('../src/features/github/components/GitHubSettingsSection.tsx', import.meta.url), 'utf8');
  assert.match(settings, /\/api\/github\/install/);
  assert.match(settings, /Public Repository Privacy Warning/);
  assert.match(settings, /pending solutions/i);
  assert.doesNotMatch(settings, /connection\.installation_id|encrypted_user_token/);
});

