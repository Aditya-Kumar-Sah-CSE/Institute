"""Regression checks for Migration 160's SQL security contract.

These tests are local/static and do not connect to any Supabase project.
"""

from pathlib import Path
import hashlib
import re

SQL_PATH = (
    Path(__file__).resolve().parents[2]
    / "supabase"
    / "migrations"
    / "160_security_remediation_hardening.sql"
)
PROPOSAL_PATH = SQL_PATH.parents[1] / "proposed" / SQL_PATH.name


def _sql() -> str:
    assert SQL_PATH.is_file(), f"Missing migration: {SQL_PATH}"
    return SQL_PATH.read_text(encoding="utf-8")


def test_migration_160_is_transactional_idempotent_and_non_destructive():
    sql = _sql()
    assert re.search(r"\bBEGIN\s*;", sql, re.I)
    assert re.search(r"\bCOMMIT\s*;", sql, re.I)
    assert "CREATE SCHEMA IF NOT EXISTS internal" in sql
    assert "DROP TABLE" not in sql.upper()
    assert "DROP SCHEMA" not in sql.upper()
    assert "TRUNCATE" not in sql.upper()
    assert "DELETE FROM" not in sql.upper()


def test_proposal_is_byte_identical_to_the_migration():
    assert PROPOSAL_PATH.is_file()
    migration = SQL_PATH.read_bytes()
    proposal = PROPOSAL_PATH.read_bytes()
    assert migration == proposal
    assert hashlib.sha256(migration).hexdigest() == hashlib.sha256(proposal).hexdigest()


def test_profile_trigger_reverts_sensitive_fields_for_non_privileged_users():
    sql = _sql()
    trigger = sql.split("CREATE OR REPLACE FUNCTION public.protect_profile_fields()", 1)[1]
    trigger = trigger.split("$$;", 1)[0]
    for field in (
        "id", "role", "xp", "level", "status", "coins", "is_verified", "email",
        "institution_id", "instructor_id", "streak_days", "total_active_days",
        "last_active_at", "last_login_at", "institute_id", "graduation_period",
        "admission_filled", "created_at",
    ):
        assert f"NEW.{field} := OLD.{field};" in trigger
    assert "super_admin" in trigger and "developer" in trigger
    assert "auth.uid() IS NOT DISTINCT FROM OLD.id" in trigger
    assert 'DROP POLICY IF EXISTS "Users can update own profile"' in sql
    assert "CREATE POLICY \"Users can update own profile\" ON public.profiles" in sql
    assert "NEW.institute_id := OLD.institute_id;" in trigger
    assert "NEW.admission_filled := OLD.admission_filled;" in trigger
    assert "NEW.graduation_period := OLD.graduation_period;" in trigger
    assert "NEW.cgpa" not in trigger and "NEW.sgpa" not in trigger


def test_public_profile_view_is_an_allowlist_and_base_table_is_private():
    sql = _sql()
    view = sql.split("CREATE OR REPLACE VIEW public.public_profiles", 1)[1]
    view = view.split("ALTER VIEW public.public_profiles OWNER", 1)[0]
    for public_field in (
        "p.id", "p.name", "p.avatar_url", "p.linkedin_url", "p.skills", "p.interests",
        "AS social_links", "AS professional_details", "AS qualifications",
        "AS work_experience", "AS external_certificates",
    ):
        assert public_field in view
    for private_field in (
        "p.email", "p.cgpa", "p.sgpa", "p.institute_id", "p.institution_id",
        "p.instructor_id", "p.admission_filled", "p.last_login_at", "p.last_active_at",
    ):
        assert private_field not in view
    assert "'grade'" not in view
    assert "'fileUrl', c.item->'fileUrl'" in view
    assert "WHERE p.status = 'active'" in view
    assert "REVOKE SELECT ON TABLE public.profiles FROM PUBLIC, anon" in sql
    assert "REVOKE SELECT (%I) ON TABLE public.profiles FROM PUBLIC, anon" in sql
    profile_policy = sql.split('CREATE POLICY "Profiles visible to owner and active administrators"', 1)[1]
    profile_policy = profile_policy.split("REVOKE SELECT ON TABLE public.profiles", 1)[0]
    assert "id = auth.uid()" in profile_policy and "public.is_admin()" in profile_policy
    assert "public.code_arena_is_instructor()" not in profile_policy
    assert "FROM pg_policies" in sql and "tablename = 'profiles'" in sql


def test_public_profile_frontend_uses_allowlisted_view():
    public_profile = SQL_PATH.parents[2] / "src" / "app" / "(dashboard)" / "users" / "[id]" / "page.tsx"
    code_profile = SQL_PATH.parents[2] / "src" / "app" / "(dashboard)" / "code-arena" / "profile" / "page.tsx"
    assert ".from('public_profiles')" in public_profile.read_text(encoding="utf-8")
    assert ".from('public_profiles')" in code_profile.read_text(encoding="utf-8")
    assert ".from('profiles')" not in public_profile.read_text(encoding="utf-8")
    chat_search = SQL_PATH.parents[2] / "src" / "features" / "chat" / "components" / "NewChatModal.tsx"
    shared_profile = SQL_PATH.parents[2] / "src" / "app" / "(public)" / "share" / "[token]" / "page.tsx"
    assert ".from('public_profiles' as any)" in chat_search.read_text(encoding="utf-8")
    assert ".from('public_profiles')" in shared_profile.read_text(encoding="utf-8")


def test_public_leaderboard_projection_exposes_only_ranking_fields():
    sql = _sql()
    view = sql.split("CREATE OR REPLACE VIEW public.public_leaderboard_profiles", 1)[1]
    view = view.split("ALTER VIEW public.public_leaderboard_profiles OWNER", 1)[0]
    for field in ("p.id", "p.name", "p.avatar_url", "p.xp", "p.level", "badge_count"):
        assert field in view
    select_list = view.split("AS\nSELECT", 1)[1].split("FROM public.profiles", 1)[0]
    for private_field in ("p.email", "p.cgpa", "p.sgpa", "p.institute_id", "p.last_login_at", "p.last_active_at"):
        assert private_field not in select_list

    leaderboard = SQL_PATH.parents[2] / "src" / "app" / "(dashboard)" / "leaderboard" / "page.tsx"
    source = leaderboard.read_text(encoding="utf-8")
    assert ".from('public_leaderboard_profiles')" in source
    assert ".from('profiles').select('*').eq('id', user.id)" in source

    api_service = SQL_PATH.parents[2] / "api_fastapi" / "app" / "modules" / "platform" / "service.py"
    api_source = api_service.read_text(encoding="utf-8")
    public_query = api_source.split("async def fetch_public_leaderboard", 1)[1].split("async def fetch_dashboard_summary", 1)[0]
    assert "FROM public.public_leaderboard_profiles" in public_query
    assert "FROM public.profiles" not in public_query
    query_sql = public_query.split('"""', 2)[1]
    assert "streak_days" not in query_sql and "total_active_days" not in query_sql

    game_router = SQL_PATH.parents[2] / "api_fastapi" / "app" / "modules" / "games" / "router.py"
    assert "JOIN public.public_profiles p ON p.id = b.user_id" in game_router.read_text(encoding="utf-8")


def test_public_author_and_creator_consumers_use_allowlisted_profile_views():
    root = SQL_PATH.parents[2] / "src"
    consumers = (
        "features/stories/actions/stories.ts",
        "features/doubts/actions/doubts.ts",
        "features/chat/actions/chat.ts",
        "features/courses/actions/reviews.ts",
        "features/courses/actions/enroll.ts",
        "app/components/LandingPreviewActions.ts",
        "features/courses/lib/courseQueries.ts",
        "features/notices/actions.ts",
        "app/(dashboard)/code-arena/battles/[id]/page.tsx",
    )
    for relative in consumers:
        source = (root / relative).read_text(encoding="utf-8")
        assert "public_profiles" in source or "public_leaderboard_profiles" in source, relative


def test_notice_recipient_and_instructor_roster_private_reads_are_authorized_server_paths():
    root = SQL_PATH.parents[2] / "src"
    notices = (root / "features" / "notices" / "actions.ts").read_text(encoding="utf-8")
    assert "createAdminClient()" in notices
    assert "authorProfile?.status !== 'active'" in notices
    assert "from('public_profiles').select('id')" in notices
    instructor_roster = (root / "features" / "instructor" / "actions" / "enrollments.ts").read_text(encoding="utf-8")
    assert "profile?.status !== 'active'" in instructor_roster
    assert "courseIds" in instructor_roster
    assert "from('public_profiles')" in instructor_roster
    assert "from('profiles').select('id, email, institute_id')" in instructor_roster


def test_course_certificate_private_profile_fields_are_read_after_authorization():
    source = (SQL_PATH.parents[2] / "src" / "features" / "courses" / "actions" / "certificates.ts").read_text(encoding="utf-8")
    assert "Unauthorized to complete this course" in source
    assert "const adminClient = await createAdminClient()" in source
    assert "from('profiles')" in source and "select('id, streak_days, institute_id')" in source


def test_sheet_community_rpc_uses_public_profile_projection():
    sql = _sql()
    rpc = sql.split("CREATE OR REPLACE FUNCTION public.get_sheet_community_stats", 1)[1]
    rpc = rpc.split("-- PART 2: Private `internal` schema", 1)[0]
    assert "LEFT JOIN public.public_profiles p" in rpc
    assert "LEFT JOIN public.profiles p" not in rpc


def test_public_certificate_drive_proxy_is_limited_to_profile_referenced_files():
    route = SQL_PATH.parents[2] / "src" / "app" / "api" / "drive" / "files" / "[fileId]" / "route.ts"
    source = route.read_text(encoding="utf-8")
    assert "fileRecord.category === 'Certificates'" in source
    assert "ownerProfile?.status === 'active'" in source
    assert "ownerProfile.external_certificates.some" in source
    assert "url.pathname === publicCertificateUrl" in source
    assert "if (!user && !isPublicCertificate)" in source
    assert "!isSharedSocialAsset && !isPublicCertificate" in source
    assert "public, max-age=3600" in source


def test_arbitrary_uuid_helpers_bind_subject_to_auth_uid_and_revoke_public_rpc():
    sql = _sql()
    helpers = (
        "is_chat_member", "is_chat_admin", "code_arena_is_battle_creator",
        "code_arena_is_battle_participant", "code_arena_is_battle_live_participant",
        "code_arena_can_join_battle",
    )
    assert "CREATE SCHEMA IF NOT EXISTS internal" in sql
    assert "GRANT USAGE ON SCHEMA internal TO authenticated, service_role" in sql
    assert "student_uuid IS DISTINCT FROM auth.uid()" in sql
    assert "user_uuid IS DISTINCT FROM auth.uid()" in sql
    assert "p_user_id IS DISTINCT FROM auth.uid()" in sql
    for helper in helpers:
        assert f"CREATE OR REPLACE FUNCTION internal.{helper}" in sql
        assert f"REVOKE ALL ON FUNCTION public.{helper}" in sql
        assert f"GRANT EXECUTE ON FUNCTION internal.{helper}" in sql
    assert "Enforce caller identity BEFORE taking any row lock" in sql


def test_chat_blocks_batch_access_and_sheet_counts_enforce_identity_and_null_safety():
    sql = _sql()
    block_fn = sql.split("CREATE OR REPLACE FUNCTION public.is_chat_blocked", 1)[1]
    assert "auth.uid() IS DISTINCT FROM user1 AND auth.uid() IS DISTINCT FROM user2" in block_fn
    batch_fn = sql.split("CREATE OR REPLACE FUNCTION public.has_batch_access", 1)[1]
    assert "IF auth.uid() IS NULL THEN" in batch_fn
    assert "user_status IS DISTINCT FROM 'active'" in batch_fn
    assert "user_batch IS NOT NULL" in batch_fn and "target_batch IS NOT NULL" in batch_fn
    assert "COALESCE(user_batch = target_batch, FALSE)" not in batch_fn
    assert "'super_admin'" in batch_fn and "'developer'" in batch_fn
    assert "REVOKE ALL ON FUNCTION public.has_batch_access(text) FROM PUBLIC, anon" in sql
    assert "GRANT EXECUTE ON FUNCTION public.has_batch_access(text) TO authenticated, service_role" in sql
    counts_fn = sql.split("CREATE OR REPLACE FUNCTION public.get_user_sheet_solved_counts", 1)[1]
    assert "p_user_id IS DISTINCT FROM auth.uid()" in counts_fn
    assert "USING ERRCODE = '42501'" in counts_fn


def test_doubt_policies_require_active_batch_access_and_caller_owned_inserts():
    sql = _sql()
    batch_fn = sql.split("CREATE OR REPLACE FUNCTION public.has_batch_access", 1)[1]
    assert "user_status IS DISTINCT FROM 'active'" in batch_fn
    assert "user_batch IS NOT NULL" in batch_fn and "target_batch IS NOT NULL" in batch_fn
    doubts_insert = sql.split('CREATE POLICY "Users can insert doubts in their batch"', 1)[1]
    doubts_insert = doubts_insert.split("DO $$", 1)[0]
    assert "user_id = auth.uid()" in doubts_insert
    assert "public.has_batch_access(batch)" in doubts_insert
    replies_insert = sql.split('CREATE POLICY "Users can insert replies for doubts they can access"', 1)[1]
    replies_insert = replies_insert.split("DO $$", 1)[0]
    assert "user_id = auth.uid()" in replies_insert
    assert "public.has_batch_access(d.batch)" in replies_insert
    assert "p.status = 'active'" in replies_insert
    assert "tablename = 'doubts' AND cmd IN ('UPDATE', 'DELETE', 'ALL')" in sql
    assert "Doubt creator or active faculty manage tags" in sql


def test_migration_history_is_source_tracked_and_runner_does_not_write_internal_ledger():
    sql = _sql()
    runner = SQL_PATH.parents[2] / "scripts" / "database" / "apply_160_migration.js"
    runner_sql = runner.read_text(encoding="utf-8")
    assert "tracks ordered SQL files in supabase/migrations" in sql
    assert "client.query(migrationSql)" in runner_sql
    assert "supabase_migrations" not in runner_sql
    assert "schema_migrations" not in runner_sql


def test_code_arena_submission_rows_are_restricted_and_public_activity_is_redacted():
    sql = _sql()
    assert "WHERE p.is_published AND s.status = 'ACCEPTED' AND s.battle_id IS NULL" in sql
    activity_view = sql.split("CREATE OR REPLACE VIEW public.public_code_submission_activity", 1)[1]
    activity_view = activity_view.split("ALTER VIEW public.public_code_submission_activity OWNER", 1)[0]
    for allowed in ("s.student_id", "s.problem_id", "s.status", "s.language", "s.created_at"):
        assert allowed in activity_view
    for secret in ("source_code", "compiler_output", "runtime_output", "test_cases"):
        assert secret not in activity_view

    select_policy = sql.split('CREATE POLICY "Code Arena submissions visible', 1)[1]
    select_policy = select_policy.split("DROP POLICY IF EXISTS \"Code Arena battles", 1)[0]
    assert "student_id = auth.uid()" in select_policy
    assert "public.code_arena_is_instructor()" in select_policy
    assert "p.created_by = auth.uid()" in select_policy
    assert "internal.code_arena_is_battle_creator" in select_policy
    assert "USING (true)" not in select_policy
    assert "tablename = 'coding_submissions' AND cmd IN ('SELECT', 'ALL')" in sql

    insert_policy = sql.split('CREATE POLICY "Code Arena students create own valid submissions"', 1)[1]
    insert_policy = insert_policy.split("-- Lock legacy public.* copies", 1)[0]
    assert "student_id = auth.uid()" in insert_policy
    assert "battle_id IS NULL" in insert_policy and "battle_id IS NOT NULL" in insert_policy
    assert "internal.code_arena_is_battle_live_participant" in insert_policy
    assert "USING (true)" not in insert_policy


def test_internal_helpers_are_auth_uid_bound_and_public_rpc_grants_are_scoped():
    sql = _sql()
    for helper in (
        "is_chat_member", "is_chat_admin", "code_arena_is_battle_creator",
        "code_arena_is_battle_participant", "code_arena_is_battle_live_participant",
        "code_arena_can_join_battle",
    ):
        assert f"CREATE OR REPLACE FUNCTION internal.{helper}" in sql
        assert f"GRANT EXECUTE ON FUNCTION internal.{helper}" in sql
        assert f"REVOKE ALL ON FUNCTION public.{helper}" in sql
    assert "REVOKE ALL ON SCHEMA internal FROM PUBLIC, anon" in sql
    assert "SET search_path = pg_catalog, public" in sql
    # The application's direct authenticated RPC use remains authorized.
    chat_action = SQL_PATH.parents[2] / "src" / "features" / "chat" / "actions" / "chat.ts"
    assert "rpc('is_chat_blocked'" in chat_action.read_text(encoding="utf-8")
