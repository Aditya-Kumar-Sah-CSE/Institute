-- =============================================================================
-- Migration: 20270101182000_github_oauth_and_webhook_state.sql
-- Feature:   GitHub-First Solution Storage (Phase 2 API Security State)
--
-- Adds:
--   1. public.github_install_states (server-only one-time CSRF/replay state store)
--   2. public.github_webhook_deliveries (server-only X-GitHub-Delivery idempotency)
--   3. public.github_repositories.is_archived (tracks archived repo status safely)
--
-- Fully self-contained: NO dependency on migrations 160-163 or 170-178.
-- Safe to run more than once (idempotent).
-- DO NOT apply to production until approved and credentials are provisioned.
-- =============================================================================

BEGIN;

-- Track archived status so archived repos are blocked from selection & sync.
ALTER TABLE public.github_repositories
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

-- -----------------------------------------------------------------------------
-- 1. public.github_install_states (SERVER-ONLY — atomic one-time CSRF state)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.github_install_states (
  -- Stores SHA-256 hex digest of the CSPRNG state token; raw state is never persisted.
  state_hash TEXT PRIMARY KEY CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  return_to TEXT NOT NULL DEFAULT '/settings/profile'
    CHECK (length(return_to) BETWEEN 1 AND 300 AND left(return_to, 1) = '/' AND left(return_to, 2) <> '//'),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_github_install_states_user_created
  ON public.github_install_states (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_github_install_states_unconsumed_expiry
  ON public.github_install_states (expires_at)
  WHERE consumed_at IS NULL;

ALTER TABLE public.github_install_states ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.github_install_states FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.github_install_states TO service_role;

-- -----------------------------------------------------------------------------
-- 2. public.github_webhook_deliveries (SERVER-ONLY — delivery deduplication)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.github_webhook_deliveries (
  delivery_id TEXT PRIMARY KEY CHECK (length(delivery_id) BETWEEN 1 AND 128),
  event_type TEXT NOT NULL CHECK (length(event_type) BETWEEN 1 AND 64),
  action TEXT CHECK (action IS NULL OR length(action) <= 64),
  installation_id BIGINT CHECK (installation_id IS NULL OR installation_id > 0),
  repository_id BIGINT CHECK (repository_id IS NULL OR repository_id > 0),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_github_webhook_deliveries_received_at
  ON public.github_webhook_deliveries (received_at DESC);

ALTER TABLE public.github_webhook_deliveries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.github_webhook_deliveries FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.github_webhook_deliveries TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

