import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type * as ConfigMod from '../src/lib/email/config';
import type * as TokensMod from '../src/lib/email/tokens';
import type * as TransportMod from '../src/lib/email/transport';
import type * as TemplatesMod from '../src/lib/email/templates';
import type * as ServiceMod from '../src/lib/email/service';

// Allow Node v24's native TypeScript runner to resolve extensionless relative imports inside src/lib/email/*
const registerHooksFn = (nodeModule as unknown as {
  registerHooks?: (hooks: {
    resolve: (
      specifier: string,
      context: { parentURL?: string },
      nextResolve: (spec: string, ctx: { parentURL?: string }) => unknown
    ) => unknown;
  }) => void;
}).registerHooks;

registerHooksFn?.({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.includes('/src/lib/email/') &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (fs.existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  DEFAULT_DAILY_EMAIL_CAP,
  DEFAULT_EMAIL_FROM_ADDRESS,
  DEFAULT_EMAIL_FROM_NAME,
  DEFAULT_SMTP_HOST,
  DEFAULT_SMTP_PORT,
  buildDedupKey,
  getEmailRuntimeConfig,
  getIstDayBounds,
  getLocalClockParts,
  getLocalDateKey,
  getRetryBackoffMs,
  getWeeklyIstWindow,
} = (await import(new URL('../src/lib/email/config.ts', import.meta.url).href)) as typeof ConfigMod;

const {
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} = (await import(new URL('../src/lib/email/tokens.ts', import.meta.url).href)) as typeof TokensMod;

const { classifySmtpError, sendTransactionalEmail } = (await import(
  new URL('../src/lib/email/transport.ts', import.meta.url).href
)) as typeof TransportMod;

const {
  buildDailyProgressEmail,
  buildEnrollmentEmail,
  buildWeeklySummaryEmail,
  escapeHtml,
} = (await import(new URL('../src/lib/email/templates.ts', import.meta.url).href)) as typeof TemplatesMod;

const {
  defaultEmailPreferences,
  isNotificationAllowedByPrefs,
} = (await import(new URL('../src/lib/email/service.ts', import.meta.url).href)) as typeof ServiceMod;

const TEST_SECRET = 'unit-test-hmac-secret-value-12345';
const SAMPLE_USER = '11111111-2222-4333-8444-555555555555';
const LINKS = {
  unsubscribeUrl: 'https://example.com/unsubscribe?token=abc',
  managePreferencesUrl: 'https://example.com/settings/preferences',
};

const TEST_SMTP_CONFIG: ConfigMod.EmailRuntimeConfig = {
  provider: 'brevo_smtp',
  smtpHost: 'smtp-relay.brevo.com',
  smtpPort: 587,
  smtpUser: 'smtp-test-user@smtp-brevo.com',
  smtpPassword: 'dummy-smtp-password-for-unit-test',
  smtpSecure: false,
  fromAddress: 'iamsmartlearner4@gmail.com',
  fromName: 'Debuggerzz',
  replyTo: 'iamsmartlearner4@gmail.com',
  siteUrl: 'https://example.com',
  dailyCap: 240,
  dailySendHourIst: 8,
  weeklySendDayIst: 0,
  weeklySendHourIst: 9,
  timezone: 'Asia/Kolkata',
};

const SAMPLE_MESSAGE: TransportMod.OutgoingEmailMessage = {
  to: 'student@example.com',
  toName: 'Test Student',
  subject: 'Daily Progress',
  html: '<p>Hello</p>',
  text: 'Hello',
  tags: ['daily_progress'],
  headers: {
    'List-Unsubscribe': '<https://example.com/api/email/unsubscribe?token=abc>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  },
};

test('IST date/clock helpers convert UTC accurately to Asia/Kolkata', () => {
  const morning = new Date('2026-12-28T02:30:00Z');
  assert.equal(getLocalDateKey(morning), '2026-12-28');
  const parts = getLocalClockParts(morning);
  assert.equal(parts.hour, 8);
  assert.equal(parts.weekday, 1);

  const lateUtc = new Date('2026-12-27T20:00:00Z');
  assert.equal(getLocalDateKey(lateUtc), '2026-12-28');

  const bounds = getIstDayBounds('2026-12-28');
  assert.equal(bounds.startIso, '2026-12-27T18:30:00.000Z');
  assert.equal(bounds.endIso, '2026-12-28T18:30:00.000Z');
});

test('weekly IST window returns exactly 7 unique ordered days', () => {
  const sunday = new Date('2026-12-27T04:00:00Z');
  const win = getWeeklyIstWindow(sunday);
  assert.equal(win.dayKeys.length, 7);
  assert.equal(win.weekStartDateKey, '2026-12-21');
  assert.equal(win.weekEndDateKey, '2026-12-27');
});

test('dedup keys isolate user + notification type + suffix', () => {
  assert.equal(
    buildDedupKey('daily_progress', SAMPLE_USER, '2026-12-28'),
    `daily_progress:${SAMPLE_USER}:2026-12-28`
  );
  assert.notEqual(
    buildDedupKey('daily_progress', SAMPLE_USER, '2026-12-28'),
    buildDedupKey('weekly_summary', SAMPLE_USER, '2026-12-28')
  );
});

test('retry backoff increases exponentially across attempts', () => {
  assert.equal(getRetryBackoffMs(1), 5 * 60 * 1000);
  assert.equal(getRetryBackoffMs(2), 20 * 60 * 1000);
  assert.equal(getRetryBackoffMs(3), 60 * 60 * 1000);
  assert.equal(getRetryBackoffMs(9), 60 * 60 * 1000);
});

test('HMAC unsubscribe tokens verify, reject tampering, and enforce expiry', () => {
  const nowMs = Date.UTC(2026, 11, 28, 12, 0, 0);
  const token = createUnsubscribeToken(SAMPLE_USER, 'daily_progress', {
    secret: TEST_SECRET,
    ttlSeconds: 3600,
    nowMs,
  });

  const ok = verifyUnsubscribeToken(token, { secret: TEST_SECRET, nowMs: nowMs + 1000 });
  assert.deepEqual(ok?.userId, SAMPLE_USER);
  assert.equal(ok?.scope, 'daily_progress');

  assert.equal(verifyUnsubscribeToken(`${token}x`, { secret: TEST_SECRET, nowMs }), null);
  assert.equal(verifyUnsubscribeToken(token, { secret: 'wrong-secret', nowMs }), null);
  assert.equal(verifyUnsubscribeToken(token, { secret: TEST_SECRET, nowMs: nowMs + 4000 * 1000 }), null);
});

test('SMTP config defaults to Brevo relay, port 587 STARTTLS, and verified sender', () => {
  assert.equal(DEFAULT_SMTP_HOST, 'smtp-relay.brevo.com');
  assert.equal(DEFAULT_SMTP_PORT, 587);
  assert.equal(DEFAULT_EMAIL_FROM_ADDRESS, 'iamsmartlearner4@gmail.com');
  assert.equal(DEFAULT_EMAIL_FROM_NAME, 'Debuggerzz');

  const unconf = getEmailRuntimeConfig({});
  assert.equal(unconf.provider, 'unconfigured');
  assert.equal(unconf.smtpHost, 'smtp-relay.brevo.com');
  assert.equal(unconf.smtpPort, 587);
  assert.equal(unconf.smtpSecure, false);
  assert.equal(unconf.fromAddress, 'iamsmartlearner4@gmail.com');
  assert.equal(unconf.fromName, 'Debuggerzz');

  const conf587 = getEmailRuntimeConfig({
    SMTP_HOST: 'smtp-relay.brevo.com',
    SMTP_PORT: '587',
    SMTP_USER: 'user@smtp-brevo.com',
    SMTP_PASSWORD: 'fake-password',
  });
  assert.equal(conf587.provider, 'brevo_smtp');
  assert.equal(conf587.smtpSecure, false);

  const conf465 = getEmailRuntimeConfig({
    SMTP_PORT: '465',
    SMTP_USER: 'user@smtp-brevo.com',
    SMTP_PASSWORD: 'fake-password',
  });
  assert.equal(conf465.smtpSecure, true);
});

test('SMTP error classifier distinguishes retryable connection/4xx errors from permanent failures', () => {
  // Retryable connection & timeout errors
  assert.equal(classifySmtpError({ code: 'ECONNECTION', message: 'connect failed' }).transient, true);
  assert.equal(classifySmtpError({ code: 'ETIMEDOUT', message: 'Connection timeout' }).transient, true);
  assert.equal(classifySmtpError({ code: 'ECONNRESET', message: 'socket hang up' }).transient, true);
  assert.equal(classifySmtpError({ code: 'EAI_AGAIN', message: 'DNS temporary failure' }).transient, true);

  // Retryable SMTP 4xx replies
  assert.equal(classifySmtpError({ responseCode: 421, response: 'Service temporarily unavailable' }).transient, true);
  assert.equal(classifySmtpError({ responseCode: 450, response: 'Mailbox busy' }).transient, true);

  // Permanent auth errors (must NOT retry storm!)
  assert.equal(classifySmtpError({ code: 'EAUTH', responseCode: 535, response: 'Authentication failed' }).transient, false);

  // Permanent recipient suppressions
  assert.equal(
    classifySmtpError({ responseCode: 550, response: 'Invalid recipient address' }).suppressReason,
    'invalid_email'
  );
  assert.equal(
    classifySmtpError({ responseCode: 550, response: 'Sender blocked by suppression list' }).suppressReason,
    'blocked'
  );
  assert.equal(
    classifySmtpError({ responseCode: 554, response: 'Hard bounce recorded' }).suppressReason,
    'hard_bounce'
  );
});

test('sendTransactionalEmail skips cleanly when SMTP env vars are unset', async () => {
  let called = false;
  const result = await sendTransactionalEmail(
    SAMPLE_MESSAGE,
    { ...TEST_SMTP_CONFIG, provider: 'unconfigured', smtpUser: '', smtpPassword: '' },
    {
      transporter: {
        sendMail: async () => {
          called = true;
          return { messageId: 'should-not-run', accepted: [], rejected: [] };
        },
      },
    }
  );
  assert.equal(called, false);
  assert.equal(result.ok, false);
  assert.equal(result.skipped, true);
  assert.equal(result.provider, 'unconfigured');
  assert.equal(result.transient, false);
});

test('sendTransactionalEmail sends via Nodemailer transporter and forwards headers/tags', async () => {
  let captured: Record<string, unknown> = {};
  const result = await sendTransactionalEmail(SAMPLE_MESSAGE, TEST_SMTP_CONFIG, {
    transporter: {
      sendMail: async (mailOptions) => {
        captured = mailOptions as Record<string, unknown>;
        return { messageId: '<msg-123@brevo>', accepted: ['student@example.com'], rejected: [] };
      },
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.provider, 'brevo_smtp');
  assert.equal(result.messageId, '<msg-123@brevo>');
  assert.equal(result.transient, false);
  assert.deepEqual(captured.from, { name: 'Debuggerzz', address: 'iamsmartlearner4@gmail.com' });
  assert.deepEqual(captured.to, { name: 'Test Student', address: 'student@example.com' });
  const headers = captured.headers as Record<string, string> | undefined;
  assert.equal(headers?.['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal(headers?.['X-Mailin-Tag'], 'daily_progress');
});

test('sendTransactionalEmail handles SMTP retryable errors, permanent rejections, and redacts password', async () => {
  // 1) Transient connection error -> retryable
  const connErr = await sendTransactionalEmail(SAMPLE_MESSAGE, TEST_SMTP_CONFIG, {
    transporter: {
      sendMail: async () => {
        throw Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' });
      },
    },
  });
  assert.equal(connErr.ok, false);
  assert.equal(connErr.transient, true);

  // 2) Temporary 421 -> retryable
  const temp421 = await sendTransactionalEmail(SAMPLE_MESSAGE, TEST_SMTP_CONFIG, {
    transporter: {
      sendMail: async () => {
        throw Object.assign(new Error('Try again later'), { responseCode: 421, response: '421 try later' });
      },
    },
  });
  assert.equal(temp421.ok, false);
  assert.equal(temp421.transient, true);
  assert.equal(temp421.responseCode, 421);

  // 3) Rejected recipient -> permanent + invalid_email suppression
  const rejected = await sendTransactionalEmail(SAMPLE_MESSAGE, TEST_SMTP_CONFIG, {
    transporter: {
      sendMail: async () => ({ messageId: 'none', accepted: [], rejected: ['student@example.com'] }),
    },
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.transient, false);
  assert.equal(rejected.suppressReason, 'invalid_email');

  // 4) Auth error containing password -> permanent + redacted error string
  const authErr = await sendTransactionalEmail(SAMPLE_MESSAGE, TEST_SMTP_CONFIG, {
    transporter: {
      sendMail: async () => {
        throw Object.assign(
          new Error(`Auth failed for ${TEST_SMTP_CONFIG.smtpPassword}`),
          { code: 'EAUTH', responseCode: 535, response: '535 Authentication failed' }
        );
      },
    },
  });
  assert.equal(authErr.ok, false);
  assert.equal(authErr.transient, false);
  assert.ok(!authErr.error?.includes(TEST_SMTP_CONFIG.smtpPassword));
});

test('preference gating immediately blocks opted-out or globally unsubscribed users', () => {
  const prefs = defaultEmailPreferences(SAMPLE_USER);
  assert.equal(isNotificationAllowedByPrefs(prefs, 'sheet_enrollment'), true);
  assert.equal(isNotificationAllowedByPrefs(prefs, 'daily_progress'), true);
  assert.equal(isNotificationAllowedByPrefs(prefs, 'weekly_summary'), true);

  assert.equal(
    isNotificationAllowedByPrefs({ ...prefs, daily_progress_enabled: false }, 'daily_progress'),
    false
  );
  assert.equal(
    isNotificationAllowedByPrefs({ ...prefs, unsubscribed_all: true }, 'sheet_enrollment'),
    false
  );
  assert.equal(
    isNotificationAllowedByPrefs({ ...prefs, unsubscribed_all: true }, 'weekly_summary'),
    false
  );
});

test('email templates escape dynamic HTML and render zero-solve vs active copy + footer links', () => {
  assert.equal(escapeHtml('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');

  const enroll = buildEnrollmentEmail({
    studentName: 'Adi <b>Test</b>',
    sheetTitle: 'DSA for Freshers',
    sheetId: 'sheet-123',
    totalQuestions: 240,
    siteUrl: 'https://example.com',
    links: LINKS,
  });
  assert.ok(enroll.html.includes('&lt;b&gt;Test&lt;/b&gt;'));
  assert.ok(!enroll.html.includes('<b>Test</b>'));
  assert.ok(enroll.html.includes('240'));
  assert.ok(enroll.html.includes(LINKS.unsubscribeUrl));

  const zeroDaily = buildDailyProgressEmail({
    studentName: 'Riya',
    dateLabel: 'Dec 28',
    solvedToday: 0,
    totalSolvedAcrossSheets: 12,
    remainingQuestions: 88,
    progressPct: 12,
    recentCompleted: [],
    siteUrl: 'https://example.com',
    links: LINKS,
  });
  assert.ok(zeroDaily.html.includes('Gentle reminder'));
  assert.ok(zeroDaily.text.includes(LINKS.managePreferencesUrl));

  const activeDaily = buildDailyProgressEmail({
    studentName: 'Riya',
    dateLabel: 'Dec 28',
    solvedToday: 3,
    totalSolvedAcrossSheets: 15,
    remainingQuestions: 85,
    progressPct: 15,
    recentCompleted: [{ title: 'Two Sum', sheetTitle: 'DSA for Freshers' }],
    siteUrl: 'https://example.com',
    links: LINKS,
  });
  assert.ok(activeDaily.html.includes('Two Sum'));
  assert.ok(activeDaily.html.includes("You&#39;re doing great!"));

  const weekly = buildWeeklySummaryEmail({
    studentName: 'Riya',
    weekLabel: 'Dec 21 – Dec 27',
    totalSolvedThisWeek: 9,
    totalEnrolledSheets: 2,
    totalSolvedAcrossSheets: 30,
    totalQuestionsAcrossSheets: 100,
    overallCompletionPct: 30,
    dailyActivity: [
      { label: 'Mon', count: 2 },
      { label: 'Tue', count: 0 },
      { label: 'Wed', count: 4 },
      { label: 'Thu', count: 1 },
      { label: 'Fri', count: 0 },
      { label: 'Sat', count: 2 },
      { label: 'Sun', count: 0 },
    ],
    bestDayLabel: 'Wed',
    bestDayCount: 4,
    sheetBreakdown: [
      { sheetTitle: 'DSA for Freshers', solved: 20, total: 60, progressPct: 33, solvedThisWeek: 6 },
    ],
    externalPlatforms: [
      {
        platform: 'LEETCODE',
        handle: 'riya_dev',
        totalSolved: 150,
        rating: 1620,
        rank: '#12000',
        solvedThisWeek: 5,
        contestsTotal: 4,
        lastSyncedAt: '2026-12-28T00:00:00Z',
      },
    ],
    contestsParticipated: 2,
    siteUrl: 'https://example.com',
    links: LINKS,
  });
  assert.ok(weekly.html.includes('Tracked Separately'));
  assert.ok(weekly.html.includes('avoid double-counting'));
  assert.ok(weekly.html.includes('Wed'));
  assert.ok(weekly.html.includes(LINKS.unsubscribeUrl));
});

test('daily cap leaves headroom below Brevo 300/day free SMTP shared pool', () => {
  assert.equal(DEFAULT_DAILY_EMAIL_CAP, 240);
  assert.ok(DEFAULT_DAILY_EMAIL_CAP <= 250);
});

test('migration 165 enforces atomic FOR UPDATE SKIP LOCKED claiming, quota RPCs, and locked-down grants', () => {
  const sqlPath = new URL('../supabase/migrations/165_sheet_email_notifications_and_sync.sql', import.meta.url);
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.ok(sql.includes('FOR UPDATE SKIP LOCKED'));
  assert.ok(sql.includes('claim_email_jobs'));
  assert.ok(sql.includes('claim_email_job_by_id'));
  assert.ok(sql.includes('reserve_daily_email_quota'));
  assert.ok(sql.includes('release_daily_email_quota'));
  assert.ok(sql.includes('email_daily_counters'));
  assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.claim_email_jobs'));
  assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.claim_email_jobs'));
  assert.ok(sql.includes("'processing'"));
  assert.ok(sql.includes('locked_at TIMESTAMPTZ'));
  assert.ok(sql.includes('DEFAULT 240'));
});

test('GitHub Actions email workflow prevents overlaps and minimizes private-repo minutes', () => {
  const wfPath = new URL('../../.github/workflows/sheet-email-notifications.yml', import.meta.url);
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('group: sheet-email-notifications'));
  assert.ok(wf.includes('cancel-in-progress: false'));
  assert.ok(!wf.includes('*/30 * * * *'));
  assert.ok(wf.includes('0 4,8,12,16,20 * * *'));
});
