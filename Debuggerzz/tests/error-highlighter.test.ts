/**
 * tests/error-highlighter.test.ts
 * Run with: node --test tests/error-highlighter.test.ts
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

const {
  parseCompilerDiagnostics,
  parseErrorLine,
  remapDiagnosticsLineNumbers,
  highlightErrorInMonaco,
} = await import('../src/features/code-arena/lib/errorHighlighter');

const { wrapCodeWithHarness, computeUserCodeLineOffset } = await import('../src/features/code-arena/harness');

// Exact Combination Sum IV code from the reported bug screenshot (18 lines)
const COMBINATION_SUM_IV_CODE = [
  'class Solution {',                                      // 1
  'public:',                                               // 2
  '    int n;',                                            // 3
  '    int t[201][1001];',                                 // 4
  '    int solve(int idx,vector<int>& nums,int target){',  // 5
  '        if(target ==0)return 1;',                       // 6
  '        if(idx>=n || target<0)return 0;',               // 7
  '    if(t[idx][target] != -1) return t[idx][target];',   // 8
  '        int take_idx = solve(0,nums,target - nums[idx]);', // 9
  '        int re_idx = solve(idx+1,nums,target);',        // 10
  '',                                                      // 11
  '        return t[idx][target] = take_idx + re_idx;',    // 12
  '    }',                                                 // 13
  '    int combinationSum4(vector<int>& nums, int target) {', // 14
  '        int n = nums.size();',                          // 15
  '        return solve(0,nums,target)',                   // 16 (missing ;)
  '    }',                                                 // 17
  '};',                                                    // 18
].join('\n');

function createMockMonaco(codeText: string) {
  const lines = codeText.split('\n');
  let lastMarkers: any[] = [];
  let currentDecorations: string[] = [];
  let revealedLine: number | null = null;

  const model = {
    getLineCount: () => lines.length,
    getLineContent: (lineNumber: number) => lines[lineNumber - 1] ?? '',
    getWordAtPosition: ({ lineNumber, column }: { lineNumber: number; column: number }) => {
      const text = lines[lineNumber - 1] ?? '';
      if (column < 1 || column > text.length) return null;
      if (!/[A-Za-z0-9_]/.test(text[column - 1])) return null;
      let start = column - 1;
      let end = column - 1;
      while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1])) start--;
      while (end < text.length && /[A-Za-z0-9_]/.test(text[end])) end++;
      return { word: text.slice(start, end), startColumn: start + 1, endColumn: end + 1 };
    },
  };

  const editor = {
    getModel: () => model,
    deltaDecorations: (_old: string[], next: any[]) => {
      currentDecorations = next.map((d, i) => `dec-${i}:${d.range.startLineNumber}`);
      return currentDecorations;
    },
    revealLineInCenterIfOutsideViewport: (lineNumber: number) => {
      revealedLine = lineNumber;
    },
  };

  const monaco = {
    MarkerSeverity: { Info: 2, Warning: 4, Error: 8 },
    Range: class {
      startLineNumber: number;
      startColumn: number;
      endLineNumber: number;
      endColumn: number;
      constructor(sl: number, sc: number, el: number, ec: number) {
        this.startLineNumber = sl;
        this.startColumn = sc;
        this.endLineNumber = el;
        this.endColumn = ec;
      }
    },
    editor: {
      setModelMarkers: (_model: any, _owner: string, markers: any[]) => {
        lastMarkers = markers;
      },
    },
  };

  return {
    editor,
    monaco,
    getMarkers: () => lastMarkers,
    getDecorations: () => currentDecorations,
    getRevealedLine: () => revealedLine,
  };
}

test('screenshot regression: <source>:750:5 NEVER confuses column 5 for line number or modulo-wraps', () => {
  const err = [
    "<source>: In member function 'int Solution::combinationSum4(std::vector<int>&, int)':",
    "<source>:750:5: error: expected ';' before '}' token",
    '  750 |     }',
    '      |     ^',
  ].join('\n');

  // Without a lineOffset, 750 > 18 and "}" matches two lines (13 and 17), so parser MUST refuse to guess.
  const withoutOffset = parseCompilerDiagnostics(err, COMBINATION_SUM_IV_CODE);
  assert.equal(withoutOffset.length, 0);

  // With exact wrapper offset (733), line 750 maps directly to line 17, column 5, with hint pointing to line 16.
  const withOffset = parseCompilerDiagnostics(err, COMBINATION_SUM_IV_CODE, { lineOffset: 733 });
  assert.equal(withOffset.length, 1);
  assert.equal(withOffset[0].filename, '<source>');
  assert.equal(withOffset[0].rawLine, 750);
  assert.equal(withOffset[0].lineNumber, 17);
  assert.equal(withOffset[0].columnNumber, 5);
  assert.equal(withOffset[0].severity, 'error');
  assert.equal(withOffset[0].message, "expected ';' before '}' token");
  assert.match(withOffset[0].hint || '', /line 16/i);
});

test('missing semicolon with #line-mapped solution.cpp keeps marker on closing brace line and adds hint', () => {
  const err = [
    "solution.cpp: In member function 'int Solution::combinationSum4(std::vector<int>&, int)':",
    "solution.cpp:17:5: error: expected ';' before '}' token",
    '   17 |     }',
    '      |     ^',
  ].join('\n');

  const mock = createMockMonaco(COMBINATION_SUM_IV_CODE);
  const decorationsRef = { current: [] as string[] };
  highlightErrorInMonaco(mock.editor, mock.monaco, err, COMBINATION_SUM_IV_CODE, decorationsRef);

  const markers = mock.getMarkers();
  assert.equal(markers.length, 1);
  assert.equal(markers[0].startLineNumber, 17);
  assert.equal(markers[0].startColumn, 5);
  assert.equal(markers[0].endLineNumber, 17);
  assert.equal(markers[0].endColumn, 6);
  assert.match(markers[0].message, /expected ';' before '}' token/);
  assert.match(markers[0].message, /Hint: Check line 16 for a missing ';'/);
  assert.deepEqual(decorationsRef.current, ['dec-0:17']);
  assert.equal(mock.getRevealedLine(), 17);
});

test('missing closing bracket, undefined variable, and invalid function declaration map accurately', () => {
  const undefinedCode = [
    'class Solution {',
    'public:',
    '    int f() {',
    '        return unknownVar;',
    '    }',
    '};',
  ].join('\n');

  const undefErr = "file.cpp:4:16: error: 'unknownVar' was not declared in this scope";
  const mock = createMockMonaco(undefinedCode);
  const decorationsRef = { current: [] as string[] };
  highlightErrorInMonaco(mock.editor, mock.monaco, undefErr, undefinedCode, decorationsRef);

  assert.equal(mock.getMarkers().length, 1);
  assert.equal(mock.getMarkers()[0].startLineNumber, 4);
  assert.equal(mock.getMarkers()[0].startColumn, 16);
  assert.equal(mock.getMarkers()[0].endColumn, 26); // underlines exact token "unknownVar"

  const missingBraceErr = "solution.cpp:6:2: error: expected '}' at end of input";
  const parsedBrace = parseErrorLine(missingBraceErr, undefinedCode);
  assert.ok(parsedBrace);
  assert.equal(parsedBrace.lineNumber, 6);
  assert.equal(parsedBrace.columnNumber, 2);

  const invalidFnCode = [
    'class Solution {',
    'public:',
    '    innt broken(int x) {',
    '        return x;',
    '    }',
    '};',
  ].join('\n');
  const invalidFnErr = "C:\\tmp\\solution.cpp:3:5: error: 'innt' does not name a type; did you mean 'int'?";
  const parsedFn = parseCompilerDiagnostics(invalidFnErr, invalidFnCode);
  assert.equal(parsedFn.length, 1);
  assert.equal(parsedFn[0].filename, 'C:\\tmp\\solution.cpp');
  assert.equal(parsedFn[0].lineNumber, 3);
  assert.equal(parsedFn[0].columnNumber, 5);
});

test('multiple compiler errors and warnings render independently while skipping notes', () => {
  const multiCode = [
    'class Solution {',
    'public:',
    '    int calc(int a, int b) {',
    '        int unused = 10;',
    '        int x = undeclaredOne;',
    '        int y = undeclaredTwo;',
    '        return x + y',
    '    }',
    '};',
  ].join('\n');

  const multiErr = [
    "solution.cpp:4:13: warning: unused variable 'unused' [-Wunused-variable]",
    "solution.cpp:5:17: error: 'undeclaredOne' was not declared in this scope",
    "solution.cpp:5:17: note: suggested alternative: 'declaredOne'",
    "solution.cpp:6:17: error: 'undeclaredTwo' was not declared in this scope",
    "solution.cpp:8:5: error: expected ';' before '}' token",
  ].join('\n');

  const mock = createMockMonaco(multiCode);
  const decorationsRef = { current: [] as string[] };
  highlightErrorInMonaco(mock.editor, mock.monaco, multiErr, multiCode, decorationsRef);

  const markers = mock.getMarkers();
  assert.equal(markers.length, 4); // 1 warning + 3 errors, note skipped
  assert.equal(markers[0].startLineNumber, 4);
  assert.equal(markers[0].severity, mock.monaco.MarkerSeverity.Warning);
  assert.equal(markers[1].startLineNumber, 5);
  assert.equal(markers[1].severity, mock.monaco.MarkerSeverity.Error);
  assert.equal(markers[2].startLineNumber, 6);
  assert.equal(markers[3].startLineNumber, 8);
  assert.match(markers[3].message, /line 7/);
  // Line highlights/gutter dots apply only to unique error lines
  assert.deepEqual(decorationsRef.current, ['dec-0:5', 'dec-1:6', 'dec-2:8']);
  assert.equal(mock.getRevealedLine(), 5);
});

test('multiline code, first line, and last line errors highlight exact positions', () => {
  const code = [
    'clas Solution {',
    'public:',
    '    int add(int a,',
    '            int b,',
    '            int c) {',
    '        return a +',
    '               missingVar +',
    '               c;',
    '    }',
    '}',
  ].join('\n');

  const err = [
    "solution.cpp:1:1: error: 'clas' does not name a type",
    "solution.cpp:7:16: error: 'missingVar' was not declared in this scope",
    "solution.cpp:10:2: error: expected ';' after class definition",
  ].join('\n');

  const diags = parseCompilerDiagnostics(err, code);
  assert.equal(diags.length, 3);
  assert.equal(diags[0].lineNumber, 1);
  assert.equal(diags[0].columnNumber, 1);
  assert.equal(diags[1].lineNumber, 7);
  assert.equal(diags[1].columnNumber, 16);
  assert.equal(diags[2].lineNumber, 10);
  assert.equal(diags[2].columnNumber, 2);
});

test('C++ / C harnesses emit #line 1 and skip harness.cpp diagnostics', () => {
  const cppSig = {
    name: 'combinationSum4',
    params: [
      { name: 'nums', type: 'integer[]' },
      { name: 'target', type: 'integer' },
    ],
    return: { type: 'integer' },
  };
  const wrappedCpp = wrapCodeWithHarness(COMBINATION_SUM_IV_CODE, cppSig, 'cpp17');
  assert.match(wrappedCpp, /#line 1 "solution\.cpp"\nclass Solution \{/);
  assert.match(wrappedCpp, /#line 10000 "harness\.cpp"/);
  assert.equal(computeUserCodeLineOffset(wrappedCpp, COMBINATION_SUM_IV_CODE), 0);

  // Harness error must NOT highlight a random line inside student code
  const harnessOnlyErr = "harness.cpp:10005:24: error: 'class Solution' has no member named 'combinationSum4'";
  assert.equal(parseCompilerDiagnostics(harnessOnlyErr, COMBINATION_SUM_IV_CODE).length, 0);

  const fbvSig = {
    name: 'firstBadVersion',
    manual: true,
    params: [
      { name: 'n', type: 'integer' },
      { name: 'bad', type: 'integer' },
    ],
    return: { type: 'integer' },
  };
  const cCode = 'int firstBadVersion(int n) {\n    return n;\n}';
  const wrappedC = wrapCodeWithHarness(cCode, fbvSig, 'c');
  assert.match(wrappedC, /#line 1 "solution\.c"\nint firstBadVersion/);
  assert.match(wrappedC, /#line 10000 "harness\.c"/);
  assert.equal(computeUserCodeLineOffset(wrappedC, cCode), 0);

  const cppFbv = 'class Solution {\npublic:\n    int firstBadVersion(int n) { return n; }\n};';
  const wrappedCppFbv = wrapCodeWithHarness(cppFbv, fbvSig, 'cpp17');
  assert.match(wrappedCppFbv, /#line 1 "solution\.cpp"\nclass Solution/);
  assert.match(wrappedCppFbv, /#line 10000 "harness\.cpp"/);
  assert.equal(computeUserCodeLineOffset(wrappedCppFbv, cppFbv), 0);
});

test('Python and JS wrappers compute exact lineOffset and remap diagnostics cleanly', () => {
  const pyCode = [
    'class Solution:',
    '    def twoSum(self, nums, target):',
    '        return missing_var',
  ].join('\n');
  const twoSumSig = {
    name: 'twoSum',
    params: [
      { name: 'nums', type: 'integer[]' },
      { name: 'target', type: 'integer' },
    ],
    return: { type: 'integer[]' },
  };
  const wrappedPy = wrapCodeWithHarness(pyCode, twoSumSig, 'python');
  const pyOffset = computeUserCodeLineOffset(wrappedPy, pyCode);
  assert.ok(pyOffset > 0);
  const pyLines = wrappedPy.split('\n');
  assert.equal(pyLines[pyOffset], 'class Solution:');

  const rawPyErr = [
    'Traceback (most recent call last):',
    `  File "solution.py", line ${pyOffset + 3}, in twoSum`,
    '    return missing_var',
    "NameError: name 'missing_var' is not defined",
  ].join('\n');
  const remappedPy = remapDiagnosticsLineNumbers(rawPyErr, pyOffset, pyCode.split('\n').length);
  assert.match(remappedPy, /line 3, in twoSum/);
  const parsedPy = parseCompilerDiagnostics(remappedPy, pyCode);
  assert.equal(parsedPy.length, 1);
  assert.equal(parsedPy[0].lineNumber, 3);
  assert.match(parsedPy[0].message, /NameError/);

  const jsCode = [
    'class Solution {',
    '    twoSum(nums, target) {',
    '        return nope;',
    '    }',
    '}',
  ].join('\n');
  const wrappedJs = wrapCodeWithHarness(jsCode, twoSumSig, 'javascript');
  const jsOffset = computeUserCodeLineOffset(wrappedJs, jsCode);
  assert.ok(jsOffset > 0);
  assert.equal(wrappedJs.split('\n')[jsOffset], 'class Solution {');

  const rawJsErr = [
    'ReferenceError: nope is not defined',
    `    at Solution.twoSum (/tmp/solution.js:${jsOffset + 3}:16)`,
  ].join('\n');
  const remappedJs = remapDiagnosticsLineNumbers(rawJsErr, jsOffset, jsCode.split('\n').length);
  assert.match(remappedJs, /\/tmp\/solution\.js:3:16/);
  const parsedJs = parseCompilerDiagnostics(remappedJs, jsCode);
  assert.equal(parsedJs.length, 1);
  assert.equal(parsedJs[0].lineNumber, 3);
  assert.equal(parsedJs[0].columnNumber, 16);

  // Java First Bad Version offset still matches even after `public class Solution` -> `class Solution`
  const javaCode = [
    'public class Solution extends VersionControl {',
    '    public int firstBadVersion(int n) {',
    '        return badVar;',
    '    }',
    '}',
  ].join('\n');
  const fbvSig = {
    name: 'firstBadVersion',
    manual: true,
    params: [
      { name: 'n', type: 'integer' },
      { name: 'bad', type: 'integer' },
    ],
    return: { type: 'integer' },
  };
  const wrappedJava = wrapCodeWithHarness(javaCode, fbvSig, 'java');
  const javaOffset = computeUserCodeLineOffset(wrappedJava, javaCode);
  assert.ok(javaOffset > 0);
  assert.equal(wrappedJava.split('\n')[javaOffset], 'class Solution extends VersionControl {');
});

test('highlightErrorInMonaco clears stale markers and decorations when error clears', () => {
  const mock = createMockMonaco(COMBINATION_SUM_IV_CODE);
  const decorationsRef = { current: [] as string[] };
  highlightErrorInMonaco(
    mock.editor,
    mock.monaco,
    "solution.cpp:17:5: error: expected ';' before '}' token",
    COMBINATION_SUM_IV_CODE,
    decorationsRef
  );
  assert.equal(mock.getMarkers().length, 1);
  assert.equal(decorationsRef.current.length, 1);

  highlightErrorInMonaco(mock.editor, mock.monaco, null, COMBINATION_SUM_IV_CODE, decorationsRef);
  assert.equal(mock.getMarkers().length, 0);
  assert.equal(decorationsRef.current.length, 0);
});

