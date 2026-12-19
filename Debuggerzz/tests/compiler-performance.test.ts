import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const bceRoot = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(bceRoot, rel), 'utf8');

test('01. COEP require-corp removed from /code-arena/compiler while preserved on /node WebContainer route', () => {
  const nextConfig = read('next.config.ts');
  assert.ok(!nextConfig.includes("source: '/code-arena/compiler'"), '/code-arena/compiler must not send COEP require-corp');
  assert.ok(!nextConfig.includes('require-corp'), 'No unused COEP require-corp header');
  assert.ok(nextConfig.includes("source: '/node'"), '/node WebContainer route headers must remain intact');
  assert.ok(nextConfig.includes("value: 'credentialless'"), '/node must keep credentialless COEP for WebContainer');
});

test('02. Root AuthChangeHandler lazily imports Supabase and Dexie offlineDb', () => {
  const authHandler = read('src/components/AuthChangeHandler.tsx');
  assert.ok(!/^\s*import\s+.*offlineDb/m.test(authHandler), 'AuthChangeHandler must not statically import Dexie offlineDb');
  assert.ok(!/^\s*import\s+.*supabase\/client/m.test(authHandler), 'AuthChangeHandler must not statically import supabase client');
  assert.ok(authHandler.includes("import('@/lib/cache/offlineDb')"));
  assert.ok(authHandler.includes("import('@/lib/supabase/client')"));
  assert.ok(authHandler.includes('hasSupabaseAuthCookie'));
});

test('03. Compiler SSR page eliminates duplicate queries, unused snippets, and heavy CodeArena.css', () => {
  const pageTsx = read('src/app/(dashboard)/code-arena/compiler/page.tsx');
  assert.ok(pageTsx.includes('getOrCreateProfile'), 'CompilerPage must reuse cached profile from DashboardLayout');
  assert.ok(!pageTsx.includes('student_code_snippets'), 'Unused student_code_snippets query must be removed');
  assert.ok(pageTsx.includes('PersonalCompiler.css'), 'CompilerPage must use compact PersonalCompiler.css');
  assert.ok(!pageTsx.includes('CodeArena.css'), 'CompilerPage must not pull 6400-line CodeArena.css');
  assert.ok(pageTsx.includes('includeContent: false'), 'CompilerPage must only load tree metadata on SSR');
  assert.ok(pageTsx.includes('<h1'), 'CompilerPage must provide semantic h1 heading');
});

test('04. PersonalCompiler lazy-loads Monaco + IntelliSense, virtualizes large trees, and drops Judge0 /about probe', () => {
  const compiler = read('src/features/code-arena/components/PersonalCompiler.tsx');
  const monacoWrapper = read('src/features/code-arena/components/CompilerMonacoEditor.tsx');
  const terminal = read('src/features/code-arena/components/TerminalWorkspace.tsx');

  assert.ok(!compiler.includes('monacoIntelliSense'), 'PersonalCompiler must not statically import 1780-line IntelliSense');
  assert.ok(monacoWrapper.includes("import('../lib/monacoIntelliSense')"), 'IntelliSense must load dynamically inside wrapper');
  assert.ok(!compiler.includes('ce.judge0.com/about'), 'Unused browser-side Judge0 /about fetch must be removed');
  assert.ok(compiler.includes('Virtuoso'), 'Large workspace file trees must virtualize with Virtuoso');
  assert.ok(compiler.includes('dirtyPathsRef'), 'Dirty tracking must avoid cloning the full tree per keystroke');
  assert.ok(compiler.includes('requestAnimationFrame'), 'Resize drag must be rAF-throttled');
  assert.ok(!compiler.includes('--neon-cyan'), 'PersonalCompiler must use official green/neutral semantic tokens');
  assert.ok(terminal.includes('ResizeObserver'), 'TerminalWorkspace must resize with ResizeObserver + rAF');
});

test('05. Backend execution route parallelizes checks, bounds cache, and caches feature flags with invalidation', () => {
  const executeRoute = read('src/app/api/coding/execute/route.ts');
  const engine = read('src/features/code-arena/execution-engine.ts');
  const flags = read('src/lib/feature-flags.ts');

  assert.ok(executeRoute.includes('Promise.all'), 'Execute route must parallelize auth and feature-flag checks');
  assert.ok(engine.includes('CACHE_MAX_ENTRIES'), 'executionCache must have bounded eviction');
  assert.ok(flags.includes('invalidateFeatureFlagsCache'), 'Feature flags cache must invalidate on updates');
});

test('06. Login landmark and landing contrast fixes use semantic tokens', () => {
  const login = read('src/app/(auth)/login/page.tsx');
  const landingCss = read('src/app/Landing.css');
  assert.ok(login.includes('<main>'), 'Login page must provide main landmark');
  assert.ok(landingCss.includes("color: var(--primary-hover);"), 'Landing pills must use higher-contrast dark green in light mode');
});

