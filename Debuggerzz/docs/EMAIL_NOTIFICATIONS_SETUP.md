# Coding Sheet Automated Email & Sync Setup

This guide documents configuration and operations for the automated coding sheet email notification system (via **Brevo SMTP / Nodemailer**) and incremental external coding platform synchronization.

## 1. Database Migration

Migration `Debuggerzz/supabase/migrations/165_sheet_email_notifications_and_sync.sql` is additive and idempotent:

- `student_email_preferences` — per-student toggles, global unsubscribe flag, and preferred IST send hour.
- `email_suppressions` — hard bounces, invalid emails, blocks, complaints, and unsubscribes.
- `email_delivery_logs` — idempotent delivery log and durable outbox/retry queue (`UNIQUE (dedup_key)`, `status = 'processing'` + `locked_at`/`locked_by`).
- `email_daily_counters` — atomic daily quota counter (`reserve_daily_email_quota` RPC) protecting Brevo's shared **300 emails/day** free account pool.
- `external_platform_sync_state` — incremental sync telemetry, status, and backoff windows.
- `email_schedule_config` — configurable single-row schedule (`Asia/Kolkata`, default 8:00 AM daily, Sunday 9:00 AM weekly, daily cap `240` leaving 60/day headroom for Supabase Auth SMTP).
- Service-role-only RPCs: `claim_email_jobs` (`FOR UPDATE SKIP LOCKED` + stale lock recovery), `claim_email_job_by_id`, `reserve_daily_email_quota`, and `release_daily_email_quota`.

No existing tables or rows are modified or deleted. Supabase Auth SMTP settings are **not** modified by this system.

## 2. Environment Variables (Names Only)

Configure these in **Vercel (Production)** and optionally local `Debuggerzz/.env` (never commit actual values):

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SMTP_HOST` | Yes | `smtp-relay.brevo.com` | Brevo SMTP relay host. |
| `SMTP_PORT` | Yes | `587` | SMTP port (`587` uses STARTTLS with `requireTLS: true`; `465` uses SMTPS). |
| `SMTP_USER` | Yes (for sending) | — | Brevo SMTP login username (reuses existing Brevo account). |
| `SMTP_PASSWORD` | Yes (for sending) | — | Active Brevo SMTP key (stored securely, never printed in logs). |
| `EMAIL_FROM_ADDRESS` | Yes (for sending) | `iamsmartlearner4@gmail.com` | Existing verified Brevo sender address. |
| `EMAIL_FROM_NAME` | Optional | `Debuggerzz` | Sender display name. |
| `EMAIL_REPLY_TO` | Optional | — | Optional reply-to inbox. |
| `EMAIL_DAILY_CAP` | Optional | `240` | Max sheet emails/day (leaves 60/day headroom for Supabase Auth SMTP in Brevo's shared 300/day free pool). |
| `EMAIL_TIMEZONE` | Optional | `Asia/Kolkata` | Default scheduling timezone. |
| `EMAIL_DAILY_SEND_HOUR_IST` | Optional | `8` | Default daily digest send hour (0–23 IST). |
| `EMAIL_WEEKLY_SEND_DAY_IST` | Optional | `0` | Weekly summary weekday (`0` = Sunday). |
| `EMAIL_WEEKLY_SEND_HOUR_IST` | Optional | `9` | Weekly summary send hour (0–23 IST). |
| `EMAIL_UNSUBSCRIBE_SECRET` | Recommended | Falls back to `ENCRYPTION_SECRET` / `CRON_SECRET` | Dedicated HMAC-SHA256 signing secret for stateless unsubscribe links (so rotating `CRON_SECRET` never breaks existing links). |
| `EMAIL_WEBHOOK_SECRET` | Yes (for webhook) | — | Shared secret authenticating `/api/email/webhooks/brevo`. |
| `CRON_SECRET` | Yes | — | Shared secret authenticating `/api/cron/*` endpoints. |

When `SMTP_HOST`, `SMTP_USER`, or `SMTP_PASSWORD` is missing, the transport runs safely in dry-run/skipped mode (`status = 'skipped'`, `provider = 'unconfigured'`) without failing sheet enrollments.

## 3. Transport Behavior (Nodemailer SMTP)

- Uses **Nodemailer** over Brevo SMTP (`smtp-relay.brevo.com:587`, TLSv1.2+ enforced via `requireTLS`).
- Reuses a pooled transporter per runtime config signature (`maxConnections: 3`, `maxMessages: 50`, bounded connection/greeting/socket timeouts).
- Adds RFC 8058 one-click headers (`List-Unsubscribe`, `List-Unsubscribe-Post`) and Brevo tag header (`X-Mailin-Tag`).
- Retry classification:
  - **Transient (retried with exponential backoff 5m → 20m → 60m):** `ECONNECTION`, `ETIMEDOUT`, `ESOCKET`, `ECONNRESET`, `ECONNREFUSED`, `EAI_AGAIN`, `EDNS`, `ENOTFOUND`, `EPIPE`, and SMTP `4xx` replies (`421`, `450`, `451`, `452`, etc.).
  - **Permanent (no retry storm):** `EAUTH` / `530` / `534` / `535` auth errors, `5xx` hard failures, and rejected recipients. Invalid/blocked/hard-bounced addresses are recorded in `email_suppressions`.
- Passwords are redacted from any error string saved to `email_delivery_logs.last_error`.

## 4. Scheduled GitHub Actions Workflows

Both workflows follow the same security pattern as `finalize-battles.yml` (require GitHub Secret `CRON_SECRET` and Variable/Secret `PRODUCTION_APP_URL`):

- `.github/workflows/sheet-email-notifications.yml`
  - Daily progress digest: `30 2 * * *` (08:00 AM IST) -> `GET /api/cron/sheet-daily-emails`
  - Weekly summary: `30 3 * * 0` (Sunday 09:00 AM IST) -> `GET /api/cron/sheet-weekly-emails`
  - Durable pending outbox + transient retry processor: `0 4,8,12,16,20 * * *` (5x/day, 150 runs/mo) -> `GET /api/cron/email-retries`
- `.github/workflows/sync-coding-platforms.yml`
  - Incremental external platform sync: `15 */6 * * *` -> `GET /api/cron/sync-coding-platforms?limit=20`

## 5. Brevo Webhook Setup

Configure a transactional webhook in Brevo pointing to:

- `POST https://<your-domain>/api/email/webhooks/brevo`
- Header: `x-webhook-secret: <EMAIL_WEBHOOK_SECRET>`
- Events: `hard_bounce`, `invalid_email`, `blocked`, `spam`, `unsubscribed`

Matching recipients are added to `email_suppressions` and pending/failed retries are stopped immediately.

## 6. External Platform Integration Notes

- **Codeforces:** Official JSON API (`user.info`, `user.status`, `user.rating`).
- **LeetCode:** Public GraphQL endpoint (`matchedUser`, `userContestRanking`, `recentAcSubmissionList`).
- **CodeChef:** No official public REST JSON API exists. Automated cron jobs preserve last user-synced stats (`status = 'pending'`) and never run shell scraping or fabricate numbers.
- External platform totals are always displayed **separately** from Smart Learn sheet totals to avoid double-counting overlapping problems.

## 7. Student & Admin Surfaces

- Student preferences: `/settings/preferences` (`GET`/`PATCH /api/email/preferences`)
- One-click unsubscribe page: `/unsubscribe?token=...` (`GET`/`POST /api/email/unsubscribe`, supports RFC 8058)
- Admin analytics panel: `/admin` (`EmailAnalyticsCard` & `GET /api/admin/email-analytics`)
