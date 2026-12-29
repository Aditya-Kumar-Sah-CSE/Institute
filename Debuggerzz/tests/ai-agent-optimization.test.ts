import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const {
  extractRelevantCodeSnippet,
  formatCompactArenaContext,
  isCodingOrDebuggingQuery,
  isDetailedExplanationRequested,
  isExplicitPageScanQuery,
  isExplicitUiActionQuery,
  trimConversationHistory,
} = (await import(
  new URL('../src/lib/ai/smart-context.ts', import.meta.url).href
)) as typeof import('../src/lib/ai/smart-context');

test('01. Query classification separates debugging questions from UI actions and page scans', () => {
  assert.equal(isCodingOrDebuggingQuery('what is the error'), true);
  assert.equal(isExplicitUiActionQuery('what is the error'), false);
  assert.equal(isCodingOrDebuggingQuery('fix my code line 14'), true);
  assert.equal(isCodingOrDebuggingQuery('kya error hai'), true);
  assert.equal(isCodingOrDebuggingQuery('time complexity?'), true);

  assert.equal(isExplicitUiActionQuery('Open my DSA sheet'), true);
  assert.equal(isCodingOrDebuggingQuery('Open my DSA sheet'), false);
  assert.equal(isExplicitUiActionQuery('Open problem 4'), true);
  assert.equal(isExplicitPageScanQuery('read this page'), true);
  assert.equal(isExplicitPageScanQuery('what is the error'), false);

  assert.equal(isDetailedExplanationRequested('what is the error'), false);
  assert.equal(isDetailedExplanationRequested('explain in detail step by step'), true);
});

test('02. Code snippet selector prioritizes selection and error window for long files', () => {
  const sel = extractRelevantCodeSnippet('int main() {}', 'cout << s;', 'error: line 1');
  assert.equal(sel.source, 'selection');
  assert.equal(sel.snippet, 'cout << s;');

  const short = extractRelevantCodeSnippet('int main() {\n  return 0;\n}', '', 'error: line 2');
  assert.equal(short.source, 'full');
  assert.match(short.snippet, /2:   return 0;/);

  const longLines = Array.from({ length: 220 }, (_, i) => `int x${i + 1} = ${i + 1}; // padding line for size check`).join('\n');
  const win = extractRelevantCodeSnippet(longLines, '', '<source>:140:5: error: syntax error', 2400);
  assert.equal(win.source, 'error_window');
  assert.ok(win.snippet.length <= 2400);
  assert.match(win.snippet, /140: int x140/);
});

test('03. History trimming and compact context priority order stay bounded', () => {
  const history = Array.from({ length: 10 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: `msg-${i}-${'a'.repeat(500)}`,
  }));
  const trimmed = trimConversationHistory(history, 4, 400);
  assert.equal(trimmed.length, 4);
  assert.equal(trimmed[0].content.startsWith('msg-6-'), true);
  assert.equal(trimmed[0].content.length, 403);

  const formatted = formatCompactArenaContext({
    problemTitle: '049. Calculate sum and average',
    difficulty: 'EASY',
    language: 'cpp17',
    code: 'cout << float(s/n, 2);',
    compilerError: '<source>:14:31: error: expression list treated as compound expression',
    activeTestCase: { name: 'Case 1', input: '5\n1 2 3 4 5', expectedOutput: '15\n3.00' },
  });
  assert.ok(formatted.indexOf('Problem:') < formatted.indexOf('Editor Code'));
  assert.ok(formatted.indexOf('Editor Code') < formatted.indexOf('Compiler / Runtime Error:'));
  assert.ok(formatted.indexOf('Compiler / Runtime Error:') < formatted.indexOf('Active Testcase:'));
});

test('04. Voice audio is OFF by default and never auto-starts mic after text responses', () => {
  const ctx = read('src/features/analytics/context/SmartAgentSessionContext.tsx');
  assert.ok(!ctx.includes('useState(true);\n  const [inputVal'), 'isVoiceMode must not default to true');
  assert.ok(ctx.includes("sessionStorage.getItem('bce:agent:audioEnabled') === '1'"));
  assert.ok(!ctx.includes('startVoiceListening();\n              }'), 'Must not auto-start mic after text reply');
  assert.ok(ctx.includes('/api/ai/agent-chat'));
});

test('05. Cursor overlay uses GPU translate3d, Debuggerzz green palette, and stops when idle/closed', () => {
  const cursor = read('src/features/analytics/components/AgentInteractionCursor.tsx');
  const visualState = read('src/lib/ai/agent-visual-state.ts');
  assert.ok(cursor.includes('translate3d('));
  assert.ok(!cursor.includes("addEventListener('scroll'"));
  assert.ok(!cursor.includes('#06b6d4'), 'Cyan cursor color should be replaced with Debuggerzz green');
  assert.ok(cursor.includes("if (state === 'idle' || state === 'resolving') return null;"));
  assert.ok(!visualState.includes("setAgentVisualState('scanning', { message: 'Agent active' })"));
});

test('06. Streaming route, GroqProvider, and CodeEditor snapshot meet security and latency rules', () => {
  const streamRoute = read('src/app/api/ai/agent-chat/route.ts');
  const groq = read('src/lib/ai/providers/GroqProvider.ts');
  const editor = read('src/features/code-arena/components/CodeEditor.tsx');
  const controller = read('src/lib/ai/agent-controller.ts');

  assert.match(streamRoute, /assertActiveBattleAiAllowed/);
  assert.match(streamRoute, /checkRateLimit/);
  assert.match(streamRoute, /streamTextResponse/);
  assert.ok(groq.includes('streamTextResponse'));
  assert.ok(!groq.includes('mixtral-8x7b-32768'));
  assert.ok(!groq.includes('llama3-70b-8192'));
  assert.ok(editor.includes('__debuggerzzGetArenaContext'));
  assert.ok(controller.includes('isCodingOrDebuggingQuery'));
});

