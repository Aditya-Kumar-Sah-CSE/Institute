# SmartLearn — Database & Production Migration Safety Audit (Phase 1 & Phase 2)

> **Migration Rules Observed:** Zero migrations (including `157_phase1_security_and_audit_logs.sql`) were executed. Zero production data, users, UUIDs, profiles, or schema objects were altered.  
> **ORM Status:** Verified directly across all Python files and `requirements.txt` — **zero SQLAlchemy or ORM models exist** (`api_fastapi` uses parameterized `asyncpg` raw SQL + Pydantic v2 DTOs).

---

## 1. Migration Inventory (`BCE/supabase/migrations/` & `proposed/`)

| Metric | Verified Finding |
|---|---|
| **Total SQL files in `supabase/migrations/`** | **157** `.sql` files (`001_create_tables.sql` through `156_update_hero_debuggerzz.sql`) |
| **Skipped numeric prefixes (`9`)** | `004`, `039`, `065`, `066`, `067`, `068`, `069`, `140`, `141` |
| **Duplicate numeric prefixes (`10` pairs)** | `028`, `072`, `074`, `079`, `083`, `105`, `115`, `116`, `132`, `134` |
| **Pending / unapplied draft in `supabase/proposed/`** | `157_phase1_security_and_audit_logs.sql` (256 lines; additive/idempotent) + untouched archive `157_phase1_security_and_audit_logs.zip` |

### Staging Migration Status & Investigation of the 5 Staging HTTP 500s
Live probes against `https://smartlearn-fastapi-staging.onrender.com/api/v1` showed:
- `GET /health` (`200`), `GET /health/ready` (`200`, `"database": "connected"`, `SELECT 1` succeeded, `pool_size: 1`), `GET /lab/templates` (`200`), `GET /runtimes/capabilities` (`200`), `GET /runtimes/templates` (`200`).
- **All 5 public DB-table endpoints returned `500 INTERNAL_ERROR` (`"requestId": "-"`):** `/platform/leaderboard`, `/courses/catalog`, `/courses/{id}`, `/code/sheets`, `/games/leaderboard`.
- **Cross-check evidence against `001`–`156`:** Every table and column queried by those 5 endpoints (`profiles.xp/level/streak_days/total_active_days/is_verified`, `courses.total_xp/lesson_count/is_deleted/enrollment_restriction`, `lessons.xp_reward/sort_order/week_number`, `course_mcqs.is_active`, `coding_sheets.slug/sheet_type/enrollment_access/is_public`, `breaker_leaderboard.mode/score/level/wave/period_date`) **exists cleanly in migrations `001`–`156`**.
- **Conclusion (not guessed):** Because `/health/ready` (`SELECT 1`) succeeds against the Staging DB while queries on core tables (`profiles`, `courses`, `coding_sheets`, `breaker_leaderboard`) all fail, the Staging Postgres project connected to Render either **does not have migrations `001`–`156` applied yet (`42P01 UndefinedTableError`)** or the `DATABASE_URL` Postgres role lacks `SELECT` grants (`42501`). (Render server logs and staging DB inspection credentials are unavailable from this workspace; our Phase 7 fix in `app/core/exceptions.py` now preserves `X-Request-Id` and safely logs `exc_type` + `sqlstate` without exposing SQL strings or secrets once deployed to staging.)

---

## 2. Schema Alignment & Runtime Bugs Found and Fixed

### A. Confirmed Bugs Fixed in `BCE/api_fastapi/`
1. **`public.game_sessions.status` CHECK Constraint Violation (`23514`):**
   - `games/router.py` previously set `initial_status = "active"` for `mode="bot"` (`POST /api/v1/games/sessions`), whereas `123_smart_learn_multiplayer_games.sql:15` restricts `status` to `('waiting', 'ready', 'playing', 'completed', 'cancelled', 'expired', 'forfeited')`.
   - **Fix Applied:** Changed bot initial status to **`"playing"`** (matching Next.js `/api/games/create`).
2. **`public.student_workspace_files.kind` CHECK Constraint Violation (`23514`):**
   - `runtimes/schemas.py` only allowed `"file" | "dir"`, whereas `124_code_arena_student_workspace_files.sql:6` enforces `CHECK (kind IN ('file', 'directory'))`.
   - **Fix Applied:** `UpsertWorkspaceFileRequest.kind` now allows `"file" | "dir" | "directory"` and `upsert_workspace_file()` normalizes `"dir"` -> `"directory"`.
3. **Raw JSONB String Payload in `/api/v1/lab/sql-questions`:**
   - `asyncpg` without a custom JSONB decoder returns `coding_sheet_sql_questions.options` / `basic_concepts` (`JSONB` in `145_tcs_sql_mastery_sheet.sql`) as JSON strings rather than decoded arrays/objects.
   - **Fix Applied:** Added safe `_decode_json_field()` decoding in `lab/router.py` (avoiding global `jsonb` encoder conflicts with existing `$n::jsonb` parameters).
4. **Concurrency Race in Lesson Completion (`23505`):**
   - `courses/service.py` previously did `SELECT` then `INSERT INTO public.lesson_progress` without `ON CONFLICT`.
   - **Fix Applied:** Converted inside `conn.transaction()` to atomic `INSERT INTO public.lesson_progress ... ON CONFLICT (user_id, lesson_id) DO NOTHING RETURNING id` + fallback `UPDATE ... WHERE COALESCE(completed, false) = false RETURNING id`, eliminating duplicate-XP races on concurrent requests.
5. **Unbounded Pool Acquire Wait (`database.py`):**
   - `DatabaseManager.connection()` and `scoped_user_transaction()` now enforce `acquire(timeout=5.0)` so pool saturation fails fast rather than hanging until gateway timeout.

### B. Remaining Schema / Architecture Nuances to Track
- **`public.security_audit_logs`:** Does not exist in `001`–`156` (defined only in proposed `157`). `audit.py` degrades cleanly via structured JSON logs until `157` is applied.
- **Proposed `157` Minor Privilege Note:** Line 24 revokes `INSERT, UPDATE, DELETE` from `authenticated` on `institutions` while line 27 re-grants `INSERT, UPDATE, DELETE` to `authenticated` (RLS still blocks non-super-admin writes securely, though omitting line 27 would enforce defense-in-depth at grant level too).
- **Latent Trigger `protect_profile_fields()` (`012_security_triggers.sql:6-24`):** Allows only `role = 'admin'` (not `'developer'`/`'super_admin'`) when `auth.role() = 'authenticated'`. Safe while FastAPI uses direct service connection (`db.connection()`), but must be updated before routing admin role/XP writes through `scoped_user_transaction()`.
- **Unused `scoped_user_transaction()`:** Wraps `is_local=true` `set_config` safely inside a transaction (no pooled-connection GUC leak), though callers do not yet invoke it and `request.jwt.claim.role` would also be needed if RLS policies inspect `auth.role()`.
- **Re-run Safety of Historical Migrations `001`–`156`:** **Do NOT blindly re-run `001`–`156` against existing Production Supabase** because:
  - `31` `CREATE TABLE`, `22` `CREATE INDEX`, `7` `ADD COLUMN` (`015`, `017`, `022`, `030`, `077`), `~194` `CREATE POLICY`, and `2` triggers (`083`) lack `IF NOT EXISTS` / `DROP ... IF EXISTS` guards and will error on re-execution.
  - Historical data migrations (`011` prunes >10d rows; `025`, `043`, `044`, `045`, `113`, `114`, `115`, `116` run `DELETE FROM badges` / `monthly_rewards`; `072_advanced_chat_system.sql` drops legacy chat/story tables) would erase data if re-executed on a live database!

---

## 3. Index Coverage & Query Tuning Audit

| Table / Query Location | Current Index | Gap / Observation |
|---|---|---|
| `profiles` (`platform/service.py:47-50` leaderboard) | `idx_profiles_leaderboard(role, is_verified, xp DESC) WHERE last_login_at IS NOT NULL` (`152`) | Query omits `last_login_at IS NOT NULL` and wraps `COALESCE(is_verified, true)` & `COALESCE(xp, 0)`, defeating partial index usage; falls back to `idx_profiles_role`. |
| `profiles` (`admin/router.py:112` paginated list) | PK `(id)` only | Missing `(created_at DESC)` index for `ORDER BY created_at DESC LIMIT/OFFSET`. |
| `courses` (`courses/service.py:33-36` catalog) | `idx_courses_catalog(is_published, is_deleted, created_at DESC)` (`152`) | `COALESCE(is_deleted, false) = false` prevents using the 2nd & 3rd index columns cleanly. |
| `notifications` (`platform/service.py:99`, `notifications/router.py:39`) | `idx_notifications_unread(user_id) WHERE is_read = false` (`040`) | `COALESCE(is_read, false) = false` fails partial index predicate match. |
| `xp_log` (`platform/service.py:111-112`) | `idx_xp_log_user_id(user_id)` (`013`) | Missing composite `(user_id, created_at DESC)`. |
| `coding_problems`, `coding_submissions`, `coding_sheets` | Single-column indexes (`083`), `(student_id, status, problem_id)` (`152`), `(is_public, published_at DESC)` (`117`) | Missing `(is_published, created_at DESC)` + trigram on `coding_problems.title`; `(student_id, created_at DESC)` on submissions; `(is_public, created_at DESC)` on sheets. |
| `breaker_leaderboard` (`games/router.py:121-122`) | Single-column `(period_date)` (`121`) | Missing `(period_date, score DESC)`. |

**Pool Amplification Finding:** `platform/service.py:118`, `courses/service.py:100`, and `games/router.py:61` use `asyncio.gather()` to acquire **2 pool connections concurrently per HTTP request**. With `db_pool_max_size=6` per worker (`12` max across `2` Uvicorn workers within PG `max_connections=60`), 3 concurrent `/dashboard` calls consume all 6 connections on a worker. Consolidating read subqueries onto a single acquired connection doubles effective pool concurrency cleanly.

---

## 4. Production Migration Sequence, Backup & Rollback Plan

1. **Pre-Flight Backup Verification (Manual — Mandatory Before Any Prod DDL):**
   - Confirm Supabase Point-in-Time Recovery (PITR) or create an on-demand pre-migration snapshot via Supabase Dashboard -> Database -> Backups (`pg_dump --schema-only` + logical backup verified recoverable).
2. **Staging Database Preparation (Staging Project Only — Never Prod Credentials):**
   - Verify staging Supabase schema state (`SELECT tablename FROM pg_tables WHERE schemaname='public'`); on a blank staging project, bootstrap `001`–`156` in numeric/dependency order (resolving duplicate prefix order carefully: `071` -> `072_advanced_chat` -> `072_ephemeral_stories` -> `082_stories_with_dms_and_reactions`), then apply `157`, then verify all 5 public FastAPI endpoints return `200 OK`.
3. **Approved Production Cutover Sequence (Only When Staging Passes 100%):**
   - Step A: Confirm `156` baseline is already applied on production (never re-run `001`–`156`).
   - Step B: Execute additive, idempotent `supabase/proposed/157_phase1_security_and_audit_logs.sql` (during low-traffic window).
   - Step C: Verify active workflows (`institutions` SSR reads, `message_deliveries` chat delivery receipts, `security_audit_logs` inserts/super-admin reads) with `test_migration_157_and_rls_security.py` semantics.
   - Step D *(Follow-up additive optimization migration after sign-off)*: Add non-blocking `CREATE INDEX CONCURRENTLY` indexes for `xp_log(user_id, created_at DESC)`, `profiles(created_at DESC)`, `breaker_leaderboard(period_date, score DESC)`, `coding_submissions(student_id, created_at DESC)`.
4. **Database & Traffic Rollback Strategy:**
   - **Instant Traffic Rollback (< 30s):** Keep `NEXT_PUBLIC_USE_FASTAPI_BACKEND=false` until verified; if enabled later, toggle back to `false` or execute Vercel Instant Rollback.
   - **Migration `157` Rollback (Non-Destructive):** Never drop `security_audit_logs` if audit events were written; instead, if any unexpected RLS lock occurs on `institutions` or `message_deliveries`, revert via targeted `ALTER TABLE public.institutions DISABLE ROW LEVEL SECURITY;` or `DROP POLICY IF EXISTS ...` without losing any user or domain data.

