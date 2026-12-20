-- Proposed Migration 164: Problem Catalogue 50,000+ Scalability Indexes & RLS Initplan
-- STATUS: APPLIED via CONCURRENTLY statements + atomic RLS policy transaction on 2026-12-20.
-- Kept under supabase/proposed/ to avoid numbering collision with reconciled migrations 160-163.
-- NOTE: For live tables with 50k+ rows, run CREATE INDEX CONCURRENTLY statements individually
--       outside a transaction block in psql/Supabase SQL Editor to avoid write locks.

-- 1. Enable trigram extension for indexed ILIKE / substring search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Sheet problem list ordering index (eliminates Sort + Seq Scan for 20-item sheet pages)
--    Replaces full-sheet scan when paginating coding_sheet_problems by (sheet_id, order_index, problem_id)
CREATE INDEX IF NOT EXISTS idx_coding_sheet_problems_sheet_order
  ON public.coding_sheet_problems (sheet_id, order_index ASC, problem_id ASC);

-- 3. Global catalogue keyset pagination index (is_published, created_at DESC, id DESC)
CREATE INDEX IF NOT EXISTS idx_coding_problems_pub_created_id
  ON public.coding_problems (is_published, created_at DESC, id DESC)
  WHERE is_published = true;

-- 4. Composite filter indexes matching real API filters (difficulty / platform / source_type)
CREATE INDEX IF NOT EXISTS idx_coding_problems_pub_diff_created_id
  ON public.coding_problems (difficulty, created_at DESC, id DESC)
  WHERE is_published = true;

CREATE INDEX IF NOT EXISTS idx_coding_problems_pub_platform_created_id
  ON public.coding_problems (external_platform, created_at DESC, id DESC)
  WHERE is_published = true;

CREATE INDEX IF NOT EXISTS idx_coding_problems_ext_problem_id
  ON public.coding_problems (external_problem_id)
  WHERE external_problem_id IS NOT NULL;

-- 5. GIN index for tag / topic / company / level containment (@>) filtering
CREATE INDEX IF NOT EXISTS idx_coding_problems_tags_gin
  ON public.coding_problems USING gin (tags);

-- 6. Trigram GIN indexes for leading-wildcard ILIKE search on title & external_problem_id
CREATE INDEX IF NOT EXISTS idx_coding_problems_title_trgm
  ON public.coding_problems USING gin (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_coding_problems_ext_id_trgm
  ON public.coding_problems USING gin (external_problem_id gin_trgm_ops);

-- 7. Full-text search expression GIN index (simple dictionary preserves code tokens like L3-001)
CREATE INDEX IF NOT EXISTS idx_coding_problems_fts_simple
  ON public.coding_problems
  USING gin (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(external_problem_id, '') || ' ' || coalesce(slug, '')));

-- 8. RLS initplan optimization on coding_problems SELECT policy
--    Wraps auth.uid() in a scalar subquery so PostgreSQL evaluates it once per statement instead of per row.
--    Review carefully on staging before replacing the live policy.
DROP POLICY IF EXISTS "Code Arena published problems readable" ON public.coding_problems;
CREATE POLICY "Code Arena published problems readable"
  ON public.coding_problems
  FOR SELECT
  USING (
    is_published
    OR created_by = (SELECT auth.uid())
    OR code_arena_is_instructor()
  );

-- 9. Refresh planner statistics after index creation on staging/production
-- ANALYZE public.coding_problems;
-- ANALYZE public.coding_sheet_problems;

-- ROLLBACK STATEMENTS (run only if reverting migration 164):
-- DROP INDEX IF EXISTS public.idx_coding_sheet_problems_sheet_order;
-- DROP INDEX IF EXISTS public.idx_coding_problems_pub_created_id;
-- DROP INDEX IF EXISTS public.idx_coding_problems_pub_diff_created_id;
-- DROP INDEX IF EXISTS public.idx_coding_problems_pub_platform_created_id;
-- DROP INDEX IF EXISTS public.idx_coding_problems_ext_problem_id;
-- DROP INDEX IF EXISTS public.idx_coding_problems_tags_gin;
-- DROP INDEX IF EXISTS public.idx_coding_problems_title_trgm;
-- DROP INDEX IF EXISTS public.idx_coding_problems_ext_id_trgm;
-- DROP INDEX IF EXISTS public.idx_coding_problems_fts_simple;
-- DROP POLICY IF EXISTS "Code Arena published problems readable" ON public.coding_problems;
-- CREATE POLICY "Code Arena published problems readable"
--   ON public.coding_problems FOR SELECT
--   USING (is_published OR (created_by = auth.uid()) OR code_arena_is_instructor());

