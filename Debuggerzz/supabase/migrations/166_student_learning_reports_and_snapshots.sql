-- Migration: 166_student_learning_reports_and_snapshots.sql
-- Purpose: Support course enrollment confirmation emails, Sunday 8:00 AM IST weekly
--          learning wrap-up scheduling, and historical weekly leaderboard snapshots.
-- STATUS: PROPOSED ONLY — DO NOT execute on production without explicit approval.
-- Additive & idempotent. Does not drop or alter existing user progress data.

-- 1. Allow 'course_enrollment' notification type and optional course_id reference
ALTER TABLE public.email_delivery_logs
  ADD COLUMN IF NOT EXISTS course_id UUID REFERENCES public.courses(id) ON DELETE SET NULL;

ALTER TABLE public.email_delivery_logs
  DROP CONSTRAINT IF EXISTS email_delivery_logs_notification_type_check;

ALTER TABLE public.email_delivery_logs
  ADD CONSTRAINT email_delivery_logs_notification_type_check
  CHECK (notification_type IN ('sheet_enrollment', 'course_enrollment', 'daily_progress', 'weekly_summary'));

-- 2. Historical weekly leaderboard snapshots for real rank-improvement tracking
CREATE TABLE IF NOT EXISTS public.weekly_leaderboard_snapshots (
  week_start_ist DATE NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (week_start_ist, user_id)
);

CREATE INDEX IF NOT EXISTS idx_weekly_lb_snapshots_user_week
  ON public.weekly_leaderboard_snapshots(user_id, week_start_ist DESC);

ALTER TABLE public.weekly_leaderboard_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own weekly rank snapshots" ON public.weekly_leaderboard_snapshots;
CREATE POLICY "Users read own weekly rank snapshots"
  ON public.weekly_leaderboard_snapshots FOR SELECT
  USING ((SELECT auth.uid()) = user_id OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'super_admin', 'developer')
  ));

-- 3. Align Sunday weekly summary schedule to 8:00 AM IST (replaces daily report on Sunday)
UPDATE public.email_schedule_config
SET weekly_send_hour_ist = 8,
    updated_at = NOW()
WHERE id = 1;

