import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  TestcaseItem,
} from '../src/features/code-arena/lib/testcaseVerification';
import type { NormalizedExecutionResult } from '../src/features/code-arena/types';

const {
  evaluateTestcaseOutcome,
  getExecutionErrorMessage,
  isExecutionErrorResult,
  normalizeComparableOutput,
  summarizeTestcaseRuns,
} = (await import(
  new URL('../src/features/code-arena/lib/testcaseVerification.ts', import.meta.url).href
)) as typeof import('../src/features/code-arena/lib/testcaseVerification');

function makeResult(overrides: Partial<NormalizedExecutionResult>): NormalizedExecutionResult {
  return {
    status: 'SUCCESS',
    stdout: '',
    stderr: '',
    compileStdout: '',
    compileStderr: '',
    exitCode: 0,
    signal: null,
    executionTimeMs: 12,
    memoryUsedMb: 2,
    message: null,
    ...overrides,
  };
}

test('01. normalizeComparableOutput normalizes CRLF and trailing whitespace while preserving internal spacing', () => {
  assert.equal(normalizeComparableOutput('Hello   world  \r\n42\t\r\n\n'), 'Hello   world\n42');
  assert.equal(normalizeComparableOutput(''), '');
  assert.equal(normalizeComparableOutput('   \n\t  '), '');
});

test('02. PASS and FAIL comparison handles exact match, whitespace mismatch, and empty actual output', () => {
  const pass = evaluateTestcaseOutcome('1 2\n3', makeResult({ stdout: '1 2  \r\n3\n' }));
  assert.equal(pass.verdict, 'PASS');
  assert.equal(pass.hasExpected, true);

  const failMismatch = evaluateTestcaseOutcome('42', makeResult({ stdout: '41\n' }));
  assert.equal(failMismatch.verdict, 'FAIL');
  assert.equal(failMismatch.actualOutput, '41\n');

  // Empty actual stdout vs non-empty expected output MUST be FAIL (regression fix)
  const failEmptyActual = evaluateTestcaseOutcome('42', makeResult({ stdout: '' }));
  assert.equal(failEmptyActual.verdict, 'FAIL');
  assert.equal(failEmptyActual.actualOutput, '');
});

test('03. Empty expected output does not fabricate PASS or FAIL', () => {
  const emptyExpectedWithOutput = evaluateTestcaseOutcome('', makeResult({ stdout: 'Hello\n' }));
  assert.equal(emptyExpectedWithOutput.verdict, 'EXECUTED');
  assert.equal(emptyExpectedWithOutput.hasExpected, false);
  assert.equal(emptyExpectedWithOutput.actualOutput, 'Hello\n');

  const bothEmpty = evaluateTestcaseOutcome('   ', makeResult({ stdout: '' }));
  assert.equal(bothEmpty.verdict, 'EXECUTED');
  assert.equal(bothEmpty.hasExpected, false);
});

test('04. Compilation error, runtime error, and timeout map to ERROR with real diagnostic message', () => {
  const ce = makeResult({
    status: 'COMPILATION_ERROR',
    compileStderr: "main.cpp:4:5: error: expected ';' before 'return'",
    exitCode: 1,
  });
  assert.equal(isExecutionErrorResult(ce), true);
  const ceEval = evaluateTestcaseOutcome('Hello', ce);
  assert.equal(ceEval.verdict, 'ERROR');
  assert.match(ceEval.errorMessage || '', /expected ';'/);

  const re = makeResult({
    status: 'RUNTIME_ERROR',
    stderr: 'ZeroDivisionError: division by zero',
    exitCode: 1,
  });
  const reEval = evaluateTestcaseOutcome('5', re);
  assert.equal(reEval.verdict, 'ERROR');
  assert.equal(getExecutionErrorMessage(re), 'ZeroDivisionError: division by zero');

  const tle = makeResult({
    status: 'TIME_LIMIT_EXCEEDED',
    message: 'Execution timed out after 25s.',
    exitCode: null,
  });
  const tleEval = evaluateTestcaseOutcome('5', tle);
  assert.equal(tleEval.verdict, 'ERROR');
  assert.equal(tleEval.errorMessage, 'Execution timed out after 25s.');
});

test('05. Multiple test cases summarize Passed, Failed, Errors, and Execution Status accurately', () => {
  const cases: TestcaseItem[] = [
    { id: 1, stdin: '1 2', expectedOutput: '3' },
    { id: 2, stdin: '10 5', expectedOutput: '15' },
    { id: 3, stdin: '0 0', expectedOutput: '0' },
  ];

  // Running state
  const runningSummary = summarizeTestcaseRuns(
    cases,
    { 1: makeResult({ stdout: '3\n' }) },
    2,
    true
  );
  assert.equal(runningSummary.total, 3);
  assert.equal(runningSummary.passed, 1);
  assert.equal(runningSummary.failed, 0);
  assert.equal(runningSummary.executionStatus, 'Running Case 2/3');

  // All passed
  const allPassed = summarizeTestcaseRuns(
    cases,
    {
      1: makeResult({ stdout: '3\n' }),
      2: makeResult({ stdout: '15\n' }),
      3: makeResult({ stdout: '0' }),
    },
    null,
    false
  );
  assert.equal(allPassed.passed, 3);
  assert.equal(allPassed.failed, 0);
  assert.equal(allPassed.errors, 0);
  assert.equal(allPassed.executionStatus, 'All Passed');

  // Mixed pass + fail
  const mixed = summarizeTestcaseRuns(
    cases,
    {
      1: makeResult({ stdout: '3\n' }),
      2: makeResult({ stdout: '99\n' }),
      3: makeResult({ stdout: '0' }),
    },
    null,
    false
  );
  assert.equal(mixed.passed, 2);
  assert.equal(mixed.failed, 1);
  assert.equal(mixed.errors, 0);
  assert.equal(mixed.executionStatus, 'Failed');

  // Compilation error short-circuit
  const compileErr = summarizeTestcaseRuns(
    cases,
    {
      1: makeResult({ status: 'COMPILATION_ERROR', compileStderr: 'syntax error' }),
      2: makeResult({ status: 'COMPILATION_ERROR', compileStderr: 'syntax error' }),
      3: makeResult({ status: 'COMPILATION_ERROR', compileStderr: 'syntax error' }),
    },
    null,
    false
  );
  assert.equal(compileErr.passed, 0);
  assert.equal(compileErr.errors, 3);
  assert.equal(compileErr.executionStatus, 'Compilation Error');
});
