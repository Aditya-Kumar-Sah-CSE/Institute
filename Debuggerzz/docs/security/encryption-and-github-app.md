# Encryption Secret & GitHub App Security Runbook

> Applies to `src/lib/security/encryption.ts` and `src/lib/github/*`. Never commit, log, or share secret values.

## 1. Dedicated `ENCRYPTION_SECRET`

`encryptKey()` and `decryptKey()` fail closed when `ENCRYPTION_SECRET` is missing, malformed, a placeholder, or equal to `SUPABASE_SERVICE_ROLE_KEY` / `NEXTAUTH_SECRET`.

- **Format**: Exactly **32 cryptographically random bytes**, encoded as standard base64 (44 chars) or lowercase/uppercase hex (64 chars).
- **Generate independently per environment**:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```
- **Environments**: Distinct keys for Local Dev (`.env.local`), Staging/Preview (Vercel Preview), and Production (Vercel Production encrypted env var). Never prefix with `NEXT_PUBLIC_`.
- **Envelope**: New writes emit `v2:<ivHex>:<authTagHex>:<ciphertextHex>` using AES-256-GCM (12-byte random IV, 16-byte tag, version/context AAD).

## 2. Key Rotation (Zero Downtime)

1. Copy the current `ENCRYPTION_SECRET` value into `ENCRYPTION_SECRET_PREVIOUS` (supports comma-separated list of previous 32-byte keys).
2. Generate a brand-new 32-byte `ENCRYPTION_SECRET` and deploy.
   - New writes immediately use the new `ENCRYPTION_SECRET` (`v2`).
   - Reads transparently decrypt both current and previous keys.
3. Run a server-side batch script checking `needsReencryption(cipherText, { aad })`; decrypt with `decryptKey()` and overwrite with `encryptKey()`.
4. Confirm zero rows remain under the previous key, then remove `ENCRYPTION_SECRET_PREVIOUS` and redeploy.

## 3. Legacy Record Migration (`user_ai_providers` v1 envelopes)

Existing `user_ai_providers` rows written before `ENCRYPTION_SECRET` existed may have been encrypted with `sha256(SUPABASE_SERVICE_ROLE_KEY)` using the legacy `iv:tag:ciphertext` format.

- `encryptKey()` and `decryptKey()` **never** fall back to `SUPABASE_SERVICE_ROLE_KEY` or `NEXTAUTH_SECRET`.
- Only the explicit `decryptLegacyRecord()` helper (used solely in the 3 BYOK `user_ai_providers` read sites, **never** in GitHub code) permits legacy v1 decryption when `ALLOW_LEGACY_KEY_MIGRATION=true` is explicitly set.
- Once legacy rows are re-encrypted with `ENCRYPTION_SECRET` (`v2`), remove `ALLOW_LEGACY_KEY_MIGRATION`.

## 4. Disaster Recovery

- Store an offline backup copy of each environment's `ENCRYPTION_SECRET` in an encrypted vault / password manager.
- If `ENCRYPTION_SECRET` is permanently lost:
  - **GitHub App installation tokens continue working** because they are minted dynamically using `GITHUB_APP_ID` + `GITHUB_APP_PRIVATE_KEY` (never persisted in DB).
  - Encrypted `github_connections.encrypted_user_token` values and `user_ai_providers` BYOK keys cannot be recovered and users must re-authorize.

## 5. GitHub App Minimum Permissions

Register **separate** Dev/Staging and Production GitHub Apps with **only**:

- **Repository permissions**: `Contents: Read and Write`, `Metadata: Read`.
- **Account permissions**: None required.
- **Webhook events**: `installation`, `installation_repositories`, `repository`.

Required server-side environment variables:

| Variable | Purpose |
|---|---|
| `ENCRYPTION_SECRET` | 32-byte base64/hex CSPRNG key for AES-256-GCM |
| `ENCRYPTION_SECRET_PREVIOUS` | Optional comma-separated prior 32-byte keys during rotation |
| `GITHUB_APP_ID` | Numeric GitHub App ID |
| `GITHUB_APP_PRIVATE_KEY` | RS256 PEM private key (>= 2048-bit RSA) |
| `GITHUB_APP_SLUG` | Public app slug for installation redirect URLs |
| `GITHUB_WEBHOOK_SECRET` | Random secret (>= 16 chars) for `X-Hub-Signature-256` HMAC |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub App OAuth user-authorization credentials |

