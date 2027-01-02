-- =============================================================================
-- Proposed Database Performance & RLS InitPlan Migration (NOT EXECUTED)
-- Source: Debuggerzz Production Audit (2027-01-02)
--
-- Safety:
--   - All indexes use CONCURRENTLY to avoid blocking production writes.
--   - Run each CREATE INDEX statement outside a transaction block in Supabase SQL Editor.
--   - No DELETE, DROP, or destructive mutations included.
--   - Verify live execution plans with EXPLAIN ANALYZE before & after applying.
-- =============================================================================

-- 1. Missing leading problem_id index on coding_sheet_problems
--    Hot path: GitHub sync-batch, sync-wip, and code-arena/problems/[id]/page.tsx
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_coding_sheet_problems_problem_id
  ON public.coding_sheet_problems (problem_id, sheet_id);

-- 2. GitHub solution sync counting & ON DELETE SET NULL FK indexes
--    Hot path: GET /api/github/connection (synced & pending/embargoed counts)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_github_solution_sync_user_status
  ON public.github_solution_sync (user_id, sync_status);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_github_solution_sync_problem_id
  ON public.github_solution_sync (problem_id)
  WHERE problem_id IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_github_solution_sync_submission_id
  ON public.github_solution_sync (submission_id)
  WHERE submission_id IS NOT NULL;

-- 3. RLS InitPlan Optimization Note (migrations 157 & 158)
--    Replace bare `auth.uid()` with `(SELECT auth.uid())` in RLS policies on
--    coding_battle_* tables created by migrations 157 & 158 so Postgres evaluates
--    auth.uid() once per statement instead of once per scanned row.
--    Review live policies via:
--      SELECT tablename, policyname, qual, with_check
--      FROM pg_policies
--      WHERE schemaname = 'public' AND (qual ILIKE '%auth.uid()%' OR with_check ILIKE '%auth.uid()%');
--
-- 4. Legacy SECURITY DEFINER search_path Hardening Note (migrations 001-048)
--    Audit and add `SET search_path = public, pg_catalog` to legacy functions via:
--      SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)
--      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--      WHERE n.nspname = 'public' AND p.prosecdef = true
--        AND (p.proconfig IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'));

