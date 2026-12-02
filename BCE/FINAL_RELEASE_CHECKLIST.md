# SmartLearn — Final Production Release Checklist (`myubfyfnovlvlzvglryv` / `main`)

> **Gate Date:** 2026-12-02
> **Repository:** `Aditya-Kumar-Sah-CSE/Institute` (`D:\smart learn\BCE`)
> **Staging Ref:** `deploy/fastapi-staging` @ `b97bd2e25069638f5d0d20381ef51fd04395f183` | `ggisjcegbcvxwgczwdbd`
> **Production Ref:** `main` @ `5657de6181254312cbec1b41f7dfc189bbf951c0` | `myubfyfnovlvlzvglryv` (**100% Untouched**)
> **Detailed Findings Report:** [`FINAL_SECURITY_FINDINGS_REPORT.md`](file:///d:/smart%20learn/BCE/FINAL_SECURITY_FINDINGS_REPORT.md)
> **FINAL RELEASE GATE VERDICT:** **`NO-GO`** *(Production cutover blocked on `FAIL` security items below, unverified interactive OAuth consent, `BLOCKED` Production access/backup, and pending owner approvals.)*

---

## Classification Key
- **`PASS`** — Independently verified in files, live staging telemetry, or current test runs with zero unresolved blockers.
- **`FAIL`** — Confirmed security, authorization, correctness, or completeness gap that blocks safe Production cutover until fixed and re-tested.
- **`BLOCKED`** — External access, authorization, or prerequisite data currently unavailable (`myubfyfnovlvlzvglryv`).
- **`REQUIRES OWNER APPROVAL`** — Governance/release decision that only the repository or project owner may authorize.

---

## 1. Staging Infrastructure, Code & Test Evidence

| # | Gate Item | Status | Verified Evidence / Scope |
|---|---|---|---|
| **1.1** | Git branch & Production isolation (`main` untouched at `5657de61`, `institute1/` untouched, zero `.env`/dumps tracked) | **`PASS`** | `git rev-parse HEAD main deploy/fastapi-staging origin/main origin/deploy/fastapi-staging`; `git diff --name-only` empty; secret scan clean across new reports. |
| **1.2** | Vercel Preview deployment & branch env isolation (`dpl_CQxRn66uWDNkCJSgmVcRP8Rv3VRS`) | **`PASS`** | Project `institute` (`prj_ipJAVQLZHDO7S0xx5ZRXlZQzpKck`), `READY`, `.next` bundle verified `125` staging refs / `0` prod refs (`STAGING_E2E_REPORT.md`). |
| **1.3** | Render Staging FastAPI (`srv-dc7ctn40916s73fa7stg`, `dep-dc7pmfrm8hqs73d7tu70`, `:6543`) | **`PASS`** | Re-verified live: `/api/v1/health` (`200`, `environment: staging`), `/api/v1/health/ready` (`200`, `database: connected`), `/api/v1/courses/catalog` (`200`, `390a417e-a7bb-4448-b403-3d4cae7e5d37`). |
| **1.4** | Staging Migrations Stages 1–6 + [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) | **`PASS`** | `112` tables, `0` without RLS, `41` triggers, `361` indexes, `305` policies, `13` buckets, `43` public functions (`0` mutable `search_path`). |
| **1.5** | Staging Supabase Security Advisor (`0011` resolved; `0` errors) | **`PASS`** | Re-run linter: **`0` errors**, `37` warnings (`0` `function_search_path_mutable`; residual public-bucket listing & `feedbacks`/`notifications` `WITH CHECK (true)` documented). |
| **1.6** | TypeScript (`npx tsc --noEmit`) & ESLint (`npx eslint src tests`) | **`PASS`** | Re-run: `tsc` `0` errors (`exit 0`); `eslint` `0` errors, `629` warnings (`exit 0`). |
| **1.7** | `api_fastapi` pytest, `fastapi-lab` pytest (`.venv`), & `validate_labs_with_venv.js` | **`PASS`** | Re-run: **`40/40`** (`7.90s`), **`7/7`** (`9.32s`), **`35/35`** steps passed. |
| **1.8** | Node unit tests (`tests/auth.test.ts`, `tests/fastapi-proxy.test.ts`, `intent-routing.test.ts`) | **`PASS`** *(scoped)* | Re-run: **`22/22`** (`auth` + `fastapi-proxy`) & **`26/26`** (`intent-routing`). *(`contractValidator.test.ts`, `dsa-sheet-navigation.test.ts`, `slug-utils.test.ts` fail under raw Node ESM due to extensionless/`@/` TS imports.)* |
| **1.9** | Synthetic E2E cleanup & temp residue check (`ggisjcegbcvxwgczwdbd`) | **`PASS`** *(with retention note)* | Deleted `0c6514a6` (`e2e.student.staging@example.com`) & draft course `98077b7e`; `enrollments=0, xp_log=0, chat_*=0, storage.objects=0`, zero `.env.staging`, Chrome tabs closed. *Note: `6fc821dc` (`e2e.admin.staging@example.com`, `xp=0`) intentionally kept solely as seeded course owner (`NOT NULL ON DELETE CASCADE` FKs).* |

---

## 2. Migration `159` Follow-Up Security Findings (Task 1)

| # | Finding | Status | Exact Risk & Required Fix |
|---|---|---|---|
| **2.1** | `protect_profile_fields()` ([`012#L6-L24`](file:///d:/smart%20learn/BCE/supabase/migrations/012_security_triggers.sql#L6-L24)) + `Users can update own profile` ([`002#L34`](file:///d:/smart%20learn/BCE/supabase/migrations/002_rls_policies.sql#L34)) | **`FAIL`** | **CRITICAL PRIVILEGE ESCALATION:** Trigger only protects `role, xp, level`; users can self-`PATCH` **`status = 'active'`** (self-unsuspending `instructor`/`admin`/`super_admin` to regain `can_create_learning_content()` / `code_arena_is_instructor()`), **`coins`**, **`is_verified`**, **`institution_id`**, **`streak_days`**, **`email`**; also checks `role = 'admin'` only. Must harden in Migration `160` (and move `is_verified` updates in `callback/route.ts`, `verify-email/page.tsx`, `auth.ts` to admin client). |
| **2.2** | `6` arbitrary-UUID RLS helpers (`is_chat_member`, `is_chat_admin`, `code_arena_is_battle_creator`, `code_arena_is_battle_participant`, `code_arena_is_battle_live_participant`, `code_arena_can_join_battle`) | **`FAIL`** | **HIGH DATA EXPOSURE & LOCK DoS:** All `6` live functions retain `anon=true, authenticated=true` (`087` only revoked `PUBLIC`, leaving Supabase default `anon` ACL intact!). `/rest/v1/rpc/*` allows arbitrary-UUID chat/battle membership enumeration, and `code_arena_can_join_battle` takes **`SELECT ... FOR UPDATE`** row locks. Move to non-exposed `internal` schema (or bind `auth.uid()` + `TO authenticated` policies). |
| **2.3** | `is_chat_blocked(user1, user2)` ([`126#L38-L49`](file:///d:/smart%20learn/BCE/supabase/migrations/126_chat_blocks_and_deletes.sql#L38-L49)) | **`FAIL`** | **MEDIUM–HIGH PRIVACY BYPASS:** Any `authenticated` user can probe whether two arbitrary third-party UUIDs blocked one another, bypassing `chat_blocks` table RLS. Require `auth.uid() IN (user1, user2)` when `auth.uid() IS NOT NULL`. |
| **2.4** | `has_batch_access(target_batch)` ([`031#L27-L43`](file:///d:/smart%20learn/BCE/supabase/migrations/031_doubts_system.sql#L27-L43)) | **`FAIL`** | **MEDIUM AUTHORIZATION CORRECTNESS DEFECT:** Only bypasses batch check for `('admin', 'instructor')`, **denying `'super_admin'`, `'superadmin'`, `'developer'`, `'platform_owner'`** across doubts/replies/likes/views; also evaluates `NULL` when `graduation_period IS NULL`. Expand active staff roles + `COALESCE(..., FALSE)`. |
| **2.5** | `get_user_sheet_solved_counts(p_user_id)` ([`152#L234-L278`](file:///d:/smart%20learn/BCE/supabase/migrations/152_scalability_indexes_and_leaderboard_rpcs.sql#L234-L278)) | **`PASS`** *(Low defense-in-depth note)* | `coding_sheet_*_progress` tables already have `FOR SELECT USING (true)` (`145`/`146`/`149`/`150`). Add `p_user_id = auth.uid()` + `pg_catalog` `search_path` in `160` as defense-in-depth. |
| **2.6** | Pre-existing hardcoded tokens/URLs in `10` tracked `BCE/` legacy scripts (`apply_fix.js`, `check_bucket.js`, `doc.md`, `fix_bucket.js`, `test_feed.js`, `doc/plan_approach_a_fork.md`, `scripts/database/*.js`) | **`FAIL`** *(Secret hygiene)* | Legacy files still contain hardcoded keys/tokens. Rotate Production keys and scrub files prior to/at cutover without printing secret values. |

---

## 3. Google OAuth & Session Lifecycle Verification (Task 2)

| # | Gate Item | Status | Verification State |
|---|---|---|---|
| **3.1** | Staging Google OAuth & Drive OAuth backend/redirect config (`/auth/v1/authorize`, `/api/auth/google-drive/connect`, `/callback`) | **`PASS`** *(config & redirects only)* | Redirect URLs, CSRF state cookies, `drive.file` offline scope, and `fail-safe` error redirects verified; automated `302`/`307` observed prior to consent screen. |
| **3.2** | Interactive Google Sign-In UI & full real-user consent / token refresh verification | **`FAIL`** *(unverified / UI absent)* | **No "Sign in with Google" UI button exists** in [`LoginForm.tsx`](file:///d:/smart%20learn/BCE/src/features/auth/components/LoginForm.tsx) or [`SignupForm.tsx`](file:///d:/smart%20learn/BCE/src/features/auth/components/SignupForm.tsx); real interactive Google consent, `user_google_drive_tokens` write, `refreshGoogleDriveToken()` renewal, and `invalid_grant` revocation have **NOT** been executed. Run Section 2.2 procedure in [`FINAL_SECURITY_FINDINGS_REPORT.md`](file:///d:/smart%20learn/BCE/FINAL_SECURITY_FINDINGS_REPORT.md). |

---

## 4. Production Access, Backup & Migration Safety (Tasks 3 & 4)

| # | Gate Item | Status | Details & Exact Blocker |
|---|---|---|---|
| **4.1** | Authorized read-only access to Production Supabase `myubfyfnovlvlzvglryv` | **`BLOCKED`** | Rechecked: `list_plugin_accounts()` (`supabase_mcp` & `vercel-plugin_vercel` signed out) and Chrome (`"You do not have access to this project"` on `Aditya-Kumar-Sah-CSE's Org`). Owner must grant Tier 1 Read-Only Audit access first. |
| **4.2** | Production live schema, policies, functions, users (`31`), & storage parity audit | **`BLOCKED`** | Cannot run read-only queries in [`PRODUCTION_BACKUP_AND_RESTORE_PLAN.md`](file:///d:/smart%20learn/BCE/PRODUCTION_BACKUP_AND_RESTORE_PLAN.md#L27-L80) until `4.1` is unblocked. |
| **4.3** | Full Production pre-cutover backup (`pg_dump` + Storage manifest) & scratch restore parity test | **`BLOCKED`** | Strictly blocked pending Tier 2 Owner backup authorization + off-repo encrypted vault export & clean-room Postgres `17` restore test (`0` fatal errors). |
| **4.4** | Migration `001`–`159` risk matrix & non-replay safeguard enforcement | **`PASS`** *(audit complete; execution blocked)* | [`PRODUCTION_MIGRATION_COMPATIBILITY.md`](file:///d:/smart%20learn/BCE/PRODUCTION_MIGRATION_COMPATIBILITY.md) + Part 4 of [`FINAL_SECURITY_FINDINGS_REPORT.md`](file:///d:/smart%20learn/BCE/FINAL_SECURITY_FINDINGS_REPORT.md) document all `DROP`/`DELETE`/`CASCADE`/duplicate/`auth.users` hazards (`072`, `025`/`114`–`116`, `043`–`045`/`113`, `122` vs `158`). Staging Batches `1`–`3` must **never** be replayed on Prod. |

---

## 5. Required Owner Approvals & Exact Go / No-Go Conditions

| # | Owner Gate Item | Status | Exact Condition to Clear for **`GO`** |
|---|---|---|---|
| **5.1** | Security Remediation (`160`) implementation & Staging re-test | **`REQUIRES OWNER APPROVAL`** | Approve & verify Migration `160` (`protect_profile_fields`, `6` RLS helpers, `is_chat_blocked`, `has_batch_access`, `get_user_sheet_solved_counts`) + admin-client `is_verified` caller updates + full `26+` SQL & API regression re-run (`PASS`). |
| **5.2** | Legacy `institute1/` (`712`-file) deletion & `159`/`160` commit + merge to `main` | **`REQUIRES OWNER APPROVAL`** | Confirm [`LEGACY_INSTITUTE1_REPORT.md`](file:///d:/smart%20learn/BCE/LEGACY_INSTITUTE1_REPORT.md), create archive tag `pre-fastapi-cutover-2026-12-02` at `5657de61`, approve PR `deploy/fastapi-staging` -> `main`. |
| **5.3** | Production Supabase access, backup, restore dry-run, & incremental SQL window | **`REQUIRES OWNER APPROVAL`** | Grant Tier 1/2 access to `myubfyfnovlvlzvglryv`, complete live delta audit + `pg_dump` + scratch restore + `157`->`158`->`159`->`160` dry-run cleanly. |
| **5.4** | Interactive Google OAuth & Drive verification sign-off | **`REQUIRES OWNER APPROVAL`** | Owner (`adityakumarsah8709@gmail.com`) completes Section 2.2 consent + refresh + disconnect checks on Staging and decides whether Login UI Google OAuth button is required pre-cutover. |
| **5.5** | Render Production (`:6543`), Vercel Production `FASTAPI_BACKEND_URL`, & exposed token rotation | **`REQUIRES OWNER APPROVAL`** | Authorize Production Render deploy (`DB_STATEMENT_CACHE_SIZE=0`, Production `ALLOWED_ORIGINS`), Vercel Production cutover, optional course seed, and key rotation for the 10 legacy tracked files. |

### Final Release Gate Decision
- **Current Verdict:** **`NO-GO`** (Cutover strictly held; zero Production resources modified).
- **Promotion Condition:** Verdict becomes **`GO`** **only** when every `FAIL` item (`2.1`, `2.2`, `2.3`, `2.4`, `2.6`, `3.2`) is remediated/verified `PASS`, every `BLOCKED` item (`4.1`–`4.3`) is cleared with a clean scratch restore & delta dry-run, and all `5` `REQUIRES OWNER APPROVAL` items (`5.1`–`5.5`) receive explicit owner sign-off.

## 2026-12-02 Security Remediation Status

- Local implementation and migration preparation are complete on `sec/migration-160-hardening`, based directly on `deploy/fastapi-staging`.
- Migration 160 SHA-256: `53AA0BF15558775309AA0CDC7A302F693C5FC11675FA076DB0E46D88AC0917E3`.
- FastAPI suite: 44 passed (3 warnings); focused security and Migration 160 suite: 34 passed (3 warnings).
- TypeScript: `npx tsc --noEmit` passed.
- ESLint: source-scoped `npx eslint src ...` passed with 0 errors and 634 warnings. The repo-wide `npm run lint` entry point could not traverse the permission-denied root `.pytest_cache`.
- Production build: passed with inert placeholder endpoints; TypeScript completed and all 138 static pages were generated. Build logged caught fetch failures for unavailable placeholder APIs and one existing file-tracing warning. No Production endpoint was accessed.
- **Staging apply/live verification: BLOCKED** because no staging-only `ENV_FILE` or database credential is available in this checkout. Production `.env` was not used.
- **Current verdict: NO-GO** until staging Migration 160 is applied and live SQL security and application regressions pass. Production deployment remains out of scope and was not attempted.
