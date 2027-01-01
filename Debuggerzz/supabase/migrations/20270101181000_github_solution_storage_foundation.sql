-- =============================================================================
-- Migration: 20270101181000_github_solution_storage_foundation.sql
-- Feature:   GitHub-First Solution Storage (Phase 1 Foundation)
--
-- Design goals:
--   1. Fully self-contained: NO dependency on migrations 160-163 or 170-178.
--   2. Timestamped identifier avoids all legacy numeric prefix collisions.
--   3. NO source-code columns in any new table (metadata & hashes only).
--   4. Zero modifications to existing tables (coding_submissions stays intact).
--   5. Strict user isolation via composite (id, user_id) FKs and RLS.
--   6. Credentials table (github_connections) is strictly server-only.
--   7. Safe to run more than once (idempotent).
--
-- DO NOT apply to production until ENCRYPTION_SECRET and GitHub App credentials
-- are provisioned in the target environment.
-- =============================================================================

BEGIN;

-- Dedicated updated_at trigger helper (does not rely on legacy migrations).
CREATE OR REPLACE FUNCTION public.github_storage_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.github_storage_touch_updated_at() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. public.github_connections (SERVER-ONLY — encrypted OAuth/App metadata)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.github_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  github_user_id BIGINT NOT NULL,
  github_username TEXT NOT NULL CHECK (length(github_username) BETWEEN 1 AND 39),
  github_avatar_url TEXT,
  installation_id BIGINT NOT NULL CHECK (installation_id > 0),
  -- Optional encrypted user-to-server token (AES-256-GCM v2 envelope via encryption.ts).
  -- Short-lived installation access tokens are NEVER stored in PostgreSQL.
  encrypted_user_token TEXT,
  encrypted_user_refresh_token TEXT,
  user_token_expires_at TIMESTAMPTZ,
  sync_status TEXT NOT NULL DEFAULT 'idle'
    CHECK (sync_status IN ('idle', 'syncing', 'error', 'revoked')),
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 300),
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  disconnected_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT github_connections_user_unique UNIQUE (user_id),
  CONSTRAINT github_connections_github_user_unique UNIQUE (github_user_id),
  CONSTRAINT github_connections_installation_unique UNIQUE (installation_id),
  -- Composite uniqueness enables tenant-safe FKs from child tables.
  CONSTRAINT github_connections_id_user_unique UNIQUE (id, user_id)
);

DROP TRIGGER IF EXISTS trg_github_connections_touch_updated_at ON public.github_connections;
CREATE TRIGGER trg_github_connections_touch_updated_at
  BEFORE UPDATE ON public.github_connections
  FOR EACH ROW EXECUTE FUNCTION public.github_storage_touch_updated_at();

ALTER TABLE public.github_connections ENABLE ROW LEVEL SECURITY;

-- Zero client access: browser/authenticated clients read safe DTOs via Next.js APIs only.
REVOKE ALL ON TABLE public.github_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.github_connections TO service_role;

-- -----------------------------------------------------------------------------
-- 2. public.github_repositories (authorized repos linked to a connection)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.github_repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL,
  repo_id BIGINT NOT NULL CHECK (repo_id > 0),
  repo_owner TEXT NOT NULL CHECK (repo_owner ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$'),
  repo_name TEXT NOT NULL CHECK (repo_name ~ '^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$'),
  full_name TEXT NOT NULL CHECK (length(full_name) BETWEEN 3 AND 140),
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  -- Timestamp when the user explicitly acknowledged public visibility risk.
  -- Kept nullable so webhooks can record a later private->public change safely.
  public_repo_ack_at TIMESTAMPTZ,
  default_branch TEXT NOT NULL DEFAULT 'main' CHECK (length(default_branch) BETWEEN 1 AND 200),
  root_path TEXT NOT NULL DEFAULT ''
    CHECK (
      root_path = '' OR (
        length(root_path) <= 120
        AND position('..' in root_path) = 0
        AND left(root_path, 1) <> '/'
        AND left(root_path, 1) <> '.'
      )
    ),
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  last_commit_sha TEXT CHECK (last_commit_sha IS NULL OR last_commit_sha ~ '^[0-9a-f]{40}$'),
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Prevents cross-user connection attachment at the database engine level.
  CONSTRAINT github_repositories_connection_user_fk
    FOREIGN KEY (connection_id, user_id)
    REFERENCES public.github_connections(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT github_repositories_user_repo_unique UNIQUE (user_id, repo_id),
  CONSTRAINT github_repositories_connection_repo_unique UNIQUE (connection_id, repo_id),
  CONSTRAINT github_repositories_id_user_unique UNIQUE (id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_github_repositories_user_id
  ON public.github_repositories (user_id);
CREATE INDEX IF NOT EXISTS idx_github_repositories_connection_id
  ON public.github_repositories (connection_id);
CREATE INDEX IF NOT EXISTS idx_github_repositories_repo_id
  ON public.github_repositories (repo_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_github_repositories_one_active_per_user
  ON public.github_repositories (user_id)
  WHERE is_active = TRUE;

DROP TRIGGER IF EXISTS trg_github_repositories_touch_updated_at ON public.github_repositories;
CREATE TRIGGER trg_github_repositories_touch_updated_at
  BEFORE UPDATE ON public.github_repositories
  FOR EACH ROW EXECUTE FUNCTION public.github_storage_touch_updated_at();

ALTER TABLE public.github_repositories ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.github_repositories FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.github_repositories TO authenticated;
GRANT ALL ON TABLE public.github_repositories TO service_role;

DROP POLICY IF EXISTS "Users read own github repositories" ON public.github_repositories;
CREATE POLICY "Users read own github repositories"
  ON public.github_repositories
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 3. public.github_solution_sync (lightweight metadata only — NO source code!)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.github_solution_sync (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL,
  problem_id UUID REFERENCES public.coding_problems(id) ON DELETE SET NULL,
  submission_id UUID REFERENCES public.coding_submissions(id) ON DELETE SET NULL,
  source_kind TEXT NOT NULL DEFAULT 'submission'
    CHECK (source_kind IN ('submission', 'sql_sheet', 'roadmap_sheet', 'tcs_sheet', 'snippet')),
  language TEXT NOT NULL
    CHECK (language IN ('cpp17', 'c', 'java', 'python', 'javascript', 'html', 'sql')),
  file_path TEXT NOT NULL
    CHECK (
      length(file_path) BETWEEN 1 AND 500
      AND position('..' in file_path) = 0
      AND left(file_path, 1) <> '/'
      AND position(E'\\' in file_path) = 0
    ),
  blob_sha TEXT CHECK (blob_sha IS NULL OR blob_sha ~ '^[0-9a-f]{40}$'),
  commit_sha TEXT CHECK (commit_sha IS NULL OR commit_sha ~ '^[0-9a-f]{40}$'),
  code_sha256 TEXT CHECK (code_sha256 IS NULL OR code_sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes INTEGER CHECK (size_bytes IS NULL OR (size_bytes >= 0 AND size_bytes <= 1048576)),
  sync_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (sync_status IN ('pending', 'syncing', 'synced', 'conflict', 'failed', 'embargoed')),
  idempotency_key TEXT CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 8 AND 128),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  error_code TEXT CHECK (error_code IS NULL OR length(error_code) <= 64),
  error_message TEXT CHECK (error_message IS NULL OR length(error_message) <= 300),
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Prevents cross-user repository references at the database engine level.
  CONSTRAINT github_solution_sync_repo_user_fk
    FOREIGN KEY (repository_id, user_id)
    REFERENCES public.github_repositories(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT github_solution_sync_user_repo_path_unique
    UNIQUE (user_id, repository_id, file_path)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_github_solution_sync_idempotency
  ON public.github_solution_sync (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_github_solution_sync_user_problem_lang
  ON public.github_solution_sync (user_id, problem_id, language)
  WHERE problem_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_github_solution_sync_user_submission
  ON public.github_solution_sync (user_id, submission_id)
  WHERE submission_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_github_solution_sync_repository_id
  ON public.github_solution_sync (repository_id);
CREATE INDEX IF NOT EXISTS idx_github_solution_sync_pending
  ON public.github_solution_sync (user_id, updated_at DESC)
  WHERE sync_status IN ('pending', 'syncing', 'failed', 'conflict');

DROP TRIGGER IF EXISTS trg_github_solution_sync_touch_updated_at ON public.github_solution_sync;
CREATE TRIGGER trg_github_solution_sync_touch_updated_at
  BEFORE UPDATE ON public.github_solution_sync
  FOR EACH ROW EXECUTE FUNCTION public.github_storage_touch_updated_at();

ALTER TABLE public.github_solution_sync ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.github_solution_sync FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.github_solution_sync TO authenticated;
GRANT ALL ON TABLE public.github_solution_sync TO service_role;

DROP POLICY IF EXISTS "Users read own github solution sync" ON public.github_solution_sync;
CREATE POLICY "Users read own github solution sync"
  ON public.github_solution_sync
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

COMMIT;

NOTIFY pgrst, 'reload schema';

