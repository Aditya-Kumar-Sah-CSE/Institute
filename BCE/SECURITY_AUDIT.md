# SmartLearn feature security audit

Audit date: 2026-12-04  
Scope: static review of the current working tree on `sec/migration-160-hardening`. This review did not connect to Supabase, inspect live grants or storage policy state, run production traffic, or execute SQL. Findings describe the source in this checkout and must be rechecked against the exact deployment commit.

## Assessment

**Security verdict: BLOCKED — CODE AND DATABASE VERIFICATION REQUIRED.** The project has meaningful security controls: Supabase Auth is the primary identity source, Next.js server helpers verify users through Supabase Auth, FastAPI validates Supabase JWT signatures and claims, Migration 160 contains a curated public profile view and protects sensitive profile fields, and feature APIs often apply route level checks. Those controls are not yet a complete release boundary across all feature surfaces.

## Findings

### High — FastAPI does not enforce profile status on authenticated requests

`api_fastapi/app/core/dependencies.py:get_current_profile` loads `profiles.status` into `AuthenticatedProfile`, but neither `get_current_profile` nor `require_roles` rejects pending, rejected, or suspended profiles. The 20 second in-process profile cache also means any future status/role enforcement would have a bounded revocation delay unless invalidated or shortened. As written, a valid, unexpired Supabase JWT with an existing profile can continue using student or staff endpoints regardless of the current profile status. This is a code finding, not a claim about the live population or JWT lifetime.

**Required before release:** enforce the canonical allowed profile state (`active`) before returning the authenticated profile, including the configured super-admin email path; add tests covering pending/rejected/suspended student and staff accounts and cache expiration/revocation. Confirm that active is the deployed profile status convention against the live catalog/data before rollout.

### High — Next.js admin guards do not check account status

`src/lib/super-admin.ts:requireAdmin` and `requireSuperAdmin` load only `role` from `profiles`; they do not require an active profile. A suspended/rejected admin role can therefore continue to pass these helpers as long as Supabase Auth still accepts the session. These helpers are used by privileged routes/actions, although each call site still needs its own resource and target authorization review.

**Required before release:** have both helpers load and require the canonical active status; fail closed on missing profile/query errors. Add tests for inactive admin and owner-email accounts. Preserve per-resource ownership/assignment checks after role authorization.

### High — Migration 160 remains unverified against the intended live database

The candidate hardens `protect_profile_fields`, removes legacy profile SELECT/UPDATE policies before creating the intended ones, restricts base-table profile reads, and grants anonymous/authenticated access to the allow-listed `public_profiles` / leaderboard views. Static tests cannot prove that the target database has the expected table columns, policies, function overloads, view owners, grants, PostgREST embedding behavior, triggers, or Storage policies. An unexpected grant or view-owner/RLS interaction can change the effective boundary.

**Required before release:** use the read-only preflight and postflight SQL in `SUPABASE_MANUAL_SETUP.md` against the verified staging project, then execute role-based tests for anonymous, two students, active/inactive staff, and service role. Do not infer live compatibility from candidate SQL or repository reports.

### High — Privileged FastAPI SQL does not automatically inherit Supabase RLS

FastAPI uses direct `asyncpg` connections, so application SQL executes with the configured database role rather than a PostgREST user JWT. The `scoped_user_transaction()` helper exists, but source review does not establish that every user-scoped query applies it or otherwise filters by the verified caller. Every route using privileged SQL must enforce ownership/tenant/participation in its SQL or service layer. The existing route tests cover selected IDOR cases, not every endpoint or schema state.

**Required before release:** inventory each FastAPI router/service query and prove owner/resource checks for student, instructor, admin and cross-tenant access. Use a least-privilege database role where feasible; never treat a request body user ID as caller identity.

### High — Large Next.js API surface needs a complete authorization and error review

The static search found 126 `error.message` / `err.message` occurrences in `src/app/api/**/route.ts` files. Some may be internal logs or safe known errors, but direct response paths can disclose Postgres, provider, or implementation details. The route surface also has many direct Supabase handlers alongside the FastAPI proxy, so a shared proxy policy cannot protect routes that do not use it. This count is search hits, not a count of confirmed leaking endpoints.

**Required before release:** review every API route and server action that uses `createAdminClient()` or direct SQL; ensure auth, active status, role, resource ownership, validation, rate limits on sensitive operations, and sanitized public errors. Return stable generic 5xx responses and keep details in redacted server logs. Test unauthenticated, cross-user, cross-course, role-escalation, and malformed-body cases.

### Medium — Encryption key fallback has ambiguous rotation and configuration behavior

`src/lib/security/encryption.ts` derives the AES key from the first available `ENCRYPTION_SECRET`, `NEXTAUTH_SECRET`, or `SUPABASE_SERVICE_ROLE_KEY`. That means adding/removing an earlier candidate changes the active encryption key; the service-role key is also accepted as an encryption secret. Decryption tries all configured candidates, but the ciphertext does not record a key version. Production fails only when all candidates are missing.

**Required before release:** configure a dedicated high-entropy `ENCRYPTION_SECRET`, document backup/rotation and re-encryption behavior, and remove legacy fallbacks after existing ciphertext is migrated. Keep this key and Supabase service-role key server-only and distinct.

### Medium — Sensitive external integrations expand the attack surface

The feature inventory includes AI providers, Google OAuth/Drive, coding judges, Redis and scheduled jobs. Their security depends on per-user authorization, provider timeouts/quotas, OAuth state/PKCE and token revocation, cron secret checks, bounded uploads, and safe outbound request targets. Static repository evidence does not establish third-party account settings, deployed secret isolation, or operational quotas.

**Required before release:** enable optional integrations individually after reviewing their exact route, callback, token storage, rate limit and timeout behavior. Keep unavailable features out of navigation and return a safe unavailable response from their APIs.

### Medium — Storage authorization is not verifiable from checked-in SQL alone

Profile images, certificates, Drive files and media uploads span Storage policies and application-generated URLs. Public profile certificate URLs are an approved product requirement, but that does not establish public bucket listing or access to unapproved files. Source review cannot establish the live bucket privacy, object policies, signed URL lifetime, or legacy object ACLs.

**Required before release:** enumerate live buckets and policies; verify private image and Drive objects reject anonymous/cross-user access, approved certificate URLs resolve only intended objects, uploads enforce size/MIME/ownership, and public listing is disabled unless explicitly required.

### Medium — JWT issuer validation relies on configuration being present

`api_fastapi/app/core/security.py` verifies audience, expiry, subject UUID and signature with the allowed algorithms; issuer is only passed to PyJWT when `supabase_issuer` is non-empty. Production settings require `NEXT_PUBLIC_SUPABASE_URL`, which produces an issuer, but staging/development configuration can omit it. JWKS rotation is cached for one hour. These are configuration-dependent observations; production issuer and key rotation behavior were not exercised here.

**Required before release:** validate issuer is mandatory in staging and production, verify the URL matches the intended Supabase Auth project, retain the `authenticated` audience check, and test expired, wrong-issuer, wrong-audience, invalid-signature and unsupported-algorithm JWTs against the configured signing-key mode.

## Feature security status

| Feature surface | Static status | Release condition |
|---|---|---|
| Landing, login, signup, callback | Supabase Auth-based flows exist | Validate callback allow-list, cookie flags, redirect allow-list and account status behavior in staging. |
| Profile and public discovery | Migration 160 defines curated views and protected base profile reads | Live grants/view output must prove private email, academic and role fields are absent. |
| Courses, lessons, enrollment | Multiple server actions and routes exist | Test owner, approved enrollment, staff assignment, and cross-course IDOR boundaries. |
| Notices, doubts, chat | Authorization logic and RLS migrations exist | Verify active status, batch/course membership, membership helpers and live policies. |
| Leaderboards and gamification | Public/protected data paths exist | Confirm only approved projection fields and prevent caller-controlled rewards/XP. |
| Admin/instructor workflows | Role helpers and privileged clients exist | Active account guard is missing; test scoped management, assigned courses, target immutability and role escalation. |
| Certificates and profile images | Supported through application and Storage | Check live Storage policies, URL disclosure and exact approved certificate behavior. |
| Code Arena and games | Feature routes and ownership rules exist | Test participant/creator checks, submission ownership, rate limits, concurrency and cross-user results. |
| AI and external providers | Multiple integration routes exist | Apply route-specific auth, quota, timeout, body limits, SSRF review and sanitized provider failures. |
| Cron/maintenance | Scheduled routes are configured | Confirm every endpoint has an unguessable secret/strict authorization, idempotency and bounded runtime. |

## Manual database checks

Run only against a verified staging project, with a current backup. The SQL in `SUPABASE_MANUAL_SETUP.md` is separated into read-only checks and migration operations. In addition to Migration 160 checks, verify:

1. Profile status values and role values match application assumptions; check for unexpected NULLs and legacy states.
2. `profiles` has no anonymous SELECT grant, and authenticated rows are limited to self/active authorized staff; no permissive legacy policy survives.
3. `public_profiles` and `public_leaderboard_profiles` expose only approved columns and have expected owner/grants; inspect PostgREST relationships and joins.
4. `protect_profile_fields` trigger is attached exactly once and blocks self-modification of every privilege/economy/identity field while allowing the intended editable fields.
5. Storage bucket privacy, policies, object ownership and public listing match the product rules.
6. RPC function EXECUTE grants and `SECURITY DEFINER` function search paths are least privilege; especially review chat, doubt and Code Arena helper functions.
7. Two-account tests prove private profile, chat, doubt, course, file and submission boundaries; test active and suspended staff.

## Limits and evidence

- Reviewed source includes Next API routes, server helpers/actions, FastAPI core auth/config/database dependencies, feature status map, relevant migrations and existing audit reports.
- This is static analysis. No secrets were read, and no Supabase connection, SQL execution, live HTTP security test, or deployment was performed.
- Existing security/staging reports are historical and were not accepted as proof of current live state.
- Related reports: [`PRODUCTION_READINESS_AUDIT.md`](PRODUCTION_READINESS_AUDIT.md), [`API_STABILITY_AUDIT.md`](API_STABILITY_AUDIT.md), [`MIGRATION_160_PROFILE_CONSUMER_AUDIT.md`](MIGRATION_160_PROFILE_CONSUMER_AUDIT.md), [`SUPABASE_MANUAL_SETUP.md`](SUPABASE_MANUAL_SETUP.md).
