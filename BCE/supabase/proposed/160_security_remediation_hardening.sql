-- =============================================================================
-- MIGRATION 160: Deep Security Remediation Hardening
-- Target: SmartLearn Staging (ggisjcegbcvxwgczwdbd) -> Verified Promotion Candidate
-- Tracking: this repository tracks ordered SQL files in supabase/migrations.
-- scripts/database/apply_160_migration.js executes this file but writes no DB
-- migration-history row; do not invent or write a Supabase internal ledger.
-- Preserves all legitimate application flows & RLS isolation while resolving:
--   1. Protect profile writes and expose public-profile fields through a curated view.
--   2. Six arbitrary-UUID RLS helpers: eliminate anon/RPC enumeration and
--      unauthenticated/unauthorized FOR UPDATE row locks by relocating RLS checks
--      into non-PostgREST `internal` schema (auth.uid()-bound) + scoping policies
--      TO authenticated + revoking PUBLIC/anon/authenticated on public.* copies.
--   3. is_chat_blocked(user1, user2): prevent third-party block relationship
--      oracle queries by requiring caller to be one of (user1, user2).
--   4. has_batch_access(target_batch): include super_admin/superadmin/developer/
--      platform_owner/root_admin (active status) and eliminate NULL returns.
--   5. get_user_sheet_solved_counts(p_user_id): enforce caller = p_user_id for
--      authenticated sessions + pin search_path = public, pg_catalog.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- PART 1: Protect profile fields; keep public profiles on a safe allow-list
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(trim(COALESCE(p.role, ''))) IN (
        'admin', 'super_admin', 'superadmin', 'developer', 'platform_owner', 'root_admin'
      )
      AND p.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.code_arena_is_instructor()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(trim(COALESCE(p.role, ''))) IN (
        'instructor', 'admin', 'super_admin', 'superadmin', 'developer', 'platform_owner', 'root_admin'
      )
      AND p.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.code_arena_is_instructor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.code_arena_is_instructor() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- Authenticated users cannot alter protected fields on their own profile,
  -- including admins. Active administrators may manage another user's profile.
  IF COALESCE(auth.role(), '') IN ('authenticated', 'anon')
     OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon') THEN
    IF auth.uid() IS NOT DISTINCT FROM OLD.id OR NOT EXISTS (
         SELECT 1
         FROM public.profiles p
         WHERE p.id = auth.uid()
           AND lower(trim(COALESCE(p.role, ''))) IN (
             'admin', 'super_admin', 'superadmin', 'developer', 'platform_owner', 'root_admin'
           )
           AND p.status = 'active'
       ) THEN
      NEW.id := OLD.id;
      NEW.role := OLD.role;
      NEW.xp := OLD.xp;
      NEW.level := OLD.level;
      NEW.status := OLD.status;
      NEW.coins := OLD.coins;
      NEW.is_verified := OLD.is_verified;
      NEW.last_login_at := OLD.last_login_at;
      NEW.streak_days := OLD.streak_days;
      NEW.total_active_days := OLD.total_active_days;
      NEW.last_active_at := OLD.last_active_at;
      NEW.institution_id := OLD.institution_id;
      NEW.instructor_id := OLD.instructor_id;
      NEW.institute_id := OLD.institute_id;
      NEW.graduation_period := OLD.graduation_period;
      NEW.admission_filled := OLD.admission_filled;
      NEW.created_at := OLD.created_at;
      NEW.email := OLD.email;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_profile_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_profile_update ON public.profiles;
CREATE TRIGGER on_profile_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE PROCEDURE public.protect_profile_fields();

DO $$
DECLARE
  existing_policy RECORD;
BEGIN
  FOR existing_policy IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd IN ('UPDATE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.profiles', existing_policy.policyname);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Admins can update all profiles" ON public.profiles;
CREATE POLICY "Admins can update all profiles" ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- The base table remains readable to its owner and active administrators only. Public
-- profile discovery uses the allow-listed view below; email, academic records,
-- institution IDs, role/status flags and activity timestamps are not exposed.
DROP POLICY IF EXISTS "Profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Profiles visible to owner and active staff" ON public.profiles;
DROP POLICY IF EXISTS "Profiles visible to owner and active administrators" ON public.profiles;
DO $$
DECLARE
  existing_policy RECORD;
BEGIN
  -- Permissive RLS policies are ORed. Remove any legacy SELECT policy so an
  -- unknown broad policy cannot bypass the owner/staff restriction below.
  FOR existing_policy IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd IN ('SELECT', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.profiles', existing_policy.policyname);
  END LOOP;
END;
$$;
CREATE POLICY "Profiles visible to owner and active administrators" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_admin()
  );

REVOKE SELECT ON TABLE public.profiles FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.profiles TO authenticated, service_role;
DO $$
DECLARE
  profile_column RECORD;
BEGIN
  -- Table-level REVOKE does not clear previously granted column privileges.
  FOR profile_column IN
    SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.profiles'::regclass
      AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE SELECT (%I) ON TABLE public.profiles FROM PUBLIC, anon',
      profile_column.attname
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE VIEW public.public_profiles
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  p.id,
  p.name,
  p.avatar_url,
  p.xp,
  p.level,
  CASE
    WHEN lower(trim(COALESCE(p.role, ''))) = 'student' THEN 'student'
    ELSE 'faculty'
  END AS public_profile_type,
  p.linkedin_url,
  COALESCE((
    SELECT jsonb_object_agg(s.key, s.value)
    FROM jsonb_each(
      CASE WHEN jsonb_typeof(p.social_links) = 'object'
        THEN p.social_links ELSE '{}'::jsonb END
    ) AS s(key, value)
    WHERE s.key = ANY(ARRAY[
      'portfolio','github','x','codechef','codeforces','leetcode','gfg',
      'codingninjas','codolio','youtube','instagram','discord','facebook'
    ])
      AND jsonb_typeof(s.value) = 'string'
  ), '{}'::jsonb) AS social_links,
  CASE WHEN jsonb_typeof(p.professional_details) = 'object' THEN
    jsonb_strip_nulls(jsonb_build_object(
      'experience_years', p.professional_details->'experience_years',
      'phd_details', p.professional_details->'phd_details',
      'mtech_details', p.professional_details->'mtech_details',
      'btech_details', p.professional_details->'btech_details'
    ))
    ELSE '{}'::jsonb
  END AS professional_details,
  CASE WHEN jsonb_typeof(p.qualifications) = 'array' THEN COALESCE((
    SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', q.item->'id', 'degree', q.item->'degree',
      'institution', q.item->'institution', 'year', q.item->'year',
      'fieldOfStudy', q.item->'fieldOfStudy'
    )) ORDER BY q.ordinality)
    FROM jsonb_array_elements(p.qualifications) WITH ORDINALITY AS q(item, ordinality)
  ), '[]'::jsonb) ELSE '[]'::jsonb END AS qualifications,
  CASE WHEN jsonb_typeof(p.work_experience) = 'array' THEN COALESCE((
    SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', w.item->'id', 'title', w.item->'title', 'company', w.item->'company',
      'startDate', w.item->'startDate', 'endDate', w.item->'endDate',
      'current', w.item->'current', 'description', w.item->'description'
    )) ORDER BY w.ordinality)
    FROM jsonb_array_elements(p.work_experience) WITH ORDINALITY AS w(item, ordinality)
  ), '[]'::jsonb) ELSE '[]'::jsonb END AS work_experience,
  p.skills,
  p.interests,
  CASE WHEN jsonb_typeof(p.external_certificates) = 'array' THEN COALESCE((
    SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', c.item->'id', 'title', c.item->'title', 'issuer', c.item->'issuer',
      'date', c.item->'date', 'credentialUrl', c.item->'credentialUrl',
      'fileUrl', c.item->'fileUrl'
    )) ORDER BY c.ordinality)
    FROM jsonb_array_elements(p.external_certificates) WITH ORDINALITY AS c(item, ordinality)
  ), '[]'::jsonb) ELSE '[]'::jsonb END AS external_certificates
FROM public.profiles p
WHERE p.status = 'active';

ALTER VIEW public.public_profiles OWNER TO postgres;
REVOKE ALL ON public.public_profiles FROM PUBLIC;
GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- A separate public ranking projection preserves existing eligibility rules
-- without exposing verification, email, or login/activity columns.
CREATE OR REPLACE VIEW public.public_leaderboard_profiles
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  p.id,
  p.name,
  p.avatar_url,
  p.xp,
  p.level,
  COUNT(ub.badge_id)::INTEGER AS badge_count
FROM public.profiles p
LEFT JOIN public.user_badges ub ON ub.user_id = p.id
WHERE lower(trim(COALESCE(p.role, ''))) = 'student'
  AND p.status = 'active'
  AND p.is_verified IS TRUE
  AND p.last_login_at IS NOT NULL
GROUP BY p.id, p.name, p.avatar_url, p.xp, p.level;

ALTER VIEW public.public_leaderboard_profiles OWNER TO postgres;
REVOKE ALL ON public.public_leaderboard_profiles FROM PUBLIC;
GRANT SELECT ON public.public_leaderboard_profiles TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Recreate the existing public community stats RPC using the allowlisted profile view.
CREATE OR REPLACE FUNCTION public.get_sheet_community_stats(
  p_sheet_id UUID,
  p_sheet_type TEXT DEFAULT 'DSA',
  p_limit INT DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type TEXT := UPPER(COALESCE(p_sheet_type, 'DSA'));
  v_total_solvers INT := 0;
  v_total_solved_sum BIGINT := 0;
  v_top JSONB := '[]'::jsonb;
  v_lim INT := GREATEST(1, LEAST(COALESCE(p_limit, 30), 100));
BEGIN
  IF v_type = 'SQL' THEN
    WITH agg AS (
      SELECT user_id, COUNT(DISTINCT question_number)::INT AS solved_count
      FROM public.coding_sheet_sql_progress
      WHERE sheet_id = p_sheet_id AND is_solved = true
      GROUP BY user_id
    )
    SELECT
      COUNT(*)::INT,
      COALESCE(SUM(solved_count), 0)::BIGINT,
      COALESCE(
        (SELECT jsonb_agg(row_to_json(t)) FROM (
          SELECT a.user_id, COALESCE(p.name, 'SQL Learner') AS name, p.avatar_url, a.solved_count
          FROM agg a
          LEFT JOIN public.public_profiles p ON p.id = a.user_id
          ORDER BY a.solved_count DESC, a.user_id
          LIMIT v_lim
        ) t),
        '[]'::jsonb
      )
    INTO v_total_solvers, v_total_solved_sum, v_top
    FROM agg;

  ELSIF v_type = 'APTITUDE' THEN
    WITH agg AS (
      SELECT user_id, COUNT(DISTINCT question_number)::INT AS solved_count
      FROM public.coding_sheet_aptitude_progress
      WHERE sheet_id = p_sheet_id AND is_solved = true
      GROUP BY user_id
    )
    SELECT
      COUNT(*)::INT,
      COALESCE(SUM(solved_count), 0)::BIGINT,
      COALESCE(
        (SELECT jsonb_agg(row_to_json(t)) FROM (
          SELECT a.user_id, COALESCE(p.name, 'Aptitude Learner') AS name, p.avatar_url, a.solved_count
          FROM agg a
          LEFT JOIN public.public_profiles p ON p.id = a.user_id
          ORDER BY a.solved_count DESC, a.user_id
          LIMIT v_lim
        ) t),
        '[]'::jsonb
      )
    INTO v_total_solvers, v_total_solved_sum, v_top
    FROM agg;

  ELSIF v_type = 'TCS_PREP' THEN
    WITH agg AS (
      SELECT user_id, COUNT(DISTINCT item_key)::INT AS solved_count
      FROM public.coding_sheet_tcs_progress
      WHERE sheet_id = p_sheet_id AND is_solved = true
      GROUP BY user_id
    )
    SELECT
      COUNT(*)::INT,
      COALESCE(SUM(solved_count), 0)::BIGINT,
      COALESCE(
        (SELECT jsonb_agg(row_to_json(t)) FROM (
          SELECT a.user_id, COALESCE(p.name, 'TCS Prep Learner') AS name, p.avatar_url, a.solved_count
          FROM agg a
          LEFT JOIN public.public_profiles p ON p.id = a.user_id
          ORDER BY a.solved_count DESC, a.user_id
          LIMIT v_lim
        ) t),
        '[]'::jsonb
      )
    INTO v_total_solvers, v_total_solved_sum, v_top
    FROM agg;

  ELSIF v_type = 'ROADMAP' THEN
    WITH agg AS (
      SELECT user_id, COUNT(DISTINCT problem_code)::INT AS solved_count
      FROM public.coding_sheet_roadmap_progress
      WHERE sheet_id = p_sheet_id AND is_solved = true
      GROUP BY user_id
    )
    SELECT
      COUNT(*)::INT,
      COALESCE(SUM(solved_count), 0)::BIGINT,
      COALESCE(
        (SELECT jsonb_agg(row_to_json(t)) FROM (
          SELECT a.user_id, COALESCE(p.name, 'Roadmap Learner') AS name, p.avatar_url, a.solved_count
          FROM agg a
          LEFT JOIN public.public_profiles p ON p.id = a.user_id
          ORDER BY a.solved_count DESC, a.user_id
          LIMIT v_lim
        ) t),
        '[]'::jsonb
      )
    INTO v_total_solvers, v_total_solved_sum, v_top
    FROM agg;

  ELSE
    WITH agg AS (
      SELECT s.student_id AS user_id, COUNT(DISTINCT s.problem_id)::INT AS solved_count
      FROM public.coding_submissions s
      INNER JOIN public.coding_sheet_problems sp ON sp.problem_id = s.problem_id
      WHERE sp.sheet_id = p_sheet_id AND s.status = 'ACCEPTED'
      GROUP BY s.student_id
    )
    SELECT
      COUNT(*)::INT,
      COALESCE(SUM(solved_count), 0)::BIGINT,
      COALESCE(
        (SELECT jsonb_agg(row_to_json(t)) FROM (
          SELECT a.user_id, COALESCE(p.name, 'Anonymous Solver') AS name, p.avatar_url, a.solved_count
          FROM agg a
          LEFT JOIN public.public_profiles p ON p.id = a.user_id
          ORDER BY a.solved_count DESC, a.user_id
          LIMIT v_lim
        ) t),
        '[]'::jsonb
      )
    INTO v_total_solvers, v_total_solved_sum, v_top
    FROM agg;
  END IF;

  RETURN jsonb_build_object(
    'total_solvers', COALESCE(v_total_solvers, 0),
    'total_solved_sum', COALESCE(v_total_solved_sum, 0),
    'top_solvers', COALESCE(v_top, '[]'::jsonb)
  );
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_sheet_community_stats(UUID, TEXT, INT) TO authenticated, anon;

-- PART 2: Private `internal` schema for 6 RLS helpers (non-PostgREST exposed)
--         + auth.uid() enforcement BEFORE row locking
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS internal;
REVOKE ALL ON SCHEMA internal FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA internal TO authenticated, service_role;

CREATE OR REPLACE FUNCTION internal.is_chat_member(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (
       COALESCE(auth.role(), '') IN ('authenticated', 'anon')
       OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')
     )
     AND (auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid()) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.chat_members
    WHERE conversation_id = p_conversation_id
      AND user_id = p_user_id
      AND (role IS NULL OR role != 'pending')
  );
END;
$$;

CREATE OR REPLACE FUNCTION internal.is_chat_admin(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (
       COALESCE(auth.role(), '') IN ('authenticated', 'anon')
       OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')
     )
     AND (auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid()) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.chat_members
    WHERE conversation_id = p_conversation_id
      AND user_id = p_user_id
      AND role IN ('admin', 'owner')
  );
END;
$$;

CREATE OR REPLACE FUNCTION internal.code_arena_is_battle_creator(battle_uuid UUID, user_uuid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (
       COALESCE(auth.role(), '') IN ('authenticated', 'anon')
       OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')
     )
     AND (auth.uid() IS NULL OR user_uuid IS DISTINCT FROM auth.uid()) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.coding_battles
    WHERE id = battle_uuid AND created_by = user_uuid
  );
END;
$$;

CREATE OR REPLACE FUNCTION internal.code_arena_is_battle_participant(battle_uuid UUID, student_uuid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (
       COALESCE(auth.role(), '') IN ('authenticated', 'anon')
       OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')
     )
     AND (auth.uid() IS NULL OR student_uuid IS DISTINCT FROM auth.uid()) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.coding_battle_participants
    WHERE battle_id = battle_uuid AND student_id = student_uuid
  );
END;
$$;

CREATE OR REPLACE FUNCTION internal.code_arena_is_battle_live_participant(battle_uuid UUID, student_uuid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (
       COALESCE(auth.role(), '') IN ('authenticated', 'anon')
       OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')
     )
     AND (auth.uid() IS NULL OR student_uuid IS DISTINCT FROM auth.uid()) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.coding_battles b
    JOIN public.coding_battle_participants bp ON bp.battle_id = b.id
    WHERE b.id = battle_uuid
      AND bp.student_id = student_uuid
      AND b.status = 'LIVE'
      AND (b.end_time IS NULL OR NOW() < b.end_time)
  );
END;
$$;

CREATE OR REPLACE FUNCTION internal.code_arena_can_join_battle(battle_uuid UUID, student_uuid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  participant_count INTEGER;
  max_part INTEGER;
  already_joined BOOLEAN;
  has_access BOOLEAN;
BEGIN
  -- Enforce caller identity BEFORE taking any row lock (FOR UPDATE)
  IF (
       COALESCE(auth.role(), '') IN ('authenticated', 'anon')
       OR COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')
     )
     AND (auth.uid() IS NULL OR student_uuid IS DISTINCT FROM auth.uid()) THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.coding_battle_participants
    WHERE battle_id = battle_uuid AND student_id = student_uuid
  ) INTO already_joined;

  IF already_joined THEN
    RETURN FALSE;
  END IF;

  PERFORM 1 FROM public.coding_battles WHERE id = battle_uuid FOR UPDATE;

  SELECT COALESCE(max_participants, 25) INTO max_part
  FROM public.coding_battles
  WHERE id = battle_uuid;

  SELECT COUNT(*) INTO participant_count
  FROM public.coding_battle_participants
  WHERE battle_id = battle_uuid;

  IF participant_count >= max_part THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.coding_battles b
    LEFT JOIN public.profiles p ON p.id = student_uuid
    WHERE b.id = battle_uuid
      AND b.status IN ('DRAFT', 'LOBBY', 'SCHEDULED', 'LIVE')
      AND (
        b.visibility = 'CODE' OR
        b.created_by = student_uuid OR
        (b.batch_id IS NULL OR b.batch_id = p.graduation_period)
      )
  ) INTO has_access;

  RETURN COALESCE(has_access, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION internal.is_chat_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION internal.is_chat_admin(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION internal.code_arena_is_battle_creator(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION internal.code_arena_is_battle_participant(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION internal.code_arena_is_battle_live_participant(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION internal.code_arena_can_join_battle(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION internal.is_chat_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.is_chat_admin(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.code_arena_is_battle_creator(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.code_arena_is_battle_participant(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.code_arena_is_battle_live_participant(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.code_arena_can_join_battle(uuid, uuid) TO authenticated, service_role;

-- Update chat RLS policies -> TO authenticated + internal.*
DROP POLICY IF EXISTS "Members can view participants" ON public.chat_members;
CREATE POLICY "Members can view participants" ON public.chat_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR internal.is_chat_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Users can update own membership or admins can update others" ON public.chat_members;
CREATE POLICY "Users can update own membership or admins can update others" ON public.chat_members
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR internal.is_chat_admin(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Users can leave or admins can remove" ON public.chat_members;
CREATE POLICY "Users can leave or admins can remove" ON public.chat_members
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR internal.is_chat_admin(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Conversations viewable by members" ON public.chat_conversations;
CREATE POLICY "Conversations viewable by members" ON public.chat_conversations
  FOR SELECT TO authenticated
  USING (created_by = auth.uid() OR internal.is_chat_member(id, auth.uid()));

DROP POLICY IF EXISTS "Admins can update conversations" ON public.chat_conversations;
CREATE POLICY "Admins can update conversations" ON public.chat_conversations
  FOR UPDATE TO authenticated
  USING (internal.is_chat_admin(id, auth.uid()));

DROP POLICY IF EXISTS "Members can view messages" ON public.chat_messages;
CREATE POLICY "Members can view messages" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (internal.is_chat_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Members can insert messages" ON public.chat_messages;
CREATE POLICY "Members can insert messages" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid() AND internal.is_chat_member(conversation_id, auth.uid()));

-- Update message_deliveries policies (preserving 157 ownership semantics) -> internal.*
DROP POLICY IF EXISTS message_deliveries_insert_own ON public.message_deliveries;
CREATE POLICY message_deliveries_insert_own ON public.message_deliveries
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.chat_messages cm
      WHERE cm.id = message_deliveries.message_id
        AND internal.is_chat_member(cm.conversation_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS message_deliveries_update_own ON public.message_deliveries;
CREATE POLICY message_deliveries_update_own ON public.message_deliveries
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.chat_messages cm
      WHERE cm.id = message_deliveries.message_id
        AND internal.is_chat_member(cm.conversation_id, auth.uid())
    )
  );

-- Update Code Arena RLS policies -> TO authenticated + internal.*
-- Keep public profile activity safe while hiding source and execution output.
CREATE OR REPLACE VIEW public.public_code_submission_activity
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  s.id,
  s.student_id,
  s.problem_id,
  s.status,
  s.language,
  s.created_at,
  CASE WHEN p.is_published THEN p.title ELSE 'Practice Problem' END AS problem_title,
  CASE WHEN p.is_published THEN p.difficulty ELSE NULL END AS problem_difficulty
FROM public.coding_submissions s
JOIN public.coding_problems p ON p.id = s.problem_id
WHERE p.is_published AND s.status = 'ACCEPTED' AND s.battle_id IS NULL;

ALTER VIEW public.public_code_submission_activity OWNER TO postgres;
REVOKE ALL ON public.public_code_submission_activity FROM PUBLIC;
GRANT SELECT ON public.public_code_submission_activity TO anon, authenticated;

DO $$
DECLARE
  existing_policy RECORD;
BEGIN
  -- Remove every legacy SELECT policy; permissive policies combine with OR.
  FOR existing_policy IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'coding_submissions' AND cmd IN ('SELECT', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.coding_submissions', existing_policy.policyname);
  END LOOP;
END;
$$;
CREATE POLICY "Code Arena submissions visible to owner, staff, creator, or battle host"
  ON public.coding_submissions FOR SELECT TO authenticated
  USING (
    student_id = auth.uid()
    OR public.code_arena_is_instructor()
    OR EXISTS (
      SELECT 1 FROM public.coding_problems p
      WHERE p.id = problem_id AND p.created_by = auth.uid()
    )
    OR (battle_id IS NOT NULL AND internal.code_arena_is_battle_creator(battle_id, auth.uid()))
  );

DROP POLICY IF EXISTS "Code Arena battles visible to users" ON public.coding_battles;
CREATE POLICY "Code Arena battles visible to users" ON public.coding_battles
  FOR SELECT TO authenticated
  USING (
    created_by = auth.uid() OR
    visibility = 'CODE' OR
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_participant(id, auth.uid())
  );

DROP POLICY IF EXISTS "Code Arena users create and manage owned battles" ON public.coding_battles;
CREATE POLICY "Code Arena users create and manage owned battles" ON public.coding_battles
  FOR ALL TO authenticated
  USING (created_by = auth.uid() OR public.code_arena_is_instructor())
  WITH CHECK (created_by = auth.uid() OR public.code_arena_is_instructor());

DROP POLICY IF EXISTS "Code Arena battle problems readable with battle" ON public.coding_battle_problems;
CREATE POLICY "Code Arena battle problems readable with battle" ON public.coding_battle_problems
  FOR SELECT TO authenticated
  USING (
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_creator(battle_id, auth.uid()) OR
    internal.code_arena_is_battle_participant(battle_id, auth.uid())
  );

DROP POLICY IF EXISTS "Code Arena battle creators manage battle problems" ON public.coding_battle_problems;
CREATE POLICY "Code Arena battle creators manage battle problems" ON public.coding_battle_problems
  FOR ALL TO authenticated
  USING (
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_creator(battle_id, auth.uid())
  )
  WITH CHECK (
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_creator(battle_id, auth.uid())
  );

DROP POLICY IF EXISTS "Code Arena participants view battle roster" ON public.coding_battle_participants;
CREATE POLICY "Code Arena participants view battle roster" ON public.coding_battle_participants
  FOR SELECT TO authenticated
  USING (
    student_id = auth.uid() OR
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_creator(battle_id, auth.uid()) OR
    internal.code_arena_is_battle_participant(battle_id, auth.uid())
  );

DROP POLICY IF EXISTS "Code Arena participants join battles" ON public.coding_battle_participants;
CREATE POLICY "Code Arena participants join battles" ON public.coding_battle_participants
  FOR INSERT TO authenticated
  WITH CHECK (
    student_id = auth.uid() AND
    internal.code_arena_can_join_battle(battle_id, auth.uid())
  );

DROP POLICY IF EXISTS "Battle teams visible to battle participants or instructors" ON public.coding_battle_teams;
CREATE POLICY "Battle teams visible to battle participants or instructors" ON public.coding_battle_teams
  FOR SELECT TO authenticated
  USING (
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_creator(battle_id, auth.uid()) OR
    internal.code_arena_is_battle_participant(battle_id, auth.uid()) OR
    EXISTS (
      SELECT 1 FROM public.coding_battles b
      WHERE b.id = battle_id AND (b.visibility = 'CODE' OR b.created_by = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Battle participants manage own teams" ON public.coding_battle_teams;
CREATE POLICY "Battle participants manage own teams" ON public.coding_battle_teams
  FOR ALL TO authenticated
  USING (
    created_by = auth.uid() OR
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_creator(battle_id, auth.uid())
  )
  WITH CHECK (
    created_by = auth.uid() OR
    public.code_arena_is_instructor() OR
    internal.code_arena_is_battle_creator(battle_id, auth.uid())
  );

DROP POLICY IF EXISTS "Code Arena students create own valid submissions" ON public.coding_submissions;
CREATE POLICY "Code Arena students create own valid submissions" ON public.coding_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    student_id = auth.uid() AND
    (
      (battle_id IS NULL AND EXISTS (
        SELECT 1 FROM public.coding_problems p
        WHERE p.id = problem_id AND p.is_published
      ))
      OR
      (battle_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.coding_battle_problems bp
          WHERE bp.battle_id = coding_submissions.battle_id
            AND bp.problem_id = coding_submissions.problem_id
        )
        AND internal.code_arena_is_battle_live_participant(battle_id, auth.uid())
      )
    )
  );

-- Lock legacy public.* copies from PUBLIC/anon/authenticated RPC access completely
CREATE OR REPLACE FUNCTION public.is_chat_member(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, internal, public AS
$$ SELECT internal.is_chat_member(p_conversation_id, p_user_id); $$;

CREATE OR REPLACE FUNCTION public.is_chat_admin(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, internal, public AS
$$ SELECT internal.is_chat_admin(p_conversation_id, p_user_id); $$;

CREATE OR REPLACE FUNCTION public.code_arena_is_battle_creator(battle_uuid UUID, user_uuid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, internal, public AS
$$ SELECT internal.code_arena_is_battle_creator(battle_uuid, user_uuid); $$;

CREATE OR REPLACE FUNCTION public.code_arena_is_battle_participant(battle_uuid UUID, student_uuid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, internal, public AS
$$ SELECT internal.code_arena_is_battle_participant(battle_uuid, student_uuid); $$;

CREATE OR REPLACE FUNCTION public.code_arena_is_battle_live_participant(battle_uuid UUID, student_uuid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, internal, public AS
$$ SELECT internal.code_arena_is_battle_live_participant(battle_uuid, student_uuid); $$;

CREATE OR REPLACE FUNCTION public.code_arena_can_join_battle(battle_uuid UUID, student_uuid UUID)
RETURNS BOOLEAN LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, internal, public AS
$$ SELECT internal.code_arena_can_join_battle(battle_uuid, student_uuid); $$;

REVOKE ALL ON FUNCTION public.is_chat_member(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_chat_admin(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.code_arena_is_battle_creator(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.code_arena_is_battle_participant(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.code_arena_is_battle_live_participant(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.code_arena_can_join_battle(uuid, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.is_chat_member(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_chat_admin(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.code_arena_is_battle_creator(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.code_arena_is_battle_participant(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.code_arena_is_battle_live_participant(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.code_arena_can_join_battle(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- PART 3: Harden is_chat_blocked(user1, user2) against third-party enumeration
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_chat_blocked(user1 UUID, user2 UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  is_blocked BOOLEAN;
BEGIN
  IF (COALESCE(auth.role(), '') = 'authenticated' OR current_user = 'authenticated')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND (auth.uid() IS NULL OR (auth.uid() IS DISTINCT FROM user1 AND auth.uid() IS DISTINCT FROM user2)) THEN
    RAISE EXCEPTION 'Forbidden: cannot inspect third-party block status' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.chat_blocks cb
    WHERE (cb.blocker_id = user1 AND cb.blocked_id = user2)
       OR (cb.blocker_id = user2 AND cb.blocked_id = user1)
  ) INTO is_blocked;

  RETURN COALESCE(is_blocked, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.is_chat_blocked(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_chat_blocked(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- PART 4: Harden has_batch_access(target_batch) & scope doubt policies TO authenticated
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_batch_access(target_batch TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  user_role TEXT;
  user_batch TEXT;
  user_status TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT p.role, p.graduation_period, p.status
  INTO user_role, user_batch, user_status
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  -- Missing and inactive profiles fail closed, including staff accounts.
  IF user_status IS DISTINCT FROM 'active' THEN
    RETURN FALSE;
  END IF;

  IF lower(trim(COALESCE(user_role, ''))) IN (
    'admin', 'instructor', 'developer', 'super_admin', 'superadmin', 'platform_owner', 'root_admin'
  ) THEN
    RETURN TRUE;
  END IF;

  RETURN user_batch IS NOT NULL
    AND target_batch IS NOT NULL
    AND user_batch = target_batch;
END;
$$;

DO $$
DECLARE
  existing_policy RECORD;
BEGIN
  -- Clear all policies governing batch-scoped reads/writes, including unknown
  -- permissive policies that would otherwise be ORed with the replacements.
  FOR existing_policy IN
    SELECT tablename, policyname FROM pg_policies
    WHERE schemaname = 'public' AND (
      (tablename = 'doubts' AND cmd IN ('SELECT', 'INSERT', 'ALL')) OR
      (tablename = 'doubt_replies' AND cmd IN ('SELECT', 'INSERT', 'ALL')) OR
      (tablename = 'doubt_views' AND cmd IN ('SELECT', 'INSERT', 'ALL')) OR
      (tablename = 'doubt_tags' AND cmd IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'ALL')) OR
      (tablename = 'doubt_likes' AND cmd IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'ALL'))
    )
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', existing_policy.policyname, existing_policy.tablename);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS "Users can view doubts in their batch or all if admin/instructor" ON public.doubts;
CREATE POLICY "Users can view doubts in their batch or all if admin/instructor"
  ON public.doubts FOR SELECT TO authenticated
  USING (public.has_batch_access(batch));

DROP POLICY IF EXISTS "Users can insert doubts in their batch" ON public.doubts;
CREATE POLICY "Users can insert doubts in their batch"
  ON public.doubts FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.has_batch_access(batch));

DO $$
DECLARE
  existing_policy RECORD;
BEGIN
  FOR existing_policy IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'doubts' AND cmd IN ('UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.doubts', existing_policy.policyname);
  END LOOP;
END;
$$;
CREATE POLICY "Users update doubts in their batch or active staff"
  ON public.doubts FOR UPDATE TO authenticated
  USING (
    public.has_batch_access(batch)
    AND (user_id = auth.uid() OR public.is_admin() OR public.code_arena_is_instructor())
  )
  WITH CHECK (
    public.has_batch_access(batch)
    AND (user_id = auth.uid() OR public.is_admin() OR public.code_arena_is_instructor())
  );
CREATE POLICY "Users delete doubts in their batch or active staff"
  ON public.doubts FOR DELETE TO authenticated
  USING (
    public.has_batch_access(batch)
    AND (user_id = auth.uid() OR public.is_admin() OR public.code_arena_is_instructor())
  );

DROP POLICY IF EXISTS "Users can view replies for doubts they can access" ON public.doubt_replies;
CREATE POLICY "Users can view replies for doubts they can access"
  ON public.doubt_replies FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.doubts
      WHERE id = public.doubt_replies.doubt_id
        AND public.has_batch_access(public.doubts.batch)
    )
  );

DROP POLICY IF EXISTS "Users can insert replies for doubts they can access" ON public.doubt_replies;
CREATE POLICY "Users can insert replies for doubts they can access"
  ON public.doubt_replies FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid() AND
    EXISTS (
      SELECT 1 FROM public.doubts d
      WHERE d.id = doubt_id
        AND public.has_batch_access(d.batch)
        AND (
          d.course_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.enrollments e
            WHERE e.course_id = d.course_id
              AND e.user_id = auth.uid()
              AND e.status = 'approved'
          )
          OR EXISTS (
            SELECT 1 FROM public.courses c
            WHERE c.id = d.course_id AND c.created_by = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND lower(trim(COALESCE(p.role, ''))) IN ('admin', 'instructor', 'developer', 'super_admin', 'superadmin', 'platform_owner', 'root_admin')
              AND p.status = 'active'
          )
        )
    )
  );

DO $$
DECLARE
  existing_policy RECORD;
BEGIN
  FOR existing_policy IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'doubt_replies' AND cmd IN ('UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.doubt_replies', existing_policy.policyname);
  END LOOP;
END;
$$;
CREATE POLICY "Users update replies for doubts they can access"
  ON public.doubt_replies FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.doubts d
      WHERE d.id = doubt_replies.doubt_id
        AND public.has_batch_access(d.batch)
        AND (
          doubt_replies.user_id = auth.uid() OR d.user_id = auth.uid()
          OR public.is_admin() OR public.code_arena_is_instructor()
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.doubts d
      WHERE d.id = doubt_replies.doubt_id
        AND public.has_batch_access(d.batch)
        AND (
          doubt_replies.user_id = auth.uid() OR d.user_id = auth.uid()
          OR public.is_admin() OR public.code_arena_is_instructor()
        )
    )
  );
CREATE POLICY "Users delete replies for doubts they can access"
  ON public.doubt_replies FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.doubts d
      WHERE d.id = doubt_replies.doubt_id
        AND public.has_batch_access(d.batch)
        AND (
          doubt_replies.user_id = auth.uid() OR d.user_id = auth.uid()
          OR public.is_admin() OR public.code_arena_is_instructor()
        )
    )
  );

DROP POLICY IF EXISTS "Users can view views for doubts they can access" ON public.doubt_views;
CREATE POLICY "Users can view views for doubts they can access"
  ON public.doubt_views FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.doubts WHERE id = doubt_views.doubt_id AND public.has_batch_access(batch)));

DROP POLICY IF EXISTS "Users can insert their own view" ON public.doubt_views;
CREATE POLICY "Users can insert their own view"
  ON public.doubt_views FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.doubts WHERE id = doubt_id AND public.has_batch_access(batch)));

DROP POLICY IF EXISTS "Anyone with batch access can view tags" ON public.doubt_tags;
DROP POLICY IF EXISTS "Doubt creator or faculty can manage tags" ON public.doubt_tags;
CREATE POLICY "Anyone with batch access can view tags"
  ON public.doubt_tags FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.doubts WHERE id = doubt_tags.doubt_id AND public.has_batch_access(batch)));
CREATE POLICY "Doubt creator or active faculty manage tags"
  ON public.doubt_tags FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.doubts d
      WHERE d.id = doubt_tags.doubt_id
        AND public.has_batch_access(d.batch)
        AND (d.user_id = auth.uid() OR public.is_admin() OR public.code_arena_is_instructor())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.doubts d
      WHERE d.id = doubt_tags.doubt_id
        AND public.has_batch_access(d.batch)
        AND (d.user_id = auth.uid() OR public.is_admin() OR public.code_arena_is_instructor())
    )
  );

DROP POLICY IF EXISTS "Users can view likes for doubts they can access" ON public.doubt_likes;
CREATE POLICY "Users can view likes for doubts they can access"
  ON public.doubt_likes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.doubts WHERE id = public.doubt_likes.doubt_id AND public.has_batch_access(public.doubts.batch)));

DROP POLICY IF EXISTS "Users can like doubts they can access" ON public.doubt_likes;
CREATE POLICY "Users can like doubts they can access"
  ON public.doubt_likes FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id AND
    EXISTS (SELECT 1 FROM public.doubts WHERE id = doubt_id AND public.has_batch_access(public.doubts.batch))
  );

DROP POLICY IF EXISTS "Users can unlike their own likes" ON public.doubt_likes;
CREATE POLICY "Users can unlike their own likes in accessible batches"
  ON public.doubt_likes FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.doubts d
      WHERE d.id = doubt_likes.doubt_id AND public.has_batch_access(d.batch)
    )
  );

REVOKE ALL ON FUNCTION public.has_batch_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_batch_access(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- PART 5: Harden get_user_sheet_solved_counts(p_user_id) against cross-user reads
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_user_sheet_solved_counts(p_user_id UUID)
RETURNS TABLE(sheet_id UUID, solved_count INT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (COALESCE(auth.role(), '') = 'authenticated' OR current_user = 'authenticated')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND (auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: cannot query sheet progress for another user' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT sp.sheet_id, COUNT(DISTINCT sp.question_number)::INT AS solved_count
    FROM public.coding_sheet_sql_progress sp
    WHERE sp.user_id = p_user_id AND sp.is_solved = true
    GROUP BY sp.sheet_id
    UNION ALL
    SELECT rp.sheet_id, COUNT(DISTINCT rp.problem_code)::INT AS solved_count
    FROM public.coding_sheet_roadmap_progress rp
    WHERE rp.user_id = p_user_id AND rp.is_solved = true
    GROUP BY rp.sheet_id
    UNION ALL
    SELECT ap.sheet_id, COUNT(DISTINCT ap.question_number)::INT AS solved_count
    FROM public.coding_sheet_aptitude_progress ap
    WHERE ap.user_id = p_user_id AND ap.is_solved = true
    GROUP BY ap.sheet_id
    UNION ALL
    SELECT tp.sheet_id, COUNT(DISTINCT tp.item_key)::INT AS solved_count
    FROM public.coding_sheet_tcs_progress tp
    WHERE tp.user_id = p_user_id AND tp.is_solved = true
    GROUP BY tp.sheet_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_sheet_solved_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_sheet_solved_counts(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
