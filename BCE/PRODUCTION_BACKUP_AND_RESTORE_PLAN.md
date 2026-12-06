# SmartLearn — Production Access, Backup & Restoration Plan (`myubfyfnovlvlzvglryv`)

> **Target Project:** Production Supabase `myubfyfnovlvlzvglryv`  
> **Staging Isolation Verified:** `ggisjcegbcvxwgczwdbd` (`project-staging` under `Aditya-Kumar-Sah-CSE's Org` `bkjiwghxcumodqcbqsyo`)  
> **Current Status:** **`BLOCKED — NO ACCESS TO myubfyfnovlvlzvglryv`**. Production database, Auth users, and Storage remain **100% untouched**.

---

## 1. Access Investigation & Exact Owner Access Request

### 1.1 Observed Access Blockers
- **Authenticated MCP (`supabase_mcp`):** `list_plugin_accounts()` reports no declared active account sign-ins; `supabase_mcp` returns `Unauthorized` / `-32600` permission denied.
- **Authenticated Chrome Dashboard (`Aditya-Kumar-Sah-CSE's Org` `bkjiwghxcumodqcbqsyo`):** Contains only `Portfolio`, `project-staging` (`ggisjcegbcvxwgczwdbd`), and `Saarthi`. Opening `https://supabase.com/dashboard/project/myubfyfnovlvlzvglryv` renders **`"You do not have access to this project"`**.
- **Local Environment Security Boundary:** Local `BCE/.env` (gitignored) points to `myubfyfnovlvlzvglryv`, and several tracked legacy scripts contain old hardcoded tokens; automated tools strictly avoided touching `myubfyfnovlvlzvglryv` over `.env` without explicit Production authorization and pre-backup.

### 1.2 Exact Read-Only Access Request to Send the Production Project Owner
> **Subject:** Read-Only Schema Audit & Pre-Cutover Backup Request for Production Supabase `myubfyfnovlvlzvglryv`  
> **Scope:** Read-only metadata inspection first; **zero SQL writes** until backup verification & migration compatibility sign-off are complete.  
> **Option A — Supabase Dashboard Read-Only / Developer Invite (Preferred for UI Advisors + Backups):**  
> Invite the release operator account to the Supabase organization owning `myubfyfnovlvlzvglryv` with **Read-Only** (for initial audit + Security Advisors) or trigger an **Organization Owner** backup export (`pg_dump` / Dashboard Download Backup) and share read-only schema/advisor exports. *(Note: full `pg_dump` and SQL DDL execution later during cutover require Owner/Admin or direct `postgres` connection over Supavisor/direct host during the approved maintenance window.)*  
> **Option B — Least-Privilege Read-Only Postgres Audit Role (Schema/Metadata Only, Zero PII Access):**  
> If granting Dashboard access is restricted, provision a time-bound Postgres role limited to schema/catalog metadata and table row counts (`USAGE` on `public`/`storage`/`auth`, `SELECT` on `information_schema.*`, `pg_catalog.pg_tables`, `pg_proc`, `pg_policies`, `pg_trigger`, `pg_indexes`, `pg_class`, `pg_namespace`, `pg_constraint`, `supabase_migrations.schema_migrations` if present, `storage.buckets`), without granting bulk `SELECT` on sensitive user columns (`auth.users.encrypted_password`, PII tables) unless needed exclusively for the owner-run `pg_dump` backup.

---

## 2. Read-Only Production Schema Audit Procedure

Run the following non-destructive read-only queries on `myubfyfnovlvlzvglryv` **before** planning any Production DDL:

1. **Migration History & Table Inventory:**
   ```sql
   SELECT tablename, rowsecurity
   FROM pg_tables
   WHERE schemaname = 'public'
   ORDER BY tablename;
   ```
   Also check if `supabase_migrations.schema_migrations` exists (`SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;`). Compare exact `106`+ table names against Staging's `112` tables (`institutions`, `message_deliveries`, `security_audit_logs`, `course_mcqs`, `coding_sheets`, `club_*`, `stories`, `story_items`, `story_views`, `story_reactions`).
2. **Policy, Trigger & Constraint Delta:**
   ```sql
   SELECT schemaname, tablename, policyname, roles, cmd
   FROM pg_policies
   WHERE schemaname IN ('public', 'storage')
   ORDER BY schemaname, tablename, policyname;

   SELECT n.nspname, c.relname, t.tgname, p.proname
   FROM pg_trigger t
   JOIN pg_class c ON c.oid = t.tgrelid
   JOIN pg_namespace n ON n.oid = c.relnamespace
   JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE NOT t.tgisinternal AND n.nspname IN ('public', 'auth', 'storage')
   ORDER BY 1, 2, 3;
   ```
3. **Functions & `SECURITY DEFINER` Exposure (Pre-`158`/`159` Parity Check):**
   ```sql
   SELECT p.proname,
          pg_get_function_identity_arguments(p.oid) AS args,
          p.prosecdef,
          p.proconfig,
          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
   FROM pg_proc p
   JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
   ORDER BY p.proname;
   ```
4. **Auth & Storage Object Counts (Privacy-Preserving Aggregates Only):**
   ```sql
   SELECT COUNT(*) AS auth_users_total,
          COUNT(*) FILTER (WHERE email_confirmed_at IS NULL) AS unconfirmed_total,
          COUNT(*) FILTER (WHERE last_sign_in_at IS NULL) AS never_signed_in_total,
          COUNT(*) FILTER (WHERE email_confirmed_at IS NULL AND last_sign_in_at IS NULL) AS true_unverified_pending
   FROM auth.users;

   SELECT b.id, b.name, b.public, COUNT(o.id) AS obj_count, COALESCE(SUM((o.metadata->>'size')::bigint), 0) AS bytes
   FROM storage.buckets b
   LEFT JOIN storage.objects o ON o.bucket_id = b.id
   GROUP BY b.id, b.name, b.public
   ORDER BY b.id;
   ```
5. **Security & Performance Advisors:** Open `https://supabase.com/dashboard/project/myubfyfnovlvlzvglryv/advisors/security` and rerun the linter; export all Errors and Warnings before cutover.

---

## 3. Pre-Cutover Full Backup Procedure (`myubfyfnovlvlzvglryv`)

Execute cleanly **within 1 hour prior to the approved maintenance window** (`chmod 600` on backup artifacts; **never commit or store inside Git workspace `D:\smart learn\`** — store in encrypted off-repo backup vault):

1. **Logical Full Database Backup (Schema + Data + Triggers/Functions/RLS):**
   - Run Postgres 17 `pg_dump` (custom archive `-Fc` + plain SQL checksummed verification copy if needed) via direct session connection (never transaction pooler `:6543` for `pg_dump`):
     ```bash
     pg_dump --format=custom --no-owner --no-privileges \
       --schema=public --schema=auth --schema=storage \
       "$PROD_DIRECT_DATABASE_URL" -f prod_myubfyfnovlvlzvglryv_pre_cutover.dump
     ```
     *(If Supabase managed backup/PITR is enabled on Pro plan, also record exact Dashboard PITR restore timestamp / manual snapshot ID alongside `pg_dump`.)*
   - Export globals/extensions list separately (`SELECT extname, extversion FROM pg_extension;`).
2. **SHA-256 & Structural Integrity Verification:**
   ```powershell
   Get-FileHash -Algorithm SHA256 prod_myubfyfnovlvlzvglryv_pre_cutover.dump
   pg_restore --list prod_myubfyfnovlvlzvglryv_pre_cutover.dump | Select-Object -First 40
   ```
3. **Storage Object Inventory & Binary Snapshot:**
   - Save complete `storage.buckets` + `storage.objects` listing (bucket, path, size, etag, mimetype) and sync all binary objects from non-empty buckets via authenticated Storage API/S3 tool into an isolated encrypted backup directory with file count & byte totals matching step 2.4.

---

## 4. Clean-Room Restoration Verification Procedure (Mandatory Before Prod Writes)

**Rule:** Never trust an untested backup file. Restore `prod_myubfyfnovlvlzvglryv_pre_cutover.dump` onto a **separate disposable scratch Supabase project or local Postgres 17 container** (`--never` onto Staging `ggisjcegbcvxwgczwdbd` or Prod `myubfyfnovlvlzvglryv`):

1. **Test Schema + Data Restore:**
   - Provision clean Postgres `17` scratch DB (with Supabase `auth` / `storage` stubs or disposable Supabase branch/project).
   - Run `pg_restore --no-owner --no-privileges --dbname="$SCRATCH_DB_URL" prod_myubfyfnovlvlzvglryv_pre_cutover.dump`.
   - Confirm **`0` fatal errors**.
2. **Verify Row & Object Parity Against Section 2 Counts:**
   - Assert exact table count parity (`106`+ baseline), exact `auth.users` & `public.profiles` count parity (`31`+), exact non-empty table row counts across critical tables (`courses`, `lessons`, `enrollments`, `submissions`, `coding_sheets`, `coding_submissions`, `chat_conversations`, `chat_messages`, `profiles`), and exact trigger/policy counts.
3. **Dry-Run Target Cutover SQL (`157` -> `158` -> `159`) Against the Restored Copy:**
   - Apply whichever delta SQL scripts Step 2 identified (`pre_082` if applicable, `157`, `158`, `159`) on the restored copy of Production **first**!
   - Verify clean transaction commits (`0` errors) and confirm application/smoke queries against restored data before touching real Production!
4. **Shred Test Credentials & Record Restore Sign-Off:** Record restore timestamp, dump SHA-256, parity pass, and dry-run pass in [`FINAL_RELEASE_CHECKLIST.md`](file:///d:/smart%20learn/BCE/FINAL_RELEASE_CHECKLIST.md) before entering maintenance window.

