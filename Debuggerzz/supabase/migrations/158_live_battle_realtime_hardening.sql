-- Migration 158: Live Battle Supabase Realtime Publication, Replica Identity & RLS Audit Hardening
-- Safe, idempotent migration. Does NOT alter FastAPI/Render Transaction Pooler settings or DATABASE_URL.

-- ============================================================================
-- 1. Ensure Full Replica Identity for Filtered Realtime Change Feeds
-- ============================================================================
ALTER TABLE public.coding_battles REPLICA IDENTITY FULL;
ALTER TABLE public.coding_battle_participants REPLICA IDENTITY FULL;
ALTER TABLE public.coding_submissions REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'coding_battle_final_standings'
  ) THEN
    ALTER TABLE public.coding_battle_final_standings REPLICA IDENTITY FULL;
  END IF;
END $$;

-- ============================================================================
-- 2. Idempotently Add Live Battle Tables to `supabase_realtime` Publication
-- ============================================================================
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'coding_battles',
    'coding_battle_participants',
    'coding_submissions',
    'coding_battle_final_standings'
  ];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime does not exist in this environment; skipping ADD TABLE.';
    RETURN;
  END IF;

  FOREACH v_table IN ARRAY v_tables LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = v_table
    )
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 3. Explicit Least-Privilege SELECT Grants for Authenticated Realtime Consumers
--    (Postgres evaluates SELECT RLS policies per subscriber before streaming)
-- ============================================================================
GRANT SELECT ON public.coding_battles TO authenticated;
GRANT SELECT ON public.coding_battle_participants TO authenticated;
GRANT SELECT ON public.coding_submissions TO authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'coding_battle_final_standings'
  ) THEN
    GRANT SELECT ON public.coding_battle_final_standings TO authenticated;
  END IF;
END $$;

-- ============================================================================
-- 4. Break Any coding_battles <-> coding_battle_participants RLS Recursion
--    and Harden `coding_battles` SELECT RLS for Realtime Subscribers
-- ============================================================================
CREATE OR REPLACE FUNCTION public.code_arena_is_battle_participant(battle_uuid UUID, student_uuid UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.coding_battle_participants bp
    WHERE bp.battle_id = battle_uuid
      AND bp.student_id = student_uuid
  );
$$;

REVOKE ALL ON FUNCTION public.code_arena_is_battle_participant(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.code_arena_is_battle_participant(UUID, UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS "Code Arena battles visible to users" ON public.coding_battles;
CREATE POLICY "Code Arena battles visible to users"
  ON public.coding_battles FOR SELECT
  USING (
    created_by = auth.uid()
    OR visibility = 'CODE'
    OR public.code_arena_is_instructor()
    OR public.code_arena_is_battle_host_or_admin(id)
    OR public.code_arena_is_battle_participant(id, auth.uid())
  );

