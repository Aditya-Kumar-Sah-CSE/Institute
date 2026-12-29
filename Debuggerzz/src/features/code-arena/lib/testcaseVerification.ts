import type { NormalizedExecutionResult } from '../types';

export interface TestcaseItem {
  id: number;
  stdin: string;
  expectedOutput: string;
}

export type TestcaseVerdict = 'IDLE' | 'RUNNING' | 'EXECUTED' | 'PASS' | 'FAIL' | 'ERROR';

export interface EvaluatedTestcaseOutcome {
  verdict: TestcaseVerdict;
  hasExpected: boolean;
  actualOutput: string;
  errorMessage: string | null;
}

export interface TestcaseRunSummary {
  total: number;
  passed: number;
  failed: number;
  errors: number;
  executedOnly: number;
  executionStatus: string;
}

/**
 * Normalizes line endings and trailing whitespace per line for fair
 * stdout vs expected output comparison without altering internal spacing.
 */
export function normalizeComparableOutput(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .trim();
}

export function isExecutionErrorResult(result: NormalizedExecutionResult | null | undefined): boolean {
  if (!result) return false;
  return (
    result.status === 'COMPILATION_ERROR' ||
    result.status === 'RUNTIME_ERROR' ||
    result.status === 'TIME_LIMIT_EXCEEDED' ||
    result.status === 'MEMORY_LIMIT_EXCEEDED' ||
    result.status === 'SYSTEM_ERROR'
  );
}

export function getExecutionErrorMessage(result: NormalizedExecutionResult): string {
  return (
    result.compileStderr?.trim() ||
    result.stderr?.trim() ||
    result.message?.trim() ||
    result.status.replace(/_/g, ' ')
  );
}

export function evaluateTestcaseOutcome(
  expectedOutput: string,
  result: NormalizedExecutionResult | null | undefined,
  isRunning = false
): EvaluatedTestcaseOutcome {
  if (isRunning) {
    return {
      verdict: 'RUNNING',
      hasExpected: expectedOutput.trim().length > 0,
      actualOutput: '',
      errorMessage: null,
    };
  }

  if (!result) {
    return {
      verdict: 'IDLE',
      hasExpected: expectedOutput.trim().length > 0,
      actualOutput: '',
      errorMessage: null,
    };
  }

  if (isExecutionErrorResult(result)) {
    return {
      verdict: 'ERROR',
      hasExpected: expectedOutput.trim().length > 0,
      actualOutput: result.stdout ?? '',
      errorMessage: getExecutionErrorMessage(result),
    };
  }

  const actualOutput = result.stdout ?? '';
  const hasExpected = expectedOutput.trim().length > 0;
  if (!hasExpected) {
    return {
      verdict: 'EXECUTED',
      hasExpected: false,
      actualOutput,
      errorMessage: null,
    };
  }

  const matched = normalizeComparableOutput(actualOutput) === normalizeComparableOutput(expectedOutput);
  return {
    verdict: matched ? 'PASS' : 'FAIL',
    hasExpected: true,
    actualOutput,
    errorMessage: null,
  };
}

export function summarizeTestcaseRuns(
  testcases: TestcaseItem[],
  resultsById: Record<number, NormalizedExecutionResult | null>,
  runningId: number | null,
  isBatchRunning: boolean
): TestcaseRunSummary {
  let passed = 0;
  let failed = 0;
  let errors = 0;
  let executedOnly = 0;
  let hasCompileErr = false;
  let hasRuntimeErr = false;
  let hasTimeout = false;

  for (const tc of testcases) {
    const res = resultsById[tc.id] ?? null;
    const outcome = evaluateTestcaseOutcome(tc.expectedOutput, res, runningId === tc.id);
    if (outcome.verdict === 'PASS') passed += 1;
    else if (outcome.verdict === 'FAIL') failed += 1;
    else if (outcome.verdict === 'ERROR') {
      errors += 1;
      if (res?.status === 'COMPILATION_ERROR') hasCompileErr = true;
      else if (res?.status === 'TIME_LIMIT_EXCEEDED') hasTimeout = true;
      else hasRuntimeErr = true;
    } else if (outcome.verdict === 'EXECUTED') executedOnly += 1;
  }

  const total = testcases.length;
  const completed = passed + failed + errors + executedOnly;
  let executionStatus = 'Ready';
  if (isBatchRunning) {
    const runningIdx = runningId !== null ? testcases.findIndex((t) => t.id === runningId) : -1;
    executionStatus = runningIdx >= 0 ? `Running Case ${runningIdx + 1}/${total}` : 'Running...';
  } else if (completed === 0) {
    executionStatus = 'Ready';
  } else if (hasCompileErr) {
    executionStatus = 'Compilation Error';
  } else if (hasTimeout && passed === 0 && failed === 0) {
    executionStatus = 'Time Limit Exceeded';
  } else if (errors > 0) {
    executionStatus = hasRuntimeErr ? 'Runtime Error' : 'Execution Error';
  } else if (failed > 0) {
    executionStatus = 'Failed';
  } else if (passed > 0 && executedOnly === 0 && completed === total) {
    executionStatus = 'All Passed';
  } else if (passed > 0) {
    executionStatus = 'Partial Pass';
  } else {
    executionStatus = 'Completed';
  }

  return { total, passed, failed, errors, executedOnly, executionStatus };
}

