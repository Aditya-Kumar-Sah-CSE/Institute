# Post-deployment smoke and authorization checks

Run these manually in Preview/staging first, with separate anonymous, student A, student B, instructor and admin accounts. Use synthetic records only. Do not use production user records for adversarial tests.

## Core journey

- Landing returns successfully; signup, email confirmation if required, login, session refresh, callback and logout work.
- Student profile loads and can update only allowed self-fields. A student can discover another student's approved public profile; email, phone, academic/private fields and activity timestamps are absent.
- Dashboard and published course catalog load. Student can enroll once, access allowed lesson material, complete a lesson once, and cannot access a restricted course/lesson.
- Notices, doubts, leaderboard and notifications load with expected visibility. Student A cannot edit/delete Student B's doubt, notification or enrollment.
- Instructor sees only assigned course/student workflows; non-staff receives 403/denial on staff APIs. Admin role mutations require active authorized staff.
- Own avatar upload/read works. Cross-user private object access fails. Approved public certificate URL works; unrelated certificate/Drive file access fails.

## Auth/API security

- FastAPI `GET /health` returns generic 200. `GET /ready` is 200 only when its required DB dependency is available; otherwise 503 without host/query/error details.
- Missing, malformed, expired, wrong-issuer, wrong-audience and invalid-signature JWTs fail closed. Valid Supabase JWT succeeds. Test both supported production signing configuration and ensure disabled legacy algorithms are rejected.
- Change request-body user IDs to another test account and verify ownership remains bound to the JWT subject.
- Verify cross-course, cross-batch, nonparticipant battle, chat nonmember and private profile reads are denied.
- Verify disallowed browser origin does not receive CORS permission. Confirm per-route limits return 429 and `Retry-After` where applicable.
- Voice APIs return 503 with a generic Coming Soon response after authentication; unauthenticated calls still return 401.

## Storage, external dependencies and operations

- Verify bucket visibility and write policies against actual project settings; test owner-folder boundaries and file size/MIME restrictions.
- Test each enabled OAuth integration through consent, callback, state validation, token persistence and disconnect. Ensure the disabled/unused provider cannot be reached through a direct API call.
- Confirm AI and code execution timeouts, provider quotas and rate limits. Ensure provider failure does not leak exception text, prompts, tokens or credentials.
- Invoke scheduled jobs with valid and invalid authorization, confirm idempotency, execution bounds and sanitized logs.
- Observe FastAPI pool saturation, Redis rate limiter connection, Vercel function duration, 4xx/5xx and database latency during a small approved staging load check.

## Pass criteria

No private profile fields or unrelated Storage objects are exposed; role/ownership checks pass; critical flows complete; readiness reflects DB status; no unexpected 5xx or secret-bearing logs; backup and rollback targets are known. Record tested commit, project reference, date and results without copying secrets or PII.
