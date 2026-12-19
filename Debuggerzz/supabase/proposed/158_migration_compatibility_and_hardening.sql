-- =============================================================================
-- PROPOSED MIGRATION 158: Hardening & Compatibility Fixes (DO NOT APPLY WITHOUT APPROVAL)
-- Addresses Phase 3 Findings:
--   1. Fixes cleanup_pending_unverified_users() from Migration 122 so confirmed
--      accounts or staff/admin accounts can NEVER be deleted due to NULL
--      last_sign_in_at (changes OR -> AND + excludes non-student roles).
--   2. Replaces hardcoded personal email checks in get_and_award_last_month_winners()
--      (043/044/045/113) and can_create_learning_content() (151) with strict
--      role-based checks.
--   3. Safe to apply idempotently after 001..157 on staging and production.
-- =============================================================================

-- 1. Harden cleanup_pending_unverified_users() (Migration 122 safety fix)
CREATE OR REPLACE FUNCTION public.cleanup_pending_unverified_users()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  deleted_count INTEGER := 0;
BEGIN
  WITH target_users AS (
    SELECT u.id
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE u.created_at < NOW() - INTERVAL '48 hours'
      AND u.email_confirmed_at IS NULL
      AND u.last_sign_in_at IS NULL
      AND COALESCE(lower(trim(p.role)), 'student') = 'student'
  )
  DELETE FROM auth.users
  WHERE id IN (SELECT id FROM target_users);

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

-- 2. Remove hardcoded personal email dependency from monthly coding ranking RPC (Migration 113)
CREATE OR REPLACE FUNCTION public.get_and_award_last_month_winners()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_month DATE;
  v_winners_exist BOOLEAN;
BEGIN
  v_target_month := date_trunc('month', NOW() - INTERVAL '1 month')::DATE;

  SELECT EXISTS (
    SELECT 1 FROM public.monthly_rewards WHERE month_date = v_target_month
  ) INTO v_winners_exist;

  IF NOT v_winners_exist THEN
    INSERT INTO public.monthly_rewards (user_id, month_date, rank, problems_solved)
    SELECT
      p.id AS user_id,
      v_target_month,
      row_number() OVER (ORDER BY COUNT(cp.id) DESC, p.created_at ASC) AS rank,
      COUNT(cp.id) AS problems_solved
    FROM public.profiles p
    JOIN public.student_completed_problems cp ON p.id = cp.student_id
    WHERE lower(coalesce(p.role, 'student')) = 'student'
      AND cp.solved_at >= v_target_month
      AND cp.solved_at < v_target_month + INTERVAL '1 month'
    GROUP BY p.id, p.created_at
    HAVING COUNT(cp.id) > 0
    ORDER BY COUNT(cp.id) DESC, p.created_at ASC
    LIMIT 10;
  END IF;
END;
$$;

-- 3. Remove hardcoded personal email override from can_create_learning_content() (Migration 151)
CREATE OR REPLACE FUNCTION public.can_create_learning_content()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND lower(trim(role)) IN (
        'instructor', 'admin', 'developer', 'super_admin', 'superadmin', 'platform_owner', 'root_admin'
      )
      AND COALESCE(status, 'active') = 'active'
  );
$$;

NOTIFY pgrst, 'reload schema';

