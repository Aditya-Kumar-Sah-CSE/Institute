'use client';

import type { LocalTerminalCommandResult } from '@/features/code-arena/components/TerminalWorkspace';
import {
  detectFastApiCode,
  executeCurlCommandInSandbox,
  fastApiRuntime,
  type FastApiStartResult,
} from './pyodideFastApiRuntime';

export function isPythonCourseContext(courseTitle: string, runMode?: string): boolean {
  if (runMode === 'python' || runMode === 'fastapi') return true;
  return /\bfastapi\b|\bpython\b|\bpydantic\b/i.test(courseTitle || '');
}

export function getOfficialFastApiDoc(
  lessonTitle: string,
  stepTitle: string,
  stepSummary: string
): { label: string; url: string } {
  const combined = `${lessonTitle} ${stepTitle} ${stepSummary}`.toLowerCase();

  if (/rbac|role|permission|idor|require_roles/.test(combined)) {
    return { label: 'FastAPI Security & OAuth2', url: 'https://fastapi.tiangolo.com/tutorial/security/' };
  }
  if (/jwt|bearer|oauth2password|tokenurl|pyjwt/.test(combined)) {
    return { label: 'FastAPI JWT + OAuth2', url: 'https://fastapi.tiangolo.com/tutorial/security/oauth2-jwt/' };
  }
  if (/bcrypt|passlib|password hash|argon2|cryptcontext/.test(combined)) {
    return { label: 'OWASP Password Hashing', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html' };
  }
  if (/middleware|cors|x-process-time/.test(combined)) {
    return { label: 'FastAPI Middleware & CORS', url: 'https://fastapi.tiangolo.com/tutorial/middleware/' };
  }
  if (/depends|yield|dependency/.test(combined)) {
    return { label: 'FastAPI Dependencies', url: 'https://fastapi.tiangolo.com/tutorial/dependencies/' };
  }
  if (/sqlite|lifespan|todos\.db/.test(combined)) {
    return { label: 'Python sqlite3 Docs', url: 'https://docs.python.org/3/library/sqlite3.html' };
  }
  if (/pydantic|basemodel|configdict|extra=|exclude_unset|emailstr|httpurl/.test(combined)) {
    return { label: 'Pydantic v2 Docs', url: 'https://docs.pydantic.dev/latest/' };
  }
  if (/redirectresponse|307|301|shortener|secrets/.test(combined)) {
    return { label: 'FastAPI Custom Responses', url: 'https://fastapi.tiangolo.com/advanced/custom-response/' };
  }
  if (/uploadfile|form|header|cookie|httpexception|response_model|status_code/.test(combined)) {
    return { label: 'FastAPI Request & Response', url: 'https://fastapi.tiangolo.com/tutorial/response-model/' };
  }
  if (/apirouter|swagger|openapi|redoc|\/docs|uvicorn/.test(combined)) {
    return { label: 'FastAPI Tutorial & /docs', url: 'https://fastapi.tiangolo.com/tutorial/bigger-applications/' };
  }
  if (/venv|pip|async def|f-string|type hint|python fundamentals/.test(combined)) {
    return { label: 'Python 3 Tutorial', url: 'https://docs.python.org/3/tutorial/' };
  }
  return { label: 'FastAPI Official Docs', url: 'https://fastapi.tiangolo.com/tutorial/' };
}

export function isRunnableTerminalCommand(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  return /^(?:python3?\b|pip3?\b|source\s+|\.\s+|(?:\.\\?)?\.venv|deactivate\b|uvicorn\b|fastapi\b|curl\b|sqlite3\b|export\s+|echo\s+|openssl\b|grep\b|for\s+i\s+in\b|[A-Z_]+\=\$\(curl\b)/.test(
    trimmed
  );
}

/**
 * Handles FastAPI/Python/curl/sqlite3/env commands inside the live Smart Terminal
 * when practicing in the FastAPI Workspace. Returns { handled: false } for standard
 * file/venv/pip commands so they also persist in /api/code-arena/terminal/execute.
 */
export async function executeFastApiWorkspaceCommand(
  cmdLine: string,
  ctx: { cwd: string; venvName: string | null; env: Record<string, string> },
  editorCode: string,
  onServerStarted?: (res: FastApiStartResult) => void,
  onServerOutput?: (line: string) => void
): Promise<LocalTerminalCommandResult> {
  const trimmed = cmdLine.trim();
  if (!trimmed) return { handled: true, stdout: '' };

  const activeEnv: Record<string, string> = {
    ...fastApiRuntime.getEnvVars(),
    ...ctx.env,
  };

  // export JWT_SECRET=$(openssl rand -hex 32) or export KEY=VAL
  const exportMatch = trimmed.match(/^export\s+([A-Za-z_][A-Za-z0-9_]*)=(.+)$/);
  if (exportMatch) {
    const key = exportMatch[1];
    let val = exportMatch[2].trim().replace(/^["']|["']$/g, '');
    if (/\$\(openssl\s+rand\s+-hex\s+(\d+)\)/.test(val)) {
      const m = val.match(/-hex\s+(\d+)/);
      const len = Math.min(64, Number(m?.[1] || 32));
      const bytes = new Uint8Array(len);
      crypto.getRandomValues(bytes);
      val = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    fastApiRuntime.setEnvVar(key, val);
    return {
      handled: true,
      stdout: `Set ${key} in virtual terminal session.\n`,
      envUpdates: { [key]: val },
    };
  }

  // echo $JWT_SECRET / echo $TOKEN
  const echoVarMatch = trimmed.match(/^echo\s+\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/);
  if (echoVarMatch) {
    const k = echoVarMatch[1];
    return {
      handled: true,
      stdout: `${activeEnv[k] ?? ''}\n`,
    };
  }

  // TOKEN=$(curl ...) / ADMIN=$(curl ...) variable assignment
  const subShellMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=\$\(([\s\S]+)\)$/);
  if (subShellMatch) {
    const varName = subShellMatch[1];
    const inner = subShellMatch[2];
    const curlSegment = inner.split(/\s*\|\s*/)[0].trim();
    const res = await executeCurlCommandInSandbox(curlSegment, activeEnv);
    if (res.stderr) return { handled: true, stdout: res.stdout, stderr: res.stderr, exitCode: res.exitCode };
    let val = res.stdout.trim();
    try {
      const parsed = JSON.parse(val);
      if (parsed && typeof parsed.access_token === 'string') {
        val = parsed.access_token;
      }
    } catch {}
    return {
      handled: true,
      stdout: `Captured ${varName}=${val.slice(0, 28)}...\n`,
      envUpdates: { [varName]: val },
    };
  }

  // for i in 1 2 3; do curl ...; done
  const forLoopMatch = trimmed.match(/^for\s+\w+\s+in\s+([^;]+);\s*do\s+(.+);\s*done$/);
  if (forLoopMatch) {
    const items = forLoopMatch[1].trim().split(/\s+/);
    const innerCmd = forLoopMatch[2].trim();
    let combinedOut = '';
    for (const _ of items) {
      if (innerCmd.startsWith('curl')) {
        const res = await executeCurlCommandInSandbox(innerCmd, activeEnv);
        if (res.stdout) combinedOut += res.stdout;
        if (res.stderr) return { handled: true, stdout: combinedOut, stderr: res.stderr, exitCode: res.exitCode };
      }
    }
    return { handled: true, stdout: combinedOut || `Completed ${items.length} requests.\n`, exitCode: 0 };
  }

  // uvicorn main:app --reload / fastapi dev main.py
  if (/^(?:uvicorn\s+\S+|fastapi\s+(?:dev|run)\s+\S+)/.test(trimmed)) {
    const codeToRun = detectFastApiCode(editorCode) ? editorCode : '';
    if (!codeToRun) {
      return {
        handled: true,
        stderr: 'No FastAPI app found in the active IDE editor. Load a FastAPI example or write `app = FastAPI()` first!\n',
        exitCode: 1,
      };
    }
    const startRes = await fastApiRuntime.startServer(codeToRun, { filename: 'main.py' });
    onServerStarted?.(startRes);
    if (!startRes.ok) {
      return {
        handled: true,
        stdout: startRes.stdout || '',
        stderr: startRes.stderr || 'Uvicorn failed to start app.\n',
        exitCode: 1,
      };
    }
    const routeCount = Object.keys(startRes.openapi?.paths || {}).length;
    const banner =
      `INFO:     Started server process [1] (${startRes.elapsedMs}ms)\n` +
      `INFO:     Application startup complete (${routeCount} routes registered).\n` +
      `INFO:     Swagger UI: http://127.0.0.1:8000/docs | ReDoc: http://127.0.0.1:8000/redoc | Schema: /openapi.json\n`;
    onServerOutput?.(banner);
    return { handled: true, stdout: (startRes.stdout ? startRes.stdout + '\n' : '') + banner, exitCode: 0 };
  }

  // curl commands -> inspect /docs, /openapi.json, /redoc or run against live FastAPI TestClient
  if (/^curl\b/.test(trimmed)) {
    // Handle `curl http://127.0.0.1:8000/docs` nicely too
    const spec = fastApiRuntime.getLastOpenApi();
    if (!spec && detectFastApiCode(editorCode)) {
      const booted = await fastApiRuntime.startServer(editorCode, { filename: 'main.py' });
      onServerStarted?.(booted);
    }
    const res = await executeCurlCommandInSandbox(trimmed, activeEnv);
    onServerOutput?.(`$ ${trimmed}\n${res.stdout || res.stderr || ''}`);
    return { handled: true, stdout: res.stdout, stderr: res.stderr, exitCode: res.exitCode };
  }

  // sqlite3 todos.db 'SELECT * FROM todos;' or '.schema'
  const sqliteMatch = trimmed.match(/^sqlite3\s+(\S+)\s+(.+)$/);
  if (sqliteMatch) {
    const dbName = sqliteMatch[1];
    const query = sqliteMatch[2].trim().replace(/^["']|["']$/g, '');
    const res = await fastApiRuntime.querySqlite(dbName, query);
    return { handled: true, stdout: res.stdout || '', stderr: res.stderr || '', exitCode: res.ok ? 0 : 1 };
  }

  // python3 -c "..." or python3 -m pytest or python3 main.py inside Pyodide
  const pyInlineMatch = trimmed.match(/^python3?\s+-c\s+([\s\S]+)$/);
  if (pyInlineMatch) {
    const inlineScript = pyInlineMatch[1].trim().replace(/^["']|["']$/g, '');
    const res = await fastApiRuntime.runScript(inlineScript);
    return { handled: true, stdout: res.stdout, stderr: res.stderr, exitCode: res.ok ? 0 : 1 };
  }

  if (/^python3?\s+-m\s+pytest\b/.test(trimmed)) {
    return {
      handled: true,
      stdout: 'Use the "Verify API Tests ✓" button in the IDE toolbar above to run pytest assertions live against your current FastAPI code!\n',
      exitCode: 0,
    };
  }

  if (/^python3?\s+main\.py$/.test(trimmed)) {
    const res = await fastApiRuntime.runScript(editorCode);
    return { handled: true, stdout: res.stdout, stderr: res.stderr, exitCode: res.ok ? 0 : 1 };
  }

  return { handled: false };
}

