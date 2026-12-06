# Supabase manual setup and Migration 160 review

All SQL below is for the operator to inspect and run manually. No SQL was executed by this task. Start in the intended **staging** project and verify its reference in the dashboard before opening SQL Editor. Never paste credentials into chat.

## 1. Project and backup gates

1. Verify dashboard project name, project reference, region, organization and API URL. Compare the URL's project reference with the staging deployment settings. Do not infer live identity from `.env`, a report, or local Supabase config.
2. Confirm staging and production credentials are separated in Vercel and FastAPI.
3. Create a pre-change backup using the Supabase backup/PITR facility or an operator-run logical dump with sufficient privileges. Verify the artifact and perform a restore drill to an isolated project before risky changes.
4. Record current Storage object counts and export required object data separately. A database dump alone does not back up Storage object bytes.

## 2. Read-only catalog checks

Run in SQL Editor after project verification. These statements inspect only catalog metadata and do not return user rows or secrets.

```sql
select current_database() as database_name, current_user as database_role,
       current_setting('server_version') as postgres_version;

select table_name from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name;

select table_name, column_name, data_type, is_nullable
from information_schema.columns where table_schema = 'public'
order by table_name, ordinal_position;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname in ('public','storage')
order by schemaname, tablename, policyname;

select n.nspname as schema_name, c.relname as relation_name,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public','storage') and c.relkind in ('r','p')
order by 1,2;

select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer, p.proconfig
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','internal') order by 1,2;

select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets order by id;

select bucket_id, count(*) as objects
from storage.objects group by bucket_id order by bucket_id;
```

Do not export profile, auth, or object metadata rows into public reports. Compare the output with expected table/column/function dependencies and the proposed migrations. Check database grants separately with `information_schema.role_table_grants` and function ACLs (`aclexplode(proacl)`), especially views and security-definer functions.

## 3. Required schema and extensions

Do not manually create extensions or schemas based only on this checklist. Compare the source migration definitions and live catalog first. The app relies on `public` SmartLearn objects; Migration 160 introduces/uses curated public profile views and the `internal` schema helpers. Confirm referenced extensions (for example UUID generation, crypto, or text search) exist with the expected schema and version before DDL.

## 4. Migration order and caution

- For a new empty staging project, use the repository's migrations in dependency order and resolve duplicate numeric prefixes from `DATABASE_PRODUCTION_MIGRATION_AUDIT.md` (not lexicographic order alone). Review `072` and `115/116` order notes.
- After the verified `001`–`156` baseline on a blank staging project, the security sequence is proposed `157_phase1_security_and_audit_logs.sql` → `158_migration_compatibility_and_hardening.sql` → `159_security_advisor_remediation.sql` → canonical `160_security_remediation_hardening.sql`. Run `pre_082_story_tables_compat.sql` only if the live pre-082 story schema check proves it is required. For any existing database, do not infer this sequence means every file is missing; compare the catalog and apply only reviewed deltas.
- For an existing project, do **not** replay all historical migrations. Reports identify destructive drops/deletes and non-idempotent DDL. Diff the live catalog and apply only reviewed missing deltas.
- Existing reports state staging has migrations through 159, but current staging state was not independently checked. `MIGRATION_EXECUTION_REPORT.md` states Migration 160 staging apply was not run.
- Take a fresh backup before applying any migration. Review both the canonical `supabase/migrations/160_security_remediation_hardening.sql` and matching proposed copy for equality and intended project scope.

## 5. Migration 160 preflight (read-only)

Before execution, confirm all referenced objects and expected column types exist; run a static `EXPLAIN`/transaction dry-run in an isolated restored copy if available. Inspect policy names and counts for every table whose policies the migration deletes/replaces. Check current grants on `profiles`, the owner of `public_profiles`/`public_leaderboard_profiles`, whether those views bypass RLS as intended, and the exact security-invoker/security-barrier options supported by the deployed PostgreSQL version.

Check Storage bucket/policy state for `attachments`, certificates and stories. Confirm the public certificate proxy's exact-file allow-list and that the migration does not imply making an entire bucket public. Check PostgREST exposed schemas and relationship metadata needed by view embeds. Verify profile roles/status values and instructor/course assignment data using restricted operator procedures; do not include PII in audit output.

## 6. Migration 160 application (mutating SQL)

Only after backup, compatibility review and staging approval, use the migration file in Supabase SQL Editor against the verified staging project. The migration is wrapped in a transaction in source. Do not execute from this agent's scripts, and do not run it against production until separately approved and verified. If any statement errors, let the transaction roll back and capture the sanitized error; do not improvise partial SQL fixes.

## 7. Postflight (read-only)

Re-run the catalog queries above. Then verify the following invariants:

```sql
select viewname from pg_views where schemaname='public'
  and viewname in ('public_profiles','public_leaderboard_profiles');

select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name in
  ('profiles','public_profiles','public_leaderboard_profiles')
order by table_name, grantee, privilege_type;

select schemaname, tablename, policyname, roles, cmd
from pg_policies where schemaname='public'
  and tablename in ('profiles','doubts','doubt_replies','coding_submissions')
order by tablename, policyname;

select count(*) as functions_with_unpinned_search_path
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prosecdef
  and (p.proconfig is null or not exists
    (select 1 from unnest(p.proconfig) c where c like 'search_path=%'));
```

Also compare full policy/function/trigger definitions to the preflight snapshot; verify no rows, tables, buckets, or Storage objects were lost. Use PostgREST requests as anonymous, two different students, an instructor and admin to validate public fields, private base-table denial, course/batch scope, own-row updates, chat membership, battle participation, approved certificate access and unrelated file denial. Confirm view embeds resolve after PostgREST schema refresh if required. SQL catalog checks do not prove behavior.

## 8. Auth, Storage, and connection details

- Set Site URL and exact local/preview/production redirect URLs per environment. Register OAuth callback URLs at the provider; keep staging and production OAuth apps separated when possible.
- Keep public buckets public only when intended. Use owner-folder write policies, bounded file size/MIME types and private buckets/signed URLs for private course/admin content. The product explicitly allows approved certificate file URLs; validate exact item authorization.
- Use Supavisor transaction pooling for FastAPI when required by connection budget; set asyncpg statement cache to zero. Do not put direct database credentials in Vercel client-visible variables.
- Enable Realtime publication only for tables the product actually subscribes to, and validate RLS on realtime delivery.
