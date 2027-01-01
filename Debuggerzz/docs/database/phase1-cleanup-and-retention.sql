-- =============================================================================
-- Debuggerzz Phase 1 Database Cleanup & Retention Runbook
-- STATUS: MANUAL REVIEW ONLY — NOT AUTO-EXECUTED
--
-- Take a verified database backup / snapshot before running any DELETE/UPDATE.
-- Run each section independently in Supabase SQL Editor after previewing counts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Preview duplicate rows in public.coding_problem_test_cases
--    (Audit on 2027-01-02 found 221 groups / 704 extra rows.)
-- -----------------------------------------------------------------------------
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY problem_id, md5(input), md5(expected_output), is_hidden
           ORDER BY order_index ASC, created_at ASC, id ASC
         ) AS rn
  FROM public.coding_problem_test_cases
)
SELECT count(*) AS rows_to_delete FROM ranked WHERE rn > 1;

-- -----------------------------------------------------------------------------
-- 2. Deduplicate public.coding_problem_test_cases (keeps earliest/lowest order)
-- -----------------------------------------------------------------------------
-- BEGIN;
-- WITH ranked AS (
--   SELECT id,
--          row_number() OVER (
--            PARTITION BY problem_id, md5(input), md5(expected_output), is_hidden
--            ORDER BY order_index ASC, created_at ASC, id ASC
--          ) AS rn
--   FROM public.coding_problem_test_cases
-- )
-- DELETE FROM public.coding_problem_test_cases
-- WHERE id IN (SELECT id FROM ranked WHERE rn > 1);
-- COMMIT;

-- -----------------------------------------------------------------------------
-- 3. Add DB-level unique guard (prevents concurrent race duplicates permanently)
--    Run OUTSIDE a transaction block because of CONCURRENTLY.
-- -----------------------------------------------------------------------------
-- CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_coding_problem_test_cases_dedupe
--   ON public.coding_problem_test_cases (problem_id, md5(input), md5(expected_output), is_hidden);

-- -----------------------------------------------------------------------------
-- 4. Rolling Retention Policies (preserves coding_submissions.source_code & XP!)
-- -----------------------------------------------------------------------------
-- 4a) Prune verbose outputs on coding_submissions older than 30 days
-- UPDATE public.coding_submissions
-- SET runtime_output = NULL, compiler_output = NULL
-- WHERE created_at < now() - interval '30 days'
--   AND (runtime_output IS NOT NULL OR compiler_output IS NOT NULL);

-- 4b) Strip raw webhook payloads after 30 days (NOT NULL column -> use '{}'::jsonb; keeps event_dedup_key intact)
-- UPDATE public.brevo_webhook_events
-- SET raw_payload = '{}'::jsonb
-- WHERE received_at < now() - interval '30 days'
--   AND raw_payload <> '{}'::jsonb;

-- 4c) Trim verbose email delivery metadata after 90 days (NOT NULL column -> use '{}'::jsonb; keeps status/counts)
-- UPDATE public.email_delivery_logs
-- SET metadata = '{}'::jsonb
-- WHERE created_at < now() - interval '90 days'
--   AND metadata <> '{}'::jsonb;

-- 4d) Purge read notifications older than 60 days (87 rows eligible on 2027-01-02)
-- DELETE FROM public.notifications
-- WHERE is_read = true
--   AND created_at < now() - interval '60 days';

-- -----------------------------------------------------------------------------
-- 5. Reclaim dead tuples non-blocking after migrating battle inline logo
--    (Battle e4b49ef8-94db-4d2a-94f6-1882bff0b456 holds 631 KB inline base64.)
-- -----------------------------------------------------------------------------
-- VACUUM (ANALYZE) public.coding_battles;
-- VACUUM (ANALYZE) public.coding_problem_test_cases;
-- VACUUM (ANALYZE) public.notifications;
-- VACUUM (ANALYZE) public.student_external_accounts;

