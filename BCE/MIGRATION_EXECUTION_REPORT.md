# SmartLearn — Staging & Production Migration Execution Report

> **Report Date:** 2026-12-02
> **Staging Project:** `project-staging` (`ggisjcegbcvxwgczwdbd`, `ap-south-1`)
> **Production Project:** `myubfyfnovlvlzvglryv` (`100%` untouched; inaccessible from `Aditya-Kumar-Sah-CSE's Org` — `"You do not have access to this project"`)
> **Overall Staging Migration Status:** **`COMPLETED (Batches 1–5 + Remediation Migration 159 Applied & Verified)`**

---

## 1. Staging Execution Ledger (`ggisjcegbcvxwgczwdbd`)

| Step | File | Byte Size | Verified SHA-256 | Outcome |
|---|---|---|---|---|
| **Backup** | [`ggisjcegbcvxwgczwdbd_feedback_backup.sql`](file:///C:/Users/adity/.gemini/antigravity/brain/44d86d47-c42e-4a21-85b8-f8d938766652/scratch/ggisjcegbcvxwgczwdbd_feedback_backup.sql) | `217,991` | `49C3F0FC6F8E2C1E297D338BFDE6F531B6A62FB622E2CAED20A1805314442FCF` | Verified pre-cleanup |
| **Step 0** | [`ggisjcegbcvxwgczwdbd_feedback_cleanup_FINAL.sql`](file:///C:/Users/adity/.gemini/antigravity/brain/44d86d47-c42e-4a21-85b8-f8d938766652/scratch/ggisjcegbcvxwgczwdbd_feedback_cleanup_FINAL.sql) | `8,776` | `8929A39F04DF38F66CCE0FD5C4CF7AFABF61A3E59D366D42ED2EAC97EE1076E4` | **PASSED** (`public_tables=0`, `views=0`, `buckets=3`) |
| **Batch 1 (`001`–`071`, fixed `071`)** | [`batch_1_core_001_to_071.sql`](file:///C:/Users/adity/.gemini/antigravity/brain/44d86d47-c42e-4a21-85b8-f8d938766652/scratch/batch_1_core_001_to_071.sql) | `107,810` | `DB6734C99B827E18410F7039860ACCDD33B418E49212F249FF5F22E596A22EDE` | **PASSED** (`35` tables, `0` without RLS, `idx_stories_active` fixed in [`071_chat_and_status.sql#L140`](file:///d:/smart%20learn/BCE/supabase/migrations/071_chat_and_status.sql#L140)) |
| **Batch 2 (`072`–`082` + `pre_082`)** | [`batch_2_chat_stories_072_to_082_compat.sql`](file:///C:/Users/adity/.gemini/antigravity/brain/44d86d47-c42e-4a21-85b8-f8d938766652/scratch/batch_2_chat_stories_072_to_082_compat.sql) | `43,626` | `22D2DDBB9FC384D43C14CCFE4BE751EEA74E0409B293DA15A5DC4E03B0931229` | **PASSED** (`44` tables, `0` without RLS) |
| **Batch 3 (`083`–`156`)** | [`batch_3_features_code_arena_club_083_to_156.sql`](file:///C:/Users/adity/.gemini/antigravity/brain/44d86d47-c42e-4a21-85b8-f8d938766652/scratch/batch_3_features_code_arena_club_083_to_156.sql) | `235,203` | `9F7EF07C83DE09A593E6BF2C7BFBB3F376DEED2B7DBA74A6C6B81CCB6C259F11` | **PASSED** (`111` tables, `0` without RLS) |
| **Batch 4 (`157`)** | [`batch_4_security_hardening_157.sql`](file:///C:/Users/adity/.gemini/antigravity/brain/44d86d47-c42e-4a21-85b8-f8d938766652/scratch/batch_4_security_hardening_157.sql) | `11,826` | `415BEC1D3E6607750E15513998FA8383D0E02518A5A14805F88B10B9651E83EC` | **PASSED** (`112` tables, `0` without RLS) |
| **Batch 5 (`158`)** | [`batch_5_compat_and_auth_hardening_158.sql`](file:///C:/Users/adity/.gemini/antigravity/brain/44d86d47-c42e-4a21-85b8-f8d938766652/scratch/batch_5_compat_and_auth_hardening_158.sql) | `5,183` | `80235E74D8B8FD615F6A4921C1B77E2D8CE3A8A2DBFC0B45B516891A42D2034C` | **PASSED** (`112` tables, hardened auth cleanup + role checks) |
| **Phase 4 Remediation (`159`)** | [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) | `8,718` | `A92CB89BEA1CCF8C3E68907F8EA4166F6ED08F88A622DABD61E3D0EA69A77F17` | **PASSED** (SQL Editor transactional `BEGIN; ... COMMIT;`) |

---

## 2. Migration `159_security_advisor_remediation.sql` Verification

Applied cleanly via authenticated Supabase SQL Editor on `ggisjcegbcvxwgczwdbd` and verified by direct `pg_proc` query + `supabase_mcp:get_advisors(security)` + Security Advisor UI (`Rerun linter`):
- **`0011_function_search_path_mutable`:** **`29` -> `0`** (`ALTER FUNCTION ... SET search_path = public, pg_catalog` applied to all `29` flagged `proconfig IS NULL` functions; verified `mutable_search_path_count = 0`).
- **`0028_anon_security_definer_function_executable`:** **`39` -> `10`** (`29` functions revoked from `PUBLIC, anon`: `17` triggers + `1` event trigger `rls_auto_enable()`, `7` server/cron/FastAPI-only RPCs, and `4` authenticated-only client RPCs; the `10` retained functions are pure read-only boolean RLS helper predicates referenced by `roles={public}` RLS policies so unauthenticated `/courses` and `/share/[token]` queries never throw `42501`).
- **`0029_authenticated_security_definer_function_executable`:** **`39` -> `14`** (`25` functions revoked from `authenticated`: `17` triggers + `1` event trigger + `7` server/cron/FastAPI-only RPCs now restricted strictly to `service_role` and `postgres` owner).
- **Dashboard Security Advisor Status:** `0` Errors, `0` `function_search_path_mutable` warnings.

---

## 3. Course & Content Seeding Verification (`ggisjcegbcvxwgczwdbd`)

- Executed [`seed_fastapi_mastery_course.js`](file:///d:/smart%20learn/BCE/scripts/fastapi-course/seed_fastapi_mastery_course.js) + [`verify_fastapi_course.js`](file:///d:/smart%20learn/BCE/scripts/fastapi-course/verify_fastapi_course.js) against staging `ggisjcegbcvxwgczwdbd` (`ENV_FILE` staging-only; `resolveCreatorId` bound to staging `super_admin` profile `6fc821dc-c613-4a93-9653-e98e0352eebb`):
  - Course: **`FastAPI & Python Backend Mastery`** (`390a417e-a7bb-4448-b403-3d4cae7e5d37`)
  - Verified counts: **`18`** lessons across **`8`** weeks, **`1140`** `total_xp`, **`38`** guided interactive steps (**`31`** `fastapi`, **`21`** `testScript`), **`11`** assignments, **`105`** active MCQs, **`2`** notices, **`1`** poll, **`1`** instructor mapping, and live visibility via Render `/api/v1/courses/catalog` and Vercel Preview BFF.

---

## 4. Production Preflight & Backup Status (`myubfyfnovlvlzvglryv`)

- **Access State:** Read-only inspection was attempted via both `supabase_mcp` (returns Unauthorized / prior `-32600` permission denied) and authenticated Chrome Supabase Dashboard (`https://supabase.com/dashboard/project/myubfyfnovlvlzvglryv`), which reports **`You do not have access to this project`** under `Aditya-Kumar-Sah-CSE's Org` (`bkjiwghxcumodqcbqsyo`, which only holds `Portfolio`, `project-staging`, and `Saarthi`).
- **Required Pre-Cutover Checklist for Production Owner:**
  1. Take a verified `pg_dump` full backup before running any Production SQL.
  2. Audit live schema/migration state of `myubfyfnovlvlzvglryv` (`001`–`156` delta check; verify whether [`071_chat_and_status.sql`](file:///d:/smart%20learn/BCE/supabase/migrations/071_chat_and_status.sql#L140), [`pre_082_story_tables_compat.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/pre_082_story_tables_compat.sql), [`157_phase1_security_and_audit_logs.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql), [`158_migration_compatibility_and_hardening.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql), and [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) apply cleanly).
  3. Reconcile any live Production RLS policies or triggers before promoting `main`.

## Migration 160 Remediation Run — 2026-12-02

- Canonical migration: `supabase/migrations/160_security_remediation_hardening.sql`.
- SHA-256: `53AA0BF15558775309AA0CDC7A302F693C5FC11675FA076DB0E46D88AC0917E3`.
- SQL is transactional and repeatable; it uses `CREATE OR REPLACE`, `IF NOT EXISTS`, and drop/recreate of named policies/triggers. No tables, schemas, or columns are dropped; no rows are deleted or truncated.
- Focused static security and Migration 160 tests: 34 passed (3 warnings). Full FastAPI suite: 44 passed (3 warnings).
- **Staging apply: NOT RUN.** The checkout has no staging-only `ENV_FILE` or database credential. The sole local `.env` is documented as Production-oriented and was not read by the migration runner or used to connect. `scripts/database/apply_160_migration.js` now requires explicit staging configuration and verifies the project reference before connection.
- No Production Supabase or Vercel operation was performed. Staging must be applied and live assertions must pass before this release can be considered GO.
- Final frontend verification: `npx tsc --no-emit` passed; source-scoped ESLint reported 0 errors and 634 warnings; the production build passed with 138 static pages using inert endpoint values. `git diff --check` passed.
