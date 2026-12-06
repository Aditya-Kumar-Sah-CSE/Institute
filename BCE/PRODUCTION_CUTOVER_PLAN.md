# SmartLearn — Production Cutover Plan (Staging -> Production)

> **Plan Date:** 2026-12-02  
> **Repository:** `Aditya-Kumar-Sah-CSE/Institute` (`D:\smart learn\BCE`)  
> **Current Staging Branch / Commit:** `deploy/fastapi-staging` @ [`b97bd2e25069638f5d0d20381ef51fd04395f183`](https://github.com/Aditya-Kumar-Sah-CSE/Institute/commit/b97bd2e25069638f5d0d20381ef51fd04395f183) *(plus local un-committed [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) & cutover reports)*  
> **Current Production Branch / Commit:** `main` @ `5657de6181254312cbec1b41f7dfc189bbf951c0` — **100% Untouched**  
> **Staging Gate Verdict:** **`STAGING VERIFIED — CUTOVER HELD PENDING PRODUCTION ACCESS, BACKUP & EXPLICIT OWNER APPROVALS`**

---

## 1. Verified Reference Deployment & Commit Ledger

| Component | Staging Verified Reference | Production Reference (To Be Updated Upon Approval) |
|---|---|---|
| **Git Branch & Commit SHA** | `deploy/fastapi-staging`: `b97bd2e25069638f5d0d20381ef51fd04395f183` (parents: `26618472`, `fb22fb80`, `bd02f0f4`, `a74f9491`) | `main`: `5657de6181254312cbec1b41f7dfc189bbf951c0` (**untouched**) |
| **Vercel Frontend** | Project `institute` (`prj_ipJAVQLZHDO7S0xx5ZRXlZQzpKck`, root `BCE`) -> Preview **`dpl_CQxRn66uWDNkCJSgmVcRP8Rv3VRS`** (`READY`, `2m 1s`) | Production deployment on `main` (`5657de61`) — untouched; uses dedicated Production env scope (`FASTAPI_BACKEND_URL` unassigned/disabled until cutover) |
| **Render FastAPI Backend** | Service `smartlearn-fastapi-staging` (`srv-dc7ctn40916s73fa7stg`) -> Deploy **`dep-dc7pmfrm8hqs73d7tu70`** (`57.4s`, `Live`, port `:6543`, `DB_STATEMENT_CACHE_SIZE=0`) | Dedicated Production FastAPI service (to deploy from `main` after merge, configured with Production `myubfyfnovlvlzvglryv` `:6543` pooler) |
| **Supabase Project** | `ggisjcegbcvxwgczwdbd` (`PostgreSQL 17`, `112` tables, `41` triggers, `43` functions, `305` policies, `13` buckets) | `myubfyfnovlvlzvglryv` (`31` users / `106` tables baseline; **currently inaccessible / untouched**) |
| **Pending Local Workspace Artifacts** | Untracked: [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) (`8,718` B, SHA-256 `A92CB89BEA1CCF8C3E68907F8EA4166F6ED08F88A622DABD61E3D0EA69A77F17`) + release audit/cutover `.md` docs | None merged to `main` yet; **zero** `.env`, `.bak`, or DB dump files tracked in Git (`git ls-files`) |

---

## 2. Independent Security Review of Migration `159`

Inspected line-by-line across [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql#L1-L123) and live `ggisjcegbcvxwgczwdbd` `pg_proc` metadata (`43` total functions in `public`):

### 2.1 Verified Hardening Scope (`159`)
1. **`search_path` Pinned (`29 / 29` `ALTER FUNCTION ... SET search_path = public, pg_catalog`, `L27–L55`):** Resolved `100%` of `0011_function_search_path_mutable` warnings (`29 -> 0`; live check confirms `0` functions remain with `proconfig IS NULL`).
2. **Trigger & Event Trigger Lockdown (`18` `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `L61–L78`):** `17` `SECURITY DEFINER` trigger functions + `rls_auto_enable()` event trigger are no longer directly callable over PostgREST `/rest/v1/rpc/*`, while triggers continue firing normally as table-event hooks (`authenticated` `UPDATE` verified `protect_profile_fields` execution, `CREATE TABLE` verified `rls_auto_enable` event trigger).
3. **Server/Cron/Backend-Only RPCs (`7` locked strictly to `service_role` + owner, `L84–L103`):**
   - `cleanup_pending_unverified_users()` -> called via `adminSupabase.rpc` in [`cleanup-pending-users/route.ts#L17`](file:///d:/smart%20learn/BCE/src/app/api/cron/cleanup-pending-users/route.ts#L17)
   - `delete_expired_stories()` -> `0` app callers (maintenance only)
   - `evaluate_student_badges(uuid)` -> called via `adminSb.rpc` in [`gamification.ts#L9`](file:///d:/smart%20learn/BCE/src/features/gamification/actions/gamification.ts#L9) and [`submit/route.ts#L428`](file:///d:/smart%20learn/BCE/src/app/api/code-arena/game/session/submit/route.ts#L428)
   - `finalize_game_match(uuid, uuid, boolean, text)` -> called via `adminSb.rpc` in [`forfeit/route.ts#L44`](file:///d:/smart%20learn/BCE/src/app/api/games/forfeit/route.ts#L44) and [`move/route.ts#L208`](file:///d:/smart%20learn/BCE/src/app/api/games/move/route.ts#L208)
   - `get_and_award_last_month_winners()` -> called via `adminSb.rpc` in [`monthly-rewards.ts#L24`](file:///d:/smart%20learn/BCE/src/features/gamification/actions/monthly-rewards.ts#L24)
   - `get_sheet_community_stats(uuid, text, integer)` -> called via `serviceRoleClient.rpc` / `adminClient.rpc` in [`sheet-cache.ts#L361`](file:///d:/smart%20learn/BCE/src/lib/sheet-cache.ts#L361) and [`LandingPreviewActions.ts#L795`](file:///d:/smart%20learn/BCE/src/app/components/LandingPreviewActions.ts#L795)
   - `increment_profile_xp(uuid, integer)` -> called via `createAdminClient()` in [`auth.ts#L426-L438`](file:///d:/smart%20learn/BCE/src/features/auth/actions/auth.ts#L426-L438) and direct Postgres pool in [`courses/service.py#L195`](file:///d:/smart%20learn/BCE/api_fastapi/app/modules/courses/service.py#L195)
4. **Authenticated-Only Client RPCs (`4` revoked from `PUBLIC, anon`; granted to `authenticated, service_role`, `L108–L118`):**
   - `get_or_create_direct_chat(uuid)` -> [`stories.ts#L504`](file:///d:/smart%20learn/BCE/src/features/stories/actions/stories.ts#L504), [`chat.ts#L54`](file:///d:/smart%20learn/BCE/src/features/chat/actions/chat.ts#L54), [`ChatInterface.tsx#L1320`](file:///d:/smart%20learn/BCE/src/features/chat/components/ChatInterface.tsx#L1320), [`NewChatModal.tsx#L92`](file:///d:/smart%20learn/BCE/src/features/chat/components/NewChatModal.tsx#L92)
   - `get_user_sheet_completion_rank(uuid, text, uuid)` -> [`certificate/route.ts#L88-L228`](file:///d:/smart%20learn/BCE/src/app/api/coding/sheets/%5Bid%5D/certificate/route.ts#L88-L228) (gated by `supabase.auth.getUser()`)
   - `get_user_sheet_solved_counts(uuid)` -> [`sheets/page.tsx#L22`](file:///d:/smart%20learn/BCE/src/app/(dashboard)/code-arena/sheets/page.tsx#L22) (gated by `getCodeArenaActor()`)
   - `is_chat_blocked(uuid, uuid)` -> [`chat.ts#L48,123`](file:///d:/smart%20learn/BCE/src/features/chat/actions/chat.ts#L48)

### 2.2 Remaining `10` Publicly Executable Helper Functions & Residual Review Findings
Live `pg_proc` and RLS SQL regression checks (`26 / 26` assertions passed) verified that retaining `EXECUTE` for `anon, authenticated` on all **`10`** remaining `SECURITY DEFINER` helpers prevents `42501 permission denied` on `roles={public}` RLS scans (`anon` courses = `1`, `chat_conversations` = `0`, `doubts` = `0`, `stories` = `0`), while noting concrete residual hardening items for post-cutover follow-up (do **not** alter `EXECUTE` blindly without updating RLS policies first):

1. **Zero-arg / `auth.uid()`-bound RLS helpers (`4`, low exposure):** `is_admin()`, `can_create_learning_content()`, `code_arena_is_instructor()`, `has_batch_access(text)`. *(Side observation: `has_batch_access` returns `NULL` when `graduation_period IS NULL`, which evaluates falsey in RLS, and only treats `'admin'`/`'instructor'` as privileged rather than `'super_admin'`.)*
2. **Parameterized UUID RLS helpers (`6`, medium post-cutover defense-in-depth item):** `is_chat_member(uuid, uuid)`, `is_chat_admin(uuid, uuid)`, `code_arena_is_battle_creator(uuid, uuid)`, `code_arena_is_battle_participant(uuid, uuid)`, `code_arena_is_battle_live_participant(uuid, uuid)`, `code_arena_can_join_battle(uuid, uuid)`. Because they live in `public` and existing RLS policies specify `roles={public}`, PostgREST exposes them to `anon`/`authenticated` RPC calls (`code_arena_can_join_battle` also acquires a row lock `FOR UPDATE`). **Follow-up recommendation:** move RLS-only helpers into a non-PostgREST `internal` schema (or scope policies explicitly `TO authenticated`).
3. **Parameterized `authenticated` RPCs (`2`):** `is_chat_blocked(user1, user2)` & `get_user_sheet_solved_counts(p_user_id)` accept arbitrary UUID parameters without enforcing `auth.uid()` inside SQL (`get_or_create_direct_chat` also relies on app checks rather than SQL block enforcement).
4. **Live Staging Security Advisor Remaining (`0` Errors, `37` Warnings, `0` Suggestions):**
   - `0` `function_search_path_mutable` warnings.
   - `2` pre-existing `RLS Policy Always True` (`WITH CHECK (true)` on `public.feedbacks` `"Anyone can insert feedbacks"` & `public.notifications` `"System can insert notifications"`).
   - `9+` `Public Bucket Allows Listing` notices on public storage buckets + the `10` (`anon`) / `14` (`authenticated`) retained `SECURITY DEFINER` predicate notices.
5. **Pre-existing Legacy Secret Hygiene (`10` Tracked Files in `BCE/`):** Pre-existing workspace files (`apply_fix.js`, `check_bucket.js`, `doc.md`, `fix_bucket.js`, `test_feed.js`, `doc/plan_approach_a_fork.md`, `scripts/database/{apply_102_migration,apply_125_migration,create_indexes,inject_security_triggers}.js`) contain hardcoded Supabase URLs/JWTs from earlier development. Rotate Production `SUPABASE_SERVICE_ROLE_KEY` / exposed tokens post-cutover and scrub those legacy scripts in a follow-up PR (**no secret values were added by any staging commit**).

---

## 3. Prerequisites Before Any Production Mutation

All `5` prerequisites MUST be green before running a single Production command:
1. **Owner Approval on Branch & Cleanups:** Confirm whether to commit [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) + release docs to `deploy/fastapi-staging` and confirm keeping legacy `institute1/` (`712` files) deleted per [`LEGACY_INSTITUTE1_REPORT.md`](file:///d:/smart%20learn/BCE/LEGACY_INSTITUTE1_REPORT.md) (after tagging `main` at `5657de6`).
2. **Production Supabase Access & Audit (`myubfyfnovlvlzvglryv`):** Obtain read-only access per [`PRODUCTION_BACKUP_AND_RESTORE_PLAN.md`](file:///d:/smart%20learn/BCE/PRODUCTION_BACKUP_AND_RESTORE_PLAN.md#L1-L72) and run schema/table/function/policy/storage diff.
3. **Verified Production Backup & Restore Test:** Capture full `pg_dump` + storage manifest on `myubfyfnovlvlzvglryv` and complete a clean scratch-project restore test ([`PRODUCTION_BACKUP_AND_RESTORE_PLAN.md`](file:///d:/smart%20learn/BCE/PRODUCTION_BACKUP_AND_RESTORE_PLAN.md#L75-L108)).
4. **Compatibility Dry-Run:** Validate delta SQL (`pre_082` if applicable, missing `071`–`156` items if any, [`157`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql), [`158`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql), [`159`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql)) on the restored scratch copy first per [`PRODUCTION_MIGRATION_COMPATIBILITY.md`](file:///d:/smart%20learn/BCE/PRODUCTION_MIGRATION_COMPATIBILITY.md).
5. **Production Infrastructure Readiness:** Separate Render Production web service (`smartlearn-fastapi` or equivalent, root `BCE/api_fastapi`) configured with Production `myubfyfnovlvlzvglryv` credentials on Supavisor port **`:6543`**, **`DB_STATEMENT_CACHE_SIZE=0`**, strict `ALLOWED_ORIGINS` (`https://<prod-domain>` only, no wildcard), and Production `SUPER_ADMIN_EMAIL`.

---

## 4. Phased Production Cutover Runbook (For Approved Maintenance Window)

1. **Freeze & Backup Window:** Announce brief maintenance window; take fresh pre-cutover `pg_dump` + SHA-256 checksum on `myubfyfnovlvlzvglryv` + record PITR timestamp.
2. **Database Hardening (`myubfyfnovlvlzvglryv`, Transactional):**
   - Apply **only** missing schema deltas verified in the read-only audit (never replay Batches `1`–`3`).
   - Apply [`157_phase1_security_and_audit_logs.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql) -> verify `institutions` RLS (`rls_enabled=true`), `message_deliveries` (`4` policies), `security_audit_logs` table.
   - Apply [`158_migration_compatibility_and_hardening.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql) -> verify hardened `cleanup_pending_unverified_users()`, `get_and_award_last_month_winners()`, `can_create_learning_content()`.
   - Apply [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) -> rerun Security Advisors (`0` errors, `0` `function_search_path_mutable`).
3. **Git Merge (`deploy/fastapi-staging` -> `main`):**
   - Tag `5657de6181254312cbec1b41f7dfc189bbf951c0` (`pre-fastapi-cutover-2026-12-02`), push approved `deploy/fastapi-staging`, and merge via PR to `main`.
4. **Render Production FastAPI Bring-Up (Before Vercel BFF Flip):**
   - Deploy `main` (`BCE/api_fastapi`) with `ENVIRONMENT=production`, `DATABASE_URL` port **`:6543`**, `DB_STATEMENT_CACHE_SIZE=0`, Production `SUPABASE_URL`/`SUPABASE_JWKS_URL`, `ALLOWED_ORIGINS`, `UPSTASH_REDIS_REST_*`, and dedicated Production `CRON_SECRET`/`GEMINI_API_KEY`.
   - Verify live: `GET /api/v1/health` (`200`), `GET /api/v1/health/ready` (`200`, `database: connected`), `GET /api/v1/admin/overview-stats` (`401` unauth), `GET /api/v1/courses/catalog` (`200`).
5. **Vercel Production BFF Cutover:**
   - Set **Production** env var `FASTAPI_BACKEND_URL=https://<prod-render-host>.onrender.com` (keeping **Preview** pointing strictly to `smartlearn-fastapi-staging.onrender.com`). Confirm Production Supabase, Google OAuth, and AI keys are scoped strictly to Production.
   - Redeploy Production (`main`) on Vercel, confirm `/` (`200`), BFF `/api/v1/courses/catalog` (`200`), protected route auth (`307`/`401`), cron secret auth on `/api/cron/cleanup-pending-users`, and 15-minute live error log monitoring.
6. **Optional FastAPI Catalog Seeding & Key Rotation:**
   - Run `seed_fastapi_mastery_course.js` against Production **only if** intentionally publishing the FastAPI Mastery course into Production catalog (note `verify_fastapi_course.js` expectations & creator UUID binding).
   - Rotate any exposed Production tokens from the 10 legacy tracked files.

---

## 5. Strangler Fig Rollback Procedure (`< 30 Seconds` for Backend Traffic)

- **Case A — FastAPI Regression Only (DB Healthy):**
  1. Remove or unset `FASTAPI_BACKEND_URL` in Vercel **Production** environment (or redeploy previous `5657de61` Production build) -> Next.js BFF automatically falls back to legacy Next.js handlers on mapped routes (`fastapi-proxy.test.ts` verified).
  2. Immediate recovery (`< 30s` config rollback + redeploy), keeping `157`/`158`/`159` security hardening active!
- **Case B — Database Migration Regression (Before App Writes / In Window):**
  1. Do **not** blindly run destructive downward DDL; restore verified `pg_dump` or PITR snapshot onto `myubfyfnovlvlzvglryv` and point Vercel Production back to commit `5657de6181254312cbec1b41f7dfc189bbf951c0`.

