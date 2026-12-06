# SmartLearn — Final Pre-Production Security Findings, OAuth & Migration Risk Report

> **Gate Date:** 2026-12-02  
> **Repository:** `Aditya-Kumar-Sah-CSE/Institute` (`D:\smart learn\BCE`)  
> **Production Baseline:** `main` @ `5657de6181254312cbec1b41f7dfc189bbf951c0` | Supabase `myubfyfnovlvlzvglryv` (**100% UNTOUCHED / INACCESSIBLE**)  
> **Staging Reference:** `deploy/fastapi-staging` @ `b97bd2e25069638f5d0d20381ef51fd04395f183` | Supabase `ggisjcegbcvxwgczwdbd`  
> **Gate Verdict:** **`NO-GO`** *(Blocked by `FAIL` security findings in `protect_profile_fields()`, arbitrary-UUID RLS helpers/`code_arena_can_join_battle`, `is_chat_blocked()`, and `has_batch_access()`; incomplete interactive OAuth consent verification; blocked Production read-only access/backup; and pending owner approvals.)*

---

## PART 1 — Task 1: Migration `159` Security Follow-Up Inspection

All `10` target functions below were audited directly against their SQL definitions, live `ggisjcegbcvxwgczwdbd` `pg_proc.proacl` / `pg_policies` / `information_schema.columns` state, and every TypeScript/Python caller across `BCE/src/` and `BCE/api_fastapi/`.

### Summary Risk Matrix

| # | Target Function(s) | Live Grants (`ggisjcegbcvxwgczwdbd`) | Risk Classification | Actual Risk Severity | Gate Classification |
|---|---|---|---|---|---|
| **1a** | `is_chat_member(uuid, uuid)`, `is_chat_admin(uuid, uuid)` | `PUBLIC`, `anon`, `authenticated`, `service_role` | Relationship/membership enumeration oracle over `/rest/v1/rpc/*` | **HIGH (Data Exposure)** | **`FAIL`** |
| **1b** | `code_arena_is_battle_creator(uuid, uuid)`, `code_arena_is_battle_participant(uuid, uuid)`, `code_arena_is_battle_live_participant(uuid, uuid)` | `anon`, `authenticated`, `service_role` *(087 `REVOKE FROM PUBLIC` left `anon` ACL intact)* | Private battle creator/roster enumeration oracle over `/rest/v1/rpc/*` | **MEDIUM–HIGH (Data Exposure)** | **`FAIL`** |
| **1c** | `code_arena_can_join_battle(uuid, uuid)` | `anon`, `authenticated`, `service_role` | Enumeration oracle **plus** `SELECT ... FOR UPDATE` row lock contention (`VOLATILE` `SECURITY DEFINER`) callable by `anon`/`authenticated` | **HIGH (Lock DoS + Data Exposure)** | **`FAIL`** |
| **2** | `is_chat_blocked(uuid, uuid)` | `authenticated`, `service_role` (`anon` revoked by `159`) | Bypasses `chat_blocks` RLS (`blocker_id/blocked_id = auth.uid()`) to query block status between any two third-party UUIDs | **MEDIUM–HIGH (Privacy / RLS Bypass)** | **`FAIL`** |
| **3** | `get_user_sheet_solved_counts(uuid)` | `authenticated`, `service_role` (`anon` revoked by `159`) | Missing `auth.uid()` check, **though underlying `coding_sheet_*_progress` tables already have `FOR SELECT USING (true)`** | **LOW (Latent RLS Bypass if table RLS tightens)** | **`PASS (Low / Defense-in-Depth Note)`** |
| **4** | `has_batch_access(text)` | `PUBLIC`, `anon`, `authenticated`, `service_role` | Checks `user_role IN ('admin', 'instructor')`, omitting `'super_admin'`, `'superadmin'`, `'developer'`, `'platform_owner'`; returns `NULL` when `graduation_period IS NULL` | **MEDIUM (Authorization Correctness Defect for Super Admin)** | **`FAIL`** |
| **5** | `protect_profile_fields()` | Trigger-only (`svc` + owner after `159`), fired on `UPDATE ON public.profiles` | `Users can update own profile` allows self-`UPDATE` on ALL columns while trigger reverts only `role, xp, level` — allowing **self-unsuspension (`status = 'active'`)**, `coins`, `is_verified`, `institution_id`, `email` tampering; also omits `'super_admin'`/`'developer'` | **CRITICAL (Privilege Escalation + Integrity Bypass)** | **`FAIL`** |

---

### Finding 1 — Six Arbitrary-UUID `SECURITY DEFINER` RLS Helpers

1. **`is_chat_member(p_conversation_id UUID, p_user_id UUID)` & `is_chat_admin(p_conversation_id UUID, p_user_id UUID)`**
   - **Source Location:** [`supabase/migrations/080_fix_chat_recursion_rls.sql#L6-L32`](file:///d:/smart%20learn/BCE/supabase/migrations/080_fix_chat_recursion_rls.sql#L6-L32); `search_path` pinned in [`159#L38,L40`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql#L38).
   - **Current Grants & Execution Privileges:** Live `pg_proc.proacl = {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}` (`anon=true, auth=true, svc=true`).
   - **Actual Callers & Parameters:** Zero TS/Python RPC callers (`test_migration_157_and_rls_security.py` checks SQL only). Invoked exclusively by RLS policies on `chat_members`, `chat_conversations`, `chat_messages` (`080`, `081`), and `message_deliveries` (`157`) — all passing `(conversation_id/id, auth.uid())`, though policies in `080`/`081` specify `roles={public}` (`157` specifies `TO authenticated`).
   - **Exploitability:** **Real Data Exposure (Membership/Admin Social-Graph Oracle).** Any `anon` or `authenticated` client can POST `/rest/v1/rpc/is_chat_member` or `/rest/v1/rpc/is_chat_admin` with arbitrary `(p_conversation_id, p_user_id)` UUIDs to map which users belong to or admin private chat rooms, bypassing `chat_members` RLS (`user_id = auth.uid() OR is_chat_member(conversation_id, auth.uid())`).
   - **Required Remediation:** Move `is_chat_member` / `is_chat_admin` to a non-exposed `internal` schema (or bind strictly `p_user_id = auth.uid()` inside SQL), tighten `080`/`081` chat policies from `roles={public}` to `TO authenticated`, `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon`, and grant `EXECUTE` only via `TO authenticated` if in `public`.

2. **`code_arena_is_battle_creator(UUID, UUID)`, `code_arena_is_battle_participant(UUID, UUID)`, `code_arena_is_battle_live_participant(UUID, UUID)`, `code_arena_can_join_battle(UUID, UUID)`**
   - **Source Location:** [`supabase/migrations/087_fix_code_arena_rls_recursion.sql#L9-L123`](file:///d:/smart%20learn/BCE/supabase/migrations/087_fix_code_arena_rls_recursion.sql#L9-L123); `code_arena_can_join_battle` updated in [`088_code_arena_dynamic_and_team_battles.sql#L54-L112`](file:///d:/smart%20learn/BCE/supabase/migrations/088_code_arena_dynamic_and_team_battles.sql#L54-L112).
   - **Current Grants & Execution Privileges:** Although `087#L115-L118` ran `REVOKE EXECUTE ... FROM PUBLIC`, live `ggisjcegbcvxwgczwdbd` proves Supabase default privileges explicitly assigned `anon=X/postgres` (`proacl = {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}`; **`anon=true, auth=true, svc=true`**).
   - **Actual Callers & Parameters:** Zero TS/Python RPC callers (`test_code_arena_rls.ts:275` logs description only). Invoked solely inside `coding_battles`, `coding_battle_problems`, `coding_battle_participants`, and `coding_submissions` RLS policies (`087`, `088`, `089`), all passing `(battle_id/id, auth.uid())` under `roles={public}`.
   - **Exploitability:** **Real Data Exposure + Lock Contention DoS.**
     - First three leak whether any arbitrary `user_uuid`/`student_uuid` created or joined any private/scheduled `battle_uuid`.
     - `code_arena_can_join_battle(battle_uuid, student_uuid)` is `VOLATILE` and executes `PERFORM 1 FROM public.coding_battles WHERE id = battle_uuid FOR UPDATE;` ([`088#L79`](file:///d:/smart%20learn/BCE/supabase/migrations/088_code_arena_dynamic_and_team_battles.sql#L79)) — letting **`anon` or `authenticated`** callers trigger `FOR UPDATE` row locks on battle rows over `/rest/v1/rpc/code_arena_can_join_battle` while probing batch visibility.
   - **Required Remediation:** Move these 4 helpers into a non-PostgREST `internal` schema (or bind `user_uuid = auth.uid()` / `student_uuid = auth.uid()` and drop `FOR UPDATE` from standalone RPC paths), update `087`/`088`/`089` battle policies to `TO authenticated`, and `REVOKE ALL ... FROM PUBLIC, anon`.

- **Regression Tests (for Findings 1a–1c):** Assert `anon` calling `/rest/v1/rpc/is_chat_member`, `is_chat_admin`, and `code_arena_*` returns HTTP `401`/`403` (`insufficient_privilege` `42501`); assert `authenticated` user A calling with user B's UUID returns `false` / raises `42501`; assert RLS `SELECT` on `chat_conversations`, `chat_messages`, `coding_battles`, and `coding_battle_participants` succeeds cleanly for genuine members and returns `0` rows for non-members and `anon`.

---

### Finding 2 — `is_chat_blocked(user1 UUID, user2 UUID)`

- **Source Location:** [`supabase/migrations/126_chat_blocks_and_deletes.sql#L38-L49`](file:///d:/smart%20learn/BCE/supabase/migrations/126_chat_blocks_and_deletes.sql#L38-L49); pinned/restricted in [`159#L39,L117-L118`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql#L39).
- **Current Grants & Execution Privileges:** `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}` (`anon=false, auth=true, svc=true`).
- **Actual Callers & Parameters:** [`src/features/chat/actions/chat.ts#L48-L51`](file:///d:/smart%20learn/BCE/src/features/chat/actions/chat.ts#L48-L51) and [`chat.ts#L123-L126`](file:///d:/smart%20learn/BCE/src/features/chat/actions/chat.ts#L123-L126) — always pass `user1: userData.user.id` (caller's verified auth ID) and `user2: targetUserId / peer.user_id`.
- **Exploitability:** **Real Authorization / Privacy Bypass.** `chat_blocks` table RLS ([`126#L13-L14`](file:///d:/smart%20learn/BCE/supabase/migrations/126_chat_blocks_and_deletes.sql#L13-L14)) restricts direct reads to `auth.uid() = blocker_id OR auth.uid() = blocked_id`, but `is_chat_blocked(user1, user2)` runs `SECURITY DEFINER` without checking `auth.uid()`. Any authenticated student can call `/rest/v1/rpc/is_chat_blocked` passing `(userA_uuid, userB_uuid)` to learn whether two third-party students blocked one another.
- **Required Remediation:** Update `is_chat_blocked(user1 uuid, user2 uuid)` to enforce `IF auth.uid() IS NOT NULL AND auth.uid() <> user1 AND auth.uid() <> user2 THEN RAISE EXCEPTION 'forbidden'; END IF;` (or switch `is_chat_blocked` from `SECURITY DEFINER` to `SECURITY INVOKER` since `chat_blocks` SELECT policy already allows `auth.uid() = blocker_id OR auth.uid() = blocked_id` — actually **note carefully**: switching `is_chat_blocked` to check `auth.uid() IN (user1, user2)` when invoked by `authenticated`, while still allowing `service_role` / null-JWT internal calls if any, preserves all app behavior cleanly!).
- **Regression Test:** User A calling `is_chat_blocked(userB, userC)` as `authenticated` fails with `insufficient_privilege` / exception; User A calling `is_chat_blocked(userA, userB)` returns `true`/`false` matching `chat_blocks`; `anon` raises `42501`.

---

### Finding 3 — `get_user_sheet_solved_counts(p_user_id UUID)`

- **Source Location:** [`supabase/migrations/152_scalability_indexes_and_leaderboard_rpcs.sql#L234-L278`](file:///d:/smart%20learn/BCE/supabase/migrations/152_scalability_indexes_and_leaderboard_rpcs.sql#L234-L278); restricted in [`159#L114-L115`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql#L114-L115).
- **Current Grants & Execution Privileges:** `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}` (`anon=false, auth=true, svc=true`; **`search_path = public`**, note `pg_catalog` wasn't added in `152` because `proconfig` was non-null so `0011` advisor skipped it).
- **Actual Callers & Parameters:** [`src/app/(dashboard)/code-arena/sheets/page.tsx#L22`](file:///d:/smart%20learn/BCE/src/app/(dashboard)/code-arena/sheets/page.tsx#L22) passes `{ p_user_id: user.id }`.
- **Exploitability:** **Low Current Risk (Intentional Public Progress Schema), Latent Defense-in-Depth Gap.** Live policies on `coding_sheet_sql_progress`, `coding_sheet_roadmap_progress`, `coding_sheet_aptitude_progress`, and `coding_sheet_tcs_progress` ([`145#L88`](file:///d:/smart%20learn/BCE/supabase/migrations/145_tcs_sql_mastery_sheet.sql#L88), [`146#L127`](file:///d:/smart%20learn/BCE/supabase/migrations/146_dsa_roadmap_sheet.sql#L127), [`149#L107`](file:///d:/smart%20learn/BCE/supabase/migrations/149_aptitude_mastery_sheet.sql#L107), [`150#L177`](file:///d:/smart%20learn/BCE/supabase/migrations/150_tcs_complete_prep_sheet.sql#L177)) are **`FOR SELECT USING (true)`** (`"* progress readable for stats"`). Thus calling `get_user_sheet_solved_counts(other_user_id)` exposes nothing beyond what table `SELECT` already permits today, though it should enforce `WHERE user_id = auth.uid()` (or convert to `SECURITY INVOKER`) and pin `search_path = public, pg_catalog`.
- **Required Remediation (Non-Blocking Hardening):** Add `AND p_user_id = auth.uid()` guard when `auth.uid() IS NOT NULL` (or read `auth.uid()` directly alongside `sheets/page.tsx` keeping caller signature) and set `SET search_path = public, pg_catalog`.
- **Regression Test:** Authenticated user calling `get_user_sheet_solved_counts(auth.uid())` returns own per-sheet counts; passing another user's UUID returns empty / forbidden once hardened.

---

### Finding 4 — `has_batch_access(target_batch TEXT)`

- **Source Location:** [`supabase/migrations/031_doubts_system.sql#L27-L43`](file:///d:/smart%20learn/BCE/supabase/migrations/031_doubts_system.sql#L27-L43); `search_path` pinned in [`159#L36`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql#L36).
- **Current Grants & Execution Privileges:** `{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}` (`anon=true, auth=true, svc=true`).
- **Actual Callers & Parameters:** Zero TS/Python RPC callers. Invoked inside RLS policies (`roles={public}`) on `doubts`, `doubt_replies` (`031`), `doubt_views`, `doubt_tags` (`034`), `doubt_likes` (`041`), and `doubts` (`050`), passing table column `batch`.
- **Exploitability:** **Real Correctness & Authorization Defect (Denies `super_admin` / `developer`).**
  - Line [`031#L37`](file:///d:/smart%20learn/BCE/supabase/migrations/031_doubts_system.sql#L37) only allows `IF user_role IN ('admin', 'instructor') THEN RETURN TRUE; END IF;`. Accounts with `role` in `('super_admin', 'superadmin', 'developer', 'platform_owner', 'root_admin')` fall through to `RETURN user_batch = target_batch;`, denying access whenever their `graduation_period` is `NULL` or differs from a student's `batch`!
  - Furthermore, when `user_batch` (`graduation_period`) is `NULL` (`031#L41`), `user_batch = target_batch` evaluates to **`NULL`** instead of `FALSE` (non-leaking in RLS `USING`, but unclean in direct boolean expressions).
  - RPC exposure risk is low because it uses `auth.uid()` (not caller-supplied `user_id`), and `anon` yields `NULL` (`false` in RLS). However, coupled with Finding 5 (`graduation_period` self-editable via `Users can update own profile`), any student changing their own `graduation_period` can view/post in another batch's doubts!
- **Required Remediation:** Expand role bypass to `lower(trim(COALESCE(user_role, ''))) IN ('admin', 'instructor', 'developer', 'super_admin', 'superadmin', 'platform_owner', 'root_admin') AND COALESCE(user_status, 'active') = 'active'`, return `COALESCE(user_batch = target_batch, FALSE)`, and move doubt policies to `TO authenticated` (or restrict `anon` execute once policies are `TO authenticated`).
- **Regression Test:** Verify `has_batch_access('2026')` returns `true` for `super_admin` with `graduation_period IS NULL`, `false` for `anon`, `false` (not `NULL`) for student with `graduation_period IS NULL`, and `false` for suspended staff.

---

### Finding 5 — `protect_profile_fields()` (CRITICAL PRIVILEGE ESCALATION & DATA INTEGRITY GAP)

- **Source Location:** [`supabase/migrations/012_security_triggers.sql#L6-L24`](file:///d:/smart%20learn/BCE/supabase/migrations/012_security_triggers.sql#L6-L24); RLS policy [`002_rls_policies.sql#L34`](file:///d:/smart%20learn/BCE/supabase/migrations/002_rls_policies.sql#L34); `search_path` + execute revoke in [`159#L48,L73`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql#L48).
- **Current Grants & Execution Privileges:** Trigger function ACL `{postgres=X/postgres,service_role=X/postgres}` (`anon=false, auth=false, svc=true`); executes as `postgres` (`SECURITY DEFINER`) `BEFORE UPDATE ON public.profiles`.
- **Actual Callers & Parameters:** Fired on every `profiles` `UPDATE`:
  - Admin/server updates via `createAdminClient()` in `adminActions.ts`, `admin/users/[id]/route.ts`, `super-admin/users/route.ts`, `instructor-actions.ts`, `auth.ts` (`awardXP`, `signIn` primary), `gamification.ts`, `session/submit/route.ts`, `store/route.ts`.
  - **User-session client updates (`createClient()`):** [`profile/actions.ts#L26`](file:///d:/smart%20learn/BCE/src/app/(dashboard)/profile/actions.ts#L26) (`name`, `institute_id`, `graduation_period`, `college_name`), [`profile/profile.ts`](file:///d:/smart%20learn/BCE/src/features/profile/actions/profile.ts) (`qualifications`, `work_experience`, `skills`, `interests`, `external_certificates`), `auth.ts` (`avatar_url`, `linkedin_url`, `social_links`, `updateAcademicInfo`, `updateProfessionalInfo`), `admission/actions.ts` (`admission_filled`), plus **`is_verified`/`last_login_at` in `auth.ts:239` (fallback), `callback/route.ts:45,56`, and `verify-email/page.tsx:102`**.
- **Exploitability:** **CRITICAL REAL PRIVILEGE ESCALATION & ACCOUNT INTEGRITY BYPASS.**
  1. `"Users can update own profile"` ([`002#L34`](file:///d:/smart%20learn/BCE/supabase/migrations/002_rls_policies.sql#L34)) grants `FOR UPDATE USING (auth.uid() = id)` with **no column restrictions**.
  2. `protect_profile_fields()` only resets `NEW.role`, `NEW.xp`, and `NEW.level`. Any authenticated user calling PostgREST `PATCH /rest/v1/profiles?id=eq.<own_uuid>` with their normal Supabase JWT can arbitrarily self-modify ALL other security-sensitive columns on `profiles` (`30` live columns verified on staging):
     - **`status`** (`'active'`, `'pending'`, `'rejected'`, `'suspended'`): A **suspended or pending instructor/admin** can `PATCH status = 'active'` and immediately satisfy `can_create_learning_content()`, `code_arena_is_instructor()`, and `institutions` policies!
     - **`coins`**: Any student can set `coins = 999999` and buy store rewards directly!
     - **`is_verified`, `last_login_at`, `streak_days`, `total_active_days`, `last_active_at`**: Any student can forge verified leaderboard status and activity metrics.
     - **`institution_id`, `instructor_id`, `email`**: Any user can change their tenant link (`institution_id`) or spoof `profiles.email` away from `auth.users.email`.
  3. **Admin role check bug:** [`012#L11`](file:///d:/smart%20learn/BCE/supabase/migrations/012_security_triggers.sql#L11) checks `role = 'admin'` only, omitting `'super_admin'`, `'superadmin'`, `'developer'`, `'platform_owner'`. (Currently masked only because `adminActions.ts` / `super-admin/users` use `createAdminClient()` where `auth.role() = 'service_role'`.)
  4. **Compatibility Prerequisite Before Hardening:** Before adding `is_verified` and `last_login_at` to `protect_profile_fields()`, update [`callback/route.ts#L45,56`](file:///d:/smart%20learn/BCE/src/app/api/auth/callback/route.ts#L45), [`verify-email/page.tsx#L102`](file:///d:/smart%20learn/BCE/src/app/(auth)/verify-email/page.tsx#L102), and [`auth.ts#L239`](file:///d:/smart%20learn/BCE/src/features/auth/actions/auth.ts#L239) to use `createAdminClient()` (or rely on `handle_auth_user_update()` trigger `122`), and update `admission/actions.ts#L35` (`admission_filled`) if locked.
- **Required Remediation (Migration `160` Before Prod Cutover):**
  - Update `protect_profile_fields()` so when `auth.role() = 'authenticated'` (non-service-role) and actor is not active admin/super_admin/developer: preserve `OLD.role`, `OLD.xp`, `OLD.level`, **`OLD.status`**, **`OLD.coins`**, **`OLD.is_verified`**, **`OLD.last_login_at`**, **`OLD.streak_days`**, **`OLD.total_active_days`**, **`OLD.last_active_at`**, **`OLD.institution_id`**, **`OLD.instructor_id`**, **`OLD.email`** (or fail loudly with `RAISE EXCEPTION` if non-admin tries to mutate protected columns — note keeping silent revert or raising error must match UI callers). Note: `is_admin` check in `protect_profile_fields()` must verify `lower(trim(role)) IN ('admin', 'super_admin', 'superadmin', 'developer', 'platform_owner') AND COALESCE(status, 'active') = 'active'`.
- **Regression Tests:**
  - Suspended `instructor` attempting `PATCH /rest/v1/profiles` to set `status = 'active'` retains `status = 'suspended'` (or raises `42501`/`P0001`).
  - Student attempting `PATCH` on `coins=999999`, `is_verified=true`, `role='super_admin'`, `xp=9999`, `institution_id=<other>` fails to alter any protected field while legitimate edits (`name`, `skills`, `graduation_period`) continue succeeding.

---

## PART 2 — Task 2: Google OAuth & Drive OAuth Status and Verification Procedure

### 2.1 Inspected Staging OAuth State & Honest Verification Status
- **Verified Automated Evidence on Staging (`ggisjcegbcvxwgczwdbd`):**
  - Supabase Auth Google provider is enabled (`google: true`, `email: true`, `mailer_autoconfirm: false` verified during staging setup; note direct unauthenticated `/auth/v1/settings` curl now requires Supabase `apikey` header).
  - `/auth/v1/authorize?provider=google` previously verified HTTP `302` redirect to `accounts.google.com` with staging GCP client (`SmartLearn Staging`) and `https://ggisjcegbcvxwgczwdbd.supabase.co/auth/v1/callback`.
  - Authenticated Next.js Preview `/api/auth/google-drive/connect` verified HTTP `307` redirect to `accounts.google.com` with scope `drive.file email profile`, `access_type=offline&prompt=consent`, HTTP-only `gdrive_oauth_state` (`SameSite=lax`), and staging `GOOGLE_REDIRECT_URI` (`/api/auth/google-drive/callback`).
- **Code Inspection Findings (Observed Today):**
  1. **No Google Sign-In UI Trigger Exists in Login/Signup Forms:** Neither [`LoginForm.tsx`](file:///d:/smart%20learn/BCE/src/features/auth/components/LoginForm.tsx#L1-L271) nor [`SignupForm.tsx`](file:///d:/smart%20learn/BCE/src/features/auth/components/SignupForm.tsx#L155-L212) renders a Google Sign-In button (`signInWithOAuth({ provider: 'google' })` appears **`0`** times in `BCE/src/`). Only direct Supabase `/auth/v1/authorize?provider=google` -> [`/api/auth/callback/route.ts`](file:///d:/smart%20learn/BCE/src/app/api/auth/callback/route.ts) handles Supabase OAuth code exchange; interactive Drive connection is wired via [`StorageUsageIndicator.tsx#L456`](file:///d:/smart%20learn/BCE/src/components/shared/StorageUsageIndicator.tsx#L456) -> [`/api/auth/google-drive/connect`](file:///d:/smart%20learn/BCE/src/app/api/auth/google-drive/connect/route.ts).
  2. **Refresh Token & Revocation Handling ([`google-drive.ts#L114-L170`](file:///d:/smart%20learn/BCE/src/features/profile/actions/google-drive.ts#L114-L170)):** Auto-refresh triggers `<120s` before `expires_at`; if `refresh_token` is revoked (`invalid_grant`), Google returns `400`, `refreshGoogleDriveToken()` returns `null`, and `/api/drive/upload/resumable` / `/api/drive/files/[fileId]` return `401`. Also [`getGoogleDriveStatus()`](file:///d:/smart%20learn/BCE/src/features/profile/actions/google-drive.ts#L248) checks `profile?.role !== 'admin'` (omitting `'super_admin'`) for cross-user status reads.
  3. **OAuth Consent Status:** **`NOT FULLY VERIFIED` (`REQUIRES OWNER APPROVAL / INTERACTIVE RUN`)**. A real interactive Google user consent grant, callback token storage in `user_google_drive_tokens`, and token refresh cycle have **NOT** been executed end-to-end yet. Full OAuth verification is explicitly **NOT claimed**.

### 2.2 Safe Interactive Verification Procedure (Staging Only — Using `adityakumarsah8709@gmail.com` Test User)

> **Prerequisites:** Vercel Preview URL with `_vercel_share` bypass, Google test account `adityakumarsah8709@gmail.com` listed under GCP `SmartLearn Staging` OAuth Testing users, and temporary staging account or test Google account cleanup plan afterward.

1. **Google Sign-In & Auth Callback Check (`/api/auth/callback`):**
   - Navigate in an authenticated Preview browser session to `https://ggisjcegbcvxwgczwdbd.supabase.co/auth/v1/authorize?provider=google&redirect_to=https://<preview-host>/api/auth/callback?next=/dashboard` (and record whether UI Google login button should be added to `LoginForm.tsx` or kept backend/future-only).
   - Sign in as GCP Test User `adityakumarsah8709@gmail.com` and approve Google consent.
   - **Assert:** Redirects cleanly to `/api/auth/callback?code=...` -> exchanges PKCE/auth code for Supabase session cookies -> sets `profiles.is_verified = true` -> lands on `/dashboard` (`HTTP 200`, matching user profile).
2. **Session Persistence & Clean Logout Check ([`middleware.ts`](file:///d:/smart%20learn/BCE/src/lib/supabase/middleware.ts) & [`AuthChangeHandler.tsx`](file:///d:/smart%20learn/BCE/src/components/AuthChangeHandler.tsx)):**
   - Hard-reload `/dashboard` and navigate to `/profile` and `/settings/ai-agent`; confirm session cookies persist across SSR navigation and protected API routes (`/api/v1/platform/me`) return `200`.
   - Click Sign Out (`SIGNED_OUT` event); confirm IndexedDB offline store and `sb-` / `supabase-` `localStorage`/`sessionStorage` keys are cleared (`AuthChangeHandler.tsx#L121-L152`) and reload of `/dashboard` redirects `307 -> /login`.
3. **Google Drive Consent & Callback Check (`/api/auth/google-drive/connect` -> `/callback`):**
   - Log back into Staging Preview, open `/settings/ai-agent` (or `/profile`), click `"Connect Google Drive"` (`/api/auth/google-drive/connect`).
   - Confirm browser reaches `accounts.google.com` showing `SmartLearn Staging` consent for `https://www.googleapis.com/auth/drive.file` (`access_type=offline&prompt=consent`) and redirects back to `/api/auth/google-drive/callback`.
   - **Assert:** `user_google_drive_tokens` row created with non-null `access_token`, `refresh_token`, `root_folder_id` (`Smart Learn/` folder visible in Google Drive), nested `subfolders`, and redirect to `/settings/ai-agent?drive_connected=true` with quota UI populated.
4. **Token Refresh & Failure Handling Verification:**
   - **Token Refresh:** Temporarily set `expires_at = NOW() - INTERVAL '5 minutes'` on the staging test row in `user_google_drive_tokens`; trigger `/api/drive/upload/resumable` (`initiate`) or reload Drive quota -> **Assert** `refreshGoogleDriveToken()` updates `access_token` and extends `expires_at` (`~+3600s`) without requiring re-consent.
   - **CSRF / State Failure:** Hit `/api/auth/google-drive/callback?code=fake&state=wrong` -> **Assert** redirects cleanly to `?drive_error=invalid_state` and deletes OAuth state cookies (`google-drive/callback/route.ts#L62-L67`).
   - **User-Denied Consent / Revoked Refresh Token:** Click Cancel on Google consent (`?error=access_denied`) -> **Assert** `?drive_error=invalid_state`. Revoke app access at `myaccount.google.com/permissions`, trigger upload/status -> **Assert** honest `401`/`disconnected` error (no unhandled `500`), then click `"Disconnect Google Drive"` (`disconnectGoogleDrive()`) and remove test staging user/row cleanly.

---

## PART 3 — Task 3: Production Access & Backup Status (`myubfyfnovlvlzvglryv`)

- **Recheck Result (`2026-12-02T11:23–11:24 IST`):**
  1. `list_plugin_accounts()`: `supabase_mcp` and `vercel-plugin_vercel` are both disconnected/awaiting user sign-in (`No installed plugins declare account sign-ins`).
  2. Live Chrome recheck of `https://supabase.com/dashboard/project/myubfyfnovlvlzvglryv`: redirected to `/dashboard/organizations` showing `Aditya-Kumar-Sah-CSE's Org` (`3` projects) and **`"You do not have access to this project"`**.
  3. **Production Status:** **`BLOCKED`** — zero SQL queries, schema changes, API mutations, migrations, secret rotations, or Vercel/Render Production deployments attempted.

- **Clear Separation of Requested Privileges for Production Project Owner:**

| Privilege Tier | Purpose | Recommended Exact Scope | Can Execute Backups? | Can Alter Prod? |
|---|---|---|---|---|
| **1. Read-Only Schema & Advisor Audit Access (First Gate)** | Compare live `myubfyfnovlvlzvglryv` tables (`106`+), `pg_proc`, `pg_policies`, `pg_trigger`, `storage.buckets`, aggregate `auth.users` counts, and Supabase Security Advisors against staging `001`–`159`. | **Option A:** Supabase Dashboard Org invite with **Read-Only** role on `myubfyfnovlvlzvglryv`. <br>**Option B:** Custom Postgres audit role with `USAGE` on `public`/`storage`/`auth` and `SELECT` on catalog/metadata views (`information_schema.*`, `pg_tables`, `pg_proc`, `pg_policies`, `pg_trigger`, `pg_indexes`, `pg_constraint`, `storage.buckets`) — **excluding PII & `auth.users.encrypted_password`**. | **No** (Dashboard Read-Only / catalog role cannot export PII/auth dumps safely). | **No** |
| **2. Pre-Cutover Backup Privilege (Second Gate — Owner Only or Maintenance Operator)** | Capture full logical `pg_dump -Fc` (`public`, `auth`, `storage`), verify PITR snapshot ID, and export non-empty `storage.objects` binaries into off-repo encrypted vault, followed by clean-room scratch restore test. | **Supabase Organization Owner / Admin** running `pg_dump` over direct session connection (`:5432`, NOT `:6543`) + Storage export (requires `SELECT` across all schemas/rows). | **Yes** | Not required for audit; dump is read-only. |
| **3. Cutover Execution Privilege (Final Gate — Explicit Maintenance Window Only)** | Execute verified delta SQL (`157`, `158`, `159`, `160` fix + missing schema deltas), promote `main`, deploy Render Production `:6543` & Vercel Production `FASTAPI_BACKEND_URL`. | **Organization Owner / Admin** with explicit written Go sign-off after Steps 1–2 pass. | Yes | **Yes (Held Blocked)** |

- **Backup & Restore Execution Status:** **`BLOCKED`** until Tier 1 read-only audit and Tier 2 backup authorization are granted by the Production project owner (full procedures remain staged in [`PRODUCTION_BACKUP_AND_RESTORE_PLAN.md`](file:///d:/smart%20learn/BCE/PRODUCTION_BACKUP_AND_RESTORE_PLAN.md)).

---

## PART 4 — Task 4: Complete Migration `001`–`159` Risk Matrix vs. Production Baseline

Documented Production baseline (`myubfyfnovlvlzvglryv` per [`SMARTLEARN_MIGRATION_AUDIT.md`](file:///d:/smart%20learn/BCE/SMARTLEARN_MIGRATION_AUDIT.md)): **`106` public tables (`50` non-empty)**, **`31` real users/profiles**, **`31` triggers**, **`295` RLS policies across `104` tables**, **`institutions` RLS `false`**, **`message_deliveries` `0` policies**. **Never replay consolidated Staging Batches `1`–`3` (`001`–`156`) onto live Production.**

| Hazard Category | Exact Migration File(s) & Lines | SQL Operation / Structure | Production Impact & Existing Data Affected | Batch Replay Verdict |
|---|---|---|---|---|
| **CASCADE Table Drops (Critical Data Wipe)** | [`072_advanced_chat_system.sql#L5-L9`](file:///d:/smart%20learn/BCE/supabase/migrations/072_advanced_chat_system.sql#L5-L9) | `DROP TABLE IF EXISTS story_likes, hall_of_fame_stories, chat_messages, chat_participants, chats CASCADE;` | Destroys **all live `chat_messages`, `chat_participants`, `hall_of_fame_stories`, `story_likes` rows & FK dependents** if replayed on Prod. | **NEVER REPLAY** |
| **Conditional Story Table Drop/Archive** | [`pre_082_story_tables_compat.sql#L56`](file:///d:/smart%20learn/BCE/supabase/proposed/pre_082_story_tables_compat.sql#L56) | `DROP TABLE public.%I` (if `story_item_id` missing AND `0` rows) or `RENAME TO legacy_*_pre_082` | Protects non-empty legacy `story_views`/`story_reactions` by archiving instead of dropping; run **only if** Prod lacks `082` schema. | Run conditionally only if live audit shows old `072` schema |
| **Full-Table `DELETE` — Badges Catalog** | [`025#L8`](file:///d:/smart%20learn/BCE/supabase/migrations/025_realistic_badges.sql#L8), [`114#L8`](file:///d:/smart%20learn/BCE/supabase/migrations/114_coder_badges.sql#L8), [`115#L5`](file:///d:/smart%20learn/BCE/supabase/migrations/115_fix_badges.sql#L5), [`116#L18`](file:///d:/smart%20learn/BCE/supabase/migrations/116_restore_all_70_plus_badges_and_evaluation.sql#L18) | `DELETE FROM [public.]badges;` | Wipes live `badges` catalog (and `user_badges` if FK cascades or orphans badge IDs across `50` non-empty Prod tables). | **NEVER REPLAY** if `badges`/`user_badges` already exist |
| **Full-Table `DELETE` — Monthly Rewards** | [`043#L37`](file:///d:/smart%20learn/BCE/supabase/migrations/043_fix_monthly_rewards.sql#L37), [`044#L38`](file:///d:/smart%20learn/BCE/supabase/migrations/044_fix_monthly_rewards_global.sql#L38), [`045#L34`](file:///d:/smart%20learn/BCE/supabase/migrations/045_fix_monthly_rewards_date.sql#L34), [`113#L105`](file:///d:/smart%20learn/BCE/supabase/migrations/113_monthly_coding_ranking.sql#L105) | `DELETE FROM monthly_rewards [WHERE ...];` | Erases historical earned monthly winner records; `113` also had hardcoded personal email override. Replaced safely by [`158#L41-L75`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql#L41-L75). | **NEVER REPLAY**; apply `158` instead |
| **Destructive `auth.users` Deletion Bug** | [`122#L60-L75`](file:///d:/smart%20learn/BCE/supabase/migrations/122_fix_verified_users_leaderboard.sql#L60-L75) vs [`158#L14-L38`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql#L14-L38) | `122`: `WHERE created_at < NOW() - '48h' AND (email_confirmed_at IS NULL OR last_sign_in_at IS NULL)` -> `DELETE FROM auth.users` | **CRITICAL:** `OR` clause would delete **existing verified Prod users (`31` accounts) & admins** who have `last_sign_in_at IS NULL`, triggering **`ON DELETE CASCADE`** across `profiles`, `user_google_drive_tokens`, `user_drive_files`, `doubts`, `doubt_replies`, `doubt_likes`, `student_goals`, `goal_sessions`, `daily_coding_activity`, `daily_routines`, `agent_memories`, `agent_reminders`! | **Apply `158` FIRST** before enabling `/api/cron/cleanup-pending-users` |
| **Age-Based / Type-Based Prune Deletes** | [`011#L6,10,32,33`](file:///d:/smart%20learn/BCE/supabase/migrations/011_prune_old_data.sql), [`047#L20`](file:///d:/smart%20learn/BCE/supabase/migrations/047_migrate_feedbacks_to_notifications.sql#L20), [`073#L73`](file:///d:/smart%20learn/BCE/supabase/migrations/073_add_image_to_stories.sql#L73) | `DELETE FROM feedbacks / notices / hall_of_fame` | Purges feedbacks/notices >10d old, notification feedbacks, or expired `hall_of_fame` rows. | Do not replay without retention approval |
| **`auth.users` / `profiles` Cascade Dependencies** | `001`, `028`, `031`, `041`, `112`, `115`, `135` (`auth.users` FKs); courses/notices/polls (`profiles` FKs) | `ON DELETE CASCADE` on `profiles`, Drive tokens/files, doubts, goals, routines, agent memory, `course_instructors`, `course_notices`, `course_polls` | Proven live on staging: deleting even 1 `auth.users` row cascades through `profiles` and wipes dependent instructor/notice/poll records! | Protect all `31` `auth.users` rows strictly |
| **Duplicate & Skipped Numeric Prefixes** | **Skipped (`9`):** `004,039,065–069,140,141` <br>**Duplicate Pairs (`10`):** `028`, `072` (`ephemeral` -> `advanced_chat`), `074`, `079`, `083`, `105`, `115` -> `116` (both `115` before both `116`), `132`, `134` | Out-of-order filenames collide or re-create dropped tables (`072`) / missing columns (`115`/`116`). | Unordered replay breaks `072`/`116` schemas; already ordered properly only inside staging clean-slate batches. | Do not run raw folder glob on Prod |
| **PostgreSQL 17 Immutability Error (`071`)** | [`071_chat_and_status.sql#L140`](file:///d:/smart%20learn/BCE/supabase/migrations/071_chat_and_status.sql#L140) | Fixed: `CREATE INDEX idx_stories_active ON hall_of_fame_stories(expires_at);` | Unpatched `WHERE expires_at > NOW()` fails with `42P17` on PG 17 (if `hall_of_fame_stories` still exists prior to `072`). | Use patched `071` if needed |
| **Unguarded DDL Re-Run Collisions** | `001`–`156` (`31` unguarded `CREATE TABLE`, `22` `CREATE INDEX`, `19` `ADD COLUMN`, `31` `CREATE TRIGGER`, `420` `CREATE POLICY`) | Missing `IF NOT EXISTS` / duplicate names; `TRUNCATE`/`REVOKE TRUNCATE` only in `157` (`L24, L134` grant revokes) | Fails immediately against existing `106` Prod tables. | **NEVER REPLAY Batches `1`–`3` on Prod** |
| **Idempotent Incremental Hardening Set** | [`157`](file:///d:/smart%20learn/BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql), [`158`](file:///d:/smart%20learn/BCE/supabase/proposed/158_migration_compatibility_and_hardening.sql), [`159`](file:///d:/smart%20learn/BCE/supabase/proposed/159_security_advisor_remediation.sql) + proposed `160` | Enables `institutions` RLS + `message_deliveries` policies + `security_audit_logs`; hardens `122`/`113`/`151` + `search_path`/`SECURITY DEFINER` ACLs | Zero table/data wipes; additive/remediative (`159` requires confirming exact function signatures on Prod first). | **Authorized Cutover Set** (after audit + backup + dry-run + `160` security fix) |

---

## PART 5 — Final Readiness Verdict

**Verdict: `NO-GO`** *(for Production cutover at this time).*

Before re-evaluating for Go/No-Go, complete:
1. **Task 1 Security Remediation (`160`):** Harden `protect_profile_fields()` (lock `status`, `coins`, `is_verified`, `last_login_at`, `streak_days`, `total_active_days`, `last_active_at`, `institution_id`, `instructor_id`, `email`, and multi-admin roles `'super_admin'`/`'developer'`, updating `callback/route.ts`, `verify-email/page.tsx`, `auth.ts` admin clients cleanly), lock down the `6` arbitrary-UUID RLS helpers (`internal` schema / `auth.uid()` binding / `TO authenticated` + remove `anon` `FOR UPDATE`), enforce `auth.uid()` inside `is_chat_blocked()` (and defense-in-depth on `get_user_sheet_solved_counts()`), and fix `has_batch_access()` missing `'super_admin'`/`'developer'` roles.
2. **Task 2 Interactive OAuth Consent Verification:** Complete the interactive Staging Google OAuth & Drive consent + token-refresh smoke test cleanly (and decide whether to surface a Google Sign-In button on `LoginForm`/`SignupForm`).
3. **Task 3 & 4 Production Access, Backup & Delta Audit:** Obtain Tier 1/2 access to `myubfyfnovlvlzvglryv`, export full `pg_dump` + storage backup, pass clean-room restore + SQL dry-run, and obtain all explicit owner approvals in [`FINAL_RELEASE_CHECKLIST.md`](file:///d:/smart%20learn/BCE/FINAL_RELEASE_CHECKLIST.md).

