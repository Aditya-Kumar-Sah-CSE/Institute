import crypto from 'node:crypto';

export const ALLOWED_V1_PREFIXES = new Set([
  'health',
  'platform',
  'courses',
  'code',
  'lab',
  'runtimes',
  'games',
  'admin',
  'notifications',
]);

const REQUEST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const SAFE_RESPONSE_HEADERS = [
  'content-type',
  'cache-control',
  'etag',
  'last-modified',
  'retry-after',
  'vary',
  'content-disposition',
  'x-request-id',
  'x-correlation-id',
  'x-process-time-ms',
];

export const DEFAULT_BODY_LIMIT_BYTES = 131_072; // 128 KB
export const ROUTE_MAX_DURATION_MS = 45_000; // Matches /api/v1/[...path]/route.ts maxDuration = 45
export const ROUTE_TIMEOUT_BUFFER_MS = 5_000; // Reserve headroom below Vercel function maxDuration
export const ROUTE_SERIALIZATION_BUFFER_MS = 1_500; // Reserve time for response serialization & overhead
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 25_000; // Covers Render staging cold starts cleanly
export const MIN_UPSTREAM_TIMEOUT_MS = 1_000;
export const MAX_UPSTREAM_TIMEOUT_MS = ROUTE_MAX_DURATION_MS - ROUTE_TIMEOUT_BUFFER_MS; // 40s max for 45s route
export const MIN_LEGACY_FALLBACK_TIMEOUT_MS = 1_000;
export const DEFAULT_LEGACY_TIMEOUT_MS = 15_000;

export function getFastApiTimeoutMs(
  env: Record<string, string | undefined> = process.env,
  elapsedMs = 0
): number {
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  const remainingSafeBudgetMs = ROUTE_MAX_DURATION_MS - ROUTE_TIMEOUT_BUFFER_MS - safeElapsed;
  if (remainingSafeBudgetMs < MIN_UPSTREAM_TIMEOUT_MS) {
    return 0;
  }

  const raw = (env.FASTAPI_PROXY_TIMEOUT_MS || env.FASTAPI_TIMEOUT_MS || '').trim();
  const parsed = raw ? Number.parseInt(raw, 10) : DEFAULT_UPSTREAM_TIMEOUT_MS;
  const baseTimeoutMs = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_UPSTREAM_TIMEOUT_MS;
  const configuredTimeoutMs = Math.min(
    MAX_UPSTREAM_TIMEOUT_MS,
    Math.max(MIN_UPSTREAM_TIMEOUT_MS, baseTimeoutMs)
  );
  return Math.min(configuredTimeoutMs, remainingSafeBudgetMs);
}

export function computeLegacyFallbackTimeoutMs(elapsedMs: number): number {
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  const remainingSafeBudgetMs = ROUTE_MAX_DURATION_MS - ROUTE_SERIALIZATION_BUFFER_MS - safeElapsed;
  if (remainingSafeBudgetMs < MIN_LEGACY_FALLBACK_TIMEOUT_MS) {
    return 0;
  }
  return Math.min(DEFAULT_LEGACY_TIMEOUT_MS, remainingSafeBudgetMs);
}

export function validateOrGenerateRequestId(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim();
  if (trimmed && REQUEST_ID_RE.test(trimmed)) {
    return trimmed;
  }
  return crypto.randomUUID();
}

export function getEndpointBodyLimitBytes(pathSegments: string[]): number {
  const joined = pathSegments.join('/').toLowerCase();
  if (joined === 'code/execute' || joined === 'code/submissions' || joined.startsWith('lab/')) {
    return 262_144; // 256 KB for code snippets / SQL & LaTeX payloads
  }
  if (joined.startsWith('runtimes/workspace/files')) {
    return 524_288; // 512 KB for workspace source files
  }
  if (
    joined.startsWith('admin/') ||
    joined.startsWith('courses/') ||
    joined.startsWith('games/') ||
    joined.startsWith('notifications/')
  ) {
    return 65_536; // 64 KB for structured control mutations
  }
  return DEFAULT_BODY_LIMIT_BYTES;
}

export function parseBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader) return null;
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  const token = parts[1];
  if (token.length < 10 || /[\r\n]/.test(token)) return null;
  return token;
}

export function extractAllowedOrigins(requestOrigin: string, envValues: Record<string, string | undefined>): Set<string> {
  const allowed = new Set<string>();
  const addOrigin = (candidate?: string | null) => {
    if (!candidate) return;
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === '*') return;
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        allowed.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore malformed env origin
    }
  };

  addOrigin(requestOrigin);
  addOrigin(envValues.NEXT_PUBLIC_SITE_URL);
  addOrigin(envValues.NEXT_PUBLIC_APP_URL);
  addOrigin(envValues.VERCEL_URL);
  addOrigin(envValues.VERCEL_BRANCH_URL);
  addOrigin(envValues.VERCEL_PROJECT_PRODUCTION_URL);
  for (const extra of (envValues.ALLOWED_ORIGINS || '').split(',')) {
    addOrigin(extra);
  }
  return allowed;
}

export function checkCookieCsrfOrigin(params: {
  method: string;
  hasBearerAuth: boolean;
  originHeader: string | null;
  refererHeader: string | null;
  requestOrigin: string;
  env?: Record<string, string | undefined>;
}): { ok: true } | { ok: false; code: 'CSRF_ORIGIN_REQUIRED' | 'CSRF_ORIGIN_MISMATCH'; message: string } {
  if (!MUTATING_METHODS.has(params.method.toUpperCase()) || params.hasBearerAuth) {
    return { ok: true };
  }

  let candidateOrigin: string | null = null;
  if (params.originHeader) {
    if (params.originHeader.trim().toLowerCase() === 'null') {
      return {
        ok: false,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Cross-site mutation rejected (null Origin).',
      };
    }
    try {
      candidateOrigin = new URL(params.originHeader.trim()).origin.toLowerCase();
    } catch {
      return {
        ok: false,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Invalid Origin header.',
      };
    }
  } else if (params.refererHeader) {
    try {
      candidateOrigin = new URL(params.refererHeader.trim()).origin.toLowerCase();
    } catch {
      return {
        ok: false,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Invalid Referer header.',
      };
    }
  }

  if (!candidateOrigin) {
    return {
      ok: false,
      code: 'CSRF_ORIGIN_REQUIRED',
      message: 'Origin header is required for cookie-authenticated mutations.',
    };
  }

  const allowed = extractAllowedOrigins(params.requestOrigin, params.env || process.env);
  if (!allowed.has(candidateOrigin)) {
    return {
      ok: false,
      code: 'CSRF_ORIGIN_MISMATCH',
      message: 'Cross-origin mutation rejected.',
    };
  }

  return { ok: true };
}

export function validateProxyPathSegments(
  pathSegments: string[]
): { ok: true } | { ok: false; status: 400 | 404; code: string; message: string } {
  if (pathSegments.length === 0 || !ALLOWED_V1_PREFIXES.has(pathSegments[0])) {
    return { ok: false, status: 404, code: 'NOT_FOUND', message: 'API module not found.' };
  }

  for (const seg of pathSegments) {
    let decoded = seg;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      return { ok: false, status: 400, code: 'INVALID_PATH', message: 'Malformed API path encoding.' };
    }
    if (
      !seg ||
      seg === '.' ||
      seg === '..' ||
      decoded === '..' ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0')
    ) {
      return { ok: false, status: 400, code: 'INVALID_PATH', message: 'Invalid API path.' };
    }
  }
  return { ok: true };
}

export function getFastApiBaseUrl(env: Record<string, string | undefined> = process.env): string | null {
  const raw = (env.FASTAPI_BACKEND_URL || env.FASTAPI_INTERNAL_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return raw.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function resolveLegacyFallbackTarget(
  pathSegments: string[],
  method: string,
  search: string
): string | null {
  const m = method.toUpperCase();
  const key = pathSegments.join('/');

  if (m === 'GET' && key === 'health') return `/api/health${search}`;
  if (m === 'GET' && key === 'code/problems') return `/api/coding/problems${search}`;
  if (m === 'GET' && pathSegments.length === 3 && pathSegments[0] === 'code' && pathSegments[1] === 'problems') {
    return `/api/coding/problems/${encodeURIComponent(pathSegments[2])}${search}`;
  }
  if (m === 'GET' && key === 'code/sheets') return `/api/coding/sheets${search}`;
  if (m === 'GET' && key === 'code/submissions') return `/api/coding/submissions${search}`;
  if (m === 'POST' && key === 'code/execute') return `/api/coding/execute${search}`;
  if (m === 'GET' && key === 'games/stats') return `/api/games/stats${search}`;
  return null;
}

export async function readBoundedBody(
  bodyStream: ReadableStream<Uint8Array> | null,
  contentLengthHeader: string | null,
  maxBytes: number
): Promise<{ ok: true; body: Uint8Array } | { ok: false; status: 413; code: 'PAYLOAD_TOO_LARGE'; message: string }> {
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Request exceeds ${maxBytes} byte limit for this endpoint.`,
      };
    }
  }

  if (!bodyStream) {
    return { ok: true, body: new Uint8Array(0) };
  }

  const reader = bodyStream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: `Request exceeds ${maxBytes} byte limit for this endpoint.`,
        };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, body: combined };
}

export function pickSafeUpstreamHeaders(upstreamHeaders: Headers, fallbackRequestId: string): Headers {
  const out = new Headers();
  for (const name of SAFE_RESPONSE_HEADERS) {
    const val = upstreamHeaders.get(name);
    if (val !== null) {
      out.set(name, val);
    }
  }
  if (!out.get('x-request-id')) {
    out.set('x-request-id', fallbackRequestId);
  }
  if (!out.get('content-type')) {
    out.set('content-type', 'application/json');
  }
  return out;
}

export function normalizeUpstreamStatus(status: number): number {
  return status >= 200 && status < 600 ? status : 502;
}

export interface BffProxyDeps {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  resolveCookieAccessToken?: () => Promise<string | null>;
  nowImpl?: () => number;
}

function errorJsonResponse(
  status: number,
  code: string,
  message: string,
  requestId: string,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      success: false,
      data: null,
      meta: {},
      error: { code, message },
      requestId,
    }),
    {
      status,
      headers: {
        'content-type': 'application/json',
        'x-request-id': requestId,
        ...extraHeaders,
      },
    }
  );
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String((err as { name?: unknown }).name) : '';
  return name === 'TimeoutError' || name === 'AbortError';
}

export async function executeBffProxyRequest(
  request: Request,
  pathSegments: string[],
  deps: BffProxyDeps = {}
): Promise<Response> {
  const fetchFn = deps.fetchImpl || globalThis.fetch;
  const env = deps.env || process.env;
  const nowFn = deps.nowImpl || Date.now;
  const startedAtMs = nowFn();
  const reqId = validateOrGenerateRequestId(request.headers.get('x-request-id'));
  const parsedUrl = new URL(request.url);

  const pathCheck = validateProxyPathSegments(pathSegments);
  if (!pathCheck.ok) {
    return errorJsonResponse(pathCheck.status, pathCheck.code, pathCheck.message, reqId);
  }

  const bearerToken = parseBearerToken(request.headers.get('authorization'));
  const csrfCheck = checkCookieCsrfOrigin({
    method: request.method,
    hasBearerAuth: Boolean(bearerToken),
    originHeader: request.headers.get('origin'),
    refererHeader: request.headers.get('referer'),
    requestOrigin: parsedUrl.origin,
    env,
  });
  if (!csrfCheck.ok) {
    return errorJsonResponse(403, csrfCheck.code, csrfCheck.message, reqId);
  }

  let bodyBytes: Uint8Array | undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const maxBytes = getEndpointBodyLimitBytes(pathSegments);
    const bodyResult = await readBoundedBody(request.body, request.headers.get('content-length'), maxBytes);
    if (!bodyResult.ok) {
      return errorJsonResponse(bodyResult.status, bodyResult.code, bodyResult.message, reqId);
    }
    bodyBytes = bodyResult.body;
  }

  const forwardToLegacyIfMapped = async (): Promise<Response | null> => {
    if (env.ENABLE_LEGACY_BFF_FALLBACK === 'false') return null;
    const legacyPath = resolveLegacyFallbackTarget(pathSegments, request.method, parsedUrl.search);
    if (!legacyPath) return null;

    const legacyTimeoutMs = computeLegacyFallbackTimeoutMs(nowFn() - startedAtMs);
    if (legacyTimeoutMs <= 0) return null;

    const legacyHeaders = new Headers();
    legacyHeaders.set('X-Request-Id', reqId);
    const accept = request.headers.get('accept');
    if (accept) legacyHeaders.set('Accept', accept);
    const ct = request.headers.get('content-type');
    if (ct) legacyHeaders.set('Content-Type', ct);
    const cookie = request.headers.get('cookie');
    if (cookie) legacyHeaders.set('Cookie', cookie);
    if (bearerToken) legacyHeaders.set('Authorization', `Bearer ${bearerToken}`);
    const origin = request.headers.get('origin');
    if (origin) legacyHeaders.set('Origin', origin);

    const legacyUrl = `${parsedUrl.origin}${legacyPath}`;
    try {
      const res = await fetchFn(legacyUrl, {
        method: request.method,
        headers: legacyHeaders,
        body: bodyBytes && bodyBytes.byteLength > 0 ? Buffer.from(bodyBytes) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(legacyTimeoutMs),
      });
      const safeHeaders = pickSafeUpstreamHeaders(res.headers, reqId);
      safeHeaders.set('X-Bff-Fallback', 'legacy-nextjs');
      const payload = await res.arrayBuffer();
      return new Response(payload, {
        status: normalizeUpstreamStatus(res.status),
        headers: safeHeaders,
      });
    } catch {
      return null;
    }
  };

  const baseUrl = getFastApiBaseUrl(env);
  if (!baseUrl) {
    const fallback = await forwardToLegacyIfMapped();
    if (fallback) return fallback;
    return errorJsonResponse(
      503,
      'FASTAPI_BACKEND_UNCONFIGURED',
      'FastAPI upstream is not configured for this route.',
      reqId
    );
  }

  const upstreamHeaders = new Headers();
  upstreamHeaders.set('X-Request-Id', reqId);
  upstreamHeaders.set('Accept', 'application/json');
  const contentType = request.headers.get('content-type');
  if (contentType) upstreamHeaders.set('Content-Type', contentType);

  if (bearerToken) {
    upstreamHeaders.set('Authorization', `Bearer ${bearerToken}`);
  } else if (deps.resolveCookieAccessToken) {
    const cookieToken = await deps.resolveCookieAccessToken();
    if (cookieToken) {
      upstreamHeaders.set('Authorization', `Bearer ${cookieToken}`);
    }
  }

  const upstreamUrl = `${baseUrl}/api/v1/${pathSegments.map(encodeURIComponent).join('/')}${parsedUrl.search}`;
  const upstreamTimeoutMs = getFastApiTimeoutMs(env, nowFn() - startedAtMs);
  if (upstreamTimeoutMs <= 0) {
    const fallback = await forwardToLegacyIfMapped();
    if (fallback) return fallback;
    return errorJsonResponse(
      504,
      'FASTAPI_UPSTREAM_TIMEOUT',
      'Insufficient remaining route execution budget for upstream FastAPI request.',
      reqId,
      { 'retry-after': '5' }
    );
  }
  try {
    const upstreamRes = await fetchFn(upstreamUrl, {
      method: request.method,
      headers: upstreamHeaders,
      body: bodyBytes && bodyBytes.byteLength > 0 ? Buffer.from(bodyBytes) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(upstreamTimeoutMs),
    });

    if (upstreamRes.status >= 502 && upstreamRes.status <= 504) {
      const fallback = await forwardToLegacyIfMapped();
      if (fallback) return fallback;
    }

    const safeHeaders = pickSafeUpstreamHeaders(upstreamRes.headers, reqId);
    const payload = await upstreamRes.arrayBuffer();
    return new Response(payload, {
      status: normalizeUpstreamStatus(upstreamRes.status),
      headers: safeHeaders,
    });
  } catch (err) {
    const fallback = await forwardToLegacyIfMapped();
    if (fallback) return fallback;
    if (isTimeoutError(err)) {
      return errorJsonResponse(
        504,
        'FASTAPI_UPSTREAM_TIMEOUT',
        'Upstream FastAPI service timed out (staging cold start or overloaded).',
        reqId,
        { 'retry-after': '5' }
      );
    }
    return errorJsonResponse(
      502,
      'FASTAPI_UPSTREAM_UNREACHABLE',
      'Upstream FastAPI service is unreachable.',
      reqId,
      { 'retry-after': '5' }
    );
  }
}
