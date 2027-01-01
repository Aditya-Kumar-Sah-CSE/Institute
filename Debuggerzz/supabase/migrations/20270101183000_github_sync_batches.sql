-- =============================================================================
-- Migration: 20270101183000_github_sync_batches.sql
-- Feature:   GitHub-First Solution Storage (Phase 3 Batch Commit Idempotency)
--
-- Adds:
--   public.github_sync_batches — tracks atomic 1-commit-per-batch requests
--   with UNIQUE (user_id, idempotency_key) so retries never create duplicate
--   GitHub commits. Stores metadata and per-item status summaries ONLY
--   (zero source code).
--
-- Fully self-contained: NO dependency on migrations 160-163 or 170-178.
-- Safe to run more than once (idempotent).
-- DO NOT apply to production until approved and credentials are provisioned.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.github_sync_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  branch TEXT NOT NULL CHECK (length(branch) BETWEEN 1 AND 200),
  base_commit_sha TEXT CHECK (base_commit_sha IS NULL OR base_commit_sha ~ '^[0-9a-f]{40}$'),
  result_commit_sha TEXT CHECK (result_commit_sha IS NULL OR result_commit_sha ~ '^[0-9a-f]{40}$'),
  commit_message TEXT NOT NULL CHECK (length(commit_message) BETWEEN 1 AND 1000),
  item_count INTEGER NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  status TEXT NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'succeeded', 'partial', 'noop', 'conflict', 'failed')),
  -- Per-item result metadata only (localId, problemId, status, filePath, errorCode). NEVER source code.
  results_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_code TEXT CHECK (error_code IS NULL OR length(error_code) <= 64),
  error_message TEXT CHECK (error_message IS NULL OR length(error_message) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT github_sync_batches_repo_user_fk
    FOREIGN KEY (repository_id, user_id)
    REFERENCES public.github_repositories(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT github_sync_batches_user_idempotency_unique
    UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_github_sync_batches_user_created
  ON public.github_sync_batches (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_github_sync_batches_repository_id
  ON public.github_sync_batches (repository_id);
CREATE INDEX IF NOT EXISTS idx_github_sync_batches_in_progress
  ON public.github_sync_batches (updated_at)
  WHERE status = 'in_progress';

DROP TRIGGER IF EXISTS trg_github_sync_batches_touch_updated_at ON public.github_sync_batches;
CREATE TRIGGER trg_github_sync_batches_touch_updated_at
  BEFORE UPDATE ON public.github_sync_batches
  FOR EACH ROW EXECUTE FUNCTION public.github_storage_touch_updated_at();

ALTER TABLE public.github_sync_batches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.github_sync_batches FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.github_sync_batches TO authenticated;
GRANT ALL ON TABLE public.github_sync_batches TO service_role;

DROP POLICY IF EXISTS "Users read own github sync batches" ON public.github_sync_batches;
CREATE POLICY "Users read own github sync batches"
  ON public.github_sync_batches
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

COMMIT;

NOTIFY pgrst, 'reload schema';

