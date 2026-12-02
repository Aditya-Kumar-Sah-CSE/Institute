-- =============================================================================
-- MIGRATION 160: Deep Security Remediation Hardening
-- Target: SmartLearn Staging (ggisjcegbcvxwgczwdbd) -> Verified Promotion Candidate
-- Preserves all legitimate application flows & RLS isolation while resolving:
--   1. protect_profile_fields(): prevent self-unsuspension, coin/verification/
--      streak/tenant/email tampering, and support active super_admin/developer roles.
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
-- PART 1: Harden protect_profile_fields() & profiles UPDATE RLS policies
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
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
           AND COALESCE(p.status, 'active') = 'active'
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

-- ---------------------------------------------------------------------------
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
      EXISTS (
        SELECT 1 FROM public.coding_problems p
        WHERE p.id = problem_id AND p.is_published
      )
      OR
      EXISTS (
        SELECT 1 FROM public.coding_battle_problems bp
        JOIN public.coding_battle_participants cp ON cp.battle_id = bp.battle_id
        WHERE bp.problem_id = problem_id AND cp.student_id = auth.uid()
      )
      OR
      EXISTS (
        SELECT 1 FROM public.coding_battle_problems bp
        JOIN public.coding_battles b ON b.id = bp.battle_id
        WHERE bp.problem_id = problem_id AND b.status = 'COMPLETED'
      )
    ) AND
    (
      battle_id IS NULL OR
      internal.code_arena_is_battle_live_participant(battle_id, auth.uid())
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
SET search_path = public, pg_catalog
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
SET search_path = public, pg_catalog
AS $$
DECLARE
  user_role TEXT;
  user_batch TEXT;
  user_status TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT p.role, p.graduation_period, COALESCE(p.status, 'active')
  INTO user_role, user_batch, user_status
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF lower(trim(COALESCE(user_role, ''))) IN (
    'admin', 'instructor', 'developer', 'super_admin', 'superadmin', 'platform_owner', 'root_admin'
  ) AND user_status = 'active' THEN
    RETURN TRUE;
  END IF;

  RETURN COALESCE(user_batch = target_batch, FALSE);
END;
$$;

DROP POLICY IF EXISTS "Users can view doubts in their batch or all if admin/instructor" ON public.doubts;
CREATE POLICY "Users can view doubts in their batch or all if admin/instructor"
  ON public.doubts FOR SELECT TO authenticated
  USING (public.has_batch_access(batch));

DROP POLICY IF EXISTS "Users can insert doubts in their batch" ON public.doubts;
CREATE POLICY "Users can insert doubts in their batch"
  ON public.doubts FOR INSERT TO authenticated
  WITH CHECK (public.has_batch_access(batch));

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
              AND COALESCE(p.status, 'active') = 'active'
          )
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
CREATE POLICY "Anyone with batch access can view tags"
  ON public.doubt_tags FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.doubts WHERE id = doubt_tags.doubt_id AND public.has_batch_access(batch)));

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
SET search_path = public, pg_catalog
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
