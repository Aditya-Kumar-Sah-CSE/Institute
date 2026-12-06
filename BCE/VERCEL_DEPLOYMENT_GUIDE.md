# Vercel deployment guide

## Project setup

- Framework: Next.js (detected from repository configuration).
- Root directory: `BCE` within the repository. Confirm the dashboard's current root directory; the workspace Git root is one level above the app source.
- Install command: `npm ci`.
- Build command: `npm run build`.
- Output: Next.js default.
- Do not deploy the current worktree until existing changes are reviewed and committed through the approved PR process.

## Environment scopes

Configure Production, Preview and Development separately. Preview must use staging Supabase and staging FastAPI; Production must use production values only. Required names include `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, server-only `SUPABASE_SERVICE_ROLE_KEY`, and server-only `FASTAPI_BACKEND_URL`. Configure any integration keys only when their feature is approved. See `PRODUCTION_ENV_TEMPLATE.md`; never put a service key in a `NEXT_PUBLIC_*` variable.

## Domains and callbacks

Set the Production domain and Supabase Auth Site URL to the canonical application origin. Add exact allowed callback URLs for each environment, including `/api/auth/callback` and the Google Drive callback if enabled. Register matching provider redirect URIs and allowed origins with Google. Review OAuth state/PKCE and consent behavior in Preview before production. Do not use wildcard redirect URLs.

## Deployment verification

1. Check build output and deployment logs; ensure no staging project reference is embedded in Production output and no secrets appear in logs.
2. Visit landing, signup/login, auth callback, dashboard, course list/detail, profile, public profile, notices and logout.
3. Verify FastAPI BFF calls point to the expected backend and preserve the Supabase user session.
4. Verify two cron definitions in `vercel.json` are authorized, idempotent and within execution limits. Configure required cron secret only in server environment.
5. Run `POST_DEPLOYMENT_SMOKE_TEST.md`. Check Vercel function duration, error rate, bundle/chunk loading and external provider limits.

## Rollback

Use Vercel's dashboard to promote the last known-good deployment and restore its matching `FASTAPI_BACKEND_URL` configuration if needed. Roll back frontend/backend traffic together when API contracts differ. Do not assume a code rollback reverses database changes; use the separate database recovery plan.
