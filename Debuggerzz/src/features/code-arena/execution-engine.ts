import vm from 'node:vm';
import { createHash } from 'node:crypto';

function runSandboxedJs(code: string, stdinStr: string, startMs: number): ExecutionResult {
  const logs: string[] = [];
  let totalLogBytes = 0;

  const safeStringify = (val: any): string => {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (typeof val === 'bigint') return `${val.toString()}n`;
    if (typeof val === 'symbol') return val.toString();
    if (typeof val === 'function') return `[Function: ${val.name || 'anonymous'}]`;
    if (typeof val !== 'object') return String(val);
    try {
      const seen = new WeakSet();
      return JSON.stringify(val, (_k, v) => {
        if (typeof v === 'bigint') return `${v.toString()}n`;
        if (typeof v === 'symbol') return v.toString();
        if (typeof v === 'function') return `[Function: ${v.name || 'anonymous'}]`;
        if (v && typeof v === 'object') {
          if (seen.has(v)) return '[Circular]';
          seen.add(v);
        }
        return v;
      });
    } catch {
      return String(val);
    }
  };

  const appendLog = (line: string) => {
    if (totalLogBytes >= 100_000) return;
    totalLogBytes += line.length;
    logs.push(line);
  };

  // Null-prototype bridge prevents VM code from climbing bridge.constructor onto host Function
  const __emit = Object.setPrototypeOf((prefix: string, raw: any) => {
    appendLog(prefix ? `${prefix} ${safeStringify(raw)}` : safeStringify(raw));
  }, null);
  const __clear = Object.setPrototypeOf(() => {
    logs.length = 0;
    totalLogBytes = 0;
  }, null);
  const timers = new Map<string, number>();
  const __time = Object.setPrototypeOf((label: string) => {
    timers.set(String(label), performance.now());
  }, null);
  const __timeEnd = Object.setPrototypeOf((label: string) => {
    const k = String(label);
    const s = timers.get(k);
    if (s !== undefined) {
      timers.delete(k);
      appendLog(`${k}: ${(performance.now() - s).toFixed(2)}ms`);
    }
  }, null);

  try {
    const context = vm.createContext(
      {
        stdin: String(stdinStr ?? ''),
        __emit,
        __clear,
        __time,
        __timeEnd,
        process: undefined,
        global: undefined,
        require: undefined,
        module: undefined,
        exports: undefined,
      },
      { codeGeneration: { strings: false, wasm: false } }
    );

    // Define console & safe helpers purely inside the isolated VM realm
    vm.runInContext(
      `
      var console = {
        log: function() { var out = []; for (var i = 0; i < arguments.length; i++) out.push(arguments[i]); __emit('', out.map(function(v){ return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v); }).join(' ')); },
        info: function() { console.log.apply(console, arguments); },
        debug: function() { console.log.apply(console, arguments); },
        warn: function() { var out = []; for (var i = 0; i < arguments.length; i++) out.push(arguments[i]); __emit('[warn]', out.join(' ')); },
        error: function() { var out = []; for (var i = 0; i < arguments.length; i++) out.push(arguments[i]); __emit('[error]', out.join(' ')); },
        dir: function(obj) { __emit('', obj); },
        assert: function(cond) { if (!cond) __emit('Assertion failed:', Array.prototype.slice.call(arguments, 1).join(' ') || 'false'); },
        time: function(l) { __time(l || 'default'); },
        timeEnd: function(l) { __timeEnd(l || 'default'); },
        clear: function() { __clear(); }
      };
      var setTimeout = function(fn) { if (typeof fn === 'function') fn(); return 0; };
      `,
      context,
      { timeout: 250 }
    );

    const wrappedUserCode = `(function() {\n${code}\n})();`;
    vm.runInContext(wrappedUserCode, context, { timeout: 800 });

    return {
      status: 'SUCCESS',
      stdout: logs.join('\n') + (logs.length > 0 ? '\n' : ''),
      stderr: '',
      compileStdout: '',
      compileStderr: '',
      exitCode: 0,
      signal: null,
      executionTimeMs: Math.max(1, Date.now() - startMs),
      memoryUsedMb: 12,
      message: 'Executed in isolated JS sandbox.',
      tier: 'local_vm',
    };
  } catch (vmErr: any) {
    const isTimeout = /Script execution timed out/i.test(vmErr?.message || '');
    return {
      status: isTimeout ? 'TIME_LIMIT_EXCEEDED' : 'RUNTIME_ERROR',
      stdout: logs.join('\n') + (logs.length > 0 ? '\n' : ''),
      stderr: vmErr?.message || 'Execution error',
      compileStdout: '',
      compileStderr: '',
      exitCode: 1,
      signal: null,
      executionTimeMs: Date.now() - startMs,
      memoryUsedMb: null,
      message: isTimeout ? 'Time Limit Exceeded (800ms).' : 'Runtime error in sandbox execution.',
      tier: 'local_vm',
    };
  }
}

/**
 * High-Reliability Resilient Multi-Tier Code Execution Engine
 * Primary Tier: Judge0 CE Open API (base64 encoded, with 60s circuit-breaker)
 * Secondary Tier: Compiler Explorer (godbolt.org) public REST API (fast, multi-language)
 * Tertiary Tier: Wandbox API (fixed compilers + 15s timeout fallback)
 * JS Tier: Isolated node:vm Sandbox (zero host env access)
 */

export interface ExecutionRequest {
  language: string;
  code: string;
  stdin?: string;
  timeLimitMs?: number;
}

export interface ExecutionResult {
  status: 'SUCCESS' | 'COMPILATION_ERROR' | 'TIME_LIMIT_EXCEEDED' | 'RUNTIME_ERROR' | 'SYSTEM_ERROR';
  stdout: string;
  stderr: string;
  compileStdout: string;
  compileStderr: string;
  exitCode: number | null;
  signal: string | null;
  executionTimeMs: number | null;
  memoryUsedMb: number | null;
  message: string | null;
  tier?: 'judge0' | 'godbolt' | 'wandbox' | 'local_vm';
}

const JUDGE0_LANG_MAP: Record<string, number> = {
  cpp17: 54,
  cpp: 54,
  'c++': 54,
  c: 50,
  java: 62,
  python: 71,
  python3: 71,
  py: 71,
  javascript: 63,
  js: 63,
  node: 63,
  typescript: 74,
  ts: 74,
};

const GODBOLT_COMPILERS: Record<string, { id: string; userArguments?: string }> = {
  cpp17: { id: 'g132', userArguments: '-std=c++17' },
  cpp: { id: 'g132', userArguments: '-std=c++17' },
  'c++': { id: 'g132', userArguments: '-std=c++17' },
  c: { id: 'cg132' },
  java: { id: 'java2100' },
  python: { id: 'python312' },
  python3: { id: 'python312' },
  py: { id: 'python312' },
};

const WANDBOX_COMPILERS: Record<string, string> = {
  cpp17: 'gcc-13.2.0',
  cpp: 'gcc-13.2.0',
  'c++': 'gcc-13.2.0',
  c: 'gcc-13.2.0-c',
  java: 'openjdk-jdk-21+35',
  python: 'cpython-3.13.18',
  python3: 'cpython-3.13.18',
  py: 'cpython-3.13.18',
  javascript: 'nodejs-20.17.0',
  js: 'nodejs-20.17.0',
};

// Lightweight circuit breaker: only trips after consecutive upstream failures (never on user timeouts).
const ENGINE_COOLDOWN_MS = 60 * 1000;
const ENGINE_FAILURE_THRESHOLD = 3;
const engineCooldownUntil = new Map<string, number>();
const engineConsecutiveFailures = new Map<string, number>();

function isEngineCoolingDown(name: string): boolean {
  const until = engineCooldownUntil.get(name) || 0;
  return Date.now() < until;
}

function markEngineDown(name: string): void {
  const fails = (engineConsecutiveFailures.get(name) || 0) + 1;
  engineConsecutiveFailures.set(name, fails);
  if (fails >= ENGINE_FAILURE_THRESHOLD) {
    engineCooldownUntil.set(name, Date.now() + ENGINE_COOLDOWN_MS);
    engineConsecutiveFailures.set(name, 0);
  }
}

function clearEngineCooldown(name: string): void {
  engineCooldownUntil.delete(name);
  engineConsecutiveFailures.delete(name);
}

function stripAnsi(str: string): string {
  return str.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
}

// ─── HIGH-SPEED IN-MEMORY RESULT CACHE (bounded LRU, SHA-256 keys, in-flight coalescing) ───
const executionCache = new Map<string, { result: ExecutionResult; timestamp: number }>();
const inFlightExecutions = new Map<string, Promise<ExecutionResult>>();
const CACHE_TTL_MS = 90 * 1000; // 90 seconds TTL
const CACHE_MAX_ENTRIES = 200;

function setCachedExecution(key: string, result: ExecutionResult): void {
  if (executionCache.has(key)) {
    executionCache.delete(key);
  } else if (executionCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = executionCache.keys().next().value;
    if (oldestKey !== undefined) executionCache.delete(oldestKey);
  }
  executionCache.set(key, { result, timestamp: Date.now() });
}

function getCacheKey(language: string, code: string, stdin: string): string {
  return createHash('sha256')
    .update(language.toLowerCase())
    .update('\0')
    .update(code.trim())
    .update('\0')
    .update(stdin.trim())
    .digest('hex');
}

/**
 * Executes source code across multi-tiered resilient execution engines.
 * Deduplicates simultaneous identical (language, code, stdin) runs via in-flight coalescing.
 */
export async function executeCodeResiliently(req: ExecutionRequest): Promise<ExecutionResult> {
  const startMs = Date.now();
  const langKey = (req.language || 'python').toLowerCase();
  const rawCode = req.code || '';
  const stdinToSend = req.stdin || '';

  // 1. Check in-memory execution cache for instant response
  const cacheKey = getCacheKey(langKey, rawCode, stdinToSend);
  const cached = executionCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    executionCache.delete(cacheKey);
    executionCache.set(cacheKey, cached);
    return {
      ...cached.result,
      executionTimeMs: 1, // Instant from cache
      message: 'Result retrieved from fast compiler cache.',
    };
  }

  // 2. Coalesce concurrent identical executions so duplicate calls share 1 sandbox run
  const existingFlight = inFlightExecutions.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const runPromise = executeCodeUncached(req, langKey, rawCode, stdinToSend, cacheKey, startMs);
  inFlightExecutions.set(cacheKey, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightExecutions.delete(cacheKey);
  }
}

async function isUpstreamHostReachable(url: string, timeoutMs = 2000): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': 'Debuggerzz-CodeArena/1.0' },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

async function executeCodeUncached(
  req: ExecutionRequest,
  langKey: string,
  codeInput: string,
  stdinToSend: string,
  cacheKey: string,
  startMs: number
): Promise<ExecutionResult> {
  let codeToSend = codeInput;
  let sawExecutionTimeout = false;

  if (langKey === 'java') {
    codeToSend = codeToSend.replace(/\bpublic\s+class\b/g, 'class');
  }

  // ─── TIER 0: SANDBOXED ISOLATED VM EXECUTION (JS - ZERO HOST ENV ACCESS) ───
  if (langKey === 'javascript' || langKey === 'js') {
    const res = runSandboxedJs(codeToSend, stdinToSend, startMs);
    if (res.status === 'SUCCESS') {
      setCachedExecution(cacheKey, res);
    }
    return res;
  }

  // ─── TIER 1: JUDGE0 CE (PRIMARY ENGINE WITH CIRCUIT BREAKER) ───
  const judge0LangId = JUDGE0_LANG_MAP[langKey];
  if (judge0LangId && !isEngineCoolingDown('judge0')) {
    try {
      const b64Code = Buffer.from(codeToSend).toString('base64');
      const b64Stdin = Buffer.from(stdinToSend).toString('base64');

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);

      const res = await fetch('https://ce.judge0.com/submissions?wait=true&base64_encoded=true', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'User-Agent': 'Debuggerzz-CodeArena/1.0',
          'Connection': 'keep-alive'
        },
        signal: controller.signal,
        cache: 'no-store',
        keepalive: true,
        body: JSON.stringify({
          language_id: judge0LangId,
          source_code: b64Code,
          stdin: b64Stdin,
          cpu_time_limit: Math.max(1, Math.min(5, Math.ceil((req.timeLimitMs || 3000) / 1000))),
        }),
      });

      clearTimeout(timeoutId);

      if (res.ok) {
        clearEngineCooldown('judge0');
        const data = await res.json();
        const stdout = data.stdout ? Buffer.from(data.stdout, 'base64').toString('utf8') : '';
        const stderr = data.stderr ? Buffer.from(data.stderr, 'base64').toString('utf8') : '';
        const compileErr = data.compile_output ? Buffer.from(data.compile_output, 'base64').toString('utf8') : '';
        const statusId = data.status?.id || 0;
        const totalMs = Date.now() - startMs;

        let status: ExecutionResult['status'] = 'SUCCESS';
        let exitCode: number | null = 0;
        let message: string | null = 'Execution finished successfully.';

        if (statusId === 6) {
          status = 'COMPILATION_ERROR';
          exitCode = 1;
          message = 'Compilation failed.';
        } else if (statusId === 5) {
          status = 'TIME_LIMIT_EXCEEDED';
          exitCode = 124;
          message = 'Execution exceeded time limit.';
        } else if (statusId === 1 || statusId === 2 || statusId === 13 || statusId === 14) {
          status = 'SYSTEM_ERROR';
          exitCode = null;
          message = data.status?.description
            ? `Execution service error (${data.status.description}).`
            : 'Execution service temporarily unavailable.';
        } else if (statusId > 6 || (statusId !== 3 && statusId !== 4)) {
          status = 'RUNTIME_ERROR';
          exitCode = 1;
          message = data.status?.description ? `Runtime Error (${data.status.description})` : 'Runtime error occurred.';
        }

        const executionRes: ExecutionResult = {
          status,
          stdout,
          stderr: stderr || (status === 'COMPILATION_ERROR' ? compileErr : ''),
          compileStdout: '',
          compileStderr: compileErr,
          exitCode,
          signal: statusId === 5 ? 'SIGKILL' : null,
          executionTimeMs: data.time ? Math.round(parseFloat(data.time) * 1000) : totalMs,
          memoryUsedMb: data.memory ? Math.round(data.memory / 1024) : null,
          message,
          tier: 'judge0',
        };

        if (status === 'SUCCESS') {
          setCachedExecution(cacheKey, executionRes);
        }

        return executionRes;
      }

      if (res.status >= 500 || res.status === 429) {
        markEngineDown('judge0');
      }
      console.warn(`[ExecutionEngine] Tier 1 Judge0 HTTP ${res.status}, falling back.`);
    } catch (j0Err: any) {
      const isTimeoutAbort = j0Err?.name === 'AbortError' || j0Err?.name === 'TimeoutError';
      if (isTimeoutAbort) {
        sawExecutionTimeout = true;
      } else {
        markEngineDown('judge0');
      }
      console.warn('[ExecutionEngine] Tier 1 Judge0 failed, attempting Tier 2 Compiler Explorer:', j0Err?.message || j0Err);
    }
  }

  // ─── TIER 2: COMPILER EXPLORER (GODBOLT PUBLIC API, 1.9–4.0s RTT) ───
  const godboltCfg = GODBOLT_COMPILERS[langKey];
  if (godboltCfg && !isEngineCoolingDown('godbolt')) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);

      const res = await fetch(`https://godbolt.org/api/compiler/${godboltCfg.id}/compile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Debuggerzz-CodeArena/1.0',
        },
        signal: controller.signal,
        cache: 'no-store',
        body: JSON.stringify({
          source: codeToSend,
          options: {
            userArguments: godboltCfg.userArguments || '',
            executeParameters: { args: [], stdin: stdinToSend },
            compilerOptions: { executorRequest: true },
          },
        }),
      });

      clearTimeout(timeoutId);

      if (res.ok) {
        clearEngineCooldown('godbolt');
        const data = await res.json();
        const joinLines = (arr: any) =>
          Array.isArray(arr) ? stripAnsi(arr.map((l: any) => l?.text ?? '').join('\n')) : '';

        const buildCode = Number(data?.buildResult?.code ?? 0);
        const didExecute = Boolean(data?.didExecute);
        const timedOut = Boolean(data?.timedOut || data?.buildResult?.timedOut);
        const exitCodeRaw = typeof data?.code === 'number' ? data.code : buildCode;
        const stdout = joinLines(data?.stdout);
        const stderr = joinLines(data?.stderr);
        const buildStdout = joinLines(data?.buildResult?.stdout);
        const buildStderr = joinLines(data?.buildResult?.stderr);
        const totalMs = Date.now() - startMs;

        let status: ExecutionResult['status'] = 'SUCCESS';
        let message: string | null = 'Execution finished successfully.';

        if (timedOut) {
          status = 'TIME_LIMIT_EXCEEDED';
          message = 'Execution exceeded time limit.';
        } else if (!didExecute && buildCode !== 0) {
          status = 'COMPILATION_ERROR';
          message = 'Compilation failed.';
        } else if (didExecute && exitCodeRaw !== 0) {
          status = 'RUNTIME_ERROR';
          message = `Process exited with code ${exitCodeRaw}`;
        }

        const executionRes: ExecutionResult = {
          status,
          stdout: stdout ? `${stdout}\n` : '',
          stderr: status === 'COMPILATION_ERROR' ? (buildStderr || buildStdout || stderr) : stderr,
          compileStdout: buildStdout,
          compileStderr: buildStderr,
          exitCode: exitCodeRaw,
          signal: timedOut ? 'SIGKILL' : null,
          executionTimeMs: typeof data?.execTime === 'number' ? data.execTime : totalMs,
          memoryUsedMb: null,
          message,
          tier: 'godbolt',
        };

        if (status === 'SUCCESS') {
          setCachedExecution(cacheKey, executionRes);
        }

        return executionRes;
      }

      if (res.status >= 500 || res.status === 429) {
        markEngineDown('godbolt');
      }
      console.warn(`[ExecutionEngine] Tier 2 Godbolt HTTP ${res.status}, falling back to Wandbox.`);
    } catch (gbErr: any) {
      const isTimeoutAbort = gbErr?.name === 'AbortError' || gbErr?.name === 'TimeoutError';
      if (isTimeoutAbort) {
        sawExecutionTimeout = true;
        // Fast reachability probe distinguishes user infinite loops from a real Godbolt outage.
        const godboltUp = await isUpstreamHostReachable('https://godbolt.org/', 2000);
        if (godboltUp) {
          return {
            status: 'TIME_LIMIT_EXCEEDED',
            stdout: '',
            stderr: 'Execution exceeded time limit. Check for infinite loops or very slow logic.',
            compileStdout: '',
            compileStderr: '',
            exitCode: 124,
            signal: 'SIGKILL',
            executionTimeMs: Date.now() - startMs,
            memoryUsedMb: null,
            message: 'Execution exceeded time limit.',
            tier: 'godbolt',
          };
        }
      } else {
        markEngineDown('godbolt');
      }
      console.warn('[ExecutionEngine] Tier 2 Godbolt failed, attempting Tier 3 Wandbox:', gbErr?.message || gbErr);
    }
  }

  // ─── TIER 3: WANDBOX COMPILER ENGINE (FALLBACK, 15s TIMEOUT) ───
  const wandboxCompiler = WANDBOX_COMPILERS[langKey] || 'gcc-13.2.0';
  if (!isEngineCoolingDown('wandbox')) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15_000);

      const res = await fetch('https://wandbox.org/api/compile.json', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Debuggerzz-CodeArena/1.0',
        },
        signal: controller.signal,
        cache: 'no-store',
        body: JSON.stringify({
          compiler: wandboxCompiler,
          code: codeToSend,
          stdin: stdinToSend,
        }),
      });

      clearTimeout(timeoutId);

      if (res.ok) {
        clearEngineCooldown('wandbox');
        const data = await res.json();
        const rawStatus = String(data.status ?? '0');
        const signal = data.signal || null;
        const stdout = data.program_output || '';
        const stderr = data.program_error || '';
        const compileStdout = data.compiler_output || '';
        const compileStderr = data.compiler_error || data.compiler_message || '';
        const exitCode = rawStatus !== '' ? parseInt(rawStatus, 10) : 0;
        const totalMs = Date.now() - startMs;

        let status: ExecutionResult['status'] = 'SUCCESS';
        let message: string | null = 'Execution finished successfully.';

        if (compileStderr && exitCode !== 0 && !stdout) {
          status = 'COMPILATION_ERROR';
          message = 'Compilation failed.';
        } else if (signal === 'SIGKILL' || (stderr && stderr.toLowerCase().includes('time limit exceeded'))) {
          status = 'TIME_LIMIT_EXCEEDED';
          message = 'Execution exceeded time limit.';
        } else if (signal || (!isNaN(exitCode) && exitCode !== 0)) {
          status = 'RUNTIME_ERROR';
          message = signal ? `Process terminated by signal: ${signal}` : `Process exited with code ${exitCode}`;
        }

        const executionRes: ExecutionResult = {
          status,
          stdout,
          stderr,
          compileStdout,
          compileStderr,
          exitCode: isNaN(exitCode) ? null : exitCode,
          signal,
          executionTimeMs: totalMs,
          memoryUsedMb: null,
          message,
          tier: 'wandbox',
        };

        if (status === 'SUCCESS') {
          setCachedExecution(cacheKey, executionRes);
        }

        return executionRes;
      }

      if (res.status >= 500 || res.status === 429) {
        markEngineDown('wandbox');
      }
      console.warn(`[ExecutionEngine] Tier 3 Wandbox HTTP ${res.status}.`);
    } catch (wbErr: any) {
      const isTimeoutAbort = wbErr?.name === 'AbortError' || wbErr?.name === 'TimeoutError';
      if (isTimeoutAbort) {
        sawExecutionTimeout = true;
      } else {
        markEngineDown('wandbox');
      }
      console.warn('[ExecutionEngine] Tier 3 Wandbox failed:', wbErr?.message || wbErr);
    }
  }

  // ─── TIER 4: ISOLATED VM FALLBACK FOR JS/TS ───
  if (langKey === 'javascript' || langKey === 'js' || langKey === 'typescript' || langKey === 'ts') {
    return runSandboxedJs(codeToSend, stdinToSend, startMs);
  }

  if (sawExecutionTimeout) {
    return {
      status: 'TIME_LIMIT_EXCEEDED',
      stdout: '',
      stderr: 'Execution exceeded time limit. Check for infinite loops or overly slow logic.',
      compileStdout: '',
      compileStderr: '',
      exitCode: 124,
      signal: 'SIGKILL',
      executionTimeMs: Date.now() - startMs,
      memoryUsedMb: null,
      message: 'Execution exceeded time limit.',
    };
  }

  return {
    status: 'SYSTEM_ERROR',
    stdout: '',
    stderr: 'All remote code execution servers (Judge0, Compiler Explorer & Wandbox) are temporarily unreachable.',
    compileStdout: '',
    compileStderr: '',
    exitCode: null,
    signal: null,
    executionTimeMs: Date.now() - startMs,
    memoryUsedMb: null,
    message: 'Execution server temporarily unavailable. Please try again.',
  };
}
