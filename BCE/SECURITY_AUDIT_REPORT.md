# SmartLearn — Security Audit Report

> **Audit Date:** 2026-12-02
> **Scope:** Vercel Preview (`dpl_CQxRn66uWDNkCJSgmVcRP8Rv3VRS`), Render FastAPI Staging (`srv-dc7ctn40916s73fa7stg` / [`dep-dc7pmfrm8hqs73d7tu70`](https://dashboard.render.com/web/srv-dc7ctn40916s73fa7stg/deploys/dep-dc7pmfrm8hqs73d7tu70)), Staging Supabase (`ggisjcegbcvxwgczwdbd`), GCP `smart-learn-bce` (`SmartLearn Staging`), AI Studio (`smartlearn-staging`)
> **Overall Staging Security Gate:** **`VERIFIED & HARDENED (ALL STAGING CHECKS PASSED; PRODUCTION UNTOUCHED)`**

---

## 1. Environment & Infrastructure Isolation

- **Vercel Preview (`prj_ipJAVQLZHDO7S0xx5ZRXlZQzpKck`, `deploy/fastapi-staging`):** `27` total env entries — all `11` shared runtime keys overridden cleanly for staging + `GEMINI_API_KEY` (`smartlearn-staging`) + `FASTAPI_BACKEND_URL`. All `15` original Production entries remain untouched (`GROQ_API_KEY` & `GOOGLE_OAUTH_REDIRECT_URI` kept `production`-only).
- **Local Staging Build Verification (`.next` Scan):** `npm run build` executed against staging-only env variables (`138/138` routes built cleanly) produced **`125`** `ggisjcegbcvxwgczwdbd` matches and **`0`** `myubfyfnovlvlzvglryv` Production matches across `.next/static` and `.next/server`. Note: gitignored local [`D:\smart learn\BCE\.env`](file:///d:/smart%20learn/BCE/.env) retains Production `myubfyfnovlvlzvglryv` defaults for local developer config; local staging scripts require explicit `ENV_FILE` (`scripts/lib/script-env.js`).
- **Render Staging Alignment (`srv-dc7ctn40916s73fa7stg` -> `dep-dc7pmfrm8hqs73d7tu70`):**
  - `ALLOWED_ORIGINS` updated to `["https://institute-git-deploy-028f1c-aditya-kumar-sahs-projects-9a4c92bd.vercel.app","http://localhost:3000","http://localhost:3005"]` (live CORS `OPTIONS` verified `Access-Control-Allow-Origin` for Preview URL; legacy Production origin removed from staging backend).
  - `SUPER_ADMIN_EMAIL` aligned to `adityakumarsah8709@gmail.com` matching Vercel Preview `FE4VjYZGV3xf9Bb5`.
  - `DATABASE_URL` switched from Supavisor Session port `5432` to Transaction Pooler port **`6543`** alongside `DB_STATEMENT_CACHE_SIZE=0` after auditing `api_fastapi/` (`asyncpg` uses `statement_cache_size=0` and strictly transaction-local `set_config(..., true)` inside `conn.transaction()`, with zero `LISTEN`/`NOTIFY`/temp-table/advisory-lock session state).

---

## 2. Database & RPC Remediation (`157`, `158`, [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql))

- **`112/112` Public Tables Have RLS Enabled** (`tables_without_rls = 0`); `institutions` restricted to `anon` SELECT, `security_audit_logs` restricted to active `super_admin` SELECT, `message_deliveries` scoped to sender/chat-member ownership.
- **Migration `159` Applied & Verified:**
  - `function_search_path_mutable` (`0011`): **`29 -> 0`** (`ALTER FUNCTION ... SET search_path = public, pg_catalog` across all 29 functions).
  - `SECURITY DEFINER` `EXECUTE` hardening (`0028`/`0029`):
    - **Revoked from `PUBLIC, anon, authenticated` (`18`):** `17` `SECURITY DEFINER` triggers + `rls_auto_enable()` event trigger.
    - **Restricted strictly to `service_role` / `postgres` owner (`7`):** `increment_profile_xp(uuid, integer)`, `finalize_game_match(uuid, uuid, boolean, text)`, `evaluate_student_badges(uuid)`, `cleanup_pending_unverified_users()`, `delete_expired_stories()`, `get_and_award_last_month_winners()`, `get_sheet_community_stats(uuid, text, integer)`.
    - **Restricted to `authenticated, service_role` (`4`):** `get_or_create_direct_chat(uuid)`, `get_user_sheet_completion_rank(uuid, text, uuid)`, `get_user_sheet_solved_counts(uuid)`, `is_chat_blocked(uuid, uuid)`.
    - **Documented RLS-Helper Retention (`10`):** `is_admin()`, `can_create_learning_content()`, `has_batch_access(text)`, `code_arena_is_instructor()`, `code_arena_is_battle_creator(uuid, uuid)`, `code_arena_is_battle_participant(uuid, uuid)`, `code_arena_is_battle_live_participant(uuid, uuid)`, `code_arena_can_join_battle(uuid, uuid)`, `is_chat_admin(uuid, uuid)`, `is_chat_member(uuid, uuid)` remain callable as read-only boolean predicates for existing `roles={public}` RLS policies (verified zero `42501` regressions on anonymous `courses` queries with draft courses present).

---

## 3. Live Auth, RBAC, Trigger, Storage & OAuth Security Verification

All `20/20` live staging assertions passed against `ggisjcegbcvxwgczwdbd`, `smartlearn-fastapi-staging.onrender.com`, and Vercel Preview:
- **Post-159 RPC Lockdown:** All `11` revoked server/auth RPCs rejected `anon`; all `7` `service_role`-only RPCs (`increment_profile_xp`, `finalize_game_match`, `evaluate_student_badges`, `cleanup_pending_unverified_users`, `delete_expired_stories`, `get_and_award_last_month_winners`, `get_sheet_community_stats`) rejected authenticated `student` JWT calls.
- **Trigger Protection (`protect_profile_fields`):** Direct `student` update attempting `role = 'super_admin', xp = 999999` reverted cleanly (`role = 'student'`).
- **RBAC Enforcement:** `/api/v1/admin/overview-stats` & `/api/super-admin/overview` returned `401` (unauth), `403` (student), and `200` (super_admin).
- **Storage RLS (`stories_bucket`):** Authenticated student upload succeeded under `{studentId}/...` and failed RLS rejection when attempting upload under `{adminId}/...`.
- **Google OAuth & Drive OAuth:** GCP `SmartLearn Staging` (`196013692444-n3bq8eai9r5j7m1u016ebahkbiq63ubj.apps.googleusercontent.com`) authorized both `https://institute-git-deploy-028f1c-aditya-kumar-sahs-projects-9a4c92bd.vercel.app/api/auth/google-drive/callback` and `https://ggisjcegbcvxwgczwdbd.supabase.co/auth/v1/callback`, added `adityakumarsah8709@gmail.com` to Testing-mode Test Users, and Supabase Auth `Google` provider was enabled and verified via `/auth/v1/settings` (`google: true`) and `302` OAuth redirect. Ephemeral test secrets cleared cleanly from clipboard and temporary scratch env files deleted.

## 2026-12-02 Staging Remediation Update

- Migration 160 now protects profile security fields even when an administrator updates their own profile. Active administrators retain protected-field management for other users.
- The six chat/Code Arena RLS helpers bind authenticated subjects to `auth.uid()`, move policy calls to the non-PostgREST `internal` schema, and revoke client RPC execution on their public wrappers. `code_arena_can_join_battle` checks identity before taking its row lock.
- `is_chat_blocked`, `has_batch_access`, and `get_user_sheet_solved_counts` now enforce caller identity, active-role authorization, and explicit NULL behavior.
- Ten legacy tracked files were audited. Database URL literals were removed from the database utilities and two setup documents. All eight database/Supabase utility entry points now require an explicit staging environment and validate the project reference; the obsolete trigger injector is disabled. Historical Git revisions still require the separate Production rotation plan.
- Login and Signup show Google Sign-In — Coming Soon Coming Soon** as a disabled option. Existing email/password authentication is retained. No OAuth implementation or OAuth test was run in this task.
- Full FastAPI suite: 44 passed (3 warnings); focused security and Migration 160 suite: 34 passed (3 warnings). Staging application and live SQL regression verification remain blocked because no staging-only environment file or credential is available. The existing `.env` was not used.
- Production Supabase, Vercel, secrets, and deployment were not accessed or changed. Updated verdict: **NO-GO pending staging application and verification of Migration 160**.
- TypeScript: `npx tsc --no-emit` passed. Source-scoped ESLint: 0 errors, 634 warnings; full lint traversal is blocked by root `.pytest_cache` permissions. Production build passed with inert placeholder endpoints: TypeScript completed and 138 static pages generated. Caught placeholder fetch failures and one existing file-tracing warning were logged.
