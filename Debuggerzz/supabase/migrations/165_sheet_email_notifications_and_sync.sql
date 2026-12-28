-- Migration: 165_sheet_email_notifications_and_sync.sql
-- Purpose: Automated coding sheet email notifications, preferences, suppression list,
--          idempotent delivery logs, schedule configuration, and external platform sync state.
-- Note: Additive & idempotent. Does not alter or drop existing production tables/data.

-- 1. Student email notification preferences
CREATE TABLE IF NOT EXISTS public.student_email_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  enrollment_confirmation_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  daily_progress_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  weekly_summary_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  unsubscribed_all BOOLEAN NOT NULL DEFAULT FALSE,
  unsubscribed_at TIMESTAMPTZ,
  preferred_send_hour_ist SMALLINT NOT NULL DEFAULT 8 CHECK (preferred_send_hour_ist >= 0 AND preferred_send_hour_ist <= 23),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_email_prefs_daily
  ON public.student_email_preferences(preferred_send_hour_ist)
  WHERE unsubscribed_all = FALSE AND daily_progress_enabled = TRUE;

CREATE INDEX IF NOT EXISTS idx_student_email_prefs_unsubscribed
  ON public.student_email_preferences(unsubscribed_all)
  WHERE unsubscribed_all = TRUE;

-- 2. Email suppression list (bounces, blocks, spam complaints, permanent unsubscribes)
CREATE TABLE IF NOT EXISTS public.email_suppressions (
  email TEXT PRIMARY KEY CHECK (email = LOWER(email)),
  reason TEXT NOT NULL CHECK (reason IN ('hard_bounce', 'soft_bounce_limit', 'complaint', 'blocked', 'invalid_email', 'manual', 'unsubscribed')),
  provider TEXT NOT NULL DEFAULT 'system',
  provider_event_id TEXT,
  suppressed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_email_suppressions_active
  ON public.email_suppressions(email, expires_at);

-- 3. Idempotent email delivery logs & retry queue
CREATE TABLE IF NOT EXISTS public.email_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL CHECK (recipient_email = LOWER(recipient_email)),
  notification_type TEXT NOT NULL CHECK (notification_type IN ('sheet_enrollment', 'daily_progress', 'weekly_summary')),
  dedup_key TEXT NOT NULL UNIQUE,
  sheet_id UUID REFERENCES public.coding_sheets(id) ON DELETE SET NULL,
  scheduled_date_ist DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'permanent_failed', 'skipped', 'suppressed')),
  provider TEXT NOT NULL DEFAULT 'unconfigured',
  provider_message_id TEXT,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts SMALLINT NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_retry_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  last_error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial index for fast atomic queue claiming (pending, retryable failed, stale processing)
CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_retry
  ON public.email_delivery_logs(status, next_retry_at ASC, created_at ASC)
  WHERE status IN ('pending', 'failed', 'processing');

-- Admin analytics & daily quota checks
CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_date_type_status
  ON public.email_delivery_logs(scheduled_date_ist DESC, notification_type, status);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_user_created
  ON public.email_delivery_logs(user_id, created_at DESC);

-- 3b. Atomic daily quota counter table (protects Brevo's shared 300 emails/day free limit)
CREATE TABLE IF NOT EXISTS public.email_daily_counters (
  date_ist DATE PRIMARY KEY,
  reserved_count INTEGER NOT NULL DEFAULT 0 CHECK (reserved_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. External platform incremental sync state & error tracking
CREATE TABLE IF NOT EXISTS public.external_platform_sync_state (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('LEETCODE', 'CODEFORCES', 'CODECHEF')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ok', 'rate_limited', 'not_found', 'error')),
  last_attempted_at TIMESTAMPTZ,
  last_succeeded_at TIMESTAMPTZ,
  next_allowed_at TIMESTAMPTZ,
  consecutive_failures SMALLINT NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  error_message TEXT,
  cached_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_external_platform_sync_due
  ON public.external_platform_sync_state(platform, next_allowed_at ASC NULLS FIRST, last_attempted_at ASC NULLS FIRST);

CREATE INDEX IF NOT EXISTS idx_external_platform_sync_status
  ON public.external_platform_sync_state(platform, status);

-- 5. Single-row configurable email schedule settings
CREATE TABLE IF NOT EXISTS public.email_schedule_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  daily_send_hour_ist SMALLINT NOT NULL DEFAULT 8 CHECK (daily_send_hour_ist >= 0 AND daily_send_hour_ist <= 23),
  weekly_send_day_ist SMALLINT NOT NULL DEFAULT 0 CHECK (weekly_send_day_ist >= 0 AND weekly_send_day_ist <= 6),
  weekly_send_hour_ist SMALLINT NOT NULL DEFAULT 9 CHECK (weekly_send_hour_ist >= 0 AND weekly_send_hour_ist <= 23),
  daily_email_cap INTEGER NOT NULL DEFAULT 240 CHECK (daily_email_cap >= 1 AND daily_email_cap <= 100000),
  platform_sync_ttl_minutes INTEGER NOT NULL DEFAULT 360 CHECK (platform_sync_ttl_minutes >= 30 AND platform_sync_ttl_minutes <= 10080),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.email_schedule_config (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Updated-at triggers (reuse existing code_arena_touch_updated_at if present)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'code_arena_touch_updated_at') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'student_email_preferences_touch_updated_at') THEN
      CREATE TRIGGER student_email_preferences_touch_updated_at
        BEFORE UPDATE ON public.student_email_preferences
        FOR EACH ROW EXECUTE FUNCTION public.code_arena_touch_updated_at();
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'email_delivery_logs_touch_updated_at') THEN
      CREATE TRIGGER email_delivery_logs_touch_updated_at
        BEFORE UPDATE ON public.email_delivery_logs
        FOR EACH ROW EXECUTE FUNCTION public.code_arena_touch_updated_at();
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'external_platform_sync_state_touch_updated_at') THEN
      CREATE TRIGGER external_platform_sync_state_touch_updated_at
        BEFORE UPDATE ON public.external_platform_sync_state
        FOR EACH ROW EXECUTE FUNCTION public.code_arena_touch_updated_at();
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'email_schedule_config_touch_updated_at') THEN
      CREATE TRIGGER email_schedule_config_touch_updated_at
        BEFORE UPDATE ON public.email_schedule_config
        FOR EACH ROW EXECUTE FUNCTION public.code_arena_touch_updated_at();
    END IF;
  END IF;
END $$;

-- Row Level Security (strict defaults)
ALTER TABLE public.student_email_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_daily_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_platform_sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_schedule_config ENABLE ROW LEVEL SECURITY;

-- email_daily_counters: admins read only; mutations happen strictly via service-role RPC
DROP POLICY IF EXISTS "Admins read daily email counters" ON public.email_daily_counters;
CREATE POLICY "Admins read daily email counters"
  ON public.email_daily_counters FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ));

-- student_email_preferences policies (users manage own row; admins can inspect)
DROP POLICY IF EXISTS "Users read own email preferences" ON public.student_email_preferences;
CREATE POLICY "Users read own email preferences"
  ON public.student_email_preferences FOR SELECT
  USING ((SELECT auth.uid()) = user_id OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ));

DROP POLICY IF EXISTS "Users insert own email preferences" ON public.student_email_preferences;
CREATE POLICY "Users insert own email preferences"
  ON public.student_email_preferences FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users update own email preferences" ON public.student_email_preferences;
CREATE POLICY "Users update own email preferences"
  ON public.student_email_preferences FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- email_suppressions: admins can read only; mutations happen strictly via service role
DROP POLICY IF EXISTS "Admins read email suppressions" ON public.email_suppressions;
CREATE POLICY "Admins read email suppressions"
  ON public.email_suppressions FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ));

-- email_delivery_logs: users read own history; admins read all; writes via service role
DROP POLICY IF EXISTS "Users read own email logs" ON public.email_delivery_logs;
CREATE POLICY "Users read own email logs"
  ON public.email_delivery_logs FOR SELECT
  USING ((SELECT auth.uid()) = user_id OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ));

-- external_platform_sync_state: students read own status; admins read all; writes via service role
DROP POLICY IF EXISTS "Users read own platform sync state" ON public.external_platform_sync_state;
CREATE POLICY "Users read own platform sync state"
  ON public.external_platform_sync_state FOR SELECT
  USING ((SELECT auth.uid()) = student_id OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ));

-- email_schedule_config: admins can read/update; cron jobs read via service role
DROP POLICY IF EXISTS "Admins manage email schedule config" ON public.email_schedule_config;
CREATE POLICY "Admins manage email schedule config"
  ON public.email_schedule_config FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ));

-- =========================================================================
-- Atomic Queue Claiming & Quota RPCs (concurrent-worker safe, service_role only)
-- =========================================================================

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
      (status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= NOW()))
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
      CASE status WHEN 'pending' THEN 0 WHEN 'failed' THEN 1 ELSE 2 END ASC,
      COALESCE(next_retry_at, created_at) ASC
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

CREATE OR REPLACE FUNCTION public.claim_email_job_by_id(
  p_job_id UUID,
  p_worker_id TEXT DEFAULT 'inline-after'
)
RETURNS SETOF public.email_delivery_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH claimable AS (
    SELECT id
    FROM public.email_delivery_logs
    WHERE id = p_job_id
      AND status = 'pending'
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

CREATE OR REPLACE FUNCTION public.reserve_daily_email_quota(
  p_date DATE,
  p_cap INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reserved INTEGER;
BEGIN
  IF p_cap IS NULL OR p_cap < 1 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.email_daily_counters (date_ist, reserved_count, updated_at)
  VALUES (p_date, 1, NOW())
  ON CONFLICT (date_ist) DO UPDATE
    SET reserved_count = public.email_daily_counters.reserved_count + 1,
        updated_at = NOW()
    WHERE public.email_daily_counters.reserved_count < p_cap
  RETURNING reserved_count INTO v_reserved;

  RETURN v_reserved IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_daily_email_quota(
  p_date DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.email_daily_counters
  SET reserved_count = GREATEST(0, reserved_count - 1),
      updated_at = NOW()
  WHERE date_ist = p_date;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_email_jobs(INTEGER, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_email_job_by_id(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_daily_email_quota(DATE, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_daily_email_quota(DATE) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_email_jobs(INTEGER, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_email_job_by_id(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_daily_email_quota(DATE, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_daily_email_quota(DATE) TO service_role;

