/**
 * tests/github-onboarding.test.ts
 * Run with: node --test tests/github-onboarding.test.ts
 *
 * Verifies honest state transitions across all 6 requested UI states:
 * disconnected, connected/in_progress, offline, pending, failed, and synced/completed.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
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

const mod = await import('../src/features/github/onboarding');

const EMPTY_OUTBOX = {
  pendingCount: 0,
  syncingCount: 0,
  failedCount: 0,
  syncedCount: 0,
  unsyncedTotal: 0,
};

const ACTIVE_REPO = {
  id: 'repo-row-1',
  repoId: 123,
  owner: 'student-dev',
  name: 'dsa-sheets',
  fullName: 'student-dev/dsa-sheets',
  isPrivate: true,
  isArchived: false,
  publicRepoWarningPending: false,
  defaultBranch: 'main',
  rootPath: '',
  lastCommitSha: 'abc1234',
  lastSyncAt: '2027-01-01T18:00:00Z',
};

test('buildSafeGitHubRepoUrl accepts valid owner/repo and blocks unsafe inputs', () => {
  assert.equal(mod.buildSafeGitHubRepoUrl('student-dev/dsa-sheets'), 'https://github.com/student-dev/dsa-sheets');
  assert.equal(mod.buildSafeGitHubRepoUrl('org/repo.name_1'), 'https://github.com/org/repo.name_1');
  assert.equal(mod.buildSafeGitHubRepoUrl(null), null);
  assert.equal(mod.buildSafeGitHubRepoUrl(''), null);
  assert.equal(mod.buildSafeGitHubRepoUrl('../evil/repo'), null);
  assert.equal(mod.buildSafeGitHubRepoUrl('javascript:alert(1)/x'), null);
  assert.equal(mod.buildSafeGitHubRepoUrl('owner/repo/extra'), null);
  assert.equal(mod.buildSafeGitHubRepoUrl('owner/repo with space'), null);
});

test('deriveGitHubOnboardingProgress handles disconnected, needs_repo, needs_solve, needs_sync, and completed', () => {
  const disconnected = mod.deriveGitHubOnboardingProgress({
    online: true,
    connection: null,
    outbox: EMPTY_OUTBOX,
    hasAcceptedSubmission: false,
  });
  assert.equal(disconnected.stage, 'disconnected');
  assert.equal(disconnected.statusKind, 'disconnected');
  assert.equal(disconnected.completedCount, 0);
  assert.equal(disconnected.allComplete, false);
  assert.equal(disconnected.repoUrl, null);
  assert.equal(disconnected.steps[0].status, 'current');

  const needsRepo = mod.deriveGitHubOnboardingProgress({
    online: true,
    connection: {
      connected: true,
      activeRepository: null,
      syncedSolutionsCount: 0,
      pendingSolutionsCount: 0,
    },
    outbox: EMPTY_OUTBOX,
    hasAcceptedSubmission: true,
  });
  assert.equal(needsRepo.stage, 'needs_repo');
  assert.equal(needsRepo.statusKind, 'in_progress');
  assert.equal(needsRepo.completedCount, 1);
  assert.equal(needsRepo.steps[0].status, 'done');
  assert.equal(needsRepo.steps[1].status, 'current');
  assert.equal(needsRepo.repoUrl, null);

  const needsSolve = mod.deriveGitHubOnboardingProgress({
    online: true,
    connection: {
      connected: true,
      activeRepository: ACTIVE_REPO,
      syncedSolutionsCount: 0,
      pendingSolutionsCount: 0,
    },
    outbox: EMPTY_OUTBOX,
    hasAcceptedSubmission: false,
  });
  assert.equal(needsSolve.stage, 'needs_solve');
  assert.equal(needsSolve.completedCount, 2);
  assert.equal(needsSolve.steps[2].status, 'current');
  assert.equal(needsSolve.repoUrl, 'https://github.com/student-dev/dsa-sheets');

  const needsSync = mod.deriveGitHubOnboardingProgress({
    online: true,
    connection: {
      connected: true,
      activeRepository: ACTIVE_REPO,
      syncedSolutionsCount: 0,
      pendingSolutionsCount: 0,
    },
    outbox: EMPTY_OUTBOX,
    hasAcceptedSubmission: true,
  });
  assert.equal(needsSync.stage, 'needs_sync');
  assert.equal(needsSync.completedCount, 3);
  assert.equal(needsSync.allComplete, false);
  assert.equal(needsSync.steps[3].status, 'current');

  const completed = mod.deriveGitHubOnboardingProgress({
    online: true,
    connection: {
      connected: true,
      activeRepository: ACTIVE_REPO,
      syncedSolutionsCount: 1,
      pendingSolutionsCount: 0,
    },
    outbox: { ...EMPTY_OUTBOX, syncedCount: 1 },
    hasAcceptedSubmission: true,
  });
  assert.equal(completed.stage, 'completed');
  assert.equal(completed.statusKind, 'completed');
  assert.equal(completed.completedCount, 4);
  assert.equal(completed.allComplete, true);
  assert.equal(completed.repoUrl, 'https://github.com/student-dev/dsa-sheets');
});

test('deriveGitHubOnboardingProgress reports offline, pending, and failed states honestly', () => {
  const baseConn = {
    connected: true,
    activeRepository: ACTIVE_REPO,
    syncedSolutionsCount: 2,
    pendingSolutionsCount: 0,
  };

  const pending = mod.deriveGitHubOnboardingProgress({
    online: true,
    connection: baseConn,
    outbox: { ...EMPTY_OUTBOX, pendingCount: 1, unsyncedTotal: 1, syncedCount: 2 },
  });
  assert.equal(pending.allComplete, true);
  assert.equal(pending.statusKind, 'pending');

  const offline = mod.deriveGitHubOnboardingProgress({
    online: false,
    connection: baseConn,
    outbox: { ...EMPTY_OUTBOX, pendingCount: 1, unsyncedTotal: 1, syncedCount: 2 },
  });
  assert.equal(offline.statusKind, 'offline');

  const failed = mod.deriveGitHubOnboardingProgress({
    online: true,
    connection: baseConn,
    outbox: { ...EMPTY_OUTBOX, failedCount: 1, unsyncedTotal: 1, syncedCount: 2 },
  });
  assert.equal(failed.statusKind, 'failed');
  assert.equal(failed.allComplete, true);

  assert.equal(mod.GITHUB_GUIDE_SECTIONS.length, 6);
  for (const s of mod.GITHUB_GUIDE_SECTIONS) {
    assert.ok(s.tabLabel.length <= 10, `tabLabel too long: ${s.tabLabel}`);
    assert.ok(s.summary.length <= 50, `summary too long: ${s.summary}`);
    for (const pt of s.points) {
      assert.ok(pt.length <= 45, `bullet too long: ${pt}`);
    }
  }
  const fullGuideText = mod.GITHUB_GUIDE_SECTIONS.map((s) => `${s.title} ${s.summary} ${s.points.join(' ')}`).join(' ');
  assert.match(fullGuideText, /ACCEPTED/);
  assert.match(fullGuideText, /submissionId/);
  assert.match(fullGuideText, /embargo/i);
  assert.match(fullGuideText, /IndexedDB/);
  assert.match(fullGuideText, /leetcode-daily/);
});

