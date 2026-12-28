-- Migration: 168_email_analytics_campaigns_and_battle_hooks.sql
-- Purpose: Support comprehensive email analytics, priority-aware durable scheduling
--          (quota rollover without bursts), reusable templates, manual campaigns,
--          audit logs, and Live Battle lifecycle email notifications.
-- STATUS: PROPOSED ONLY — DO NOT execute on production without explicit approval.
-- Additive & idempotent. Preserves all existing records and RLS policies.

-- 1. Extend email_delivery_logs for priority queueing, future scheduling, and full categories
CREATE TABLE IF NOT EXISTS public.email_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  category TEXT NOT NULL DEFAULT 'manual_campaign',
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 1 AND 200),
  heading TEXT NOT NULL CHECK (char_length(trim(heading)) BETWEEN 1 AND 200),
  body_html TEXT NOT NULL CHECK (char_length(trim(body_html)) BETWEEN 1 AND 16000),
  cta_label TEXT NOT NULL DEFAULT 'Open Debuggerzz' CHECK (char_length(trim(cta_label)) BETWEEN 1 AND 60),
  cta_url TEXT NOT NULL DEFAULT '/dashboard' CHECK (char_length(trim(cta_url)) BETWEEN 1 AND 500),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.email_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic TEXT NOT NULL DEFAULT 'General Update' CHECK (char_length(trim(topic)) BETWEEN 1 AND 120),
  category TEXT NOT NULL DEFAULT 'manual_campaign',
  battle_id UUID REFERENCES public.coding_battles(id) ON DELETE SET NULL,
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 1 AND 200),
  heading TEXT NOT NULL CHECK (char_length(trim(heading)) BETWEEN 1 AND 200),
  body_html TEXT NOT NULL CHECK (char_length(trim(body_html)) BETWEEN 1 AND 16000),
  cta_label TEXT NOT NULL DEFAULT 'Open Debuggerzz' CHECK (char_length(trim(cta_label)) BETWEEN 1 AND 60),
  cta_url TEXT NOT NULL DEFAULT '/dashboard' CHECK (char_length(trim(cta_url)) BETWEEN 1 AND 500),
  audience_mode TEXT NOT NULL DEFAULT 'selected_ids' CHECK (audience_mode IN ('participants', 'all_students', 'selected_ids', 'filters', 'manual_emails')),
  audience_filter JSONB NOT NULL DEFAULT '{}'::jsonb,
  manual_emails TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  priority SMALLINT NOT NULL DEFAULT 8 CHECK (priority BETWEEN 1 AND 10),
  scheduled_for TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'queued', 'sending', 'completed', 'cancelled')),
  total_targeted INTEGER NOT NULL DEFAULT 0 CHECK (total_targeted >= 0),
  sent_count INTEGER NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  skipped_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  sent_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.email_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT,
  action TEXT NOT NULL CHECK (char_length(trim(action)) BETWEEN 1 AND 80),
  target_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.email_delivery_logs
  ADD COLUMN IF NOT EXISTS priority SMALLINT NOT NULL DEFAULT 5 CHECK (priority BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES public.email_campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sent_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.email_delivery_logs
  DROP CONSTRAINT IF EXISTS email_delivery_logs_notification_type_check;

ALTER TABLE public.email_delivery_logs
  ADD CONSTRAINT email_delivery_logs_notification_type_check
  CHECK (notification_type IN (
    'signup_confirmation',
    'password_reset',
    'sheet_enrollment',
    'course_enrollment',
    'daily_progress',
    'weekly_summary',
    'contest_notification',
    'coding_battle',
    'battle_invitation',
    'battle_reminder',
    'battle_registration',
    'battle_start',
    'battle_result',
    'battle_winner',
    'manual_campaign',
    'transactional'
  ));

-- 2. Performance indexes for analytics & priority queue claiming
CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_analytics
  ON public.email_delivery_logs(scheduled_date_ist, status, notification_type);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_queue_priority
  ON public.email_delivery_logs(status, priority, scheduled_for, next_retry_at);

CREATE INDEX IF NOT EXISTS idx_email_campaigns_updated_at
  ON public.email_campaigns(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_templates_updated_at
  ON public.email_templates(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_audit_logs_created_at
  ON public.email_audit_logs(created_at DESC);

-- 3. Strict RLS: Admin / Super Admin / Developer only (faculty & students excluded)
ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage email templates" ON public.email_templates;
CREATE POLICY "Admins manage email templates"
  ON public.email_templates FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ));

DROP POLICY IF EXISTS "Admins manage email campaigns" ON public.email_campaigns;
CREATE POLICY "Admins manage email campaigns"
  ON public.email_campaigns FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ));

DROP POLICY IF EXISTS "Admins read email audit logs" ON public.email_audit_logs;
CREATE POLICY "Admins read email audit logs"
  ON public.email_audit_logs FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role IN ('admin', 'super_admin', 'developer')
      AND COALESCE(p.status, 'active') = 'active'
  ));

-- 4. Upgrade claim_email_jobs to honor scheduled_for and priority ordering atomically
CREATE OR REPLACE FUNCTION public.claim_email_jobs(
  p_limit INTEGER DEFAULT 40,
  p_worker_id TEXT DEFAULT 'worker',
  p_stale_lock_minutes INTEGER DEFAULT 10
)
RETURNS SETOF public.email_delivery_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_safe_limit INTEGER := GREATEST(1, LEAST(100, COALESCE(p_limit, 40)));
  v_stale_mins INTEGER := GREATEST(1, LEAST(120, COALESCE(p_stale_lock_minutes, 10)));
BEGIN
  RETURN QUERY
  WITH claimable AS (
    SELECT id
    FROM public.email_delivery_logs
    WHERE (
      (
        status = 'pending'
        AND (scheduled_for IS NULL OR scheduled_for <= NOW())
        AND (next_retry_at IS NULL OR next_retry_at <= NOW())
      )
      OR (
        status = 'failed'
        AND attempts < max_attempts
        AND next_retry_at IS NOT NULL
        AND next_retry_at <= NOW()
      )
      OR (
        status = 'processing'
        AND locked_at IS NOT NULL
        AND locked_at < NOW() - make_interval(mins => v_stale_mins)
      )
    )
    ORDER BY
      priority ASC,
      CASE status WHEN 'pending' THEN 0 WHEN 'failed' THEN 1 ELSE 2 END ASC,
      COALESCE(scheduled_for, next_retry_at, created_at) ASC
    LIMIT v_safe_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.email_delivery_logs l
  SET
    status = 'processing',
    locked_at = NOW(),
    locked_by = p_worker_id,
    updated_at = NOW()
  FROM claimable c
  WHERE l.id = c.id
  RETURNING l.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_email_jobs(INTEGER, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_jobs(INTEGER, TEXT, INTEGER) TO service_role;

