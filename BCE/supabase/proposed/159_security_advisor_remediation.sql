-- =============================================================================
-- MIGRATION 159: Security Advisor Remediation (Search Path & Definer Grants)
-- Target: SmartLearn Staging (ggisjcegbcvxwgczwdbd) -> Promotion Candidate
-- Addresses Supabase Database Linter Findings:
--   1. 0011_function_search_path_mutable (29/29 resolved -> 0 remaining)
--   2. 0028_anon_security_definer_function_executable (39 -> 10 RLS-only helpers)
--   3. 0029_authenticated_security_definer_function_executable (39 -> 14 client/RLS)
--
-- Caller Audit Summary (zero-regression surgical hardening):
--   * 17 trigger functions + 1 event trigger (rls_auto_enable): never callable
--     over PostgREST /rest/v1/rpc; REVOKE EXECUTE FROM PUBLIC, anon, authenticated.
--   * 7 server/cron/FastAPI-only SECURITY DEFINER RPCs: called strictly via
--     service_role (Next.js admin client) or FastAPI postgres pool;
--     REVOKE EXECUTE FROM PUBLIC, anon, authenticated; GRANT TO service_role.
--   * 4 authenticated client RPCs (no RLS refs): REVOKE FROM PUBLIC, anon;
--     GRANT EXECUTE TO authenticated, service_role.
--   * 10 pure read-only RLS policy predicates referenced by roles={public}
--     policies (courses, share/[token], coding_*, doubts, chat_*): retain
--     EXECUTE intentionally to prevent 42501 permission denied on RLS scans.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- PART 1: Pin search_path = public, pg_catalog on all 29 flagged functions
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.check_enrollment_status_update() SET search_path = public, pg_catalog;
ALTER FUNCTION public.check_submission_status_update() SET search_path = public, pg_catalog;
ALTER FUNCTION public.code_arena_touch_updated_at() SET search_path = public, pg_catalog;
ALTER FUNCTION public.delete_expired_stories() SET search_path = public, pg_catalog;
ALTER FUNCTION public.evaluate_student_badges(uuid) SET search_path = public, pg_catalog;
ALTER FUNCTION public.finalize_game_match(uuid, uuid, boolean, text) SET search_path = public, pg_catalog;
ALTER FUNCTION public.get_or_create_direct_chat(uuid) SET search_path = public, pg_catalog;
ALTER FUNCTION public.handle_auth_user_update() SET search_path = public, pg_catalog;
ALTER FUNCTION public.handle_new_user() SET search_path = public, pg_catalog;
ALTER FUNCTION public.has_batch_access(text) SET search_path = public, pg_catalog;
ALTER FUNCTION public.is_admin() SET search_path = public, pg_catalog;
ALTER FUNCTION public.is_chat_admin(uuid, uuid) SET search_path = public, pg_catalog;
ALTER FUNCTION public.is_chat_blocked(uuid, uuid) SET search_path = public, pg_catalog;
ALTER FUNCTION public.is_chat_member(uuid, uuid) SET search_path = public, pg_catalog;
ALTER FUNCTION public.notify_on_doubt_like() SET search_path = public, pg_catalog;
ALTER FUNCTION public.notify_on_doubt_reply() SET search_path = public, pg_catalog;
ALTER FUNCTION public.notify_on_new_course_alert() SET search_path = public, pg_catalog;
ALTER FUNCTION public.notify_on_new_global_poll() SET search_path = public, pg_catalog;
ALTER FUNCTION public.notify_on_new_notice() SET search_path = public, pg_catalog;
ALTER FUNCTION public.notify_on_reply_upvote() SET search_path = public, pg_catalog;
ALTER FUNCTION public.protect_enrollment_fields() SET search_path = public, pg_catalog;
ALTER FUNCTION public.protect_profile_fields() SET search_path = public, pg_catalog;
ALTER FUNCTION public.protect_submission_fields() SET search_path = public, pg_catalog;
ALTER FUNCTION public.prune_old_records() SET search_path = public, pg_catalog;
ALTER FUNCTION public.touch_tcs_progress_updated_at() SET search_path = public, pg_catalog;
ALTER FUNCTION public.update_course_stats() SET search_path = public, pg_catalog;
ALTER FUNCTION public.update_doubt_likes_count() SET search_path = public, pg_catalog;
ALTER FUNCTION public.update_reply_upvotes_count() SET search_path = public, pg_catalog;
ALTER FUNCTION public.update_updated_at_column() SET search_path = public, pg_catalog;

-- ---------------------------------------------------------------------------
-- PART 2: Revoke direct RPC execution from PUBLIC/anon/authenticated on
--         17 SECURITY DEFINER trigger functions + 1 event trigger
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.check_enrollment_status_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_submission_status_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_auth_user_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_doubt_like() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_doubt_reply() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_new_course_alert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_new_course_notice() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_new_global_poll() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_new_notice() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_reply_upvote() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_enrollment_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_profile_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_submission_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prune_old_records() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_doubt_likes_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_reply_upvotes_count() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- PART 3: Restrict 7 server/cron/backend-only SECURITY DEFINER RPCs to
--         service_role (and postgres owner) only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.cleanup_pending_unverified_users() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_pending_unverified_users() TO service_role;

REVOKE ALL ON FUNCTION public.delete_expired_stories() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expired_stories() TO service_role;

REVOKE ALL ON FUNCTION public.evaluate_student_badges(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_student_badges(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.finalize_game_match(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_game_match(uuid, uuid, boolean, text) TO service_role;

REVOKE ALL ON FUNCTION public.get_and_award_last_month_winners() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_and_award_last_month_winners() TO service_role;

REVOKE ALL ON FUNCTION public.get_sheet_community_stats(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_sheet_community_stats(uuid, text, integer) TO service_role;

REVOKE ALL ON FUNCTION public.increment_profile_xp(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_profile_xp(uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- PART 4: Restrict 4 authenticated-only client RPCs away from PUBLIC/anon
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_or_create_direct_chat(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_chat(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_user_sheet_completion_rank(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_sheet_completion_rank(uuid, text, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_user_sheet_solved_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_sheet_solved_counts(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_chat_blocked(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_chat_blocked(uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

