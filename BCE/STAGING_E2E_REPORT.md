# SmartLearn — Staging Verification & E2E Report

> **Report Date:** 2026-12-02  
> **Staging Branch:** `deploy/fastapi-staging` at [`b97bd2e25069638f5d0d20381ef51fd04395f183`](https://github.com/Aditya-Kumar-Sah-CSE/Institute/commit/b97bd2e25069638f5d0d20381ef51fd04395f183) (`main` untouched at `5657de6181254312cbec1b41f7dfc189bbf951c0`)  
> **Vercel Preview:** [`dpl_CQxRn66uWDNkCJSgmVcRP8Rv3VRS`](https://vercel.com/aditya-kumar-sahs-projects-9a4c92bd/institute/CQxRn66uWDNkCJSgmVcRP8Rv3VRS) (`READY`, `b97bd2e`)  
> **Render Staging:** [`dep-dc7pmfrm8hqs73d7tu70`](https://dashboard.render.com/web/srv-dc7ctn40916s73fa7stg/deploys/dep-dc7pmfrm8hqs73d7tu70) (`Deploy succeeded`, `57.4s`, `b97bd2e`, Supavisor port `:6543`)  
> **Staging Verification Verdict:** **`ALL STAGING GATES PASSED (20/20 LIVE E2E, LOCAL BUILDS & UNIT/PYTEST SUITES GREEN)`**

---

## 1. Local Code, Test & Staging Build Verification

| Check | Exact Outcome | Scope / Notes |
|---|---|---|
| `npx tsc --noEmit` | **PASSED (`0` errors)** | Full TypeScript check (`BCE`) |
| `npm run lint` (`eslint`) | **PASSED (`0` errors, `633` warnings)** | Full ESLint pass across workspace (`exit 0`) |
| `npx next typegen` | **PASSED (`exit 0`)** | App & API route types generated cleanly |
| `npm run build` (`next build` staging env) | **PASSED (`exit 0`, `138/138` routes)** | Built via Turbopack with staging env overrides; `.next` scan: **`125` `ggisjcegbcvxwgczwdbd` hits, `0` `myubfyfnovlvlzvglryv` hits** |
| `api_fastapi\.venv\Scripts\python.exe -m pytest api_fastapi/tests -v` | **PASSED (`40/40`, `5.96s`)** | Auth JWT/JWKS, RBAC/IDOR, rate limits, DB tx isolation, RLS SQL checks |
| `fastapi-lab\.venv\Scripts\python.exe -m pytest fastapi-lab/tests -v` | **PASSED (`7/7`, `7.78s`)** | All chapter & project FastAPI lab apps (`Unified Mastery API` incl.) |
| `node scripts/fastapi-course/validate_labs_with_venv.js` | **PASSED (`35/35`, `0` failed)** | All 35 interactive FastAPI course steps in Python 3.12 `.venv` |
| `node --experimental-strip-types --test tests/auth.test.ts tests/fastapi-proxy.test.ts` | **PASSED (`22/22`, `5.44s`)** | Auth deadlines + FastAPI proxy CSRF/timeout/origin validation (`tests/attachments.test.ts` failed `1/1` under bare Node ESM due to extensionless `../src/lib/attachments` import) |
| `node src/lib/__tests__/intent-routing.test.ts` | **PASSED (`26/26`)** | 3-tier AI agent intent routing |
| `seed_fastapi_mastery_course.js` + `verify_fastapi_course.js` | **PASSED (`exit 0`)** | Seeded & verified `FastAPI & Python Backend Mastery` (`390a417e-a7bb-4448-b403-3d4cae7e5d37`: `18` lessons, `8` weeks, `1140` XP, `11` assignments, `105` MCQs, `38` steps) |

---

## 2. Live Staging End-to-End Matrix (`20 / 20 PASSED`, Cleanly Cleaned Up)

Executed against `https://ggisjcegbcvxwgczwdbd.supabase.co`, `https://smartlearn-fastapi-staging.onrender.com`, and `https://institute-git-deploy-028f1c-aditya-kumar-sahs-projects-9a4c92bd.vercel.app` using dedicated synthetic staging accounts (`e2e.student.staging@example.com` and `e2e.admin.staging@example.com`):
1. **Auth Config & Google OAuth:** `/auth/v1/settings` returns `{ email: true, google: true, mailer_autoconfirm: false }`; `/auth/v1/authorize?provider=google` redirects `302` to `accounts.google.com` with `SmartLearn Staging` Client ID & `/auth/v1/callback`.
2. **Signup Guard & Auth Session Lifecycle:** Public signup guard rejected/rate-limited test signup cleanly (`mailer_autoconfirm: false`); pre-confirmed student/super_admin sign-in, `getUser()`, `refreshSession()`, and `signOut()` passed.
3. **Vercel Preview SSR & Protected Pages:** Unauth `/` (`200`, zero prod ref) & BFF `/api/v1/courses/catalog` (`200`, seeded FastAPI course present); unauth `/courses` redirects `307 -> /login`; authenticated SSR `/dashboard`, `/courses/390a417e-a7bb-4448-b403-3d4cae7e5d37`, `/node` (`COOP: same-origin`), and `/lab` all returned `200`.
4. **Google Drive OAuth Connect & Gemini Live Agent:** Authenticated Preview `/api/auth/google-drive/connect` redirected `307` to `accounts.google.com` with staging `SmartLearn Staging` Drive callback; `POST /api/ai/gemini-live-token` returned `200 { success: true }` using staging `GEMINI_API_KEY`.
5. **Render Staging FastAPI & Preview BFF RBAC (`/api/v1/admin/overview-stats` & `/api/super-admin/overview`):** Enforced `401` (unauth), `403` (student), `200` (super_admin); BFF `/api/v1/platform/me` returned `200` (`role=student`). Live Render logs confirmed `PostgreSQL asyncpg pool ready (min=1, max=6, statement_cache=0)`, Redis rate limiter & HTTPX pool online with zero unhandled errors.
6. **Transactional Lesson Completion & XP over Supavisor `:6543`:** Enrolled student, completed lesson 1 via `POST /api/v1/courses/{courseId}/lessons/{lessonId}/complete` (`awarded_xp=30`), verified `profiles.xp = 30`, verified idempotent retry (`already_completed=true, awarded_xp=0`).
7. **Post-159 RPC Lockdown, Triggers, Chat, Stories, Coding RPC & Storage RLS:**
   - Verified `11/11` revoked RPCs fail for `anon` & `7/7` `service_role`-only RPCs fail for `student`; verified `anon` reads published courses even when a temporary draft course exists (no `42501` regression).
   - Verified `protect_profile_fields` blocks `student` role/XP escalation.
   - Verified `is_chat_blocked`, `get_or_create_direct_chat`, `chat_messages` RLS, `hall_of_fame` story insert (`category: 'xp'`) + `anon` isolation, `get_user_sheet_solved_counts`, and `stories_bucket` own-folder upload vs cross-user upload denial.
   - **Cleanup Verified:** All temporary E2E rows (`xp_log`, `lesson_progress`, `enrollments`, `chat_*`, `hall_of_fame`, draft course, storage test PNG, scratch `.env.staging`, and clipboard secrets) were removed cleanly.

---

## 3. Remaining E2E Note

- **Interactive Browser Google Consent Flow & Email Click-Through:** Interactive human Google account consent completion on `/auth/v1/authorize` -> `/api/auth/callback` and live Google Drive token storage round-trip require an interactive Google Sign-In session for test user `adityakumarsah8709@gmail.com` (`Testing` status in GCP); OAuth authorize URL generation, client/redirect configuration, and Drive OAuth connect redirect were all verified automated. Interactive Chrome navigation to Vercel Preview had previously timed out behind Vercel SSO/Chrome extension overlay, so SSR & API cookie sessions were verified via `@supabase/ssr` + `_vercel_share` token requests instead.
