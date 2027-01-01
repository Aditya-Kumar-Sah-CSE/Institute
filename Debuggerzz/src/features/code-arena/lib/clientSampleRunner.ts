'use client';

import type { NormalizedExecutionResult, ProblemSignature } from '../types';
import { hasMainFunction, inferSignatureFromCode, wrapCodeWithHarness, detectUnsupportedManualHarness } from '../harness';
import { validateContract, type ExecutionCapturedState } from './contractValidator';

const WORKER_SCRIPT_URL = '/workers/js-sandbox.worker.js';
const DEFAULT_CLIENT_TIMEOUT_MS = 800;

export interface ClientSyntaxCheckResult {
  valid: boolean;
  error?: string;
}

/**
 * Fast synchronous pre-flight validation before any client or server run.
 * Catches empty code and obvious unmatched delimiters across C-family & JS languages.
 */
export function validateClientSyntax(code: string, language: string): ClientSyntaxCheckResult {
  if (!code || !code.trim()) {
    return { valid: false, error: 'Source code is empty. Please write a solution before running.' };
  }

  const lang = (language || '').toLowerCase();
  if (lang === 'python' || lang === 'python3' || lang === 'py') {
    return { valid: true };
  }

  // Lightweight delimiter balance check ignoring quotes and line/block comments
  const stack: string[] = [];
  const pairs: Record<string, string> = { ')': '(', '}': '{', ']': '[' };
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    const prev = code[i - 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && prev !== '\\') inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && prev !== '\\') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === '`' && prev !== '\\') inTemplate = false;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === '`' && (lang === 'javascript' || lang === 'js')) {
      inTemplate = true;
      continue;
    }

    if (ch === '(' || ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === ')' || ch === '}' || ch === ']') {
      const top = stack.pop();
      if (top !== pairs[ch]) {
        return {
          valid: false,
          error: `Syntax check: unexpected closing '${ch}'. Please verify matching brackets/braces.`,
        };
      }
    }
  }

  if (stack.length > 0) {
    return {
      valid: false,
      error: `Syntax check: unclosed '${stack[stack.length - 1]}'. Please close all brackets/braces.`,
    };
  }

  return { valid: true };
}

export function canRunInClientJsWorker(language: string): boolean {
  const lang = (language || '').toLowerCase();
  return lang === 'javascript' || lang === 'js';
}

export interface ClientWorkerRunResult extends NormalizedExecutionResult {
  executionSource: 'client_worker';
}

/**
 * Runs untrusted JS inside a fresh ephemeral Web Worker with hard wall-clock termination.
 * Always terminates the worker immediately on completion, error, or timeout.
 * Non-authoritative: never use this output for final grades, XP, or contest rankings.
 */
export function runJsInClientWorker(opts: {
  code: string;
  stdin?: string;
  timeoutMs?: number;
  validateOnly?: boolean;
}): Promise<ClientWorkerRunResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_CLIENT_TIMEOUT_MS;
  const startMs = performance.now();

  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return Promise.resolve({
      status: 'SYSTEM_ERROR',
      stdout: '',
      stderr: 'Browser Web Worker is unavailable in this environment.',
      compileStdout: '',
      compileStderr: '',
      exitCode: null,
      signal: null,
      executionTimeMs: null,
      memoryUsedMb: null,
      message: 'Web Worker unavailable.',
      executionSource: 'client_worker',
    });
  }

  return new Promise<ClientWorkerRunResult>((resolve) => {
    let settled = false;
    let worker: Worker | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // Worker already terminated
        }
        worker = null;
      }
    };

    const finish = (res: ClientWorkerRunResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(res);
    };

    try {
      worker = new Worker(WORKER_SCRIPT_URL);
    } catch (err: any) {
      finish({
        status: 'SYSTEM_ERROR',
        stdout: '',
        stderr: err?.message || 'Failed to spawn browser worker.',
        compileStdout: '',
        compileStderr: '',
        exitCode: null,
        signal: null,
        executionTimeMs: null,
        memoryUsedMb: null,
        message: 'Could not start isolated browser sandbox.',
        executionSource: 'client_worker',
      });
      return;
    }

    timer = setTimeout(() => {
      finish({
        status: 'TIME_LIMIT_EXCEEDED',
        stdout: '',
        stderr: `Execution timed out after ${timeoutMs}ms (infinite loop or excessive work terminated).`,
        compileStdout: '',
        compileStderr: '',
        exitCode: 124,
        signal: 'SIGKILL',
        executionTimeMs: timeoutMs,
        memoryUsedMb: null,
        message: `Time Limit Exceeded (${timeoutMs}ms) — Worker terminated.`,
        executionSource: 'client_worker',
      });
    }, timeoutMs);

    worker.onmessage = (ev: MessageEvent) => {
      const data = ev.data || {};
      const elapsed = Math.max(1, Math.round(performance.now() - startMs));
      finish({
        status: data.status || 'RUNTIME_ERROR',
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        compileStdout: '',
        compileStderr: data.compileStderr || '',
        exitCode: typeof data.exitCode === 'number' ? data.exitCode : null,
        signal: null,
        executionTimeMs: typeof data.executionTimeMs === 'number' ? data.executionTimeMs : elapsed,
        memoryUsedMb: null,
        message: data.message || 'Client sandbox run finished (non-authoritative).',
        executionSource: 'client_worker',
      });
    };

    worker.onerror = (err) => {
      finish({
        status: 'RUNTIME_ERROR',
        stdout: '',
        stderr: err?.message || 'Worker execution error.',
        compileStdout: '',
        compileStderr: '',
        exitCode: 1,
        signal: null,
        executionTimeMs: Math.max(1, Math.round(performance.now() - startMs)),
        memoryUsedMb: null,
        message: 'Browser sandbox error.',
        executionSource: 'client_worker',
      });
    };

    worker.postMessage({
      code: opts.code,
      stdin: opts.stdin || '',
      validateOnly: Boolean(opts.validateOnly),
    });
  });
}

function parseHarnessCapturedState(stdout: string): ExecutionCapturedState {
  if (!stdout) return { returnValue: '', afterState: {}, rawStdout: '' };
  const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === 'object' && ('ret' in parsed || 'params' in parsed)) {
          return {
            returnValue: parsed.ret,
            afterState: parsed.params || {},
            rawStdout: stdout,
          };
        }
      } catch {
        // Not harness JSON
      }
    }
  }
  return { returnValue: stdout.trim(), afterState: {}, rawStdout: stdout };
}

/**
 * Evaluates public sample test cases locally for JavaScript inside isolated Web Workers.
 * Short-circuits on syntax error or first timeout to prevent runaway loops.
 * Non-authoritative preview only — Submit always re-evaluates on the server.
 */
export async function runJsSampleTestsClient(opts: {
  code: string;
  testCases: { input: string; expectedOutput: string }[];
  signature?: ProblemSignature | null;
  timeoutMs?: number;
}): Promise<{
  status: string;
  passedTests: number;
  totalTests: number;
  compilerOutput?: string;
  runtimeOutput: string;
  executionSource: 'client_worker';
}> {
  const { code, testCases, timeoutMs = DEFAULT_CLIENT_TIMEOUT_MS } = opts;
  let runnableCode = code;
  const sig = opts.signature || inferSignatureFromCode(code, 'javascript');
  if (sig && !hasMainFunction(code, 'javascript')) {
    const unsupportedManual = detectUnsupportedManualHarness(code, sig, 'javascript');
    if (unsupportedManual) {
      return {
        status: 'COMPILATION_ERROR',
        passedTests: 0,
        totalTests: testCases.length,
        compilerOutput: unsupportedManual.message,
        runtimeOutput: JSON.stringify([
          {
            status: 'COMPILATION_ERROR',
            input: testCases[0]?.input ?? '',
            expectedOutput: testCases[0]?.expectedOutput ?? '',
            actualOutput: '',
            passed: false,
            stderr: unsupportedManual.message,
          },
        ]),
        executionSource: 'client_worker',
      };
    }
    runnableCode = wrapCodeWithHarness(code, sig, 'javascript');
  }

  // Run syntax + first sample test first; bail immediately on syntax error or TLE
  const results: any[] = [];
  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const res = await runJsInClientWorker({ code: runnableCode, stdin: tc.input, timeoutMs });

    if (res.status === 'COMPILATION_ERROR') {
      return {
        status: 'COMPILATION_ERROR',
        passedTests: 0,
        totalTests: testCases.length,
        compilerOutput: res.compileStderr || res.stderr,
        runtimeOutput: JSON.stringify([
          {
            status: 'COMPILATION_ERROR',
            input: tc.input,
            expectedOutput: tc.expectedOutput,
            actualOutput: '',
            passed: false,
            stderr: res.compileStderr || res.stderr,
          },
        ]),
        executionSource: 'client_worker',
      };
    }

    if (res.status === 'TIME_LIMIT_EXCEEDED') {
      results.push({
        status: 'TIME_LIMIT_EXCEEDED',
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        actualOutput: res.stdout,
        passed: false,
        stderr: res.stderr,
        executionTimeMs: res.executionTimeMs,
      });
      return {
        status: 'TIME_LIMIT_EXCEEDED',
        passedTests: results.filter((r) => r.passed).length,
        totalTests: testCases.length,
        compilerOutput: res.stderr,
        runtimeOutput: JSON.stringify(results),
        executionSource: 'client_worker',
      };
    }

    if (res.status === 'RUNTIME_ERROR' || res.status === 'SYSTEM_ERROR') {
      results.push({
        status: res.status,
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        actualOutput: res.stdout,
        passed: false,
        stderr: res.stderr,
        executionTimeMs: res.executionTimeMs,
      });
      continue;
    }

    const captured = parseHarnessCapturedState(res.stdout);
    if (!tc.expectedOutput || !tc.expectedOutput.trim()) {
      const actualVal =
        captured.returnValue !== undefined
          ? typeof captured.returnValue === 'object'
            ? JSON.stringify(captured.returnValue)
            : String(captured.returnValue)
          : res.stdout.trim();
      results.push({
        status: 'PASSED',
        input: tc.input,
        expectedOutput: '',
        actualOutput: actualVal,
        passed: true,
        executionTimeMs: res.executionTimeMs,
      });
      continue;
    }

    const validation = validateContract(sig, captured, tc.expectedOutput);
    results.push({
      status: validation.passed ? 'PASSED' : 'WRONG_ANSWER',
      input: tc.input,
      expectedOutput: validation.expectedFormatted,
      actualOutput: validation.actualFormatted,
      passed: validation.passed,
      mismatchInfo: validation.passed ? undefined : validation.mismatchInfo,
      executionTimeMs: res.executionTimeMs,
    });
  }

  const statuses = results.map((r) => r.status);
  let overallStatus = 'ACCEPTED';
  if (statuses.includes('SYSTEM_ERROR')) overallStatus = 'SYSTEM_ERROR';
  else if (statuses.includes('TIME_LIMIT_EXCEEDED')) overallStatus = 'TIME_LIMIT_EXCEEDED';
  else if (statuses.includes('RUNTIME_ERROR')) overallStatus = 'RUNTIME_ERROR';
  else if (statuses.includes('WRONG_ANSWER')) overallStatus = 'WRONG_ANSWER';

  return {
    status: overallStatus,
    passedTests: results.filter((r) => r.passed).length,
    totalTests: testCases.length,
    compilerOutput: results.map((r) => r.stderr).filter(Boolean).join('\n') || undefined,
    runtimeOutput: JSON.stringify(results),
    executionSource: 'client_worker',
  };
}

