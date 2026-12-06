# SmartLearn database dependency audit

Audit date: 2026-12-04  
Branch: `sec/migration-160-hardening`  
Scope: static inventory of checked-in migrations, application database callers, FastAPI SQL, and existing migration reports. No Supabase connection was made, no SQL was run, and no database compatibility is claimed.

## Assessment

**Database readiness: BLOCKED — LIVE SCHEMA VERIFICATION REQUIRED.** Supabase PostgreSQL is the sole application database. Next.js accesses it through Supabase JS/PostgREST and Storage APIs; FastAPI accesses the same Postgres through `asyncpg`. The source is tightly coupled to migration-defined table columns, check constraints, functions, RLS and views. Historical repository reports describe earlier staging states; the intended live staging catalog has not been verified in this audit.

## Architecture and dependency paths

```mermaid
flowchart LR
  Next[Next.js SSR / Server Actions / API routes] -->|Supabase JS, user JWT, PostgREST| Auth[Supabase Auth]
  Next -->|PostgREST under user context; selected server workflows use service role| PG[(Supabase PostgreSQL)]
  Next -->|bucket/object policies| Storage[Supabase Storage]
  FastAPI[FastAPI services] -->|asyncpg over configured DATABASE_URL| PG
  FastAPI -->|JWT verification via Supabase JWKS| Auth
  PG --> RLS[RLS, triggers, functions, views]
```

Next.js user-scoped queries depend on the caller JWT and RLS. Next.js service-role queries bypass RLS and require explicit server-side authorization and narrow filters. FastAPI direct SQL does not carry a Supabase user JWT automatically; RLS policies that use `auth.uid()` do not automatically identify the FastAPI caller. FastAPI must explicitly authorize each resource or use the transaction-scoped user-context helper only where its role and policy semantics have been verified.

## Migration and schema inventory

- `supabase/migrations/` contains **158 SQL files** in the current checkout.
- `supabase/proposed/` contains candidate migrations 157, 158, 159 and 160, plus a compatibility SQL file. These are drafts, not evidence that any database has applied them.
- Existing `DATABASE_PRODUCTION_MIGRATION_AUDIT.md` documents duplicate numeric prefixes, missing numbers, historical non-idempotent DDL, and destructive historical data operations. Its counts describe an older checkout and should not be copied as current inventory.
- Migration 160 is the current security hardening candidate. The canonical and proposed copies were reported equal by the main audit, but the exact deployed catalog and full migration history remain unverified.
- Reports in the repository describe staging through 159 and Migration 160 as not applied; these are historical claims. The current staging project may differ. Do not replay 001–156 or apply 157–160 based only on report text.

### Ordered dependency classes

The schema has foundational layers that later migrations and application code assume:

1. **Identity and core records:** `profiles`, `institutions`, `batches`, auth/profile triggers, role/status conventions.
2. **Learning:** `courses`, `course_instructors`, `lessons`, `enrollments`, `lesson_progress`, assignments/submissions, notices, polls, certificates.
3. **Social and communication:** doubts/replies/reactions, chat conversations/members/messages/blocks, stories, notifications and delivery records.
4. **Code Arena and games:** coding problems/sheets and their subtype tables, enrollments/progress/reviews, battles/participants/submissions, workspace files, game sessions and leaderboards.
5. **Operational/admin:** feature flags, landing content, audit logs, analytics and external-service configuration.
6. **Security/compatibility overlays:** RLS and helper-function hardening, curated public views, policy/grant changes, and Migration 160.

This is a dependency grouping, not a command to apply files in this sequence. Historical duplicate prefixes and destructive migrations make the exact order a reviewed migration-history decision.

## Basic-release database dependencies by feature

| Feature | Primary schema dependencies observed | Important database contract |
|---|---|---|
| Authentication and profile | `auth.users`, `public.profiles`, profile triggers and role/status fields | Supabase Auth user UUID must match `profiles.id`; current app and security migration use `active` for access. Verify legacy values before enforcing. |
| Public profile discovery | `public_profiles`, `public_leaderboard_profiles`, underlying `profiles` | Public views expose only approved columns. View ownership, grants, filters and PostgREST relationships need live verification. |
| Dashboard and notices | `courses`, `enrollments`, `course_notices`/`notices`, profiles/views, notification tables | User course scope and notice audience depend on RLS plus action-level membership filters. |
| Courses and lessons | `courses`, `course_instructors`, `lessons`, `enrollments`, `lesson_progress`, `assignments`, `submissions`, MCQ/question tables | Course/lesson IDs, status checks, conflict keys, sort/order fields and completion rewards are migration-defined. FastAPI fixed a concurrent lesson-progress duplicate race using the declared unique conflict key. |
| Enrollment | `enrollments`, course access policies and course ownership/assignment relationships | `approved` is an enrollment status; do not confuse it with profile status `active`. Verify unique constraints and approval workflow in live schema. |
| Doubts and chat | `doubts`, replies/reactions/views/tags/likes, batches; chat conversation/member/message/block tables; helper functions | Policies depend on `auth.uid()`, batch access and helper grants. Migration 160 relocates helper functions and refreshes wrappers/policies; verify function ACLs and policy dependencies. |
| Leaderboard/gamification | `profiles`, `xp_log`, badges/rewards, coding progress, `public_leaderboard_profiles` | XP, level and profile status are security-sensitive. Verify aggregates, view fields, function grants and any scheduled reward writer. |
| Certificates/storage | `certificates`, enrollments/courses/profiles, Storage buckets and `storage.objects` policies | Public certificate URLs are an approved product requirement; exact object visibility and approved-file mapping are live policy questions. |
| Code Arena | `coding_sheets`, coding problem subtype/progress tables, `coding_submissions`, battle tables, helper functions | Ownership/participant checks, JSONB decoding, status CHECK values and helper grants are significant dependencies. Migration 160 includes `public_code_submission_activity` and internal helper rewiring. |
| Games | `game_sessions`, `breaker_leaderboard`, related game/profile data | Status and mode CHECK constraints are part of the API contract; FastAPI bot-session status was aligned to `playing`. Verify uniqueness and concurrency protections. |
| Admin/instructor | profiles, institutions, course assignments/instructors, enrollments/submissions, applications | Privileged service-role reads/writes bypass RLS, so role status and assigned-course checks must happen before queries/mutations. |
| Feature flags/landing content | `global_feature_flags`, company/landing and club content tables | Missing optional configuration may result in hidden/default content; distinguish optional tables from required core dependencies. |
| FastAPI audit events | `security_audit_logs` from proposed 157 | Existing report says API audit writes degrade to structured logs when the table is absent. Decide whether database-backed audit is required before enabling workflows that rely on it. |

## Confirmed schema/API coupling risks

1. **Historical reports conflict with current file inventory.** The older migration audit says migrations through 156 and 157 pending, while this checkout has 158 migration files and draft migrations 157–160. Reports must not be used as a migration ledger.
2. **Existing schema can fail cleanly at connection but fail on first feature query.** The older staging report recorded `/ready` succeeding with `SELECT 1` while core table endpoints failed. A successful connection/readiness probe does not establish that feature tables, grants or columns exist.
3. **PostgREST relationships depend on catalog metadata.** Embedded selects such as course→instructor and nested lesson relationships rely on foreign keys and PostgREST schema cache. Static TypeScript types do not prove those constraints or relationships exist in staging.
4. **FastAPI raw SQL is migration-coupled.** SQL column names, constraints, status strings, conflict targets and JSONB shape must match the live schema. The historical audit records fixed examples and five earlier staging 500s; those probes have not been repeated against this source/deployment.
5. **RLS behavior is caller-context dependent.** User-client queries, service-role queries and direct `asyncpg` queries have different effective permissions. Do not assume RLS protects privileged Next.js or FastAPI paths.
6. **Migration 160 security dependencies are unresolved.** Required live facts include base/view ACLs, policy set, helper overloads, search paths, table columns, trigger attachment, view owner/bypass behavior, foreign-key embeds, Storage policies and row data status distribution.
7. **Migration history is not replay-safe.** Earlier migration inventory identifies non-idempotent DDL and destructive historical data operations. For an existing environment, use a catalog diff and targeted reviewed migration only.
8. **Connection mode constrains asyncpg.** FastAPI recommends Supavisor transaction pooling with statement cache size zero; worker count × per-worker pool size must fit the project's connection budget. A database URL and `SELECT 1` alone do not demonstrate correct pooler behavior.

## Read-only manual verification required

Run against the explicitly verified staging project before applying any candidate migration. Do not export row contents or secrets into the audit:

1. Confirm project reference, database host/port/pooler mode and current migration ledger from the Supabase dashboard/operator record.
2. Compare expected tables, columns, types, nullability, defaults, constraints, indexes and foreign keys against `001`–`160` plus the actual applied migration history. Include tables queried by enabled Next.js and FastAPI features.
3. Query `pg_policies`, `pg_class.relrowsecurity`, table grants and function ACLs for core profile, enrollment, course, doubt, chat, certificate, Code Arena and Storage paths.
4. Verify profile role/status distributions without exposing emails or student data; distinguish profile status from enrollment/submission status.
5. Inspect `pg_proc` for target helper signatures, `prosecdef`, `proconfig` search paths, owner and EXECUTE grants; inspect view definitions, owners, grants and security-invoker behavior where supported.
6. Verify required PostgREST foreign-key relationships and reload/refresh schema cache only through the approved operator process if needed.
7. Verify Storage bucket privacy/policies and the intended certificate public access against test objects owned by test accounts.
8. Run the read-only and postflight scripts documented in `SUPABASE_MANUAL_SETUP.md`; execute the migration only as a separately approved manual database step after backup and compatibility review.

## Environment and database dependency names

Names only (no values): `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE`, `DB_COMMAND_TIMEOUT_SEC`, `DB_STATEMENT_CACHE_SIZE`, `SUPABASE_JWT_SECRET` (legacy HS256 only), and optional `REDIS_URL`. Migration scripts also recognize `POSTGRES_URL`, `DIRECT_URL`, and `SUPABASE_DB_URL`; these are operator/migration variables and should not be copied into the Vercel browser/runtime environment.

## Release gate

Before manual staging deployment, compare this exact source with the verified staging catalog and applied migration ledger, confirm a recoverable backup, validate user/RLS and Storage behavior with at least two test students plus staff, and confirm every enabled feature's required tables/columns/functions exist. Keep unresolved schema-dependent features disabled or clearly unavailable. No SQL or database change was made during this audit.

## Related reports

- [`PRODUCTION_READINESS_AUDIT.md`](PRODUCTION_READINESS_AUDIT.md)
- [`DATABASE_PRODUCTION_MIGRATION_AUDIT.md`](DATABASE_PRODUCTION_MIGRATION_AUDIT.md)
- [`MIGRATION_160_PROFILE_CONSUMER_AUDIT.md`](MIGRATION_160_PROFILE_CONSUMER_AUDIT.md)
- [`SUPABASE_MANUAL_SETUP.md`](SUPABASE_MANUAL_SETUP.md)
