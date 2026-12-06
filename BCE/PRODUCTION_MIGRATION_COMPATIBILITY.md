# SmartLearn — Production Migration Compatibility Assessment (`001`–`159`)

> **Assessment Date:** 2026-12-02  
> **Staging Reference (Verified Live):** `ggisjcegbcvxwgczwdbd` (`PostgreSQL 17`, `001`–`156` + `pre_082` + `157` + `158` + `159`)  
> **Production Target (Untouched / Read-Only Blocked):** `myubfyfnovlvlzvglryv` (`31` users & `106` public tables documented in [`SMARTLEARN_MIGRATION_AUDIT.md`](file:///d:/smart%20learn/BCE/SMARTLEARN_MIGRATION_AUDIT.md))  
> **Compatibility Verdict:** **DO NOT REPLAY `001`–`156` BLINDLY ON PRODUCTION.** Production must undergo a live read-only schema/history diff first, followed **only** by missing incremental/idempotent patches (`pre_082` if applicable, `071` index hardening if unapplied, [`157`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql), [`158`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql), [`159`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql)).

---

## 1. Staging (`001`–`159`) vs. Production Baseline Comparison

Because automated read-only access to `myubfyfnovlvlzvglryv` is currently denied (`supabase_mcp` returns Unauthorized; Chrome `Aditya-Kumar-Sah-CSE's Org` returns `"You do not have access to this project"`), Production state below reflects the verified Phase 0 snapshot in [`SMARTLEARN_MIGRATION_AUDIT.md`](file:///d:/smart%20learn/BCE/SMARTLEARN_MIGRATION_AUDIT.md) & [`DATABASE_PRODUCTION_MIGRATION_AUDIT.md`](file:///d:/smart%20learn/BCE/DATABASE_PRODUCTION_MIGRATION_AUDIT.md) rather than a live query in this run:

| Metric / Object Class | Documented Production Baseline (`myubfyfnovlvlzvglryv`) | Verified Live Staging (`ggisjcegbcvxwgczwdbd`, post-`159`) | Key Known Delta / Action for Live Owner Audit |
|---|---|---|---|
| **Public Tables** | **`106`** (`50` non-empty) | **`112`** (`0` without RLS) | **`+6` table delta**: Staging includes [`security_audit_logs`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql#L171) (`157`) plus `5` post-baseline/missing tables from `001`–`156` (exact names must be diffed live via `information_schema.tables` on `myubfyfnovlvlzvglryv`). |
| **`public.institutions` RLS** | **`rls_enabled = false`** | **`rls_enabled = true`**, strict active read + `super_admin` write policies (`157`) | Apply [`157`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql#L20-L128) after verifying `is_active` values on existing Prod tenant rows (`COALESCE(is_active, true)` keeps legacy NULL active). |
| **`public.message_deliveries` RLS** | `rls_enabled = true`, **`0` policies** (locked out) | **`4` participant-scoped policies** (`157`) | Apply [`157`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql#L130-L166). |
| **Triggers** | `31` | **`41`** | Diff `pg_trigger` (non-internal triggers) to confirm whether later notifications/coding-sheet triggers exist on Prod. |
| **RLS Policies** | `295` across `104` tables | **`305`** across `112` tables | `157` adds `message_deliveries` (`4`), `institutions` (`5`), `security_audit_logs` (`1`). Check `feedbacks` & `notifications` wide-open `INSERT (WITH CHECK (true))` policies (flagged in staging Advisors). |
| **Functions (`public`)** | Pre-`158`/`159` baseline (`29+` mutable `search_path` / unrevoked `SECURITY DEFINER`, legacy email hardcodes `113`/`151`, unsafe `OR` cleanup in `122`) | **`43`** (`0` mutable `search_path`, `18` trigger revokes, `7` `service_role`-only RPCs, `4` `authenticated` RPCs, `10` RLS helpers) | Apply [`158`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql) (replaces email hardcoding & `122` delete logic) + [`159`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) (after confirming matching signatures). |
| **Auth Users & Profiles** | **`31` users / `31` profiles** (`24` student, `3` admin, `2` instructor, `1` developer, `1` `super_admin`) | `1` seeded staging course owner (`6fc821dc`, `super_admin`) | **CRITICAL:** Protect existing `31` real users from Migration `122` unverified cleanup bug (fixed by `158`) and protect `profiles(id)` CASCADE FKs! |
| **Storage Buckets** | Unaudited live count (requires owner query) | **`13`** (`10` SmartLearn + `3` pre-existing Feedback buckets `event-assets`, `institution-logos`, `payment-proofs`, `0` objects) | Inspect `storage.buckets` + `storage.objects` row/byte counts on Prod before altering any bucket policies; `9`+ public buckets trigger Advisor listing warnings (`Public Bucket Allows Listing`). |
| **DB Pooler Port** | Direct `:5432` (`max_connections=60`) | Supavisor `:6543` (`statement_cache=0`, `pool_size=1`) | Switch Render Production `DATABASE_URL` to `:6543` + `DB_STATEMENT_CACHE_SIZE=0` to avoid connection exhaustion under FastAPI. |

---

## 2. Static Migration Corpus Analysis (`001`–`159`)

### 2.1 Inventory & Duplicate / Skipped Prefixes
- **Committed migrations (`BCE/supabase/migrations/`):** `157` `.sql` files (`001`–`156`).
- **Proposed hardening scripts (`BCE/supabase/proposed/`):** `4` `.sql` files (`pre_082_story_tables_compat.sql`, `157_phase1_security_and_audit_logs.sql`, `158_migration_compatibility_and_hardening.sql`, `159_security_advisor_remediation.sql`).
- **Skipped numeric prefixes (`9`):** `004`, `039`, `065`, `066`, `067`, `068`, `069`, `140`, `141` (`0` missing object dependencies).
- **Duplicate numeric prefix pairs (`10` pairs):**
  - `028`: `028_google_drive_storage.sql`, `028_monthly_rewards.sql`
  - `072` **(Order-sensitive):** `072_ephemeral_stories.sql` MUST precede `072_advanced_chat_system.sql`
  - `074`: `074_fix_story_media_bucket.sql`, `074_technical_debt_cleanup.sql` (empty `BEGIN; COMMIT;`)
  - `079`: `079_contest_registrations.sql`, `079_fix_chat_group_rls.sql`
  - `083`: `083_code_arena_foundation.sql`, `083_custom_course_categories.sql`
  - `105`: `105_add_battle_instructor_signature_fields.sql`, `105_coding_sheet_enrollment.sql`
  - `115` / `116` **(Order-sensitive):** Both `115_daily_routines_and_stopwatch.sql` & `115_fix_badges.sql` MUST precede both `116_*` files
  - `132`: `132_agent_rbac_alignment.sql`, `132_multi_correct_mcqs.sql`
  - `134`: `134_add_groq_provider.sql`, `134_alter_user_ai_providers_groq_constraint.sql`

### 2.2 Non-Idempotent DDL Blockers (Why Full Replay Fails on Existing Prod)
Re-running `001`–`156` blindly on an existing Production database will fail immediately due to unguarded DDL (`CREATE TABLE` `31` unguarded, `CREATE INDEX` `22` unguarded, `ALTER TABLE ... ADD COLUMN` `19` unguarded, `CREATE TRIGGER` `31` unguarded, `420` `CREATE POLICY` statements without `IF NOT EXISTS`). Additionally, unpatched `071_chat_and_status.sql` previously failed on PostgreSQL `17` with `42P17` until fixed at [`071_chat_and_status.sql#L140`](file:///d:/smart%20learn/BCE/supabase/migrations/071_chat_and_status.sql#L140) (`idx_stories_active` B-tree index without non-immutable `NOW()` predicate; SHA-256 `C2F4A0D313619034953F5C71A62EC4215DEF61EEDD2D661712E3B317E1286F8F`).

### 2.3 Structural `DROP` Statements Observed Across `001`–`159`
| Migration File & Lines | Statement(s) | Production Risk & Mitigation |
|---|---|---|
| [`072_advanced_chat_system.sql#L5-L9`](file:///d:/smart%20learn/BCE/supabase/migrations/072_advanced_chat_system.sql#L5-L9) | `DROP TABLE IF EXISTS story_likes, hall_of_fame_stories, chat_messages, chat_participants, chats CASCADE;` | **CRITICAL DATA LOSS IF RE-RUN:** Destroys active `chat_messages` / `chat_participants` if `072_advanced_chat_system.sql` is re-applied onto Prod! Verify whether Prod already has `chat_conversations` (`072` advanced schema). Never re-run `072` blindly. |
| [`pre_082_story_tables_compat.sql#L56`](file:///d:/smart%20learn/BCE/supabase/proposed/pre_082_story_tables_compat.sql#L56) | `DROP TABLE public.%I` / `RENAME TO legacy_*_pre_082` | Safe conditional handler: **drops only when `story_item_id` column is missing AND row count = `0`**; otherwise archives rows to `legacy_story_views_pre_082` / `legacy_story_reactions_pre_082` before `082`. Still verify Prod `stories`/`story_views`/`story_reactions` columns & counts first. |
| `006`, `036`, `059`, `083`, `086`, `102`, `106`, `107`, `125`, `129`, `132`, `134`, `146`, `147`, `149`, `150` | `ALTER TABLE ... DROP CONSTRAINT IF EXISTS ...` | Constraint replacements (`profiles_role_check`, `assignments_type_check`, `coding_battles_status_check`, `student_external_accounts_platform_check`, `certificates`, `course_mcqs_correct_option_check`, `user_ai_*_check`, `coding_sheets_sheet_type_check`). Verify Prod constraint names & existing check-violating rows before altering. |
| `055`, `072` (`L4`), + `25+` migrations | `DROP FUNCTION IF EXISTS notify_on_new_course_poll()`, `get_direct_chat(UUID, UUID)`, `DROP TRIGGER IF EXISTS ...` | Safe when recreating immediately in the matching migration; verify no dependent external views rely on removed signatures. |

### 2.4 Destructive `DELETE FROM` Statements (`Data Wipe` Risks)
| Migration File & Lines | Statement | Production Data Risk |
|---|---|---|
| [`025_realistic_badges.sql#L8`](file:///d:/smart%20learn/BCE/supabase/migrations/025_realistic_badges.sql#L8), [`114_coder_badges.sql#L8`](file:///d:/smart%20learn/BCE/supabase/migrations/114_coder_badges.sql#L8), [`115_fix_badges.sql#L5`](file:///d:/smart%20learn/BCE/supabase/migrations/115_fix_badges.sql#L5), [`116_restore_all_70_plus_badges_and_evaluation.sql#L18`](file:///d:/smart%20learn/BCE/supabase/migrations/116_restore_all_70_plus_badges_and_evaluation.sql#L18) | `DELETE FROM [public.]badges;` | **HIGH RISK:** Wipes the entire `badges` catalog (and any `student_badges` references/FKs depending on `ON DELETE` behavior). Never re-run on live Prod if already seeded or linked to student earned badges. |
| [`043_fix_monthly_rewards.sql#L37`](file:///d:/smart%20learn/BCE/supabase/migrations/043_fix_monthly_rewards.sql#L37), [`044_fix_monthly_rewards_global.sql#L38`](file:///d:/smart%20learn/BCE/supabase/migrations/044_fix_monthly_rewards_global.sql#L38), [`045_fix_monthly_rewards_date.sql#L34`](file:///d:/smart%20learn/BCE/supabase/migrations/045_fix_monthly_rewards_date.sql#L34), [`113_monthly_coding_ranking.sql#L105`](file:///d:/smart%20learn/BCE/supabase/migrations/113_monthly_coding_ranking.sql#L105) | `DELETE FROM monthly_rewards ...;` | **HIGH RISK:** Clears earned/historical monthly winner records. Note `158` updates `get_and_award_last_month_winners()` (`CREATE OR REPLACE FUNCTION`) **without** any `DELETE`. |
| [`011_prune_old_data.sql#L6,10,32,33`](file:///d:/smart%20learn/BCE/supabase/migrations/011_prune_old_data.sql), [`047_migrate_feedbacks_to_notifications.sql#L20`](file:///d:/smart%20learn/BCE/supabase/migrations/047_migrate_feedbacks_to_notifications.sql#L20), [`073_add_image_to_stories.sql#L73`](file:///d:/smart%20learn/BCE/supabase/migrations/073_add_image_to_stories.sql#L73) | `DELETE FROM public.feedbacks / notices / hall_of_fame` | Purges rows older than 10 days or expired/notification records; do not run on Prod without explicit retention consent. |
| [`122_fix_verified_users_leaderboard.sql#L70`](file:///d:/smart%20learn/BCE/supabase/migrations/122_fix_verified_users_leaderboard.sql#L70) & [`158_migration_compatibility_and_hardening.sql#L32`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql#L32) | `DELETE FROM auth.users ...` (inside `cleanup_pending_unverified_users()`) | **CRITICAL:** `122` used `email_confirmed_at IS NULL OR last_sign_in_at IS NULL` (could delete manually provisioned/verified users with `last_sign_in_at IS NULL`!). **`158` MUST be applied** before `/api/cron/cleanup-pending-users` runs so both conditions use `AND` and exclude non-`student` roles. |

---

## 3. Existing Auth Users, Storage Buckets & RLS / Permission Compatibility

1. **Auth Users (`31` Existing Production Accounts):**
   - Apply [`158_migration_compatibility_and_hardening.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql) immediately after verified backup so cron cleanup (`/api/cron/cleanup-pending-users`) never purges valid Prod users with `last_sign_in_at IS NULL`, and remove hardcoded `iambestadi@gmail.com` overrides from `get_and_award_last_month_winners()` and `can_create_learning_content()`.
   - Verify whether any Production account has `role = 'super_admin'` vs `'admin'` when running `protect_profile_fields()` (`protect_profile_fields` currently checks `role = 'admin'` — flag for follow-up hardening if multi-admin roles are expected to edit XP/roles via user-scoped client instead of `createAdminClient()`).
2. **Storage Buckets (`10` SQL-Seeded Buckets):**
   - Migrations `019`, `021`, `022`, `034`, `037`, `052`, `062`, `072`, `073`, `074`, `099` seed `10` buckets (`attachments`, `avatars`, `branding`, `doubt_media`, `doubts_media`, `feedback_images`, `lesson_notes`, `notices_media`, `stories_bucket`, `story_media`). Check `storage.buckets` + `storage.objects` on `myubfyfnovlvlzvglryv` first so existing bucket files and public/private settings are preserved cleanly.
   - Note that Staging Security Advisor (`0025_public_bucket_allows_listing` / similar) still flags `9+` public buckets with broad listing policies; decide post-cutover whether bucket `SELECT` listing policies should be restricted to object keys or signed URLs.
3. **Migration `159` Compatibility Across Existing Production Client & Server Code:**
   - All `29` `search_path` pins, `18` trigger revocations, `7` `service_role`-only RPC restrictions, and `4` `authenticated`-only client RPC restrictions in [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) were cross-checked against every caller in `BCE/src/` and `BCE/api_fastapi/` (zero unauthenticated or client-role breakage found).
   - **Pre-apply check on Prod (`myubfyfnovlvlzvglryv`):** Because [`159`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) is wrapped in a single `BEGIN; ... COMMIT;` transaction and uses exact `ALTER FUNCTION` / `REVOKE` signatures (matching the `43` staging functions), verify on `myubfyfnovlvlzvglryv` that all `29` + `18` + `7` + `4` functions already exist with identical argument types (e.g., `get_or_create_direct_chat(uuid)`, `get_user_sheet_completion_rank(uuid, text, uuid)`, `get_sheet_community_stats(uuid, text, integer)`, `notify_on_new_course_notice()`, `rls_auto_enable()`) before executing [`159`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql). Missing any earlier migration function on Prod will cleanly roll back `159` and highlight the exact missing migration first!

---

## 4. Verified Staging Migration Script & Artifact SHA-256 Registry

| Artifact / Script | Size (Bytes) | Verified SHA-256 | Role in Production Cutover |
|---|---:|---|---|
| [`071_chat_and_status.sql`](file:///d:/smart%20learn/BCE/supabase/migrations/071_chat_and_status.sql) (fixed index `L140`) | `5,800` (approx) | `C2F4A0D313619034953F5C71A62EC4215DEF61EEDD2D661712E3B317E1286F8F` | Reference fix (`idx_stories_active` B-tree without `NOW()`) |
| [`pre_082_story_tables_compat.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/pre_082_story_tables_compat.sql) | `2,718` (disk `1-69`) | `107952FD5C4268B182E4B0651458AB91ED23AA075AC2FF9B3235F539AF08D8D2` | Run on Prod **only if** Prod lacks `082` and still has old `072` `story_views`/`story_reactions` |
| [`157_phase1_security_and_audit_logs.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql) | `11,826` (`Batch 4`) | `D2B3BC9C151AAB3A75E2D3DE2EBEFFA760A8047F0645D0D515AB2C406D26B5F1` | **Required on Prod** (enables `institutions` RLS, `message_deliveries` policies, creates `security_audit_logs`) |
| [`158_migration_compatibility_and_hardening.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql) | `5,183` (`Batch 5`) | `02A84C8B2159A632A99B895A4F035CE803436EEB669BF0A65B73152CD8A9284A` | **Required on Prod** (fixes `122` user-deletion bug + removes personal email overrides) |
| [`159_security_advisor_remediation.sql`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) | `8,718` | `A92CB89BEA1CCF8C3E68907F8EA4166F6ED08F88A622DABD61E3D0EA69A77F17` | **Required on Prod** after confirming matching schema/function delta |
| Staging Consolidated Batches `1`–`5` (`scratch/`) | `107,810` / `43,626` / `235,203` / `11,826` / `5,183` | `DB6734...` / `22D2DD...` / `9F7EF0...` / `415BEC...` / `80235E...` | **Staging clean-slate rebuild only — NEVER run Batches `1`–`3` on live Prod** |

