-- Migration: 169_brevo_analytics_and_webhook_events.sql
-- Purpose: Store real-time Brevo transactional webhook events (idempotent),
--          account-wide Brevo daily API report snapshots (separate from webhook events),
--          and sync health telemetry for Admin/Developer Email Analytics.
-- STATUS: PROPOSED ONLY — DO NOT execute on production without explicit approval.
-- Additive & idempotent. Does not alter or overwrite existing email_delivery_logs rows.

-- 1. Idempotent real-time Brevo webhook & API event ledger
CREATE TABLE IF NOT EXISTS public.brevo_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_dedup_key TEXT NOT NULL UNIQUE,
  brevo_event_id TEXT,
  message_id TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'request',
    'delivered',
    'opened',
    'clicked',
    'hard_bounce',
    'soft_bounce',
    'blocked',
    'spam',
    'invalid_email',
    'error',
    'deferred',
    'unsubscribed'
  )),
  recipient_email TEXT NOT NULL CHECK (recipient_email = LOWER(recipient_email)),
  source_attribution TEXT NOT NULL DEFAULT 'unattributed' CHECK (source_attribution IN (
    'automated_student',
    'manual_campaign',
    'debuggerzz_app',
    'supabase_auth',
    'unattributed'
  )),
  tag TEXT,
  reason TEXT,
  link_url TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  occurred_date_utc DATE NOT NULL,
  occurred_date_ist DATE NOT NULL,
  ingest_source TEXT NOT NULL DEFAULT 'webhook' CHECK (ingest_source IN ('webhook', 'api_sync')),
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brevo_events_date_ist_type
  ON public.brevo_webhook_events(occurred_date_ist DESC, event_type);

CREATE INDEX IF NOT EXISTS idx_brevo_events_date_utc_type
  ON public.brevo_webhook_events(occurred_date_utc DESC, event_type);

CREATE INDEX IF NOT EXISTS idx_brevo_events_message_id
  ON public.brevo_webhook_events(message_id)
  WHERE message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_brevo_events_recipient
  ON public.brevo_webhook_events(recipient_email, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_brevo_events_source_type
  ON public.brevo_webhook_events(source_attribution, event_type);

-- 2. Account-wide daily aggregated snapshots from Brevo REST API (UTC date key)
--    Stored separately so API snapshots NEVER overwrite real-time webhook events.
CREATE TABLE IF NOT EXISTS public.brevo_daily_stats (
  date_utc DATE PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0 CHECK (requests >= 0),
  delivered INTEGER NOT NULL DEFAULT 0 CHECK (delivered >= 0),
  opens INTEGER NOT NULL DEFAULT 0 CHECK (opens >= 0),
  unique_opens INTEGER NOT NULL DEFAULT 0 CHECK (unique_opens >= 0),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  unique_clicks INTEGER NOT NULL DEFAULT 0 CHECK (unique_clicks >= 0),
  hard_bounces INTEGER NOT NULL DEFAULT 0 CHECK (hard_bounces >= 0),
  soft_bounces INTEGER NOT NULL DEFAULT 0 CHECK (soft_bounces >= 0),
  blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked >= 0),
  spam_reports INTEGER NOT NULL DEFAULT 0 CHECK (spam_reports >= 0),
  invalid INTEGER NOT NULL DEFAULT 0 CHECK (invalid >= 0),
  unsubscribed INTEGER NOT NULL DEFAULT 0 CHECK (unsubscribed >= 0),
  deferred INTEGER NOT NULL DEFAULT 0 CHECK (deferred >= 0),
  errors INTEGER NOT NULL DEFAULT 0 CHECK (errors >= 0),
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Single-row sync telemetry & health state
CREATE TABLE IF NOT EXISTS public.brevo_sync_state (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'ok', 'unconfigured', 'error', 'rate_limited')),
  last_attempted_at TIMESTAMPTZ,
  last_succeeded_at TIMESTAMPTZ,
  last_error TEXT,
  account_plan_type TEXT,
  account_credits_remaining INTEGER,
  events_fetched_count INTEGER NOT NULL DEFAULT 0 CHECK (events_fetched_count >= 0),
  days_synced_count INTEGER NOT NULL DEFAULT 0 CHECK (days_synced_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.brevo_sync_state (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 4. Strict RLS: Admin / Super Admin / Developer SELECT only (no student/faculty PII exposure)
ALTER TABLE public.brevo_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brevo_daily_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brevo_sync_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read brevo webhook events" ON public.brevo_webhook_events;
CREATE POLICY "Admins read brevo webhook events"
  ON public.brevo_webhook_events FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ));

DROP POLICY IF EXISTS "Admins read brevo daily stats" ON public.brevo_daily_stats;
CREATE POLICY "Admins read brevo daily stats"
  ON public.brevo_daily_stats FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ));

DROP POLICY IF EXISTS "Admins read brevo sync state" ON public.brevo_sync_state;
CREATE POLICY "Admins read brevo sync state"
  ON public.brevo_sync_state FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ));

