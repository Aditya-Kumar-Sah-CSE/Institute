/**
 * tests/github-foundation.test.ts
 * Run with: node --test tests/github-foundation.test.ts
 *
 * Tests Phase 1 security foundation for GitHub-first solution storage:
 * - Dedicated 32-byte ENCRYPTION_SECRET enforcement, rotation & legacy migration
 * - GitHub App config validation, RS256 JWT signing & verification
 * - Installation token downscoping, permission enforcement & expiry refresh
 * - Rate-limit handling, error sanitization & webhook HMAC verification
 * - User isolation, cross-user access denial, public repo ack & battle embargo
 * - Deterministic slug & path traversal defenses
 * - Static RLS / isolation contract verification of migration 20270101181000
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

// Allow Node's native TS loader to resolve extensionless relative imports (matching tsconfig moduleResolution: bundler).
const registerHooksFn = (nodeModule as unknown as {
  registerHooks?: (hooks: {
    resolve: (
      specifier: string,
      context: { parentURL?: string },
      nextResolve: (spec: string, ctx: { parentURL?: string }) => unknown
    ) => unknown;
  }) => void;
}).registerHooks;

registerHooksFn?.({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file://') &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      const parentPath = fileURLToPath(context.parentURL);
      const candidate = path.resolve(path.dirname(parentPath), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const enc = await import('../src/lib/security/encryption');
const cfgMod = await import('../src/lib/github/config');
const jwtMod = await import('../src/lib/github/jwt');
const tokMod = await import('../src/lib/github/tokens');
const valMod = await import('../src/lib/github/validation');
const cliMod = await import('../src/lib/github/client');
const authMod = await import('../src/lib/github/authorization');
const errMod = await import('../src/lib/github/errors');

// Generate an ephemeral 2048-bit RSA keypair purely for testing (no hardcoded secrets).
const { privateKey: TEST_RSA_PRIVATE_PEM, publicKey: TEST_RSA_PUBLIC_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const { privateKey: WEAK_RSA_PRIVATE_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 1024,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function gen32ByteBase64(): string {
  return crypto.randomBytes(32).toString('base64');
}

function gen32ByteHex(): string {
  return crypto.randomBytes(32).toString('hex');
}

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function makeLegacyV1Ciphertext(plaintext: string, secret: string): string {
  const key = crypto.createHash('sha256').update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

// ---------------------------------------------------------------------------
// 1. Encryption Security Tests
// ---------------------------------------------------------------------------

test('encryption fails closed when ENCRYPTION_SECRET is missing (even in dev/test)', () => {
  withEnv(
    {
      NODE_ENV: 'development',
      ENCRYPTION_SECRET: undefined,
      ENCRYPTION_SECRET_PREVIOUS: undefined,
      SUPABASE_SERVICE_ROLE_KEY: 'fake-service-role-key-that-must-not-be-used',
      NEXTAUTH_SECRET: 'fake-nextauth-secret-that-must-not-be-used',
    },
    () => {
      assert.throws(() => enc.encryptKey('ghu_secret_value'), /ENCRYPTION_SECRET/);
      assert.throws(() => enc.decryptKey('v2:00:00:00'), /ENCRYPTION_SECRET/);
    }
  );
});

test('encryption rejects weak, wrong-length, placeholder, and reused Supabase/NextAuth secrets', () => {
  const reusedKey = gen32ByteBase64();
  for (const badSecret of [
    'short',
    'not-base64-or-hex-secret-phrase-at-all-123456',
    'changeme',
    'smartlearn-local-dev-byok-ephemeral-key',
    crypto.randomBytes(16).toString('base64'),
    crypto.randomBytes(48).toString('base64'),
    reusedKey,
  ]) {
    withEnv(
      {
        ENCRYPTION_SECRET: badSecret,
        SUPABASE_SERVICE_ROLE_KEY: reusedKey,
        NEXTAUTH_SECRET: undefined,
      },
      () => {
        assert.throws(() => enc.encryptKey('my-token'), enc.EncryptionConfigError);
      }
    );
  }
});

test('encryption round-trips with base64 & hex 32-byte keys, random IVs, AAD binding, and tamper rejection', () => {
  const keyB64 = gen32ByteBase64();
  withEnv({ ENCRYPTION_SECRET: keyB64, ENCRYPTION_SECRET_PREVIOUS: undefined }, () => {
    const c1 = enc.encryptKey('secret-token-value', { aad: 'user-1:github' });
    const c2 = enc.encryptKey('secret-token-value', { aad: 'user-1:github' });
    assert.ok(c1.startsWith('v2:'));
    assert.notEqual(c1, c2, 'Each encryption must generate a fresh random IV');
    assert.equal(enc.decryptKey(c1, { aad: 'user-1:github' }), 'secret-token-value');
    assert.equal(enc.needsReencryption(c1, { aad: 'user-1:github' }), false);

    // Cross-context AAD mismatch must fail (prevents swapping ciphertexts between users/rows)
    assert.throws(() => enc.decryptKey(c1, { aad: 'user-2:github' }), enc.DecryptionError);

    // Tampered authTag must fail closed
    const parts = c1.split(':');
    const flippedTag = parts[2].slice(0, -1) + (parts[2].endsWith('0') ? '1' : '0');
    assert.throws(
      () => enc.decryptKey(`${parts[0]}:${parts[1]}:${flippedTag}:${parts[3]}`, { aad: 'user-1:github' }),
      enc.DecryptionError
    );

    // Malformed payloads must fail closed
    assert.throws(() => enc.decryptKey('not-valid'), enc.DecryptionError);
    assert.throws(() => enc.decryptKey('v2:aa:bb:cc'), enc.DecryptionError);
  });

  const keyHex = gen32ByteHex();
  withEnv({ ENCRYPTION_SECRET: keyHex }, () => {
    const c = enc.encryptKey('hex-key-secret');
    assert.equal(enc.decryptKey(c), 'hex-key-secret');
  });
});

test('encryption supports zero-downtime key rotation via ENCRYPTION_SECRET_PREVIOUS', () => {
  const oldKey = gen32ByteBase64();
  const newKey = gen32ByteBase64();

  const cipherOld = withEnv({ ENCRYPTION_SECRET: oldKey, ENCRYPTION_SECRET_PREVIOUS: undefined }, () =>
    enc.encryptKey('rotate-me', { aad: 'u1' })
  );

  withEnv({ ENCRYPTION_SECRET: newKey, ENCRYPTION_SECRET_PREVIOUS: oldKey }, () => {
    assert.equal(enc.decryptKey(cipherOld, { aad: 'u1' }), 'rotate-me');
    assert.equal(enc.needsReencryption(cipherOld, { aad: 'u1' }), true);
    const cipherNew = enc.encryptKey('rotate-me', { aad: 'u1' });
    assert.equal(enc.needsReencryption(cipherNew, { aad: 'u1' }), false);
  });
});

test('legacy v1 records stay decryptable ONLY via explicit ALLOW_LEGACY_KEY_MIGRATION opt-in', () => {
  const dedicatedKey = gen32ByteBase64();
  const legacyServiceKey = 'legacy-supabase-service-role-key-sample';
  const legacyCipher = makeLegacyV1Ciphertext('old-byok-key', legacyServiceKey);

  // Strict decryptKey() MUST reject legacy service-role-encrypted records even when flag is true
  withEnv(
    {
      ENCRYPTION_SECRET: dedicatedKey,
      SUPABASE_SERVICE_ROLE_KEY: legacyServiceKey,
      ALLOW_LEGACY_KEY_MIGRATION: 'true',
    },
    () => {
      assert.throws(() => enc.decryptKey(legacyCipher), enc.DecryptionError);
      assert.equal(enc.decryptLegacyRecord(legacyCipher), 'old-byok-key');
      assert.equal(enc.needsReencryption(legacyCipher), true);
    }
  );

  // decryptLegacyRecord() MUST fail closed when ALLOW_LEGACY_KEY_MIGRATION is NOT enabled
  withEnv(
    {
      ENCRYPTION_SECRET: dedicatedKey,
      SUPABASE_SERVICE_ROLE_KEY: legacyServiceKey,
      ALLOW_LEGACY_KEY_MIGRATION: undefined,
    },
    () => {
      assert.throws(() => enc.decryptLegacyRecord(legacyCipher), enc.DecryptionError);
    }
  );

  // v2 envelopes NEVER fall back to SUPABASE_SERVICE_ROLE_KEY even with migration flag on
  const v2Other = withEnv({ ENCRYPTION_SECRET: gen32ByteBase64() }, () => enc.encryptKey('v2-secret'));
  withEnv(
    {
      ENCRYPTION_SECRET: dedicatedKey,
      SUPABASE_SERVICE_ROLE_KEY: legacyServiceKey,
      ALLOW_LEGACY_KEY_MIGRATION: 'true',
    },
    () => {
      assert.throws(() => enc.decryptLegacyRecord(v2Other), enc.DecryptionError);
    }
  );
});

// ---------------------------------------------------------------------------
// 2. GitHub App Config & JWT Tests
// ---------------------------------------------------------------------------

test('loadGitHubAppConfig rejects missing/invalid credentials, weak RSA keys, and insecure URLs', () => {
  assert.throws(() => cfgMod.loadGitHubAppConfig({ env: {} }), errMod.GitHubConfigError);
  assert.throws(
    () => cfgMod.loadGitHubAppConfig({ env: { GITHUB_APP_ID: 'abc', GITHUB_APP_PRIVATE_KEY: TEST_RSA_PRIVATE_PEM } }),
    errMod.GitHubConfigError
  );
  assert.throws(
    () => cfgMod.loadGitHubAppConfig({ env: { GITHUB_APP_ID: '12345', GITHUB_APP_PRIVATE_KEY: 'not-a-pem' } }),
    errMod.GitHubConfigError
  );
  assert.throws(
    () => cfgMod.loadGitHubAppConfig({ env: { GITHUB_APP_ID: '12345', GITHUB_APP_PRIVATE_KEY: WEAK_RSA_PRIVATE_PEM } }),
    /2048/
  );
  assert.throws(
    () =>
      cfgMod.loadGitHubAppConfig({
        nodeEnv: 'production',
        env: {
          GITHUB_APP_ID: '12345',
          GITHUB_APP_PRIVATE_KEY: TEST_RSA_PRIVATE_PEM,
          GITHUB_API_BASE_URL: 'http://api.github.com',
        },
      }),
    /HTTPS/
  );
  assert.throws(
    () =>
      cfgMod.loadGitHubAppConfig({
        env: {
          GITHUB_APP_ID: '12345',
          GITHUB_APP_PRIVATE_KEY: TEST_RSA_PRIVATE_PEM,
          GITHUB_API_BASE_URL: 'https://user:pass@api.github.com',
        },
      }),
    /credentials/
  );

  // Escaped newlines in env var are normalized safely
  const escapedPem = TEST_RSA_PRIVATE_PEM.replace(/\n/g, '\\n');
  const loaded = cfgMod.loadGitHubAppConfig({
    env: {
      GITHUB_APP_ID: '987654',
      GITHUB_APP_PRIVATE_KEY: escapedPem,
      GITHUB_APP_SLUG: 'debuggerzz-solutions',
      GITHUB_WEBHOOK_SECRET: 'webhook-secret-at-least-16',
    },
    requireAppSlug: true,
    requireWebhookSecret: true,
  });
  assert.equal(loaded.appId, '987654');
  assert.equal(loaded.apiBaseUrl, 'https://api.github.com');
  assert.deepEqual(cfgMod.REQUIRED_GITHUB_WRITE_PERMISSIONS, { contents: 'write', metadata: 'read' });
});

test('generateGitHubAppJwt produces valid verifiable RS256 JWT within GitHub lifetime limit', () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const jwt = jwtMod.generateGitHubAppJwt({ appId: '424242', privateKeyPem: TEST_RSA_PRIVATE_PEM }, nowMs);
  const [h, p, s] = jwt.token.split('.');
  assert.ok(h && p && s);

  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  assert.equal(header.alg, 'RS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(payload.iss, '424242');
  assert.ok(payload.exp - payload.iat <= 600, 'GitHub App JWT lifetime must be <= 600 seconds');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${h}.${p}`);
  verifier.end();
  assert.equal(verifier.verify(TEST_RSA_PUBLIC_PEM, Buffer.from(s, 'base64url')), true);
});

// ---------------------------------------------------------------------------
// 3. Installation Tokens, Permissions, Expiry & Rate Limits
// ---------------------------------------------------------------------------

test('InstallationTokenManager downscopes repo/permissions, rejects weak grants & expired tokens, and refreshes cleanly', async () => {
  let currentNow = Date.UTC(2027, 0, 1, 12, 0, 0);
  let callCount = 0;
  let capturedBody: any = null;

  const config = cfgMod.loadGitHubAppConfig({
    env: { GITHUB_APP_ID: '111', GITHUB_APP_PRIVATE_KEY: TEST_RSA_PRIVATE_PEM },
  });

  const manager = new tokMod.InstallationTokenManager({
    config,
    now: () => currentNow,
    fetchImpl: async (_url, init) => {
      callCount += 1;
      capturedBody = JSON.parse(String(init?.body || '{}'));
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            token: 'ghs_first_valid_token_abc123',
            expires_at: new Date(currentNow + 60 * 60 * 1000).toISOString(),
            permissions: { contents: 'write', metadata: 'read' },
          }),
          { status: 201 }
        );
      }
      if (callCount === 2) {
        // Already expired token -> must reject!
        return new Response(
          JSON.stringify({
            token: 'ghs_expired_token',
            expires_at: new Date(currentNow - 10_000).toISOString(),
            permissions: { contents: 'write', metadata: 'read' },
          }),
          { status: 201 }
        );
      }
      if (callCount === 3) {
        // Insufficient permissions (read-only when write requested) -> must reject!
        return new Response(
          JSON.stringify({
            token: 'ghs_readonly_token',
            expires_at: new Date(currentNow + 60 * 60 * 1000).toISOString(),
            permissions: { contents: 'read', metadata: 'read' },
          }),
          { status: 201 }
        );
      }
      return new Response(
        JSON.stringify({
          token: 'ghs_refreshed_valid_token_xyz',
          expires_at: new Date(currentNow + 60 * 60 * 1000).toISOString(),
          permissions: { contents: 'write', metadata: 'read' },
        }),
        { status: 201 }
      );
    },
  });

  const t1 = await manager.getToken({ installationId: 77, repositoryId: 555, mode: 'write' });
  assert.equal(t1.token, 'ghs_first_valid_token_abc123');
  assert.deepEqual(capturedBody, {
    permissions: { contents: 'write', metadata: 'read' },
    repository_ids: [555],
  });

  // Cache hit inside lifetime
  const t1Cached = await manager.getToken({ installationId: 77, repositoryId: 555, mode: 'write' });
  assert.equal(t1Cached.token, t1.token);
  assert.equal(callCount, 1);

  // Advance clock inside 5-minute expiry safety buffer -> triggers refresh -> gets expired token -> throws
  currentNow += 56 * 60 * 1000;
  await assert.rejects(
    () => manager.getToken({ installationId: 77, repositoryId: 555, mode: 'write' }),
    errMod.GitHubAuthError
  );

  // Next call gets read-only grant for write mode -> throws GitHubPermissionError
  await assert.rejects(
    () => manager.getToken({ installationId: 77, repositoryId: 555, mode: 'write' }),
    errMod.GitHubPermissionError
  );

  // Next call succeeds with refreshed write token
  const t4 = await manager.getToken({ installationId: 77, repositoryId: 555, mode: 'write' });
  assert.equal(t4.token, 'ghs_refreshed_valid_token_xyz');
});

test('GitHubApiClient refreshes once on 401 GET, classifies 429/403 rate limits vs permission errors, and sanitizes errors', async () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const config = cfgMod.loadGitHubAppConfig({
    env: { GITHUB_APP_ID: '222', GITHUB_APP_PRIVATE_KEY: TEST_RSA_PRIVATE_PEM },
  });

  let tokenSeq = 0;
  let apiCalls = 0;

  const client = new cliMod.GitHubApiClient({
    config,
    now: () => nowMs,
    fetchImpl: async (url) => {
      const sUrl = String(url);
      if (sUrl.includes('/access_tokens')) {
        tokenSeq += 1;
        return new Response(
          JSON.stringify({
            token: `ghs_tok_${tokenSeq}_0123456789abcdef`,
            expires_at: new Date(nowMs + 3600_000).toISOString(),
            permissions: { contents: 'write', metadata: 'read' },
          }),
          { status: 201 }
        );
      }

      apiCalls += 1;
      if (apiCalls === 1) {
        return new Response(JSON.stringify({ message: 'Bad credentials Bearer ghs_secret123456789' }), { status: 401 });
      }
      if (apiCalls === 2) {
        return new Response(
          JSON.stringify({ total_count: 1, repositories: [{ id: 10, name: 'sols', full_name: 'alice/sols', owner: { login: 'alice' }, private: true, default_branch: 'main', permissions: { push: true, pull: true } }] }),
          { status: 200 }
        );
      }
      if (apiCalls === 3) {
        return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
          status: 429,
          headers: { 'retry-after': '120' },
        });
      }
      if (apiCalls === 4) {
        return new Response(JSON.stringify({ message: 'Forbidden resource' }), {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(nowMs / 1000) + 90) },
        });
      }
      return new Response(JSON.stringify({ message: 'Resource not accessible by integration' }), { status: 403 });
    },
  });

  // 401 -> token evicted -> retried once -> succeeds
  const list = await client.listInstallationRepositories(99);
  assert.equal(list.repositories.length, 1);
  assert.equal(tokenSeq, 2);

  // 429 rate limit
  await assert.rejects(
    () => client.listInstallationRepositories(99),
    (err: any) => err instanceof errMod.GitHubRateLimitError && err.retryAfterSeconds === 120
  );

  // 403 with x-ratelimit-remaining: 0 -> classified as rate limit
  await assert.rejects(
    () => client.listInstallationRepositories(99),
    (err: any) => err instanceof errMod.GitHubRateLimitError && err.retryAfterSeconds === 90
  );

  // 403 without rate limit -> permission error
  await assert.rejects(
    () => client.listInstallationRepositories(99),
    errMod.GitHubPermissionError
  );

  // Error sanitization strips tokens & PEM blocks
  const sanitized = errMod.sanitizeGitHubErrorMessage(`Bearer ghs_aaaaaaaaaaaaaaaaaaaa ${TEST_RSA_PRIVATE_PEM}`);
  assert.ok(!sanitized.includes('ghs_'));
  assert.ok(!sanitized.includes('BEGIN PRIVATE KEY'));
});

// ---------------------------------------------------------------------------
// 4. User Isolation, Cross-User Access, Public Ack & Live Battle Embargo
// ---------------------------------------------------------------------------

test('authorization helpers enforce user isolation, redact tokens, require public ack, and enforce battle embargo', () => {
  assert.throws(() => authMod.requireAuthenticatedUser(null), errMod.GitHubAuthError);

  const connA = {
    id: 'conn-a',
    user_id: 'user-a',
    github_user_id: 1001,
    github_username: 'alice',
    github_avatar_url: null,
    installation_id: 5001,
    encrypted_user_token: 'v2:secret',
    encrypted_user_refresh_token: 'v2:refresh',
    sync_status: 'idle' as const,
    last_error: null,
    connected_at: '2027-01-01T00:00:00Z',
    disconnected_at: null,
    updated_at: '2027-01-01T00:00:00Z',
  };

  const repoA = {
    id: 'repo-a',
    user_id: 'user-a',
    connection_id: 'conn-a',
    repo_id: 9001,
    repo_owner: 'alice',
    repo_name: 'debuggerzz-solutions',
    full_name: 'alice/debuggerzz-solutions',
    is_private: true,
    public_repo_ack_at: null,
    default_branch: 'main',
    root_path: '',
    permissions: { contents: 'write', metadata: 'read' },
    is_active: true,
    last_commit_sha: null,
    last_sync_at: null,
  };

  // Cross-user access denied
  assert.throws(() => authMod.assertConnectionOwnership('user-b', connA), errMod.GitHubPermissionError);
  assert.throws(() => authMod.assertRepositoryOwnership('user-b', repoA, connA), errMod.GitHubPermissionError);

  // Revoked connection rejected even for owner
  assert.throws(
    () => authMod.assertConnectionOwnership('user-a', { ...connA, sync_status: 'revoked' }),
    errMod.GitHubAuthError
  );

  // Safe DTO strips all secrets and internal installation_id
  const dto = authMod.toSafeConnectionDto(connA, repoA) as Record<string, any>;
  assert.equal('encrypted_user_token' in dto, false);
  assert.equal('encrypted_user_refresh_token' in dto, false);
  assert.equal('installation_id' in dto, false);

  // Public repo requires explicit acknowledgement
  assert.throws(() => authMod.assertPublicRepoAcknowledged({ isPrivate: false }), errMod.GitHubConflictError);
  assert.doesNotThrow(() => authMod.assertPublicRepoAcknowledged({ isPrivate: false, acknowledgePublic: true }));
  assert.doesNotThrow(() => authMod.assertPublicRepoAcknowledged({ isPrivate: true }));

  // Live Battle embargo blocks SCHEDULED, LIVE, and non-cancelled future end_time
  const now = Date.UTC(2027, 0, 1, 12, 0, 0);
  assert.throws(() => authMod.assertNoBattleEmbargo([{ id: 'b1', status: 'SCHEDULED', end_time: null }], now), errMod.GitHubConflictError);
  assert.throws(() => authMod.assertNoBattleEmbargo([{ id: 'b2', status: 'LIVE', end_time: null }], now), errMod.GitHubConflictError);
  assert.throws(
    () => authMod.assertNoBattleEmbargo([{ id: 'b3', status: 'COMPLETED', end_time: new Date(now + 60_000).toISOString() }], now),
    errMod.GitHubConflictError
  );
  assert.doesNotThrow(() =>
    authMod.assertNoBattleEmbargo([{ id: 'b4', status: 'COMPLETED', end_time: new Date(now - 60_000).toISOString() }], now)
  );
  assert.doesNotThrow(() =>
    authMod.assertNoBattleEmbargo([{ id: 'b5', status: 'CANCELLED', end_time: new Date(now + 60_000).toISOString() }], now)
  );
});

// ---------------------------------------------------------------------------
// 5. Validation, Webhook HMAC & Deterministic Slug Tests
// ---------------------------------------------------------------------------

test('validation blocks path traversal, reserved names, MCQ languages, and invalid webhook signatures', () => {
  assert.equal(valMod.toCanonicalSlug('Café & DP — Level 1!!'), 'cafe-and-dp-level-1');
  assert.equal(valMod.toCanonicalSlug('CON'), 'item-con');
  assert.equal(valMod.toCanonicalSlug('---'), 'item');

  const dup = valMod.buildDeterministicUniqueSlug('two-sum', 'uuid-123', new Set(['two-sum']));
  assert.equal(dup, valMod.buildDeterministicUniqueSlug('two-sum', 'uuid-123', new Set(['two-sum'])));
  assert.match(dup, /^two-sum-[0-9a-f]{8}$/);

  assert.equal(
    valMod.buildCanonicalSolutionPath({ problemSlug: 'two-sum', language: 'cpp17' }),
    'problems/two-sum/solution.cpp'
  );
  assert.throws(() => valMod.buildCanonicalSolutionPath({ problemSlug: 'two-sum', language: 'mcq_single' }), errMod.GitHubValidationError);
  assert.throws(() => valMod.validateRepoFilePath('../etc/passwd'), errMod.GitHubValidationError);
  assert.throws(() => valMod.validateRepoFilePath('.github/workflows/pwn.yml'), errMod.GitHubValidationError);
  assert.throws(() => valMod.validateRepoFilePath('.git/config'), errMod.GitHubValidationError);
  assert.throws(() => valMod.validateRepoFilePath('/abs/path.cpp'), errMod.GitHubValidationError);
  assert.equal(valMod.validateRepoFilePath('.debuggerzz/manifest.json'), '.debuggerzz/manifest.json');
  assert.equal(valMod.validateRepoFilePath('debuggerzz/.debuggerzz/manifest.json'), 'debuggerzz/.debuggerzz/manifest.json');

  const secret = 'super-strong-webhook-secret-1234';
  const payload = JSON.stringify({ action: 'deleted' });
  const goodSig = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;
  assert.equal(valMod.verifyWebhookSignature(payload, goodSig, secret), true);
  assert.equal(valMod.verifyWebhookSignature(payload, 'sha256=' + '0'.repeat(64), secret), false);
  assert.equal(valMod.verifyWebhookSignature(payload, null, secret), false);
});

// ---------------------------------------------------------------------------
// 6. Migration Static RLS & Security Contract Tests
// ---------------------------------------------------------------------------

test('migration 20270101181000 satisfies RLS isolation, no source_code, and zero 172-178 dependencies', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20270101181000_github_solution_storage_foundation.sql', import.meta.url),
    'utf8'
  );

  // Required tables present
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.github_connections/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.github_repositories/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.github_solution_sync/i);

  // Zero source-code storage columns
  assert.doesNotMatch(sql, /\bsource_code\b/i);

  // Zero dependencies on migrations 170-178 (no is_staff/is_super_admin/is_client_request/security_audit_logs/rate_limit_counters)
  assert.doesNotMatch(sql, /\b(is_staff|is_super_admin|is_client_request|security_audit_logs|rate_limit_counters)\b/i);

  // RLS enabled on all 3 tables
  assert.match(sql, /ALTER TABLE public\.github_connections ENABLE ROW LEVEL SECURITY;/i);
  assert.match(sql, /ALTER TABLE public\.github_repositories ENABLE ROW LEVEL SECURITY;/i);
  assert.match(sql, /ALTER TABLE public\.github_solution_sync ENABLE ROW LEVEL SECURITY;/i);

  // github_connections strictly server-only (revoked from PUBLIC/anon/authenticated, zero client policies)
  assert.match(sql, /REVOKE ALL ON TABLE public\.github_connections FROM PUBLIC, anon, authenticated;/i);
  assert.doesNotMatch(sql, /CREATE POLICY[\s\S]*ON public\.github_connections/i);

  // github_repositories & github_solution_sync: owner-only SELECT with (SELECT auth.uid()) = user_id, zero client writes
  assert.match(sql, /REVOKE ALL ON TABLE public\.github_repositories FROM PUBLIC, anon, authenticated;/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.github_solution_sync FROM PUBLIC, anon, authenticated;/i);
  assert.match(sql, /ON public\.github_repositories[\s\S]*FOR SELECT[\s\S]*TO authenticated[\s\S]*USING \(\(SELECT auth\.uid\(\)\) = user_id\)/i);
  assert.match(sql, /ON public\.github_solution_sync[\s\S]*FOR SELECT[\s\S]*TO authenticated[\s\S]*USING \(\(SELECT auth\.uid\(\)\) = user_id\)/i);
  assert.doesNotMatch(sql, /FOR (INSERT|UPDATE|DELETE|ALL)[\s\S]*TO authenticated/i);

  // Composite cross-user FK guards
  assert.match(sql, /FOREIGN KEY \(connection_id, user_id\)\s+REFERENCES public\.github_connections\(id, user_id\)/i);
  assert.match(sql, /FOREIGN KEY \(repository_id, user_id\)\s+REFERENCES public\.github_repositories\(id, user_id\)/i);
});

