import { NextResponse } from 'next/server';
import type { ExecutionStatus, NormalizedExecutionResult } from '@/features/code-arena/types';
import { checkRateLimit } from '@/lib/rate-limit';
import { getCachedProblemSignature, setCachedProblemSignature } from '@/features/code-arena/judge';

export const maxDuration = 60;

export async function POST(request: Request) {
  const reqStart = Date.now();
  try {
    const [{ isFeatureAllowed }, { createClient }] = await Promise.all([
      import('@/lib/feature-flags'),
      import('@/lib/supabase/server'),
    ]);

    const supabase = await createClient();
    const [arenaAllowed, compilerAllowed, { data: { user } }] = await Promise.all([
      isFeatureAllowed('coding_arena'),
      isFeatureAllowed('compiler'),
      supabase.auth.getUser(),
    ]);

    if (!arenaAllowed || !compilerAllowed) {
      return NextResponse.json(
        {
          status: 'SYSTEM_ERROR',
          stdout: '',
          stderr: '',
          compileStdout: '',
          compileStderr: '',
          exitCode: null,
          signal: null,
          executionTimeMs: null,
          memoryUsedMb: null,
          message: 'Coding Arena and Compiler have been disabled globally by the Platform Owner.',
        } as NormalizedExecutionResult,
        { status: 403 }
      );
    }

    if (!user) {
      return NextResponse.json(
        {
          status: 'SYSTEM_ERROR',
          stdout: '',
          stderr: '',
          compileStdout: '',
          compileStderr: '',
          exitCode: null,
          signal: null,
          executionTimeMs: null,
          memoryUsedMb: null,
          message: 'Unauthorized: Authentication required',
        } as NormalizedExecutionResult,
        { status: 401 }
      );
    }

    // Rate limit: 60 compiler executions per minute
    const rl = checkRateLimit(`compiler:${user.id}`, 60, 60000);
    if (!rl.success) {
      return NextResponse.json(
        {
          status: 'SYSTEM_ERROR',
          stdout: '',
          stderr: '',
          compileStdout: '',
          compileStderr: '',
          exitCode: null,
          signal: null,
          executionTimeMs: null,
          memoryUsedMb: null,
          message: rl.error,
        } as NormalizedExecutionResult,
        { status: 429 }
      );
    }

    const { code, language, stdin = '', problemId, testCases, signature: providedSignature, raw = false } = await request.json();

    if (language === 'html') {
      return NextResponse.json({
        status: 'SUCCESS',
        stdout: 'HTML/CSS/React compilation is run directly in the browser sandbox.',
        stderr: '',
        compileStdout: '',
        compileStderr: '',
        exitCode: 0,
        signal: null,
        executionTimeMs: 0,
        memoryUsedMb: 0,
        message: 'Direct HTML rendering',
      } as NormalizedExecutionResult);
    }

    if (!code || typeof code !== 'string') {
      return NextResponse.json(
        {
          status: 'SYSTEM_ERROR',
          stdout: '',
          stderr: '',
          compileStdout: '',
          compileStderr: '',
          exitCode: null,
          signal: null,
          executionTimeMs: null,
          memoryUsedMb: null,
          message: 'Code string is required',
        } as NormalizedExecutionResult,
        { status: 400 }
      );
    }

    if (Buffer.byteLength(code, 'utf8') > 200_000) {
      return NextResponse.json(
        {
          status: 'SYSTEM_ERROR',
          stdout: '',
          stderr: '',
          compileStdout: '',
          compileStderr: '',
          exitCode: null,
          signal: null,
          executionTimeMs: null,
          memoryUsedMb: null,
          message: 'Code exceeds maximum allowed size (200 KB).',
        } as NormalizedExecutionResult,
        { status: 413 }
      );
    }

    if (typeof stdin === 'string' && Buffer.byteLength(stdin, 'utf8') > 64_000) {
      return NextResponse.json(
        {
          status: 'SYSTEM_ERROR',
          stdout: '',
          stderr: '',
          compileStdout: '',
          compileStderr: '',
          exitCode: null,
          signal: null,
          executionTimeMs: null,
          memoryUsedMb: null,
          message: 'Input exceeds maximum allowed size (64 KB).',
        } as NormalizedExecutionResult,
        { status: 413 }
      );
    }

    if (Array.isArray(testCases) && testCases.length > 20) {
      return NextResponse.json(
        {
          status: 'SYSTEM_ERROR',
          stdout: '',
          stderr: '',
          compileStdout: '',
          compileStderr: '',
          exitCode: null,
          signal: null,
          executionTimeMs: null,
          memoryUsedMb: null,
          message: 'Too many custom test cases (maximum 20 per run).',
        } as NormalizedExecutionResult,
        { status: 400 }
      );
    }

    // Support running batch test cases via judgeService
    if (Array.isArray(testCases) && testCases.length > 0) {
      const { judgeService } = await import('@/features/code-arena/judge');
      const result = await judgeService.execute({
        problemId,
        language,
        sourceCode: code,
        testCases: testCases.map((tc: any) => ({
          input: tc.input || '',
          expectedOutput: tc.expectedOutput || '',
        })),
        signature: providedSignature || null,
        timeLimitMs: 2000,
        memoryLimitMb: 256,
      });

      return NextResponse.json({
        isBatch: true,
        ...result,
      });
    }

    let codeToSend = code;

    // Single-run execution: check if harness wrapping is needed
    let sig = providedSignature || (problemId ? getCachedProblemSignature(problemId) : null);
    if (!sig && problemId) {
      try {
        const { createAdminClient } = await import('@/lib/supabase/server');
        const adminClient = await createAdminClient();
        const { data: problem } = await adminClient
          .from('coding_problems')
          .select('signature')
          .eq('id', problemId)
          .single();

        if (problem && problem.signature) {
          sig = problem.signature;
          setCachedProblemSignature(problemId, sig);
        }
      } catch {
        // Normal for local/imported problems
      }
    }

    const {
      wrapCodeWithHarness,
      hasMainFunction,
      inferSignatureFromCode,
      detectUnsupportedManualHarness,
      computeUserCodeLineOffset,
    } = await import('@/features/code-arena/harness');
    const { remapDiagnosticsLineNumbers } = await import('@/features/code-arena/lib/errorHighlighter');
    let userLineOffset = 0;
    const originalUserCode = codeToSend;
    const totalUserLines = originalUserCode.split(/\r?\n/).length;
    if (!raw) {
      if (!sig) {
        sig = inferSignatureFromCode(codeToSend, language);
      }
      if (sig && !hasMainFunction(codeToSend, language)) {
        const unsupportedManual = detectUnsupportedManualHarness(codeToSend, sig, language);
        if (unsupportedManual) {
          return NextResponse.json({
            status: 'COMPILATION_ERROR',
            stdout: '',
            stderr: unsupportedManual.message,
            compileStdout: '',
            compileStderr: unsupportedManual.message,
            exitCode: 1,
            signal: null,
            executionTimeMs: Date.now() - reqStart,
            memoryUsedMb: null,
            message: unsupportedManual.message,
          } as NormalizedExecutionResult);
        }
        codeToSend = wrapCodeWithHarness(codeToSend, sig, language);
        userLineOffset = computeUserCodeLineOffset(codeToSend, originalUserCode);
      }
    }

    const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
    const result = await executeCodeResiliently({
      language,
      code: codeToSend,
      stdin: typeof stdin === 'string' ? stdin : String(stdin || ''),
    });

    const shouldRemap =
      userLineOffset > 0 &&
      (result.status === 'COMPILATION_ERROR' || result.status === 'RUNTIME_ERROR');

    return NextResponse.json({
      status: result.status,
      stdout: result.stdout,
      stderr: shouldRemap ? remapDiagnosticsLineNumbers(result.stderr, userLineOffset, totalUserLines) : result.stderr,
      compileStdout: result.compileStdout,
      compileStderr: shouldRemap ? remapDiagnosticsLineNumbers(result.compileStderr, userLineOffset, totalUserLines) : result.compileStderr,
      exitCode: result.exitCode,
      signal: result.signal,
      executionTimeMs: result.executionTimeMs || (Date.now() - reqStart),
      memoryUsedMb: result.memoryUsedMb,
      message: result.message,
    } as NormalizedExecutionResult);
  } catch (err: any) {
    return NextResponse.json(
      {
        status: 'SYSTEM_ERROR',
        stdout: '',
        stderr: err?.message || 'Internal server error',
        compileStdout: '',
        compileStderr: '',
        exitCode: null,
        signal: null,
        executionTimeMs: null,
        memoryUsedMb: null,
        message: err?.message || 'Execution request failed',
      } as NormalizedExecutionResult,
      { status: 500 }
    );
  }
}
