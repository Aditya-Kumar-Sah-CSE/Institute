/**
 * tests/production-audit-hardening.test.ts
 * Regression tests for security, reliability, performance, and UI fixes from the
 * 2027-01-02 Debuggerzz production audit.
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

const superAdminMod = await import('../src/lib/super-admin');
const rateLimitMod = await import('../src/lib/rate-limit');
const workspaceMod = await import('../src/features/code-arena/workspace-db');

test('canAssignRole blocks all super-admin / owner aliases for non-super-admins', () => {
  const normalAdmin = { email: 'admin@example.com', role: 'admin' };
  const developer = { email: 'dev@example.com', role: 'developer' };
  const owner = { email: 'owner@example.com', role: 'platform_owner' };

  for (const dangerousRole of ['super_admin', 'superadmin', 'platform_owner', 'root_admin', 'PLATFORM_OWNER']) {
    assert.equal(superAdminMod.canAssignRole(normalAdmin, dangerousRole), false, `admin should not assign ${dangerousRole}`);
    assert.equal(superAdminMod.canAssignRole(developer, dangerousRole), false, `dev should not assign ${dangerousRole}`);
    assert.equal(superAdminMod.canAssignRole(owner, dangerousRole), true, `owner may manage ${dangerousRole}`);
  }
  assert.equal(superAdminMod.canAssignRole(normalAdmin, 'student'), true);
  assert.equal(superAdminMod.canAssignRole(normalAdmin, 'instructor'), true);
});

test('cleanAndValidatePath blocks traversal and PostgREST filter/wildcard injection characters', () => {
  assert.equal(workspaceMod.cleanAndValidatePath('~/workspace/src/main.cpp'), 'src/main.cpp');
  assert.equal(workspaceMod.cleanAndValidatePath('dir\\..\\secret'), 'secret');
  for (const bad of ['../etc/passwd', 'a,path.eq.b', 'dir(1)', 'foo*bar', 'foo%bar', 'dir\\..\\..\\secret']) {
    assert.throws(() => workspaceMod.cleanAndValidatePath(bad), `should reject ${bad}`);
  }
});

test('rate limiter remains functional and caps memory growth', async () => {
  const key = `audit-rl-${Date.now()}`;
  const r1 = rateLimitMod.checkRateLimit(key, 2, 60_000);
  const r2 = rateLimitMod.checkRateLimit(key, 2, 60_000);
  const r3 = rateLimitMod.checkRateLimit(key, 2, 60_000);
  assert.equal(r1.success, true);
  assert.equal(r2.success, true);
  assert.equal(r3.success, false);

  const src = await readFile(new URL('../src/lib/rate-limit.ts', import.meta.url), 'utf8');
  assert.match(src, /MAX_STORE_ENTRIES\s*=\s*10_000/);
});

test('security hardening contracts across API routes, SSRF, XSS, Drive, Cron, and Unsubscribe', async () => {
  const read = (p: string) => readFile(new URL(p, import.meta.url), 'utf8');

  const [
    adminUserRoute,
    superAdminUsersRoute,
    driveUpload,
    driveProxy,
    shareRoute,
    unsubRoute,
    cleanupPending,
    cleanupStories,
    brevoWebhook,
    landingRoute,
    agentTools,
    psr,
    liveContest,
    workspaceDb,
  ] = await Promise.all([
    read('../src/app/api/admin/users/[id]/route.ts'),
    read('../src/app/api/super-admin/users/route.ts'),
    read('../src/app/api/drive/upload/resumable/route.ts'),
    read('../src/app/api/drive/files/[fileId]/route.ts'),
    read('../src/app/api/share/route.ts'),
    read('../src/app/api/email/unsubscribe/route.ts'),
    read('../src/app/api/cron/cleanup-pending-users/route.ts'),
    read('../src/app/api/cron/cleanup-stories/route.ts'),
    read('../src/app/api/email/webhooks/brevo/route.ts'),
    read('../src/app/api/super-admin/landing/route.ts'),
    read('../src/lib/ai/agent-tools-server.ts'),
    read('../src/features/code-arena/components/ProblemStatementRenderer.tsx'),
    read('../src/features/code-arena/components/contests/LiveContestHub.tsx'),
    read('../src/features/code-arena/workspace-db.ts'),
  ]);

  assert.match(adminUserRoute, /ALLOWED_ASSIGNABLE_ROLES/);
  assert.match(adminUserRoute, /normalizeRole\(profile\?\.status/);
  assert.match(superAdminUsersRoute, /ALLOWED_SUPER_ADMIN_ROLES/);
  assert.match(superAdminUsersRoute, /\.range\(offset/);

  assert.match(driveUpload, /matchesMagicBytes/);
  assert.match(driveUpload, /MAX_DRIVE_UPLOAD_BYTES/);
  assert.match(driveProxy, /Content-Security-Policy": "default-src 'none'; sandbox"|Content-Security-Policy': "default-src 'none'; sandbox"/);
  assert.match(driveProxy, /X-Content-Type-Options': 'nosniff'/);

  assert.match(shareRoute, /if \(normalizedType !== 'certificate'\)/);
  assert.match(unsubRoute, /payload\.scope === 'all' \|\| scopeOverride === payload\.scope/);
  assert.doesNotMatch(unsubRoute, /!resubscribe \|\| payload\.scope === 'all'/);

  assert.match(cleanupPending, /isValidCronAuthorization/);
  assert.match(cleanupPending, /MAX_FALLBACK_PAGES/);
  assert.match(cleanupStories, /isValidCronAuthorization/);

  assert.match(brevoWebhook, /1_048_576/);
  assert.match(landingRoute, /sanitizeUrl/);

  assert.match(agentTools, /safePublicFetchHtml/);
  assert.match(agentTools, /redirect: 'manual'/);
  assert.match(agentTools, /NODE_ENV === 'production'/);

  assert.doesNotMatch(psr, /ADD_TAGS: \['iframe'/);
  assert.match(psr, /FORBID_TAGS: \['script', 'iframe'/);
  assert.match(liveContest, /replace\(\/<\(script\|iframe/);
  assert.doesNotMatch(workspaceDb, /\.or\(`path\.eq\./);
});

test('performance, reliability, and UI contrast contracts', async () => {
  const read = (p: string) => readFile(new URL(p, import.meta.url), 'utf8');

  const [
    execEngine,
    judge,
    execRoute,
    subRoute,
    tokens,
    nextRuntime,
    ghClient,
    clientSvc,
    ghHook,
    lcDaily,
    chatUi,
    problemPage,
    emailSvc,
    onboardCss,
    dailyCss,
    settingsLayout,
    editor,
  ] = await Promise.all([
    read('../src/features/code-arena/execution-engine.ts'),
    read('../src/features/code-arena/judge.ts'),
    read('../src/app/api/coding/execute/route.ts'),
    read('../src/app/api/coding/submissions/route.ts'),
    read('../src/lib/github/tokens.ts'),
    read('../src/lib/github/next-runtime.ts'),
    read('../src/lib/github/client.ts'),
    read('../src/features/github/client-service.ts'),
    read('../src/features/github/useGitHubEditorSync.ts'),
    read('../src/lib/coding-platforms/leetcode-daily.ts'),
    read('../src/features/chat/components/ChatInterface.tsx'),
    read('../src/app/(dashboard)/code-arena/problems/[id]/page.tsx'),
    read('../src/lib/email/service.ts'),
    read('../src/features/github/components/GitHubOnboarding.css'),
    read('../src/app/(dashboard)/dashboard/components/LeetCodeDailyCard.css'),
    read('../src/app/(dashboard)/settings/layout.tsx'),
    read('../src/features/code-arena/components/CodeEditor.tsx'),
  ]);

  assert.match(execEngine, /ENGINE_FAILURE_THRESHOLD = 3/);
  assert.match(execEngine, /isUpstreamHostReachable/);
  assert.match(execEngine, /statusId === 1 \|\| statusId === 2 \|\| statusId === 13 \|\| statusId === 14/);
  assert.match(execEngine, /!isTimeoutAbort|if \(isTimeoutAbort\)/);
  assert.match(judge, /status: 'SYSTEM_ERROR'/);
  assert.match(execRoute, /export const maxDuration = 60/);
  assert.match(execRoute, /200_000/);
  assert.match(subRoute, /export const maxDuration = 60/);
  assert.match(subRoute, /claimErr\.code !== '23505'/);

  assert.match(tokens, /private readonly inFlight = new Map/);
  assert.match(nextRuntime, /sharedTokenManagers/);
  assert.match(ghClient, /getRepository\(safe, 'write'\)/);
  assert.match(clientSvc, /invalidateGitHubConnectionCache/);
  assert.match(ghHook, /connectionLoadedForUserRef/);
  assert.match(lcDaily, /inFlightDailyChallenge/);
  assert.match(lcDaily, /NEGATIVE_CACHE_TTL_MS/);

  assert.match(chatUi, /outboundSignalChannelRef/);
  assert.match(problemPage, /needGfgSync/);
  assert.match(emailSvc, /suppressedEmailsSet/);

  assert.doesNotMatch(onboardCss, /color: #07130b/);
  assert.doesNotMatch(dailyCss, /color: #07130b/);
  assert.doesNotMatch(settingsLayout, /0, 229, 255/);
  assert.doesNotMatch(editor, /#7c3aed, #db2777/);
  assert.match(editor, /githubAutoLoadedKeysRef\.current\.delete\(key\)/);
  assert.match(editor, /aria-modal="true"/);
});
