-- =============================================================================
-- PRE-082 COMPATIBILITY MIGRATION (DO NOT APPLY WITHOUT STAGING/PROD APPROVAL)
-- Resolves schema conflict between:
--   - 072_advanced_chat_system.sql: creates story_views(story_id) & story_reactions(story_id)
--   - 082_stories_with_dms_and_reactions.sql: executes CREATE TABLE IF NOT EXISTS
--     public.story_views / public.story_reactions expecting column story_item_id
--     (otherwise fails with SQLSTATE 42703 on index/policy creation).
--
-- Safety guarantee:
--   - Never drops a table if story_item_id already exists.
--   - Drops only when story_item_id is absent AND row count = 0.
--   - If legacy rows > 0 exist, renames to legacy_<table_name>_pre_082 to
--     preserve all existing data while allowing 082 to create the new tables.
-- =============================================================================

DO $$
DECLARE
  v_tbl TEXT;
  v_archive_tbl TEXT;
  v_table_oid OID;
  v_has_story_item_id BOOLEAN;
  v_row_count BIGINT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['story_views', 'story_reactions']
  LOOP
    SELECT c.oid
    INTO v_table_oid
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = v_tbl
      AND c.relkind IN ('r', 'p');

    IF v_table_oid IS NULL THEN
      RAISE NOTICE 'pre_082 compat: public.% does not exist; nothing to do.', v_tbl;
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = v_table_oid
        AND a.attname = 'story_item_id'
        AND NOT a.attisdropped
    )
    INTO v_has_story_item_id;

    IF v_has_story_item_id THEN
      RAISE NOTICE 'pre_082 compat: public.% already defines story_item_id; keeping intact.', v_tbl;
      CONTINUE;
    END IF;

    EXECUTE format('SELECT count(*) FROM public.%I', v_tbl) INTO v_row_count;

    IF v_row_count = 0 THEN
      EXECUTE format('DROP TABLE public.%I', v_tbl);
      RAISE NOTICE 'pre_082 compat: dropped empty legacy public.% (missing story_item_id) prior to migration 082.', v_tbl;
    ELSE
      v_archive_tbl := format('legacy_%s_pre_082', v_tbl);
      IF to_regclass(format('public.%I', v_archive_tbl)) IS NOT NULL THEN
        RAISE EXCEPTION 'pre_082 compat: cannot archive public.% because public.% already exists.', v_tbl, v_archive_tbl;
      END IF;
      EXECUTE format('ALTER TABLE public.%I RENAME TO %I', v_tbl, v_archive_tbl);
      RAISE WARNING 'pre_082 compat: archived % non-empty rows from public.% to public.% prior to migration 082.', v_row_count, v_tbl, v_archive_tbl;
    END IF;
  END LOOP;
END;
$$;

