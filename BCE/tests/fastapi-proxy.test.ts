/**
 * tests/fastapi-proxy.test.ts
 * Run with: node --test tests/fastapi-proxy.test.ts
 *
 * Verifies Next.js BFF security, CSRF origin checks, Bearer preservation,
 * request ID validation, endpoint-specific payload limits, legacy fallback,
 * and header/status preservation without mutating production DB or deploying.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type * as ProxyMod from '../src/lib/fastapi-proxy';

const {
  executeBffProxyRequest,
  getEndpointBodyLimitBytes,
  validateOrGenerateRequestId,
} = (await import(new URL('../src/lib/fastapi-proxy.ts', import.meta.url).href)) as typeof ProxyMod;

const SITE_ORIGIN = 'https://institute-ashen.vercel.app';
const BASE_ENV = {
  FASTAPI_BACKEND_URL: 'https://fastapi.internal.example',
  NEXT_PUBLIC_SITE_URL: SITE_ORIGIN,
  ENABLE_LEGACY_BFF_FALLBACK: 'true',
};

test('CSRF rejects missing or cross-origin cookie mutations and permits legitimate same-origin requests', async () => {
  let upstreamCalls = 0;
  const mockFetch = async () => {
    upstreamCalls += 1;
    return new Response(JSON.stringify({ success: true, data: { id: 'sess-1' } }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  };

  // Cross-origin cookie mutation -> rejected 403 before upstream fetch
  const crossOriginReq = new Request(`${SITE_ORIGIN}/api/v1/games/sessions`, {
    method: 'POST',
    headers: {
      origin: 'https://attacker.example',
      cookie: 'sb-auth-token=cookie-val',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ game_type: 'tic_tac_toe' }),
  });
  const crossRes = await executeBffProxyRequest(crossOriginReq, ['games', 'sessions'], {
    fetchImpl: mockFetch as any,
    env: BASE_ENV,
    resolveCookieAccessToken: async () => 'cookie-jwt-token-valid',
  });
  assert.equal(crossRes.status, 403);
  assert.equal((await crossRes.json()).error.code, 'CSRF_ORIGIN_MISMATCH');
  assert.equal(upstreamCalls, 0);

  // Missing Origin & Referer on cookie mutation -> rejected 403
  const noOriginReq = new Request(`${SITE_ORIGIN}/api/v1/games/sessions`, {
    method: 'POST',
    headers: {
      cookie: 'sb-auth-token=cookie-val',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ game_type: 'tic_tac_toe' }),
  });
  const noOriginRes = await executeBffProxyRequest(noOriginReq, ['games', 'sessions'], {
    fetchImpl: mockFetch as any,
    env: BASE_ENV,
    resolveCookieAccessToken: async () => 'cookie-jwt-token-valid',
  });
  assert.equal(noOriginRes.status, 403);
  assert.equal((await noOriginRes.json()).error.code, 'CSRF_ORIGIN_REQUIRED');
  assert.equal(upstreamCalls, 0);

  // Same-origin cookie mutation -> allowed cleanly and forwards cookie JWT
  let forwardedAuth: string | null = null;
  const sameOriginReq = new Request(`${SITE_ORIGIN}/api/v1/games/sessions`, {
    method: 'POST',
    headers: {
      origin: SITE_ORIGIN,
      cookie: 'sb-auth-token=cookie-val',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ game_type: 'tic_tac_toe' }),
  });
  const sameRes = await executeBffProxyRequest(sameOriginReq, ['games', 'sessions'], {
    fetchImpl: (async (_url: any, init: any) => {
      forwardedAuth = new Headers(init?.headers).get('authorization');
      return new Response(JSON.stringify({ success: true, data: { id: 'sess-1' } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as any,
    env: BASE_ENV,
    resolveCookieAccessToken: async () => 'cookie-jwt-token-12345',
  });
  assert.equal(sameRes.status, 201);
  assert.equal(forwardedAuth, 'Bearer cookie-jwt-token-12345');
});

test('Bearer-token authentication bypasses cookie CSRF check and preserves exact token upstream', async () => {
  let cookieResolverCalled = false;
  let capturedAuth: string | null = null;

  const bearerReq = new Request(`${SITE_ORIGIN}/api/v1/games/sessions`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer eyJhbGciOiJFUzI1NiJ9.payload.sig',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ game_type: 'tic_tac_toe' }),
  });

  const res = await executeBffProxyRequest(bearerReq, ['games', 'sessions'], {
    fetchImpl: (async (_url: any, init: any) => {
      capturedAuth = new Headers(init?.headers).get('authorization');
      return new Response(JSON.stringify({ success: true, data: { id: 'ok' } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as any,
    env: BASE_ENV,
    resolveCookieAccessToken: async () => {
      cookieResolverCalled = true;
      return 'should-not-use-cookie';
    },
  });

  assert.equal(res.status, 201);
  assert.equal(cookieResolverCalled, false);
  assert.equal(capturedAuth, 'Bearer eyJhbGciOiJFUzI1NiJ9.payload.sig');
});

test('Validates incoming request IDs and replaces invalid/injection strings with fresh UUIDs', async () => {
  const valid = validateOrGenerateRequestId('req-smartlearn-001');
  assert.equal(valid, 'req-smartlearn-001');

  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  assert.match(validateOrGenerateRequestId('short'), uuidRe);
  assert.match(validateOrGenerateRequestId('bad header with spaces'), uuidRe);
  assert.match(validateOrGenerateRequestId('a'.repeat(160)), uuidRe);

  let seenUpstreamReqId: string | null = null;
  const req = new Request(`${SITE_ORIGIN}/api/v1/health`, {
    method: 'GET',
    headers: { 'x-request-id': 'bad$char!id' },
  });
  const res = await executeBffProxyRequest(req, ['health'], {
    fetchImpl: (async (_url: any, init: any) => {
      seenUpstreamReqId = new Headers(init?.headers).get('x-request-id');
      return new Response('{"success":true}', { status: 200 });
    }) as any,
    env: BASE_ENV,
  });

  assert.ok(seenUpstreamReqId);
  assert.match(seenUpstreamReqId!, uuidRe);
  assert.equal(res.headers.get('x-request-id'), seenUpstreamReqId);
});

test('FastAPI unavailable uses genuine legacy Next.js fallback for mapped routes and honest 503 for unmapped routes', async () => {
  const calls: string[] = [];

  // Mapped route falls back to genuine /api/coding/problems when FastAPI is unconfigured
  const mappedReq = new Request(`${SITE_ORIGIN}/api/v1/code/problems?q=sum`, {
    method: 'GET',
    headers: { cookie: 'sb-auth=1', authorization: 'Bearer test-jwt-1234567890' },
  });
  const mappedRes = await executeBffProxyRequest(mappedReq, ['code', 'problems'], {
    fetchImpl: (async (url: any) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ data: [{ title: 'Two Sum' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as any,
    env: { NEXT_PUBLIC_SITE_URL: SITE_ORIGIN, ENABLE_LEGACY_BFF_FALLBACK: 'true' },
  });
  assert.equal(mappedRes.status, 200);
  assert.equal(mappedRes.headers.get('x-bff-fallback'), 'legacy-nextjs');
  assert.equal(calls[0], `${SITE_ORIGIN}/api/coding/problems?q=sum`);
  assert.deepEqual(await mappedRes.json(), { data: [{ title: 'Two Sum' }] });

  // Upstream failure (503) on mapped route also triggers fallback cleanly
  const failoverCalls: string[] = [];
  const failoverRes = await executeBffProxyRequest(mappedReq, ['code', 'problems'], {
    fetchImpl: (async (url: any) => {
      failoverCalls.push(String(url));
      if (String(url).startsWith(BASE_ENV.FASTAPI_BACKEND_URL)) {
        return new Response('down', { status: 503 });
      }
      return new Response(JSON.stringify({ data: [{ title: 'Two Sum' }] }), { status: 200 });
    }) as any,
    env: BASE_ENV,
  });
  assert.equal(failoverRes.status, 200);
  assert.equal(failoverCalls.length, 2);
  assert.equal(failoverRes.headers.get('x-bff-fallback'), 'legacy-nextjs');

  // Client auth rejection (403) MUST NOT trigger fallback
  const forbiddenRes = await executeBffProxyRequest(mappedReq, ['code', 'problems'], {
    fetchImpl: (async () => new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })) as any,
    env: BASE_ENV,
  });
  assert.equal(forbiddenRes.status, 403);
  assert.equal(forbiddenRes.headers.get('x-bff-fallback'), null);

  // Unmapped route when FastAPI unconfigured returns honest 503 without misleading fallback claim
  const unmappedReq = new Request(`${SITE_ORIGIN}/api/v1/platform/dashboard`, { method: 'GET' });
  const unmappedRes = await executeBffProxyRequest(unmappedReq, ['platform', 'dashboard'], {
    env: { NEXT_PUBLIC_SITE_URL: SITE_ORIGIN },
  });
  assert.equal(unmappedRes.status, 503);
  const unmappedJson = await unmappedRes.json();
  assert.equal(unmappedJson.error.code, 'FASTAPI_BACKEND_UNCONFIGURED');
  assert.doesNotMatch(unmappedJson.error.message, /use next\.js fallback route/i);
});

test('Enforces endpoint-specific payload size limits (both declared and chunked) and preserves safe headers/statuses', async () => {
  assert.equal(getEndpointBodyLimitBytes(['games', 'sessions']), 65_536);
  assert.equal(getEndpointBodyLimitBytes(['code', 'execute']), 262_144);
  assert.equal(getEndpointBodyLimitBytes(['runtimes', 'workspace', 'files']), 524_288);

  // Chunked body without Content-Length exceeding 64 KB on games/sessions -> 413
  const oversizedStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(70_000));
      controller.close();
    },
  });
  const chunkedOversizedReq = new Request(`${SITE_ORIGIN}/api/v1/games/sessions`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-jwt-1234567890' },
    body: oversizedStream,
    duplex: 'half',
  } as RequestInit);
  const chunkedRes = await executeBffProxyRequest(chunkedOversizedReq, ['games', 'sessions'], {
    env: BASE_ENV,
  });
  assert.equal(chunkedRes.status, 413);
  assert.equal((await chunkedRes.json()).error.code, 'PAYLOAD_TOO_LARGE');

  // 150 KB allowed on code/execute (256 KB ceiling), while stripping unsafe upstream headers
  const okCodeReq = new Request(`${SITE_ORIGIN}/api/v1/code/execute`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-jwt-1234567890',
      'content-type': 'application/json',
      'x-request-id': 'req-code-exec-99',
    },
    body: 'x'.repeat(150_000),
  });
  const codeRes = await executeBffProxyRequest(okCodeReq, ['code', 'execute'], {
    fetchImpl: (async () =>
      new Response(JSON.stringify({ ok: false }), {
        status: 429,
        headers: {
          'content-type': 'application/json',
          'retry-after': '12',
          'x-process-time-ms': '4.2',
          'set-cookie': 'evil=secret',
          server: 'uvicorn-internal',
        },
      })) as any,
    env: BASE_ENV,
  });
  assert.equal(codeRes.status, 429);
  assert.equal(codeRes.headers.get('retry-after'), '12');
  assert.equal(codeRes.headers.get('x-process-time-ms'), '4.2');
  assert.equal(codeRes.headers.get('x-request-id'), 'req-code-exec-99');
  assert.equal(codeRes.headers.get('set-cookie'), null);
  assert.equal(codeRes.headers.get('server'), null);
});

