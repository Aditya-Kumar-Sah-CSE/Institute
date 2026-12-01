'use client';

export interface PyodideBootStatus {
  stage: 'idle' | 'loading_runtime' | 'loading_packages' | 'installing_wheels' | 'configuring' | 'ready' | 'error';
  message: string;
}

export interface SqliteTableSnapshot {
  table: string;
  schema: string;
  columns: string[];
  rows: Record<string, unknown>[];
  count: number;
}

export interface SqliteDbSnapshot {
  db: string;
  tables: SqliteTableSnapshot[];
  error?: string;
}

export interface PyScriptResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  hasFastApiApp: boolean;
  elapsedMs: number;
  dbTables: SqliteDbSnapshot[];
}

export interface FastApiStartResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  appTitle?: string;
  appVersion?: string;
  openapi?: Record<string, any>;
  dbTables?: SqliteDbSnapshot[];
  elapsedMs: number;
}

export interface FastApiHttpResponse {
  ok: boolean;
  statusCode?: number;
  reasonPhrase?: string;
  headers?: Record<string, string>;
  body?: string;
  isJson?: boolean;
  json?: unknown;
  redirectLocation?: string;
  url?: string;
  elapsedMs: number;
  dbTables?: SqliteDbSnapshot[];
  error?: string;
  traceback?: string;
}

export interface VerifyTestCaseResult {
  label: string;
  passed: boolean;
  detail?: string;
}

export interface VerifyTestsResult {
  ok: boolean;
  passed: number;
  total: number;
  results: VerifyTestCaseResult[];
  stdout: string;
  stderr: string;
  elapsedMs: number;
}

type StatusListener = (status: PyodideBootStatus) => void;

class PyodideFastApiManager {
  private worker: Worker | null = null;
  private reqCounter = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
  private statusListeners = new Set<StatusListener>();
  private currentStatus: PyodideBootStatus = { stage: 'idle', message: 'Python WASM runtime standing by' };
  private envVars: Record<string, string> = {
    JWT_SECRET: 'smartlearn-dev-jwt-secret-change-me-32b',
  };
  private lastOpenApi: Record<string, any> | null = null;

  public getStatus(): PyodideBootStatus {
    return this.currentStatus;
  }

  public getEnvVars(): Record<string, string> {
    return { ...this.envVars };
  }

  public setEnvVar(key: string, value: string | null) {
    if (value === null) {
      delete this.envVars[key];
    } else {
      this.envVars[key] = value;
    }
  }

  public getLastOpenApi(): Record<string, any> | null {
    return this.lastOpenApi;
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.currentStatus);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private updateStatus(status: PyodideBootStatus) {
    this.currentStatus = status;
    this.statusListeners.forEach((fn) => fn(status));
  }

  private getWorker(): Worker {
    if (typeof window === 'undefined') {
      throw new Error('PyodideFastApiManager only runs in browser context.');
    }
    if (!this.worker) {
      const worker = new Worker('/workers/fastapi-pyodide.worker.js');
      worker.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'status') {
          this.updateStatus({ stage: msg.stage, message: msg.message });
          return;
        }
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error || 'Worker execution error'));
        }
      };
      worker.onerror = (err) => {
        this.updateStatus({ stage: 'error', message: err.message || 'Worker error' });
      };
      this.worker = worker;
    }
    return this.worker;
  }

  private call<T = any>(action: string, payload: Record<string, any> = {}): Promise<T> {
    const worker = this.getWorker();
    const id = ++this.reqCounter;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, action, payload });
    });
  }

  public async warmup(): Promise<void> {
    await this.call('warmup');
  }

  public async runScript(code: string): Promise<PyScriptResult> {
    return this.call<PyScriptResult>('runScript', { code, envVars: this.envVars });
  }

  public async startServer(code: string, options: { filename?: string; resetDb?: boolean } = {}): Promise<FastApiStartResult> {
    const res = await this.call<FastApiStartResult>('startServer', {
      code,
      filename: options.filename || 'main.py',
      envVars: this.envVars,
      resetDb: Boolean(options.resetDb),
    });
    if (res.ok && res.openapi) {
      this.lastOpenApi = res.openapi;
    }
    return res;
  }

  public async request(req: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    jsonBody?: unknown;
    rawBody?: string;
    formBody?: Record<string, string>;
    followRedirects?: boolean;
  }): Promise<FastApiHttpResponse> {
    return this.call<FastApiHttpResponse>('request', req);
  }

  public async verifyTests(code: string, testScript: string): Promise<VerifyTestsResult> {
    return this.call<VerifyTestsResult>('verifyTests', {
      code,
      testScript,
      envVars: this.envVars,
    });
  }

  public async querySqlite(dbName: string, query: string): Promise<{ ok: boolean; stdout?: string; stderr?: string }> {
    return this.call('sqliteQuery', { dbName, query });
  }
}

export const fastApiRuntime = new PyodideFastApiManager();

export function detectFastApiCode(code: string): boolean {
  return /\bfrom\s+fastapi\s+import\b|\bimport\s+fastapi\b|=\s*FastAPI\s*\(/m.test(code || '');
}

/**
 * Shell tokenizer supporting single quotes, double quotes, and escaped quotes.
 */
function tokenizeShellCommand(cmd: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      if (ch === quote && (quote === "'" || cmd[i - 1] !== '\\')) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

/**
 * Executes curl-like CLI commands against the active Pyodide FastAPI TestClient server.
 */
export async function executeCurlCommandInSandbox(
  rawCmd: string,
  envStore: Record<string, string>
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const expandVars = (s: string) =>
    s.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (_m, k) => (k in envStore ? envStore[k] : ''));

  const [mainPart, ...pipeParts] = rawCmd.split(/\s*\|\s*/);
  const tokens = tokenizeShellCommand(expandVars(mainPart.trim()));
  if (tokens[0] !== 'curl') {
    return { stdout: '', stderr: 'Not a curl command\n', exitCode: 1 };
  }

  let method = 'GET';
  let explicitMethod = false;
  let includeHeaders = false;
  let headOnly = false;
  let followRedirects = false;
  let silent = false;
  let writeOut = '';
  let outputFile = '';
  const headers: Record<string, string> = {};
  const dataParts: string[] = [];
  const formParts: string[] = [];
  let targetUrl = '';

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '-i' || t === '--include') {
      includeHeaders = true;
    } else if (t === '-I' || t === '--head') {
      headOnly = true;
      if (!explicitMethod) method = 'HEAD';
      includeHeaders = true;
    } else if (t === '-L' || t === '--location') {
      followRedirects = true;
    } else if (t === '-s' || t === '--silent' || t === '-v') {
      silent = true;
    } else if (t === '-X' || t === '--request') {
      method = (tokens[++i] || 'GET').toUpperCase();
      explicitMethod = true;
    } else if (t === '-H' || t === '--header') {
      const h = tokens[++i] || '';
      const sep = h.indexOf(':');
      if (sep > 0) {
        headers[h.slice(0, sep).trim()] = h.slice(sep + 1).trim();
      }
    } else if (t === '-d' || t === '--data' || t === '--data-raw') {
      dataParts.push(tokens[++i] || '');
      if (!explicitMethod) method = 'POST';
    } else if (t === '-F' || t === '--form') {
      formParts.push(tokens[++i] || '');
      if (!explicitMethod) method = 'POST';
    } else if (t === '-o') {
      outputFile = tokens[++i] || '';
    } else if (t === '-w') {
      writeOut = tokens[++i] || '';
    } else if (t === '--max-time') {
      i++;
    } else if (!t.startsWith('-')) {
      targetUrl = t;
    }
  }

  if (!targetUrl) {
    return { stdout: '', stderr: 'curl: no URL specified\n', exitCode: 2 };
  }

  // Extract path + query from localhost:8000/... or http://127.0.0.1:8000/...
  let path = targetUrl;
  const hostMatch = targetUrl.match(/^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|URL)(?::\d+)?(\/.*)?$/i)
    || targetUrl.match(/^(?:localhost|127\.0\.0\.1)(?::\d+)?(\/.*)?$/i)
    || targetUrl.match(/^URL(\/.*)?$/);
  if (hostMatch) {
    path = hostMatch[1] || '/';
  } else if (/^https?:\/\//i.test(targetUrl)) {
    return {
      stdout: '',
      stderr: `curl: external origin "${targetUrl}" is outside the local FastAPI sandbox. Point URLs to http://127.0.0.1:8000/...\n`,
      exitCode: 7,
    };
  }
  if (!path.startsWith('/')) path = '/' + path;

  let jsonBody: unknown = undefined;
  let rawBody: string | undefined = undefined;
  let formBody: Record<string, string> | undefined = undefined;

  if (formParts.length > 0) {
    formBody = {};
    for (const fp of formParts) {
      const eq = fp.indexOf('=');
      if (eq > 0) formBody[fp.slice(0, eq)] = fp.slice(eq + 1);
    }
  } else if (dataParts.length > 0) {
    const joined = dataParts.join('&');
    const ctype = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
    if (ctype.includes('application/json') || joined.trim().startsWith('{') || joined.trim().startsWith('[')) {
      try {
        jsonBody = JSON.parse(joined);
      } catch {
        rawBody = joined;
      }
    } else if (joined.includes('=')) {
      formBody = {};
      for (const pair of joined.split('&')) {
        const eq = pair.indexOf('=');
        if (eq > 0) {
          formBody[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
        }
      }
    } else {
      rawBody = joined;
    }
  }

  const res = await fastApiRuntime.request({
    method,
    url: path,
    headers,
    jsonBody,
    rawBody,
    formBody,
    followRedirects,
  });

  if (!res.ok) {
    return {
      stdout: '',
      stderr: `curl: (7) Failed to connect to 127.0.0.1:8000 — ${res.error || 'Server not running'}\n`,
      exitCode: 7,
    };
  }

  let bodyOut = res.body || '';
  const hasJsonPipe = pipeParts.some((p) => /json\.tool|\bjq\b/.test(p));
  if (hasJsonPipe && res.isJson) {
    bodyOut = JSON.stringify(res.json, null, 2);
  }

  let fullOutput = '';
  if (includeHeaders) {
    fullOutput += `HTTP/1.1 ${res.statusCode} ${res.reasonPhrase || ''}\n`;
    for (const [hk, hv] of Object.entries(res.headers || {})) {
      fullOutput += `${hk}: ${hv}\n`;
    }
    fullOutput += '\n';
  }
  if (!headOnly && outputFile !== '/dev/null') {
    fullOutput += bodyOut + (bodyOut && !bodyOut.endsWith('\n') ? '\n' : '');
  }
  if (writeOut) {
    fullOutput += writeOut.replace(/%\{http_code\}/g, String(res.statusCode)).replace(/\\n/g, '\n');
  }

  for (const pipe of pipeParts) {
    const grepMatch = pipe.match(/^grep\s+(?:-[a-zA-Z]+\s+)*['"]?([^'"]+)['"]?$/);
    if (grepMatch) {
      const pat = new RegExp(grepMatch[1], pipe.includes('-i') ? 'i' : '');
      fullOutput = fullOutput
        .split('\n')
        .filter((l) => pat.test(l))
        .join('\n') + '\n';
    }
  }

  if (!silent && !fullOutput && res.statusCode === 204) {
    fullOutput = '';
  }

  return { stdout: fullOutput, stderr: '', exitCode: 0 };
}

