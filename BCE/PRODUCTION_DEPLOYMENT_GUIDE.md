# Production deployment guide

This is a manual runbook. No deployment or database operation has been performed. Do not continue to production until the staging and backup gates are complete.

## Order of operations

1. **Confirm source and scope.** Review the exact branch/commit and worktree. Promote through a reviewed PR; preserve all uncommitted Migration 160 work and reports. Do not deploy an unreviewed dirty tree.
2. **Verify staging identity.** In the Supabase dashboard and hosting dashboards, confirm project references and environment scopes. Reports in this repository are historical and not live proof.
3. **Backup and inspect staging.** Take and verify a database backup; inspect schema, grants, RLS, policies, triggers, functions, Storage buckets and object counts.
4. **Review/apply database changes in staging only.** Follow `SUPABASE_MANUAL_SETUP.md`. Do not replay the complete historical migration directory against an existing database. Migration 160 is pending live compatibility verification.
5. **Deploy FastAPI staging.** Use `FASTAPI_DEPLOYMENT_GUIDE.md`; verify `/health`, `/ready`, authentication, CORS, DB readiness and critical API flows.
6. **Deploy Vercel Preview.** Use `VERCEL_DEPLOYMENT_GUIDE.md`; verify the Preview variables point only to staging. Check SSR, auth callbacks, course access, notices, doubts, leaderboard, notifications, profile privacy and Storage URLs.
7. **Run smoke and authorization matrix.** Use `POST_DEPLOYMENT_SMOKE_TEST.md` with separate anonymous, student A, student B, instructor and admin accounts. Remove only synthetic test rows created for this verification.
8. **Review release decision.** Require passing migration postflight, no private-field exposure, working backup restore path, acceptable latency/error rates, and no critical logs. Record the exact tested commit and environment.
9. **Production cutover (after explicit internal approval).** Verify production project identity and backup again. Apply only the reviewed delta sequence, deploy FastAPI, then deploy Vercel. Keep the prior release available for rollback.

## Release configuration

Use the variable names in `PRODUCTION_ENV_TEMPLATE.md`; enter values directly into the appropriate hosting environment. Keep service-role, DB, JWT legacy, encryption, OAuth and cron secrets server-only. Production and Preview must have separate Supabase URLs and keys. FastAPI CORS must list exact browser origins.

## Database dependency rule

The app expects existing SmartLearn tables, functions, policies, views and Storage buckets. File order alone is insufficient because historical migration numbers repeat and some old migrations are destructive/non-idempotent. The current reports describe staging through migration 159, but the current live state has not been checked and migration 160 is unapplied. Resolve live deltas before scheduling any SQL.

## Minimum launch surface

Keep landing/auth, profile discovery, dashboard, published courses/enrollment, notices, verified doubts/leaderboard, essential admin/instructor workflows, notifications and approved profile/certificate files. Voice AI is server-side gated as Coming Soon. Other statuses in `src/lib/production-feature-status.ts` are product planning signals; ensure their pages/navigation are gated before telling users they are unavailable.
