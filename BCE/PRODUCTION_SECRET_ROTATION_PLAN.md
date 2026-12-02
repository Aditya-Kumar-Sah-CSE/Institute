# Production Secret Rotation Plan

Status: **Prepared only. No Production secrets were rotated.**

## Exposure scope

The legacy tracked files audited for embedded database URLs or credential literals were:

- `apply_fix.js`, `check_bucket.js`, `doc.md`, `fix_bucket.js`, `test_feed.js`
- `doc/plan_approach_a_fork.md`
- `scripts/database/apply_102_migration.js`
- `scripts/database/apply_125_migration.js`
- `scripts/database/create_indexes.js`
- `scripts/database/inject_security_triggers.js`

Credentialed utilities now read credentials from environment variables. The eight active database/Supabase utility entry points require explicit `ENV_FILE` and validate staging project `ggisjcegbcvxwgczwdbd`; the default local `.env` is not accepted. The obsolete trigger injector is disabled because it could overwrite current profile protections. Setup documentation uses placeholders.

## Production rotation sequence

1. Production owner inventories the exposed credential types from the secret manager and provider dashboards; do not copy values into tickets, source, logs, or this plan.
2. Confirm service ownership and dependencies for the Production Supabase service-role key, database password/connection string, and any provider tokens found in the affected historical revisions.
3. Generate replacement credentials in the relevant Production provider. Update Production secret stores only during an approved maintenance window.
4. Roll dependent services in a controlled order, verify health and least-privilege access, then revoke old credentials.
5. Review provider audit logs and repository history for use after revocation. Treat credentials in prior Git history as exposed even after the working tree is scrubbed.

This plan does not authorize Production access, credential changes, deployments, or history rewriting. Do not rotate or revoke Production credentials as part of this staging task.
