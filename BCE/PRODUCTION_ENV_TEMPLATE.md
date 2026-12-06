# Production environment variable template (names and placeholders only)

Put values in the hosting provider's secret/environment settings. Do not commit a populated file or send values through chat. Preview and Production must point at separate Supabase projects.

## Vercel: server and public

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
FASTAPI_BACKEND_URL=https://YOUR_FASTAPI_HOST
```

Server-only names used in the source (enable only when required):

```dotenv
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_SERVICE_ROLE_KEY
INTERNAL_PROXY_SECRET=YOUR_RANDOM_INTERNAL_SECRET
ENCRYPTION_SECRET=YOUR_RANDOM_ENCRYPTION_SECRET
SUPER_ADMIN_EMAIL=YOUR_ADMIN_EMAIL
GEMINI_API_KEY=YOUR_PROVIDER_KEY
GROQ_API_KEY=YOUR_PROVIDER_KEY
OPENAI_API_KEY=YOUR_PROVIDER_KEY
CRON_SECRET=YOUR_RANDOM_CRON_SECRET
GOOGLE_CLIENT_ID=YOUR_GOOGLE_OAUTH_CLIENT_ID
GOOGLE_CLIENT_SECRET=YOUR_GOOGLE_OAUTH_CLIENT_SECRET
GOOGLE_OAUTH_REDIRECT_URI=https://YOUR_PRODUCTION_DOMAIN/api/auth/google-drive/callback
GOOGLE_REDIRECT_URI=https://YOUR_PRODUCTION_DOMAIN/api/auth/google-drive/callback
GOOGLE_API_KEY=YOUR_PROVIDER_KEY
GOOGLE_SEARCH_API_KEY=YOUR_SEARCH_PROVIDER_KEY
GOOGLE_SEARCH_CX=YOUR_SEARCH_ENGINE_ID
SERP_API_KEY=YOUR_SEARCH_PROVIDER_KEY
SERPAPI_KEY=YOUR_SEARCH_PROVIDER_KEY
GROQ_MODEL=YOUR_APPROVED_MODEL_NAME
XAI_MODEL=YOUR_APPROVED_MODEL_NAME
NEXT_PUBLIC_SITE_URL=https://YOUR_PRODUCTION_DOMAIN
NEXT_PUBLIC_APP_URL=https://YOUR_PRODUCTION_DOMAIN
NEXT_PUBLIC_USE_FASTAPI_BACKEND=false
NEXT_PUBLIC_GOOGLE_SHEET_URL=YOUR_APPROVED_SHEET_ENDPOINT
NPTEL_PUBLIC_PROVIDER_URL=YOUR_APPROVED_PROVIDER_ENDPOINT
SMART_LEARN_COMPANION_URL=YOUR_COMPANION_ENDPOINT
SMART_LEARN_COMPANION_TOKEN=YOUR_COMPANION_TOKEN
ENABLE_LOCAL_COMPANION_IN_CLOUD=false
```

Google OAuth variable names must be taken from the integration source before configuration; search `process.env` under `src/app/api/auth/google-drive` and the provider modules. Configure only the names the selected callback actually reads. Never invent similarly named keys.

Other names found in the source: `GOOGLE_API_KEY`, `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_CX`, `SERP_API_KEY`, `SERPAPI_KEY`, `GROQ_MODEL`, `XAI_MODEL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_USE_FASTAPI_BACKEND`, `NEXT_PUBLIC_GOOGLE_SHEET_URL`, `NPTEL_PUBLIC_PROVIDER_URL`, `SMART_LEARN_COMPANION_URL`, `SMART_LEARN_COMPANION_TOKEN`, and `ENABLE_LOCAL_COMPANION_IN_CLOUD`. These are feature-specific/optional; do not configure all of them by default. `NEXTAUTH_SECRET` is referenced only as a legacy encryption-key fallback and should not be set unless that legacy behavior is explicitly reviewed.

Database migration scripts also recognize `POSTGRES_URL`, `DIRECT_URL`, and `SUPABASE_DB_URL`; do not add those to Vercel runtime. FastAPI additionally recognizes `SUPABASE_JWT_SECRET` (legacy HS256), `REDIS_URL`, and its DB/pool settings. `NODE_ENV`, `VERCEL*`, and `npm_package_version` are platform-provided values, not secrets to enter manually.

## FastAPI service

```dotenv
APP_ENV=production
APP_NAME=SmartLearn API
API_VERSION=v1
LOG_LEVEL=INFO
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
DATABASE_URL=postgresql://USER:PASSWORD@YOUR_POOLER_HOST:6543/postgres
SUPABASE_JWT_SECRET=
DB_POOL_MIN_SIZE=1
DB_POOL_MAX_SIZE=6
DB_COMMAND_TIMEOUT_SEC=10
DB_STATEMENT_CACHE_SIZE=0
ENCRYPTION_SECRET=YOUR_RANDOM_ENCRYPTION_SECRET
INTERNAL_PROXY_SECRET=YOUR_RANDOM_INTERNAL_SECRET
SUPER_ADMIN_EMAIL=YOUR_ADMIN_EMAIL
ALLOWED_ORIGINS=https://YOUR_PRODUCTION_DOMAIN
REDIS_URL=YOUR_REDIS_URL
API_ENABLE_DOCS=false
```

`SUPABASE_JWT_SECRET` is optional for legacy HS256 only. For Supabase asymmetric signing, FastAPI fetches JWKS from the project URL. `DATABASE_URL` should use the selected connection mode; with Supavisor transaction pooler use port 6543 and statement cache zero. `ALLOWED_ORIGINS` must be exact origins, comma-separated if more than one.

## Secret handling

- Only `NEXT_PUBLIC_SUPABASE_URL` and the anon key are intended for browser exposure.
- Service role, database, encryption, proxy, OAuth client secret, AI provider and cron credentials are server-only.
- Rotate any value that has been committed or exposed; do not put real values in this template.
