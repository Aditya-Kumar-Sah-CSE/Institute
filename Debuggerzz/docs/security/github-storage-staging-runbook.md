# GitHub Solution Storage — Staging Setup, Migration Plan & QA Checklist

> Source of truth: actual code in `feat/github-solution-storage` (`src/lib/github/config.ts`, `src/lib/github/next-runtime.ts`, `src/lib/security/encryption.ts`, `src/app/api/github/*`, `src/lib/supabase/server.ts`, `supabase/migrations/20270101181000..183000`).  
> **Never commit, log, or paste real secret values.**

---

## 1. Required Environment Variables

| Variable | Purpose | Required Format | Consumed In | Server-Only | Local / Staging / Prod |
|---|---|---|---|---|---|
| `ENCRYPTION_SECRET` | Primary AES-256-GCM key for `v2:` encrypted tokens & secrets (fails closed when missing/weak or equal to Supabase/NextAuth secrets) | Exactly 32 cryptographically random bytes (base64 44 chars or hex 64 chars) | `src/lib/security/encryption.ts` | Yes | **Required in ALL** (distinct key per env) |
| `ENCRYPTION_SECRET_PREVIOUS` | Zero-downtime decryption of prior keys during rotation | Optional comma-separated list of prior 32-byte base64/hex keys | `src/lib/security/encryption.ts` | Yes | Optional (only during key rotation) |
| `ALLOW_LEGACY_KEY_MIGRATION` | Opt-in flag enabling `decryptLegacyRecord()` for legacy `user_ai_providers` v1 envelopes **only** (never used by GitHub code) | Literal string `true` to enable; unset otherwise | `src/lib/security/encryption.ts` | Yes | Optional (temporary during BYOK re-encryption only) |
| `GITHUB_APP_ID` | Numeric GitHub App identifier for RS256 App JWTs | Digits only (`^\d{1,20}$`) | `src/lib/github/config.ts` | Yes | **Required in ALL** (separate App for staging vs prod) |
| `GITHUB_APP_PRIVATE_KEY` | RSA private key used to mint short-lived GitHub App JWTs & installation tokens | PEM (`BEGIN PRIVATE KEY` or `BEGIN RSA PRIVATE KEY`), RSA modulus ≥ 2048 bits (`\n` escapes supported) | `src/lib/github/config.ts` | Yes | **Required in ALL** |
| `GITHUB_APP_SLUG` | Public GitHub App slug used to construct installation redirect URL | Lowercase alphanumeric + hyphen (`^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$`) | `src/lib/github/config.ts`, `src/app/api/github/install/route.ts` | Yes | **Required** for `/api/github/install` |
| `GITHUB_CLIENT_ID` | GitHub App OAuth user-authorization client ID | String from GitHub App settings | `src/lib/github/config.ts`, `src/app/api/github/callback/route.ts` | Yes | **Required** for `/api/github/callback` |
| `GITHUB_CLIENT_SECRET` | GitHub App OAuth user-authorization client secret | String from GitHub App settings | `src/lib/github/config.ts`, `src/app/api/github/callback/route.ts` | Yes | **Required** for `/api/github/callback` |
| `GITHUB_WEBHOOK_SECRET` | HMAC-SHA256 secret verifying `X-Hub-Signature-256` on webhooks | CSPRNG string, **≥ 16 characters** | `src/lib/github/config.ts`, `src/app/api/github/webhooks/route.ts` | Yes | **Required** for `/api/github/webhooks` |
| `GITHUB_CALLBACK_URL` | Optional explicit OAuth callback URL override (otherwise derived from request origin + `/api/github/callback`) | HTTPS URL matching GitHub App Callback URL | `src/lib/github/next-runtime.ts` | Yes | Optional (recommended in staging/prod behind proxies) |
| `GITHUB_API_BASE_URL` | Optional GitHub REST API base URL override | HTTPS URL (HTTP allowed only for localhost in non-prod); default `https://api.github.com` | `src/lib/github/config.ts` | Yes | Optional |
| `GITHUB_WEB_BASE_URL` | Optional GitHub web origin override | HTTPS URL; default `https://github.com` | `src/lib/github/config.ts` | Yes | Optional |
| `GITHUB_API_TIMEOUT_MS` | Per-request GitHub API timeout | Integer clamped to `1000`–`30000` ms; default `10000` | `src/lib/github/config.ts` | Yes | Optional |
| `NODE_ENV` | Controls `Secure` cookie flag and localhost HTTP guard | `development` / `production` (managed by Next.js/Vercel) | `src/lib/github/config.ts`, `service.ts`, `callback/route.ts` | Yes | Platform-managed |
| `NEXT_PUBLIC_SUPABASE_URL` | Existing Supabase project URL (not new for GitHub) | HTTPS URL | `src/lib/supabase/server.ts` | No (public) | Required (existing) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Existing Supabase anon key (not new for GitHub) | JWT/publishable key | `src/lib/supabase/server.ts` | No (public) | Required (existing) |
| `SUPABASE_SERVICE_ROLE_KEY` | Existing server admin key for GitHub server-only tables & submission checks (**rejected** if reused as `ENCRYPTION_SECRET`) | Supabase service-role key | `src/lib/supabase/server.ts` | Yes | Required (existing) |

### Key Generation & Rotation Summary
- Generate `ENCRYPTION_SECRET` independently per environment:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```
- Rotation (zero downtime): move current `ENCRYPTION_SECRET` → `ENCRYPTION_SECRET_PREVIOUS`, set new 32-byte `ENCRYPTION_SECRET`, deploy, re-encrypt records where `needsReencryption()` is true, confirm zero prior-key rows remain, then unset `ENCRYPTION_SECRET_PREVIOUS`. See [encryption-and-github-app.md](encryption-and-github-app.md) for full disaster recovery notes.

---

## 2. GitHub App Setup (Separate App per Environment)

Register **separate** GitHub Apps for Staging and Production with **minimum permissions only**:

1. **Repository Permissions**
   - **Contents:** `Read and Write`
   - **Metadata:** `Read`
   - All others (`Administration`, `Workflows`, `Secrets`, `Issues`, `Pull Requests`, Account permissions): **No access**
2. **Callback URL**
   - Staging: `https://<staging-host>/api/github/callback`
   - Production: `https://<prod-host>/api/github/callback`
   - Enable **Request user authorization (OAuth) during installation** so `/api/github/callback` receives the user authorization code and binds the installation to the authenticated Debuggerzz user.
   - Do **not** grant broad classic OAuth `repo` scopes.
3. **Webhook Configuration**
   - Webhook URL: `https://<host>/api/github/webhooks` (note: `middleware.ts` exempts **only** exact `pathname === '/api/github/webhooks'`; endpoint verifies `X-Hub-Signature-256` with constant-time HMAC-SHA256).
   - Webhook Secret: generate CSPRNG value (≥ 16 chars) and configure identically in GitHub App settings and `GITHUB_WEBHOOK_SECRET`.
   - Active: **Checked**.
4. **Required Webhook Events** (matches `SUPPORTED_WEBHOOK_EVENTS` in `src/lib/github/service.ts`)
   - `installation`
   - `installation_repositories`
   - `push`
   - `repository`
5. **Private Key**
   - Generate an RSA private key (≥ 2048-bit) in GitHub App settings and store its PEM contents in `GITHUB_APP_PRIVATE_KEY` (server-side only).
6. **Student Installation & Repository Selection UX**
   - Student clicks **Create Private Repo** (opens GitHub's new-repo page, private by default; no `Administration` scope needed).
   - Student clicks **Connect GitHub** (`GET /api/github/install?return_to=%2Fsettings%2Fai-agent`) → installs/authorizes the GitHub App on selected repo(s).
   - Callback validates single-use SHA-256-hashed state (`github_install_states`), verifies ownership, stores encrypted metadata in `github_connections`.
   - Student lists authorized repos (`GET /api/github/repositories`) and selects one (`POST /api/github/repositories/select`). Public repos require explicit privacy acknowledgment (`acknowledgePublic: true`).

---

## 3. Database Migration Plan (Do NOT Execute Without Approval)

> **Warning:** Earlier read-only production inspection confirmed `myubfyfnovlvlzvglryv` does **not** maintain a `schema_migrations` ledger, and legacy migrations `160`–`163`, `170`, and `172`–`178` are not applied there. These three GitHub migrations are **100% self-contained** with timestamped prefixes and zero dependencies on `160`–`163` or `170`–`178`.

### Exact Execution Order

1. `supabase/migrations/20270101181000_github_solution_storage_foundation.sql`
   - Creates `public.github_storage_touch_updated_at()`
   - Creates `public.github_connections` (server-only, zero `anon`/`authenticated` grants)
   - Creates `public.github_repositories` (composite FK `(connection_id, user_id)`, unique active-repo partial index, owner-only `SELECT` RLS)
   - Creates `public.github_solution_sync` (metadata/hashes **only**, zero `source_code`, composite FK `(repository_id, user_id)`, owner-only `SELECT` RLS)
2. `supabase/migrations/20270101182000_github_oauth_and_webhook_state.sql`
   - Depends on: `20270101181000` (`ALTER TABLE public.github_repositories ADD COLUMN IF NOT EXISTS is_archived`)
   - Creates `public.github_install_states` (server-only, SHA-256 `state_hash`, zero client grants)
   - Creates `public.github_webhook_deliveries` (server-only, `delivery_id` PK deduplication, zero client grants)
3. `supabase/migrations/20270101183000_github_sync_batches.sql`
   - Depends on: `20270101181000` (`github_repositories(id, user_id)` FK and `github_storage_touch_updated_at()`)
   - Creates `public.github_sync_batches` (`UNIQUE (user_id, idempotency_key)`, metadata JSONB only, zero `source_code`, owner-only `SELECT` RLS)

*Existing prerequisite tables referenced by FKs:* `public.profiles(id)`, `public.coding_problems(id)`, `public.coding_submissions(id)`. No existing tables are altered and `coding_submissions.source_code` remains untouched.

### Pre-Migration Checks
- Verify target is the intended **isolated staging** project first (never test directly on production).
- Confirm `public.profiles`, `public.coding_problems`, and `public.coding_submissions` exist.
- Confirm none of `github_connections`, `github_repositories`, `github_solution_sync`, `github_install_states`, `github_webhook_deliveries`, or `github_sync_batches` already exist with conflicting schemas.
- Take a database snapshot/backup before applying.
- Verify all required server environment variables are configured in staging before enabling `/api/github/*`.

### RLS Verification SQL (Run on Staging After Applying)
```sql
-- Confirm RLS enabled on all 6 tables
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'github_connections',
    'github_repositories',
    'github_solution_sync',
    'github_install_states',
    'github_webhook_deliveries',
    'github_sync_batches'
  )
ORDER BY tablename;

-- Confirm anon/authenticated have ZERO privileges on server-only tables
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('github_connections', 'github_install_states', 'github_webhook_deliveries')
  AND grantee IN ('anon', 'authenticated', 'PUBLIC');

-- Confirm NO source_code column exists in any github_* table
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name LIKE 'github_%'
  AND column_name = 'source_code';
```
Expected: `rowsecurity = true` on all 6 tables, `0` rows from the privilege query, `0` rows from the `source_code` query.

### Post-Migration Checks
- Run `SELECT count(*) FROM public.github_connections;` etc. via `service_role` (expect `0`).
- Verify PostgREST schema reload occurred (`NOTIFY pgrst, 'reload schema';`).
- Test cross-user isolation: authenticated User B receives `0` rows when querying User A's `github_repositories`, `github_solution_sync`, and `github_sync_batches`, and receives permission denied on `github_connections`, `github_install_states`, and `github_webhook_deliveries`.
- Verify `coding_submissions` row count and `source_code` column are unchanged.

### Rollback Considerations
- All 3 migrations are **additive only** — existing Debuggerzz features continue working even if GitHub env vars are removed or routes are disabled.
- Preferred rollback for a bad rollout: disable/revoke the GitHub App credentials (routes fail closed) without dropping data.
- Only if a full staging reset is explicitly approved (with backup): drop tables in reverse dependency order (`github_sync_batches`, `github_webhook_deliveries`, `github_install_states`, `github_solution_sync`, `github_repositories`, `github_connections`) and `github_storage_touch_updated_at()`. Do **not** drop production data without explicit backup & approval.

---

## 4. Phase 7 Security Closure Guarantees (Verified Locally)

- **Strict server-side accepted submission gate (`POST /api/github/sync-batch`):** Every item MUST include a `submissionId`. Missing `submissionId` (`SUBMISSION_REQUIRED`), nonexistent/foreign `submissionId` (`FORBIDDEN_SUBMISSION`), non-`ACCEPTED` status (`SUBMISSION_NOT_ACCEPTED`), mismatched problem/language/SHA-256 `source_code` (`SUBMISSION_MISMATCH`), or forged client keys (`status`, `sourceHash`, `codeSha256`, `sha256`, `studentId`, `isAccepted`, `verdict`, `battleStatus`, etc.) are rejected with zero GitHub writes.
- **Ambiguous commit idempotency lock:** `idempotency_key` is **never** rotated blindly on HTTP `502`/`503`/`504`/`429`, timeouts, or network drops. When `updateBranchRef` fails ambiguously and immediate ref read cannot confirm landing, the batch locks as `COMMIT_OUTCOME_UNCERTAIN` (`safeToRetryWithNewKey: false`) with `candidateCommitSha` recorded in `results_json`; subsequent retries reconcile against the live branch ref first. Key rotation occurs **only** when the server explicitly proves the prior attempt did not commit (`safeToRetryWithNewKey: true` / `PREVIOUS_BATCH_DID_NOT_COMMIT`).
- **Single write path:** Only `POST /api/github/sync-batch` writes solutions to GitHub. No other `/api/github/*` route or `BattleArenaClient.tsx` writes solutions.

---

## 5. Isolated Staging QA Checklist (Execute Before Any Production Rollout)

- [ ] **Authentication:** Unauthenticated requests to `/api/github/install`, `/repositories`, `/repositories/select`, `/connection`, `/sync-batch`, and `/solution` return redirect/401; `/api/github/webhooks` rejects missing/invalid `X-Hub-Signature-256`.
- [ ] **GitHub App Installation:** Install staging GitHub App from Settings → callback redirects cleanly, binds to signed-in user, replays of old callback URL fail, and no tokens/installation IDs appear in DOM/storage/network JSON.
- [ ] **Private Repository Selection:** Create private repo via GitHub link, grant App access, list repos, select private repo, confirm `isPrivate: true` badge and `defaultBranch` shown.
- [ ] **Public Repository Acknowledgment:** Attempt selecting a public repo without checking acknowledgment (blocked in UI and `409` server-side); confirm selection succeeds only after checking the privacy warning.
- [ ] **Debounced Save Policy:** Type in `CodeEditor`, wait > 2 s for `Saved` local draft, confirm **0** GitHub outbox rows and **0** commits/API calls; reload page and confirm local draft persisted.
- [ ] **Accepted Solution Sync:** Submit a valid solution returning server-confirmed `ACCEPTED`, confirm submission/XP response returns immediately (non-blocking), exact submitted code/language/path (`problems/{slug}/solution.{ext}`) lands in **1 commit** on GitHub, and repeating identical `ACCEPTED` submission does **not** create duplicate outbox rows or extra commits.
- [ ] **Rejected / Failed / Missing-ID Submissions:** Submit `WRONG_ANSWER` and `COMPILATION_ERROR` — confirm **0** outbox rows; attempt calling `/api/github/sync-batch` directly with missing `submissionId` (`SUBMISSION_REQUIRED`), another user's `submissionId` (`FORBIDDEN_SUBMISSION`), a rejected/pending `submissionId` (`SUBMISSION_NOT_ACCEPTED`), tampered `sourceCode`/`language`/`problemId` (`SUBMISSION_MISMATCH`), or forged `status`/`codeSha256` (`GITHUB_VALIDATION_ERROR`) — confirm **0** GitHub commits.
- [ ] **Uncertain Commit & Safe Retry:** Simulate network drop / `503` after `updateBranchRef` — confirm outbox preserves `idempotency_key` (`COMMIT_OUTCOME_UNCERTAIN`) and retry reconciles the live GitHub commit SHA without creating a duplicate commit. Simulate pre-commit `503` — confirm retry rotates safely (`safeToRetryWithNewKey: true` / `PREVIOUS_BATCH_DID_NOT_COMMIT`) and succeeds cleanly in 1 commit.
- [ ] **Manual Sync:** Queue 2+ pending solutions (e.g., while offline), open Settings, confirm exact unsynced breakdown (`pending` / `failed`), click **Sync Pending Now**, confirm single atomic batch commit and accurate completion notice; repeat when synced and confirm no empty commit.
- [ ] **Offline Recovery:** Disconnect network, edit local draft (persists), verify offline badge, reconnect, verify queued `ACCEPTED` solutions resume once backoff expires without duplicate commits.
- [ ] **Disconnect With Pending Items:** Queue a pending solution, open Disconnect dialog, verify warning shows exact local pending count, disconnect, confirm GitHub solutions remain on GitHub and local pending outbox row remains intact in IndexedDB.
- [ ] **Repository Access Revocation:** Remove repo access or uninstall staging GitHub App on GitHub; verify webhook marks revoked/updates repo status and editor fetch reports deleted/revoked repo clearly without false `Synced`.
- [ ] **Live Battle Embargo:** Join a `SCHEDULED` or `LIVE` battle containing problem X; submit accepted solution in Practice Arena or via API — confirm server returns `embargoed` (`BATTLE_EMBARGO_ACTIVE`), **0** commits happen during battle, and `BattleArenaClient` never pushes during battle; retry after battle ends succeeds.
- [ ] **Existing Compiler & Submission Behavior:** Verify Run, custom testcases, Judge0 execution, `ACCEPTED` XP/badges/leaderboard, past accepted solution viewer, and `coding_submissions.source_code` all work identically for both connected and disconnected students.
- [ ] **RLS & Cross-User Isolation:** Two test accounts (User A & User B) cannot read each other's repositories, sync rows, batch logs, or `submissionId`s (via Supabase client or API routes).
- [ ] **Dark / Light Theme & Responsive UI:** Inspect Settings → GitHub Solution Storage and `CodeEditor` GitHub badge/Retry/Fetch buttons across desktop and mobile viewports in both dark mode and soft light mode, plus keyboard navigation (`Tab`, `Enter`, `Escape` on dialogs) and zero visible scrollbars.

