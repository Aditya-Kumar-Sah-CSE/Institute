-- Migration: 167_coding_battle_email_campaigns.sql
-- Purpose: Allow Admin/Developer accounts to create, edit, persist, and send
--          Coding Battle email announcements with strict RLS (faculty excluded).
-- STATUS: PROPOSED ONLY — DO NOT execute on production without explicit approval.
-- Additive & idempotent. Preserves all existing records and policies.

-- 1. Allow 'coding_battle' notification type and optional battle_id reference in delivery logs
ALTER TABLE public.email_delivery_logs
  ADD COLUMN IF NOT EXISTS battle_id UUID REFERENCES public.coding_battles(id) ON DELETE SET NULL;

ALTER TABLE public.email_delivery_logs
  DROP CONSTRAINT IF EXISTS email_delivery_logs_notification_type_check;

ALTER TABLE public.email_delivery_logs
  ADD CONSTRAINT email_delivery_logs_notification_type_check
  CHECK (notification_type IN ('sheet_enrollment', 'course_enrollment', 'daily_progress', 'weekly_summary', 'coding_battle'));

-- 2. Draft & sent campaign table for Coding Battle emails (admin/developer/super_admin only)
CREATE TABLE IF NOT EXISTS public.coding_battle_email_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  battle_id UUID REFERENCES public.coding_battles(id) ON DELETE SET NULL,
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 1 AND 200),
  heading TEXT NOT NULL CHECK (char_length(trim(heading)) BETWEEN 1 AND 200),
  body_text TEXT NOT NULL CHECK (char_length(trim(body_text)) BETWEEN 1 AND 8000),
  cta_label TEXT NOT NULL DEFAULT 'Join Coding Battle' CHECK (char_length(trim(cta_label)) BETWEEN 1 AND 60),
  cta_url TEXT NOT NULL DEFAULT '/code-arena' CHECK (char_length(trim(cta_url)) BETWEEN 1 AND 500),
  audience TEXT NOT NULL DEFAULT 'participants' CHECK (audience IN ('participants', 'all_students')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent')),
  sent_count INTEGER NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  skipped_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  last_sent_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_battle_email_campaigns_updated_at
  ON public.coding_battle_email_campaigns(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_battle_email_campaigns_battle_id
  ON public.coding_battle_email_campaigns(battle_id);

ALTER TABLE public.coding_battle_email_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage coding battle email campaigns" ON public.coding_battle_email_campaigns;
CREATE POLICY "Admins manage coding battle email campaigns"
  ON public.coding_battle_email_campaigns FOR ALL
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

