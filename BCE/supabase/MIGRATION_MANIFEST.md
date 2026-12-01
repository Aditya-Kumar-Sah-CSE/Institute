# SmartLearn — Validated Migration Execution Manifest (001–158)

> **Target Staging Project:** `project-staging` (`ggisjcegbcvxwgczwdbd`, `ap-south-1`, PostgreSQL `17.11.0.003`)  
> **Source Migrations:** `157` files in `BCE/supabase/migrations/` (`001`–`156`), plus `157_phase1_security_and_audit_logs.sql` and `158_migration_compatibility_and_hardening.sql` in `BCE/supabase/proposed/`

---

## 1. Pre-Migration Cleanup Required on `ggisjcegbcvxwgczwdbd`

Before applying SmartLearn `001`, remove only the verified Feedback-app objects (only after verified backup export and explicit user approval):

1. `DROP TRIGGER IF EXISTS trg_sync_super_admin_on_registration ON auth.users;`
2. Drop the `11` Feedback policies on `storage.objects` and remove the `3` empty Feedback buckets (`event-assets`, `institution-logos`, `payment-proofs`).
3. Drop the `4` Feedback views (`academic_levels`, `admins`, `college_google_status`, `public_feedback_forms`).
4. Drop all `40` Feedback `public` tables with `CASCADE` (also removes their `72` RLS policies, `101` FKs, `197` indexes, and `trg_enforce_college_mutation_permissions`).
5. Drop all `17` Feedback `public` functions (including `public.is_admin(uuid)` which conflicts with SmartLearn's `0`-arg `public.is_admin()`).
6. **Retain:** Extensions (`plpgsql`, `pg_stat_statements`, `pgcrypto`, `supabase_vault`, `uuid-ossp`), Supabase platform schemas (`auth`, `storage`, `realtime`, `vault`, `extensions`), system event triggers, and `ensure_rls` → `public.rls_auto_enable()`.

---

## 2. Duplicate & Skipped Prefix Resolution

- **Skipped Prefixes (`9`):** `004`, `039`, `065`, `066`, `067`, `068`, `069`, `140`, `141` — verified `0` missing dependencies.
- **Duplicate Numeric Prefixes (`10` pairs):**
  1. `028`: `028_google_drive_storage.sql`, `028_monthly_rewards.sql` (independent).
  2. **`072` (CRITICAL ORDER):** Execute `072_ephemeral_stories.sql` **BEFORE** `072_advanced_chat_system.sql` (so `072_advanced_chat_system.sql` drops legacy `hall_of_fame_stories`/`story_likes` cleanly rather than `072_ephemeral_stories.sql` recreating them afterward).
  3. `074`: `074_fix_story_media_bucket.sql`, `074_technical_debt_cleanup.sql` (`074_technical_debt_cleanup.sql` is an empty `BEGIN; COMMIT;`).
  4. `079`: `079_contest_registrations.sql`, `079_fix_chat_group_rls.sql` (independent).
  5. `083`: `083_code_arena_foundation.sql`, `083_custom_course_categories.sql` (independent).
  6. `105`: `105_add_battle_instructor_signature_fields.sql`, `105_coding_sheet_enrollment.sql` (independent).
  7. **`115` → `116` (CRITICAL ORDER):** Execute both `115_daily_routines_and_stopwatch.sql` and `115_fix_badges.sql` **BEFORE** either `116_add_status_to_routine_completions.sql` or `116_restore_all_70_plus_badges_and_evaluation.sql`.
  8. `132`: `132_agent_rbac_alignment.sql`, `132_multi_correct_mcqs.sql` (independent).
  9. `134`: `134_add_groq_provider.sql`, `134_alter_user_ai_providers_groq_constraint.sql` (identical constraint replacement; safe in either order).

---

## 3. Ordered Execution Stages (Do Not Run Without Backup & Approval)

1. **Stage 0 (Backup & Cleanup):** Export complete Feedback schema + `51` rows; verify backup; obtain explicit confirmation; drop Feedback objects.
2. **Stage 1 (`001`–`071`):** Execute sequentially (`001_create_tables.sql` through `071_chat_and_status.sql`, including both `028_*`). Verify core tables (`profiles`, `courses`, `lessons`, `enrollments`, `badges`, `notifications`, etc.).
3. **Stage 2 (`072`–`082` + Story Compatibility Fix):**
   - Execute `072_ephemeral_stories.sql` → `072_advanced_chat_system.sql` → `073_add_image_to_stories.sql` → `074`–`081`.
   - **Pre-`082` Compatibility Step:** Execute [`BCE/supabase/proposed/pre_082_story_tables_compat.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/pre_082_story_tables_compat.sql) (drops obsolete `072_advanced_chat_system` `story_views(story_id)` & `story_reactions(story_id)` **only when `story_item_id` is absent and row count is `0`**, or archives non-empty rows to `legacy_*_pre_082`) so `082` does not fail with SQLSTATE `42703`.
   - Execute `082_stories_with_dms_and_reactions.sql`.
4. **Stage 3 (`083`–`156`):** Execute sequentially (`115_*` before `116_*`). Verify `code_arena`, `coding_sheets`, `games`, `student_workspace_files`, `course_mcqs`, and `club_*`.
5. **Stage 4 (Proposed Security Hardening `157`):** Execute `BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql` (`institutions` RLS, `message_deliveries` policies, `security_audit_logs` table).
6. **Stage 5 (Proposed Compatibility & Authorization Hardening `158`):** Execute `BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql`:
   - Fixes `cleanup_pending_unverified_users()` (`122`) to require `email_confirmed_at IS NULL AND last_sign_in_at IS NULL` and exclude staff/super-admin profiles (never deletes verified/existing users!).
   - Updates `get_and_award_last_month_winners()` (`113`) and `can_create_learning_content()` (`151`) to authorize by database `role` instead of hardcoded personal email `iambestadi@gmail.com`.
7. **Stage 6 (Post-Migration Verification):** Confirm `111` `public` tables, `44+` functions, `31` triggers, `10` storage buckets, `pg_policies`, and re-test `https://smartlearn-fastapi-staging.onrender.com` endpoints.
