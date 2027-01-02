import type { CodeExecutionRequest, CodeExecutionResult, SubmissionStatus, ProblemSignature } from './types';
import { wrapCodeWithHarness, hasMainFunction, detectUnsupportedManualHarness, computeUserCodeLineOffset } from './harness';
import { validateContract, ExecutionCapturedState } from './lib/contractValidator';
import { executeCodeResiliently } from './execution-engine';
import { remapDiagnosticsLineNumbers } from './lib/errorHighlighter';

const WANDBOX_COMPILERS: Record<string, string> = {
  cpp17: 'gcc-13.2.0',
  cpp: 'gcc-13.2.0',
  c: 'gcc-13.2.0-c',
  java: 'openjdk-jdk-21+35',
  python: 'cpython-3.13.18',
  python3: 'cpython-3.13.18',
  javascript: 'nodejs-20.17.0',
  js: 'nodejs-20.17.0',
};

// 5-minute TTL Server Metadata Cache for Problem Signatures & Testcases
interface CacheItem<T> {
  data: T;
  timestamp: number;
}
const CACHE_TTL_MS = 5 * 60 * 1000;
const signatureCache = new Map<string, CacheItem<any>>();
const hiddenTestsCache = new Map<string, CacheItem<any[]>>();

export function getCachedProblemSignature(problemId: string): any | null {
  const cached = signatureCache.get(problemId);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }
  return null;
}

export function setCachedProblemSignature(problemId: string, signature: any) {
  signatureCache.set(problemId, { data: signature, timestamp: Date.now() });
}

export function getCachedHiddenTests(problemId: string): any[] | null {
  const cached = hiddenTestsCache.get(problemId);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }
  return null;
}

export function setCachedHiddenTests(problemId: string, tests: any[]) {
  hiddenTestsCache.set(problemId, { data: tests, timestamp: Date.now() });
}

function parseHarnessCapturedState(stdout: string): ExecutionCapturedState {
  if (!stdout) {
    return { returnValue: '', afterState: {}, rawStdout: '' };
  }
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
      } catch {}
    }
  }
  return {
    returnValue: stdout.trim(),
    afterState: {},
    rawStdout: stdout,
  };
}

export interface SingleTestResult {
  status: 'PASSED' | 'WRONG_ANSWER' | 'RUNTIME_ERROR' | 'COMPILATION_ERROR' | 'TIME_LIMIT_EXCEEDED' | 'SYSTEM_ERROR';
  input: string;
  expectedOutput: string;
  actualOutput: string;
  passed: boolean;
  mismatchInfo?: string;
  stderr?: string;
  executionTimeMs?: number | null;
  memoryUsedMb?: number | null;
}

async function runSingleTestCase(
  compiler: string,
  code: string,
  input: string,
  expected: string,
  language: string,
  signature?: ProblemSignature | null
): Promise<SingleTestResult> {
  try {
    const execRes = await executeCodeResiliently({
      language,
      code,
      stdin: input,
    });

    // 1. Compilation Error
    if (execRes.status === 'COMPILATION_ERROR') {
      return {
        status: 'COMPILATION_ERROR',
        input,
        expectedOutput: expected,
        actualOutput: '',
        passed: false,
        stderr: execRes.compileStderr || execRes.stderr,
      };
    }
    // 2. Time Limit Exceeded
    if (execRes.status === 'TIME_LIMIT_EXCEEDED') {
      return {
        status: 'TIME_LIMIT_EXCEEDED',
        input,
        expectedOutput: expected,
        actualOutput: execRes.stdout,
        passed: false,
        stderr: execRes.stderr || 'Time Limit Exceeded',
      };
    }
    // 3. System Error (infrastructure failure — excluded from wrong-attempt penalty)
    if (execRes.status === 'SYSTEM_ERROR') {
      return {
        status: 'SYSTEM_ERROR',
        input,
        expectedOutput: expected,
        actualOutput: execRes.stdout,
        passed: false,
        stderr: execRes.stderr || execRes.message || 'Execution server unavailable',
        executionTimeMs: execRes.executionTimeMs ?? null,
        memoryUsedMb: execRes.memoryUsedMb ?? null,
      };
    }
    // 4. Runtime Error
    if (execRes.status === 'RUNTIME_ERROR' || (execRes.exitCode !== null && execRes.exitCode !== 0)) {
      return {
        status: 'RUNTIME_ERROR',
        input,
        expectedOutput: expected,
        actualOutput: execRes.stdout,
        passed: false,
        stderr: execRes.stderr || execRes.message || `Exited with code ${execRes.exitCode}`,
        executionTimeMs: execRes.executionTimeMs ?? null,
        memoryUsedMb: execRes.memoryUsedMb ?? null,
      };
    }

    // 5. Universal Output Contract Validation
    const capturedState = parseHarnessCapturedState(execRes.stdout);

    // If expected output is omitted/empty (e.g. custom testcase or raw input), treat successful execution as PASSED
    if (!expected || !expected.trim()) {
      const actualVal = capturedState?.returnValue !== undefined
        ? (typeof capturedState.returnValue === 'object' ? JSON.stringify(capturedState.returnValue) : String(capturedState.returnValue))
        : (execRes.stdout?.trim() || '');
      return {
        status: 'PASSED',
        input,
        expectedOutput: '',
        actualOutput: actualVal,
        passed: true,
        executionTimeMs: execRes.executionTimeMs ?? null,
        memoryUsedMb: execRes.memoryUsedMb ?? null,
      };
    }

    const validation = validateContract(signature, capturedState, expected);

    if (validation.passed) {
      return {
        status: 'PASSED',
        input,
        expectedOutput: validation.expectedFormatted,
        actualOutput: validation.actualFormatted,
        passed: true,
        executionTimeMs: execRes.executionTimeMs ?? null,
        memoryUsedMb: execRes.memoryUsedMb ?? null,
      };
    } else {
      return {
        status: 'WRONG_ANSWER',
        input,
        expectedOutput: validation.expectedFormatted,
        actualOutput: validation.actualFormatted,
        passed: false,
        mismatchInfo: validation.mismatchInfo || `Expected ${validation.expectedFormatted}, got ${validation.actualFormatted}`,
        executionTimeMs: execRes.executionTimeMs ?? null,
        memoryUsedMb: execRes.memoryUsedMb ?? null,
      };
    }
  } catch (err: any) {
    return {
      status: 'SYSTEM_ERROR',
      input,
      expectedOutput: expected,
      actualOutput: '',
      passed: false,
      stderr: err?.message || 'Execution request failed',
    };
  }
}

export interface JudgeService {
  execute(request: CodeExecutionRequest): Promise<CodeExecutionResult>;
}

export const judgeService: JudgeService = {
  async execute(request) {
    const startTime = Date.now();
    let { language, sourceCode, testCases, problemId, signature: reqSignature } = request;

    if (!testCases || testCases.length === 0) {
      return {
        status: 'SYSTEM_ERROR',
        passedTests: 0,
        totalTests: 0,
        compilerOutput: 'No test cases configured for evaluation.',
        runtimeOutput: JSON.stringify([]),
      };
    }

    let mode: 'leetcode_function' | 'custom_program' = 'custom_program';
    let signatureLookupTime = 0;
    let signature: ProblemSignature | null = reqSignature || null;

    if (!signature && problemId) {
      const sigStart = Date.now();
      signature = getCachedProblemSignature(problemId);
      if (!signature) {
        try {
          const { createAdminClient } = await import('@/lib/supabase/server');
          const adminClient = await createAdminClient();
          const { data: problem } = await adminClient
            .from('coding_problems')
            .select('signature')
            .eq('id', problemId)
            .single();

          if (problem && problem.signature) {
            signature = problem.signature;
            setCachedProblemSignature(problemId, signature);
          }
        } catch {
          // Normal for local/imported problems
        }
      }
      signatureLookupTime = Date.now() - sigStart;
    }

    // Auto-infer signature if missing and user has no main function (e.g. LeetCode solutions)
    if (!signature) {
      const { inferSignatureFromCode } = await import('./harness');
      signature = inferSignatureFromCode(sourceCode, language);
    }

    const originalStudentCode = sourceCode;
    let userLineOffset = 0;
    const totalUserLines = originalStudentCode.split(/\r?\n/).length;

    if (signature) {
      const userHasMain = hasMainFunction(sourceCode, language);
      if (!userHasMain) {
        const unsupportedManual = detectUnsupportedManualHarness(sourceCode, signature, language);
        if (unsupportedManual) {
          return {
            status: 'COMPILATION_ERROR',
            passedTests: 0,
            totalTests: testCases.length,
            executionTimeMs: 0,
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
          };
        }
        mode = 'leetcode_function';
        sourceCode = wrapCodeWithHarness(sourceCode, signature, language);
        userLineOffset = computeUserCodeLineOffset(sourceCode, originalStudentCode);
      }
    }

    const remapIfNeeded = (res: SingleTestResult): SingleTestResult => {
      if (
        userLineOffset > 0 &&
        res.stderr &&
        (res.status === 'COMPILATION_ERROR' || res.status === 'RUNTIME_ERROR')
      ) {
        return {
          ...res,
          stderr: remapDiagnosticsLineNumbers(res.stderr, userLineOffset, totalUserLines),
        };
      }
      return res;
    };

    const compiler = WANDBOX_COMPILERS[language] || 'gcc-head';

    // 1. Run the first test case first to verify syntax & compilation.
    // If compilation fails, bail out immediately to save redundant remote compiler invocations!
    const firstResult = remapIfNeeded(
      await runSingleTestCase(
        compiler,
        sourceCode,
        testCases[0].input,
        testCases[0].expectedOutput,
        language,
        signature
      )
    );

    if (
      firstResult.status === 'COMPILATION_ERROR' ||
      firstResult.status === 'SYSTEM_ERROR' ||
      firstResult.status === 'TIME_LIMIT_EXCEEDED'
    ) {
      return {
        status: firstResult.status,
        passedTests: 0,
        totalTests: testCases.length,
        executionTimeMs: firstResult.executionTimeMs ?? undefined,
        compilerOutput: firstResult.stderr,
        runtimeOutput: JSON.stringify([firstResult]),
      };
    }

    // 2. If Test Case 1 compiled and finished within limits, run remaining tests in bounded batches of 5
    const allResults: SingleTestResult[] = [firstResult];
    if (testCases.length > 1) {
      const remaining = testCases.slice(1);
      const batchSize = 5;
      for (let i = 0; i < remaining.length; i += batchSize) {
        const batch = remaining.slice(i, i + batchSize);
        const batchResults = await Promise.all(
          batch.map((tc) =>
            runSingleTestCase(compiler, sourceCode, tc.input, tc.expectedOutput, language, signature).then(remapIfNeeded)
          )
        );
        allResults.push(...batchResults);
      }
    }
    const passedCount = allResults.filter(r => r.status === 'PASSED').length;

    let overallStatus: SubmissionStatus = 'ACCEPTED';
    const statuses = allResults.map(r => r.status);
    
    if (statuses.includes('COMPILATION_ERROR')) {
      overallStatus = 'COMPILATION_ERROR';
    } else if (statuses.includes('SYSTEM_ERROR')) {
      overallStatus = 'SYSTEM_ERROR';
    } else if (statuses.includes('TIME_LIMIT_EXCEEDED')) {
      overallStatus = 'TIME_LIMIT_EXCEEDED';
    } else if (statuses.includes('RUNTIME_ERROR')) {
      overallStatus = 'RUNTIME_ERROR';
    } else if (statuses.includes('WRONG_ANSWER')) {
      overallStatus = 'WRONG_ANSWER';
    }

    const totalTime = Date.now() - startTime;
    const maxExecTime = allResults.reduce((max, r) => Math.max(max, Number(r.executionTimeMs || 0)), 0);
    const maxMem = allResults.reduce((max, r) => Math.max(max, Number(r.memoryUsedMb || 0)), 0);
    if (process.env.NODE_ENV === 'development') {
      console.log(`[CodeArena Perf] Mode: ${mode} (Bounded Batch), SigLookup: ${signatureLookupTime}ms, Total: ${totalTime}ms`);
    }

    return {
      status: overallStatus,
      passedTests: passedCount,
      totalTests: testCases.length,
      executionTimeMs: maxExecTime > 0 ? maxExecTime : totalTime,
      memoryUsedMb: maxMem > 0 ? maxMem : undefined,
      compilerOutput:
        Array.from(new Set(allResults.map(r => (r.stderr || '').trim()).filter(Boolean))).join('\n') || undefined,
      runtimeOutput: JSON.stringify(allResults),
    };
  },
};
