import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type * as ConfigMod from '../src/lib/email/config';
import type * as BrevoMod from '../src/lib/email/brevoClient';
import type * as SanitizeMod from '../src/lib/email/sanitize';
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
  BREVO_FREE_DAILY_LIMIT,
  DEFAULT_CANONICAL_APP_HOST,
  DEFAULT_CANONICAL_APP_URL,
  DEFAULT_DAILY_EMAIL_CAP,
  DEFAULT_EMAIL_FROM_ADDRESS,
  DEFAULT_EMAIL_FROM_NAME,
  DEFAULT_SMTP_HOST,
  DEFAULT_SMTP_PORT,
  DEFAULT_WEEKLY_SEND_HOUR_IST,
  EMAIL_CATEGORY_LABELS,
  NOTIFICATION_PRIORITY,
  buildDedupKey,
  getCanonicalAppUrl,
  getEmailRuntimeConfig,
  getIstDayBounds,
  getLocalClockParts,
  getLocalDateKey,
  getNextSendingWindowIso,
  getRetryBackoffMs,
  getRolling24HourWindow,
  getWeeklyIstWindow,
  isSafeExternalUrl,
  mapNotificationTypeToCategory,
} = (await import(new URL('../src/lib/email/config.ts', import.meta.url).href)) as typeof ConfigMod;

const {
  buildBrevoEventDedupKey,
  classifyBrevoSourceAttribution,
  normalizeBrevoDailyReport,
  normalizeBrevoEventType,
  syncBrevoAnalytics,
} = (await import(new URL('../src/lib/email/brevoClient.ts', import.meta.url).href)) as typeof BrevoMod;

const {
  sanitizeEmailHtml,
  sanitizeEmailHref,
  sanitizeHeaderText,
  stripHtmlToText,
} = (await import(new URL('../src/lib/email/sanitize.ts', import.meta.url).href)) as typeof SanitizeMod;

const {
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} = (await import(new URL('../src/lib/email/tokens.ts', import.meta.url).href)) as typeof TokensMod;

const { classifySmtpError, sendTransactionalEmail } = (await import(
  new URL('../src/lib/email/transport.ts', import.meta.url).href
)) as typeof TransportMod;

const {
  buildBattleLifecycleEmail,
  buildCodingBattleEmail,
  buildCourseEnrollmentEmail,
  buildCustomCampaignEmail,
  buildDailyProgressEmail,
  buildDailyStudentReportEmail,
  buildEnrollmentEmail,
  buildNewYear2027FlyerEmail,
  buildWeeklySummaryEmail,
  escapeHtml,
} = (await import(new URL('../src/lib/email/templates.ts', import.meta.url).href)) as typeof TemplatesMod;

const {
  defaultEmailPreferences,
  isEligibleStudentProfile,
  isNotificationAllowedByPrefs,
  maybeSendCronFailureAlert,
  processDailyProgressBatch,
  recordCronExecutionAudit,
} = (await import(new URL('../src/lib/email/service.ts', import.meta.url).href)) as typeof ServiceMod;

import type * as ProgressMod from '../src/lib/email/progress';
const { filterContestsForTodayIst, getStudentDailyReportData, getStudentWeeklyDigestStats } = (await import(
  new URL('../src/lib/email/progress.ts', import.meta.url).href
)) as typeof ProgressMod;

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

test('GitHub Actions email workflow prevents overlaps, replaces Sunday daily with weekly at 8 AM IST', () => {
  const wfPath = new URL('../../.github/workflows/sheet-email-notifications.yml', import.meta.url);
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('group: sheet-email-notifications'));
  assert.ok(wf.includes('cancel-in-progress: false'));
  assert.ok(!wf.includes('*/30 * * * *'));
  assert.ok(wf.includes("cron: '30 2 * * 1-6'"));
  assert.ok(wf.includes("cron: '30 2 * * 0'"));
  assert.ok(wf.includes('EVENT_SCHEDULE:-}" = "30 2 * * 1-6"'));
  assert.ok(wf.includes('EVENT_SCHEDULE:-}" = "30 2 * * 0"'));
  assert.ok(wf.includes('0 4,8,12,16,20 * * *'));
  assert.equal(DEFAULT_WEEKLY_SEND_HOUR_IST, 8);
});

// Minimal chainable mock Supabase client for isolated unit/integration tests
function createMockAdminClient(tables: Record<string, any[]>, options?: { missingTables?: string[]; rpcImpl?: (name: string, args: any) => any }) {
  const missingSet = new Set(options?.missingTables || []);

  function makeBuilder(tableName: string) {
    const state = {
      filters: [] as Array<(row: any) => boolean>,
      head: false,
      countExact: false,
      limitCount: null as number | null,
      orderCol: null as string | null,
      orderAsc: true,
      singleMode: false,
      maybeSingleMode: false,
    };

    const resolveRows = () => {
      if (missingSet.has(tableName)) {
        return { data: null, count: 0, error: { code: '42P01', message: `relation "public.${tableName}" does not exist` } };
      }
      let rows = (tables[tableName] || []).filter((r) => state.filters.every((fn) => fn(r)));
      if (state.orderCol) {
        const col = state.orderCol;
        rows = [...rows].sort((a, b) => {
          const av = String(a[col] ?? '');
          const bv = String(b[col] ?? '');
          return state.orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      const totalCount = rows.length;
      if (state.limitCount !== null) rows = rows.slice(0, state.limitCount);
      if (state.singleMode) {
        return rows[0] ? { data: rows[0], count: 1, error: null } : { data: null, count: 0, error: { code: 'PGRST116', message: 'Not found' } };
      }
      if (state.maybeSingleMode) {
        return { data: rows[0] || null, count: rows[0] ? 1 : 0, error: null };
      }
      if (state.head) {
        return { data: null, count: totalCount, error: null };
      }
      return { data: rows, count: state.countExact ? totalCount : null, error: null };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) state.head = true;
        if (opts?.count === 'exact') state.countExact = true;
        return builder;
      },
      eq(col: string, val: any) {
        state.filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: any) {
        state.filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: any[]) {
        const set = new Set(vals);
        state.filters.push((r) => set.has(r[col]));
        return builder;
      },
      gt(col: string, val: any) {
        state.filters.push((r) => (r[col] ?? 0) > val);
        return builder;
      },
      gte(col: string, val: any) {
        state.filters.push((r) => String(r[col] ?? '') >= String(val));
        return builder;
      },
      lt(col: string, val: any) {
        state.filters.push((r) => String(r[col] ?? '') < String(val));
        return builder;
      },
      or(expr: string) {
        if (expr === 'last_login_at.not.is.null,xp.gt.0') {
          state.filters.push((r) => Boolean(r.last_login_at) || Number(r.xp || 0) > 0);
        }
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        state.orderCol = col;
        state.orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        state.limitCount = n;
        return builder;
      },
      single() {
        state.singleMode = true;
        return builder;
      },
      maybeSingle() {
        state.maybeSingleMode = true;
        return builder;
      },
      then(onFulfilled: any, onRejected: any) {
        return Promise.resolve(resolveRows()).then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  return {
    from: (tableName: string) => makeBuilder(tableName),
    rpc: async (name: string, args: any) => (options?.rpcImpl ? options.rpcImpl(name, args) : { data: null, error: null }),
  };
}

test('student-only recipient filter strictly rejects admin, instructor, developer, super_admin, mentor, and suspended users', () => {
  assert.equal(isEligibleStudentProfile({ email: 's@example.com', role: 'student', status: 'active' }), true);
  assert.equal(isEligibleStudentProfile({ email: 's@example.com', role: 'student', status: null }), true);
  assert.equal(isEligibleStudentProfile({ email: 'a@example.com', role: 'admin', status: 'active' }), false);
  assert.equal(isEligibleStudentProfile({ email: 'i@example.com', role: 'instructor', status: 'active' }), false);
  assert.equal(isEligibleStudentProfile({ email: 'd@example.com', role: 'developer', status: 'active' }), false);
  assert.equal(isEligibleStudentProfile({ email: 'sa@example.com', role: 'super_admin', status: 'active' }), false);
  assert.equal(isEligibleStudentProfile({ email: 'm@example.com', role: 'mentor', status: 'active' }), false);
  assert.equal(isEligibleStudentProfile({ email: 's@example.com', role: 'student', status: 'suspended' }), false);
  assert.equal(isEligibleStudentProfile({ email: '', role: 'student', status: 'active' }), false);
  assert.equal(isEligibleStudentProfile(null), false);
});

test('course_enrollment preference gating and dedup key work independently from sheet_enrollment', () => {
  const prefs = defaultEmailPreferences(SAMPLE_USER);
  assert.equal(isNotificationAllowedByPrefs(prefs, 'course_enrollment'), true);
  assert.equal(
    isNotificationAllowedByPrefs({ ...prefs, enrollment_confirmation_enabled: false }, 'course_enrollment'),
    false
  );
  assert.equal(
    isNotificationAllowedByPrefs({ ...prefs, unsubscribed_all: true }, 'course_enrollment'),
    false
  );
  assert.notEqual(
    buildDedupKey('course_enrollment', SAMPLE_USER, 'course-1'),
    buildDedupKey('sheet_enrollment', SAMPLE_USER, 'course-1')
  );
});

test('isSafeExternalUrl accepts verified HTTPS contest hosts and rejects unsafe schemes or unknown domains', () => {
  assert.equal(isSafeExternalUrl('https://codeforces.com/contest/2000', { verifiedContestHostOnly: true }), true);
  assert.equal(isSafeExternalUrl('https://www.codechef.com/START200', { verifiedContestHostOnly: true }), true);
  assert.equal(isSafeExternalUrl('https://leetcode.com/contest/weekly-contest-450', { verifiedContestHostOnly: true }), true);
  assert.equal(isSafeExternalUrl('https://practice.geeksforgeeks.org/contest/gfg-weekly', { verifiedContestHostOnly: true }), true);
  assert.equal(isSafeExternalUrl('https://www.naukri.com/code360/contests/weekly', { verifiedContestHostOnly: true }), true);

  assert.equal(isSafeExternalUrl('http://codeforces.com/contest/2000', { verifiedContestHostOnly: true }), false);
  assert.equal(isSafeExternalUrl('javascript:alert(1)', { verifiedContestHostOnly: true }), false);
  assert.equal(isSafeExternalUrl('https://evil.example.com/contest/1', { verifiedContestHostOnly: true }), false);
  assert.equal(isSafeExternalUrl('not-a-url', { verifiedContestHostOnly: true }), false);
  assert.equal(isSafeExternalUrl(null, { verifiedContestHostOnly: true }), false);
});

test('processDailyProgressBatch blocks daily reports on Sunday so weekly wrap-up replaces it', async () => {
  const sundayMorningIst = new Date('2026-12-27T02:30:00Z'); // Sun 8:00 AM IST
  const mockAdmin = createMockAdminClient({
    email_schedule_config: [
      { id: 1, timezone: 'Asia/Kolkata', daily_send_hour_ist: 8, weekly_send_day_ist: 0, weekly_send_hour_ist: 8, daily_email_cap: 240, is_enabled: true },
    ],
    coding_sheet_enrollments: [{ user_id: SAMPLE_USER }],
    enrollments: [],
  });

  const summary = await processDailyProgressBatch({ adminClient: mockAdmin, now: sundayMorningIst });
  assert.equal(summary.reason, 'sunday_replaced_by_weekly_report');
  assert.equal(summary.sent, 0);
});

test('multiple students receive isolated personalized daily & weekly reports with no overlap double-counting or fake rank delta', async () => {
  const s1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const s2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const tables = {
    profiles: [
      { id: s1, name: 'Aarav', email: 'aarav@example.com', role: 'student', status: 'active', is_verified: true, last_login_at: '2026-12-20T00:00:00Z', xp: 450 },
      { id: s2, name: 'Diya', email: 'diya@example.com', role: 'student', status: 'active', is_verified: true, last_login_at: '2026-12-20T00:00:00Z', xp: 900 },
      { id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'admin', status: 'active', is_verified: true, last_login_at: '2026-12-20T00:00:00Z', xp: 5000 },
    ],
    enrollments: [
      { user_id: s1, course_id: 'c1', status: 'approved', courses: { id: 'c1', title: 'FastAPI Mastery', lesson_count: 4, is_deleted: false } },
    ],
    lessons: [
      { id: 'l1', course_id: 'c1' },
      { id: 'l2', course_id: 'c1' },
      { id: 'l3', course_id: 'c1' },
      { id: 'l4', course_id: 'c1' },
    ],
    lesson_progress: [
      { user_id: s1, lesson_id: 'l1', completed: true, completed_at: '2026-12-24T10:00:00Z' },
      { user_id: s1, lesson_id: 'l2', completed: true, completed_at: '2026-12-25T10:00:00Z' },
    ],
    coding_sheet_enrollments: [
      { user_id: s1, sheet_id: 'sh1', coding_sheets: { id: 'sh1', title: 'DSA Freshers', slug: 'dsa-freshers', sheet_type: 'DSA' } },
      { user_id: s1, sheet_id: 'sh2', coding_sheets: { id: 'sh2', title: 'Beginner Coder', slug: 'beginner-coder', sheet_type: 'DSA' } },
    ],
    coding_sheet_problems: [
      { sheet_id: 'sh1', problem_id: 'p1', coding_problems: { id: 'p1', title: 'Two Sum' } },
      { sheet_id: 'sh1', problem_id: 'p2', coding_problems: { id: 'p2', title: 'Valid Parentheses' } },
      { sheet_id: 'sh2', problem_id: 'p1', coding_problems: { id: 'p1', title: 'Two Sum' } }, // Overlapping problem!
    ],
    coding_submissions: [
      { student_id: s1, problem_id: 'p1', status: 'ACCEPTED', created_at: '2026-12-26T06:00:00Z' },
      { student_id: s1, problem_id: 'p1', status: 'ACCEPTED', created_at: '2026-12-26T07:00:00Z' }, // Duplicate accepted!
      { student_id: s1, problem_id: 'p2', status: 'WRONG_ANSWER', created_at: '2026-12-26T08:00:00Z' },
    ],
    user_badges: [
      { user_id: s1, earned_at: '2026-12-25T12:00:00Z', badges: { name: 'XP Rookie', description: 'Earned 20 XP' } },
    ],
    xp_log: [
      { user_id: s1, xp_amount: 50, created_at: '2026-12-25T12:00:00Z' },
      { user_id: s1, xp_amount: 20, created_at: '2026-12-26T06:00:00Z' },
      { user_id: s1, xp_amount: 300, created_at: '2026-11-01T06:00:00Z' }, // Older than this week!
    ],
    student_external_accounts: [],
  };

  const mockAdmin = createMockAdminClient(tables, {
    missingTables: ['contest_registrations', 'weekly_leaderboard_snapshots'],
  });

  const contests = [
    {
      title: 'Codeforces Round 999',
      platform: 'CODEFORCES',
      startTimeIstLabel: 'Sat, 2 Jan, 8:05 pm IST',
      registerUrl: 'https://codeforces.com/contest/999',
      registrationStatus: 'Not tracked',
      deadlineLabel: null,
    },
  ];

  const [report1, report2] = await Promise.all([
    getStudentDailyReportData({
      adminClient: mockAdmin,
      userId: s1,
      studentName: 'Aarav',
      dateKey: '2026-12-26',
      dateLabel: 'Dec 26',
      siteUrl: 'https://example.com',
      weeklyContests: contests,
      links: LINKS,
      now: new Date('2026-12-26T08:00:00Z'),
    }),
    getStudentDailyReportData({
      adminClient: mockAdmin,
      userId: s2,
      studentName: 'Diya',
      dateKey: '2026-12-26',
      dateLabel: 'Dec 26',
      siteUrl: 'https://example.com',
      weeklyContests: contests,
      links: LINKS,
      now: new Date('2026-12-26T08:00:00Z'),
    }),
  ]);

  // Student 1: 1 unique solved in rolling 24h (p1 NOT double-counted across sh1 & sh2 or duplicate submissions), 2 unique questions
  assert.equal(report1.solvedLast24h, 1);
  assert.equal(report1.solvedToday, 1);
  assert.equal(report1.totalSolvedAcrossSheets, 1);
  assert.equal(report1.remainingAcrossSheets, 1);
  assert.equal(report1.overallSheetProgressPct, 50);
  // Courses intentionally omitted from daily report (kept only in weekly wrap-up)
  assert.equal(report1.courses, undefined);
  assert.equal(report1.sheets[0].sheetUrl, 'https://example.com/code-arena/sheets/dsa-freshers');

  // Student 2: clean empty data with zero cross-leakage from Student 1
  assert.equal(report2.courses, undefined);
  assert.equal(report2.sheets.length, 0);
  assert.equal(report2.solvedLast24h, 0);
  assert.equal(report2.totalSolvedAcrossSheets, 0);

  // Weekly report for Student 1
  const weekly = await getStudentWeeklyDigestStats(mockAdmin, s1, new Date('2026-12-27T02:30:00Z'));
  assert.equal(weekly.totalSolvedThisWeek, 1); // p1 counted ONCE despite 2 overlapping sheets & 2 ACCEPTED rows
  assert.equal(weekly.totalAttemptedThisWeek, 2); // p1 + p2 distinct attempted
  assert.equal(weekly.weeklyXpEarned, 70); // Only this week's xp_log (50 + 20)
  assert.equal(weekly.lifetimeXp, 450); // profiles.xp (distinct from weekly!)
  assert.equal(weekly.currentRank, 2); // Diya (900) > Aarav (450); Admin (5000) excluded!
  assert.equal(weekly.previousWeekRank, null); // Missing snapshot table handled honestly
  assert.equal(weekly.contestsParticipated, 0); // Missing contest_registrations handled honestly
  assert.deepEqual(weekly.badgesEarnedThisWeek, [{ name: 'XP Rookie', description: 'Earned 20 XP' }]);
  assert.equal(weekly.coursesProgressedCount, 1);
  assert.equal(weekly.coursesCompletedCount, 0);
});

test('all email templates obey strict white/black/green/gray palette with zero blue or purple hex codes', () => {
  const renderedList = [
    buildEnrollmentEmail({
      studentName: 'Adi',
      sheetTitle: 'DSA Sheet',
      sheetId: 'id-1',
      sheetSlug: 'dsa-sheet',
      totalQuestions: 100,
      enrolledDateLabel: 'Dec 28, 2026',
      siteUrl: 'https://example.com',
      links: LINKS,
    }),
    buildCourseEnrollmentEmail({
      studentName: 'Adi',
      courseTitle: 'FastAPI Mastery',
      courseId: 'course-1',
      totalLessons: 12,
      enrolledDateLabel: 'Dec 28, 2026',
      siteUrl: 'https://example.com',
      links: LINKS,
    }),
    buildCodingBattleEmail({
      studentName: 'Adi <script>alert(1)</script>',
      subject: 'Weekend SDE Battle',
      heading: 'Get Ready for Battle',
      bodyText: 'Round starts sharply at 8 PM IST.\n\nUse the join code above.',
      battleTitle: 'Weekend SDE Battle #4',
      battleStartIstLabel: 'Sat, 2 Jan, 8:00 pm IST',
      durationMinutes: 90,
      joinCode: 'BCE-X9K2P',
      ctaLabel: 'Open Code Arena',
      ctaUrl: 'https://example.com/code-arena',
      links: LINKS,
    }),
    buildDailyStudentReportEmail({
      studentName: 'Adi',
      dateLabel: 'Dec 28',
      activitySummary: 'You are tracking 1 active course.',
      courses: [
        {
          courseTitle: 'FastAPI Mastery',
          courseUrl: 'https://example.com/courses/course-1',
          completedLessons: 3,
          totalLessons: 10,
          pendingLessons: 7,
          progressPct: 30,
          latestActivityLabel: 'Dec 27, 8:00 pm IST',
        },
      ],
      sheets: [
        {
          sheetTitle: 'DSA Sheet',
          sheetUrl: 'https://example.com/code-arena/sheets/dsa-sheet',
          totalQuestions: 100,
          solvedQuestions: 25,
          remainingQuestions: 75,
          progressPct: 25,
          recentSolved: ['Two Sum'],
        },
      ],
      contests: [
        {
          title: 'Weekly Contest',
          platform: 'LEETCODE',
          startTimeIstLabel: 'Sun, 3 Jan, 8:00 am IST',
          registerUrl: 'https://leetcode.com/contest/weekly-contest',
          registrationStatus: 'Not tracked',
          deadlineLabel: null,
        },
      ],
      solvedToday: 1,
      totalSolvedAcrossSheets: 25,
      remainingAcrossSheets: 75,
      overallSheetProgressPct: 25,
      recentCompleted: [{ title: 'Two Sum', sheetTitle: 'DSA Sheet' }],
      siteUrl: 'https://example.com',
      links: LINKS,
    }),
    buildDailyProgressEmail({
      studentName: 'Adi',
      dateLabel: 'Dec 28',
      solvedToday: 0,
      totalSolvedAcrossSheets: 5,
      remainingQuestions: 95,
      progressPct: 5,
      recentCompleted: [],
      siteUrl: 'https://example.com',
      links: LINKS,
    }),
    buildWeeklySummaryEmail({
      studentName: 'Adi',
      weekLabel: 'Dec 21 – Dec 27',
      totalSolvedThisWeek: 4,
      totalAttemptedThisWeek: 6,
      totalEnrolledSheets: 1,
      totalSolvedAcrossSheets: 25,
      totalQuestionsAcrossSheets: 100,
      overallCompletionPct: 25,
      dailyActivity: [{ label: 'Mon', count: 2 }, { label: 'Tue', count: 2 }],
      bestDayLabel: 'Mon',
      bestDayCount: 2,
      sheetBreakdown: [{ sheetTitle: 'DSA Sheet', solved: 25, total: 100, progressPct: 25, solvedThisWeek: 4 }],
      courseBreakdown: [{ courseTitle: 'FastAPI Mastery', completedLessons: 3, totalLessons: 10, progressPct: 30, completedThisWeek: 2, isCompleted: false }],
      badgesEarnedThisWeek: [{ name: 'XP Rookie', description: 'Earned 20 XP' }],
      weeklyXpEarned: 70,
      lifetimeXp: 450,
      currentRank: 2,
      previousWeekRank: null,
      bestAchievement: 'Earned the "XP Rookie" badge!',
      nextGoals: ['Complete 2 lessons in FastAPI Mastery (7 remaining).'],
      externalPlatforms: [],
      contestsParticipated: 0,
      siteUrl: 'https://example.com',
      links: LINKS,
    }),
  ];

  for (const email of renderedList) {
    assert.ok(!email.html.includes('<script>alert(1)</script>'));
    assert.ok(email.html.includes('Open App'));
    assert.ok(email.html.includes(DEFAULT_CANONICAL_APP_HOST) || email.html.includes('example.com'));
    const hexMatches = email.html.match(/#[0-9a-fA-F]{6}/g) || [];
    for (const hex of hexMatches) {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      // Reject any blue/purple dominant color (b exceeds g by >15, or blue/purple where b >= g and b exceeds r by >15)
      const isBlueOrPurple = b - g > 15 || (b >= g && b - r > 15);
      assert.equal(isBlueOrPurple, false, `Unexpected blue/purple hex code ${hex} in email template`);
    }
  }
});

test('HTML sanitizer strips scripts, event handlers, javascript URLs, and keeps safe formatting', () => {
  const dirty =
    '<p onclick="alert(1)">Hello <strong>World</strong></p>' +
    '<script>evil()</script>' +
    '<iframe src="https://evil.test"></iframe>' +
    '<a href="javascript:alert(1)">bad</a>' +
    '<a href="https://institute-ashen.vercel.app">good</a>' +
    '<span style="color:#15803d;background:url(javascript:1)">styled</span>';

  const clean = sanitizeEmailHtml(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('evil()'));
  assert.ok(!clean.includes('<iframe'));
  assert.ok(!clean.includes('onclick'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(clean.includes('<strong>World</strong>'));
  assert.ok(clean.includes('href="https://institute-ashen.vercel.app/'));
  assert.ok(clean.includes('color:#15803d'));
  assert.ok(!clean.includes('url('));
  assert.ok(stripHtmlToText(clean).includes('Hello World'));
  assert.equal(sanitizeEmailHref('data:text/html,hi'), null);
  assert.equal(sanitizeEmailHref('//evil.com'), null);
  assert.equal(sanitizeEmailHref('/code-arena'), '/code-arena');
});

test('header injection sanitizer strips CR/LF and transport guards subject/headers', async () => {
  assert.equal(sanitizeHeaderText('Hello\r\nBcc: evil@test.com'), 'Hello Bcc: evil@test.com');

  let captured: Record<string, unknown> = {};
  const result = await sendTransactionalEmail(
    {
      ...SAMPLE_MESSAGE,
      subject: 'Update\r\nBcc: attacker@evil.com',
      toName: 'Alice\r\nInjected',
      headers: {
        'X-Custom\r\nEvil': 'value\r\nInjected',
      },
    },
    TEST_SMTP_CONFIG,
    {
      transporter: {
        sendMail: async (opts) => {
          captured = opts as Record<string, unknown>;
          return { messageId: 'ok', accepted: ['student@example.com'], rejected: [] };
        },
      },
    }
  );
  assert.equal(result.ok, true);
  assert.ok(!String(captured.subject).includes('\r'));
  assert.ok(!String(captured.subject).includes('\n'));
  const toObj = captured.to as { name: string };
  assert.ok(!toObj.name.includes('\r'));
  assert.ok(!toObj.name.includes('\n'));
});

test('quota rollover schedules next IST sending day and priority orders critical sends before bulk campaigns', () => {
  assert.equal(BREVO_FREE_DAILY_LIMIT, 300);
  assert.equal(DEFAULT_DAILY_EMAIL_CAP, 240);
  assert.ok(NOTIFICATION_PRIORITY.battle_start < NOTIFICATION_PRIORITY.daily_progress);
  assert.ok(NOTIFICATION_PRIORITY.sheet_enrollment < NOTIFICATION_PRIORITY.manual_campaign);
  assert.ok(NOTIFICATION_PRIORITY.signup_confirmation === 1);

  const evening = new Date('2026-12-28T15:00:00Z'); // 8:30 PM IST Dec 28
  const next = getNextSendingWindowIso(evening, 8, 'Asia/Kolkata');
  assert.equal(next.dateKey, '2026-12-29');
  assert.equal(next.scheduledForIso, '2026-12-29T02:30:00.000Z'); // 8:00 AM IST Dec 29
});

test('all 9 dashboard categories map cleanly and canonical branding appears in custom + battle lifecycle emails', () => {
  assert.equal(Object.keys(EMAIL_CATEGORY_LABELS).length, 9);
  assert.equal(mapNotificationTypeToCategory('signup_confirmation'), 'signup_confirmation');
  assert.equal(mapNotificationTypeToCategory('password_reset'), 'password_reset');
  assert.equal(mapNotificationTypeToCategory('course_enrollment'), 'enrollment_confirmation');
  assert.equal(mapNotificationTypeToCategory('battle_winner'), 'battle_notifications');
  assert.equal(mapNotificationTypeToCategory('manual_campaign'), 'manual_campaigns');
  assert.equal(getCanonicalAppUrl({}), DEFAULT_CANONICAL_APP_URL);

  const custom = buildCustomCampaignEmail({
    recipientName: 'Riya',
    topic: 'Institute Notice',
    subject: 'New Course Live',
    heading: 'FastAPI v2 is Live',
    bodyHtml: '<p>Start learning now!</p><script>bad()</script>',
    ctaLabel: 'Open Courses',
    ctaUrl: `${DEFAULT_CANONICAL_APP_URL}/courses`,
    siteUrl: DEFAULT_CANONICAL_APP_URL,
    links: LINKS,
  });
  assert.ok(custom.html.includes('DEBUGGERZZ'));
  assert.ok(custom.html.includes('Open App'));
  assert.ok(custom.html.includes(DEFAULT_CANONICAL_APP_HOST));
  assert.ok(!custom.html.includes('<script>'));

  const events = [
    'battle_invitation',
    'battle_reminder',
    'battle_registration',
    'battle_start',
    'battle_result',
    'battle_winner',
  ] as const;
  for (const eventType of events) {
    const rendered = buildBattleLifecycleEmail({
      eventType,
      studentName: 'Adi',
      battleTitle: 'Weekend SDE #7',
      battleStartIstLabel: 'Sat, 2 Jan, 8:00 pm IST',
      durationMinutes: 90,
      joinCode: 'BCE-Z1X2C',
      rank: eventType === 'battle_winner' ? 1 : 3,
      score: 300,
      solvedCount: 3,
      siteUrl: DEFAULT_CANONICAL_APP_URL,
      links: LINKS,
    });
    assert.ok(rendered.html.includes('Weekend SDE #7'));
    assert.ok(rendered.html.includes('Open App'));
    assert.ok(rendered.html.includes(DEFAULT_CANONICAL_APP_HOST));
  }
});

test('migration 168 enforces priority queueing, scheduled_for, RLS, and expanded categories', () => {
  const sql = fs.readFileSync(
    new URL('../supabase/migrations/168_email_analytics_campaigns_and_battle_hooks.sql', import.meta.url),
    'utf8'
  );
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.email_templates'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.email_campaigns'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.email_audit_logs'));
  assert.ok(sql.includes('scheduled_for IS NULL OR scheduled_for <= NOW()'));
  assert.ok(sql.includes('priority ASC'));
  assert.ok(sql.includes('FOR UPDATE SKIP LOCKED'));
  assert.ok(sql.includes("'manual_campaign'"));
  assert.ok(sql.includes("'battle_winner'"));
});

test('Brevo event normalization, idempotent dedup key, and source attribution isolate stats cleanly', () => {
  assert.equal(normalizeBrevoEventType('hardBounce'), 'hard_bounce');
  assert.equal(normalizeBrevoEventType('softBounce'), 'soft_bounce');
  assert.equal(normalizeBrevoEventType('uniqueOpened'), 'opened');
  assert.equal(normalizeBrevoEventType('click'), 'clicked');
  assert.equal(normalizeBrevoEventType('invalid'), 'invalid_email');
  assert.equal(normalizeBrevoEventType('blocked'), 'blocked');
  assert.equal(normalizeBrevoEventType('spam'), 'spam');
  assert.equal(normalizeBrevoEventType('error'), 'error');
  assert.equal(normalizeBrevoEventType('unknown_event'), null);

  const keyA = buildBrevoEventDedupKey({
    messageId: '<m1@brevo>',
    eventType: 'delivered',
    recipientEmail: 'Student@Example.com',
    occurredAtIso: '2026-12-28T10:00:00.123Z',
  });
  const keyB = buildBrevoEventDedupKey({
    messageId: '<m1@brevo>',
    eventType: 'delivered',
    recipientEmail: 'student@example.com',
    occurredAtIso: '2026-12-28T10:00:00.999Z',
  });
  assert.equal(keyA, keyB); // Duplicate webhook retries produce the exact same hash

  assert.equal(
    classifyBrevoSourceAttribution({ appNotificationType: 'daily_progress' }),
    'automated_student'
  );
  assert.equal(
    classifyBrevoSourceAttribution({ tag: 'battle_start' }),
    'manual_campaign'
  );
  assert.equal(
    classifyBrevoSourceAttribution({ subject: 'Confirm your email address' }),
    'supabase_auth'
  );
  assert.equal(
    classifyBrevoSourceAttribution({ subject: 'External newsletter' }),
    'unattributed'
  );

  const daily = normalizeBrevoDailyReport({
    date: '2026-12-28',
    requests: 25,
    delivered: 24,
    opens: 12,
    uniqueOpens: 10,
    clicks: 3,
    hardBounces: 1,
    softBounces: 0,
    blocked: 0,
  });
  assert.equal(daily?.date_utc, '2026-12-28');
  assert.equal(daily?.hard_bounces, 1);
  assert.equal(normalizeBrevoDailyReport({ date: 'bad-date' }), null);
});

test('syncBrevoAnalytics handles missing API key, pagination, API errors, and never overwrites webhook events', async () => {
  const savedStates: any[] = [];
  const upsertCalls: Array<{ table: string; opts: any; count: number }> = [];
  const fakeAdmin = {
    from(table: string) {
      return {
        select() {
          return this;
        },
        in() {
          return Promise.resolve({ data: [], error: null });
        },
        upsert(rows: any, opts?: any) {
          upsertCalls.push({ table, opts, count: Array.isArray(rows) ? rows.length : 1 });
          if (table === 'brevo_sync_state') savedStates.push(rows);
          return Promise.resolve({ error: null });
        },
      };
    },
  };

  // 1) Missing BREVO_API_KEY reports unconfigured honestly
  const unconf = await syncBrevoAnalytics(fakeAdmin, { apiKey: '' });
  assert.equal(unconf.ok, false);
  assert.equal(unconf.status, 'unconfigured');

  // 2) Paginated sync with mocked fetch + ignoreDuplicates: true on brevo_webhook_events
  const fakeKey = 'xkeysib-secret-test-value-999';
  const fetchedUrls: string[] = [];
  const okRes = await syncBrevoAnalytics(fakeAdmin, {
    apiKey: fakeKey,
    daysBack: 7,
    pageLimit: 10,
    maxEventPages: 3,
    now: new Date('2026-12-28T12:00:00Z'),
    fetchImpl: (async (url: string | URL | Request) => {
      const u = String(url);
      fetchedUrls.push(u);
      if (u.endsWith('/account')) {
        return new Response(JSON.stringify({ plan: [{ type: 'free', credits: 250 }] }), { status: 200 });
      }
      if (u.includes('/smtp/statistics/reports')) {
        return new Response(
          JSON.stringify({ reports: [{ date: '2026-12-28', requests: 10, delivered: 9, hardBounces: 1 }] }),
          { status: 200 }
        );
      }
      if (u.includes('offset=0')) {
        return new Response(
          JSON.stringify({
            events: Array.from({ length: 10 }, (_, idx) => ({
              event: 'delivered',
              email: `u${idx}@example.com`,
              messageId: `<msg-${idx}@brevo>`,
              date: '2026-12-28T10:00:00Z',
            })),
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          events: [{ event: 'opened', email: 'u1@example.com', messageId: '<msg-1@brevo>', date: '2026-12-28T11:00:00Z' }],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.equal(okRes.ok, true);
  assert.equal(okRes.daysSynced, 1);
  assert.equal(okRes.eventsFetched, 11);
  assert.equal(okRes.accountCreditsRemaining, 250);
  assert.ok(fetchedUrls.some((u) => u.includes('offset=10')));
  const evUpsert = upsertCalls.find((c) => c.table === 'brevo_webhook_events');
  assert.equal(evUpsert?.opts?.ignoreDuplicates, true);

  // 3) Error response redacts API key
  const errRes = await syncBrevoAnalytics(fakeAdmin, {
    apiKey: fakeKey,
    fetchImpl: (async () => new Response(`bad key ${fakeKey}`, { status: 401 })) as typeof fetch,
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.status, 'error');
  assert.ok(!String(errRes.error).includes(fakeKey));
});

test('migration 169 creates idempotent webhook, daily API snapshot, and sync state tables with admin-only RLS', () => {
  const sql = fs.readFileSync(
    new URL('../supabase/migrations/169_brevo_analytics_and_webhook_events.sql', import.meta.url),
    'utf8'
  );
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.brevo_webhook_events'));
  assert.ok(sql.includes('event_dedup_key TEXT NOT NULL UNIQUE'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.brevo_daily_stats'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.brevo_sync_state'));
  assert.ok(sql.includes("'supabase_auth'"));
  assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
});

test('workflow hardens timeout, inspects JSON failure fields, writes step summary, and adds idempotent catch-up', () => {
  const wfPath = new URL('../../.github/workflows/sheet-email-notifications.yml', import.meta.url);
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('timeout-minutes: 8'));
  assert.ok(wf.includes('--max-time 180'));
  assert.ok(wf.includes('GITHUB_STEP_SUMMARY'));
  assert.ok(wf.includes('finalStatus'));
  assert.ok(wf.includes('github_catchup'));
  assert.ok(wf.includes('overall_failed=1'));
  assert.ok(wf.includes('source=github_schedule'));
});

test('processDailyProgressBatch distinguishes zero_eligible, skipped_window, and all_already_processed_today catch-up', async () => {
  const mondayMorningIst = new Date('2026-12-28T03:00:00Z'); // Mon 08:30 AM IST

  // 1) Zero eligible recipients -> distinct zero_eligible status, never confused with failure
  const emptyAdmin = createMockAdminClient({
    email_schedule_config: [
      { id: 1, timezone: 'Asia/Kolkata', daily_send_hour_ist: 8, weekly_send_day_ist: 0, weekly_send_hour_ist: 8, daily_email_cap: 240, is_enabled: true },
    ],
    coding_sheet_enrollments: [],
    enrollments: [],
  });
  const emptySummary = await processDailyProgressBatch({ adminClient: emptyAdmin, now: mondayMorningIst });
  assert.equal(emptySummary.success, true);
  assert.equal(emptySummary.finalStatus, 'zero_eligible');
  assert.equal(emptySummary.eligibleCount, 0);
  assert.equal(emptySummary.reason, 'zero_eligible_recipients');
  assert.equal(emptySummary.scheduledAtIst, '2026-12-28T08:00:00+05:30');
  assert.ok(emptySummary.executionId.length > 10);

  // 2) Before 8 AM IST -> distinct skipped_window status
  const earlyAdmin = createMockAdminClient({
    email_schedule_config: [
      { id: 1, timezone: 'Asia/Kolkata', daily_send_hour_ist: 8, weekly_send_day_ist: 0, weekly_send_hour_ist: 8, daily_email_cap: 240, is_enabled: true },
    ],
    coding_sheet_enrollments: [],
    enrollments: [],
  });
  const earlySummary = await processDailyProgressBatch({
    adminClient: earlyAdmin,
    now: new Date('2026-12-28T01:30:00Z'), // Mon 07:00 AM IST
  });
  assert.equal(earlySummary.finalStatus, 'skipped_window');
  assert.equal(earlySummary.reason, 'before_send_hour_8_ist');

  // 3) Catch-up run when all students already have dedup_key rows -> 0 duplicates sent, completed cleanly
  const s1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const s2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const catchupAdmin = createMockAdminClient({
    email_schedule_config: [
      { id: 1, timezone: 'Asia/Kolkata', daily_send_hour_ist: 8, weekly_send_day_ist: 0, weekly_send_hour_ist: 8, daily_email_cap: 240, is_enabled: true },
    ],
    coding_sheet_enrollments: [{ user_id: s1 }, { user_id: s2 }],
    enrollments: [],
    profiles: [
      { id: s1, name: 'One', email: 'one@example.com', role: 'student', status: 'active' },
      { id: s2, name: 'Two', email: 'two@example.com', role: 'student', status: 'active' },
    ],
    email_delivery_logs: [
      { dedup_key: `daily_progress:${s1}:2026-12-28` },
      { dedup_key: `daily_progress:${s2}:2026-12-28` },
    ],
  });
  const catchupSummary = await processDailyProgressBatch({ adminClient: catchupAdmin, now: mondayMorningIst });
  assert.equal(catchupSummary.success, true);
  assert.equal(catchupSummary.finalStatus, 'completed');
  assert.equal(catchupSummary.eligibleCount, 2);
  assert.equal(catchupSummary.duplicates, 2);
  assert.equal(catchupSummary.sent, 0);
  assert.equal(catchupSummary.reason, 'all_already_processed_today');
});

test('processDailyProgressBatch isolates per-student errors, releases quota, and queues retry', async () => {
  const s1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const s2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const updates: Array<{ id: string; patch: any }> = [];
  const releasedDates: string[] = [];
  let reserveCalls = 0;

  const mockAdmin: any = {
    from(tableName: string) {
      if (tableName === 'email_schedule_config') {
        return createMockAdminClient({
          email_schedule_config: [
            { id: 1, timezone: 'Asia/Kolkata', daily_send_hour_ist: 8, weekly_send_day_ist: 0, weekly_send_hour_ist: 8, daily_email_cap: 240, is_enabled: true },
          ],
        }).from(tableName);
      }
      if (tableName === 'coding_sheet_enrollments') {
        return createMockAdminClient({
          coding_sheet_enrollments: [{ user_id: s1 }, { user_id: s2 }],
        }).from(tableName);
      }
      if (tableName === 'enrollments') {
        return createMockAdminClient({ enrollments: [] }).from(tableName);
      }
      if (tableName === 'profiles') {
        return createMockAdminClient({
          profiles: [
            { id: s1, name: 'Fail', email: 'fail@example.com', role: 'student', status: 'active' },
            { id: s2, name: 'Pass', email: 'pass@example.com', role: 'student', status: 'active' },
          ],
        }).from(tableName);
      }
      if (tableName === 'student_email_preferences' || tableName === 'email_suppressions') {
        return createMockAdminClient({ [tableName]: [] }).from(tableName);
      }
      if (tableName === 'email_delivery_logs') {
        return {
          select() { return this; },
          in() { return Promise.resolve({ data: [], error: null }); },
          insert(payload: any) {
            return {
              select() {
                return {
                  single: async () => ({ data: { id: `log-${payload.user_id}` }, error: null }),
                };
              },
            };
          },
          update(patch: any) {
            return {
              eq(_col: string, val: string) {
                updates.push({ id: val, patch });
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      }
      return createMockAdminClient({ [tableName]: [] }).from(tableName);
    },
    async rpc(name: string, args: any) {
      if (name === 'reserve_daily_email_quota') {
        reserveCalls++;
        if (reserveCalls === 1) throw new Error('Simulated RPC blip for student 1');
        return { data: true, error: null };
      }
      if (name === 'release_daily_email_quota') {
        releasedDates.push(args.p_date);
        return { data: true, error: null };
      }
      return { data: null, error: null };
    },
  };

  const summary = await processDailyProgressBatch({
    adminClient: mockAdmin,
    now: new Date('2026-12-28T03:00:00Z'), // Mon 08:30 AM IST
  });

  // Student 1 threw, was isolated & marked failed with retry backoff; Student 2 still processed (skipped cleanly since SMTP unset in test env)
  assert.equal(summary.eligibleCount, 2);
  assert.equal(summary.scanned, 2);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.retryCount, 1);
  assert.equal(summary.finalStatus, 'failed'); // sent=0 & failed=1 -> failed!
  assert.ok(summary.failureReason?.includes('Simulated RPC blip'));
  const failUpdate = updates.find((u) => u.id === `log-${s1}`);
  assert.equal(failUpdate?.patch?.status, 'failed');
  assert.ok(failUpdate?.patch?.next_retry_at);
  assert.equal(releasedDates.length, 1); // Student 2 skipped -> quota released cleanly
});

test('recordCronExecutionAudit persists zero-PII telemetry and maybeSendCronFailureAlert prevents SMTP alert loops', async () => {
  const insertedAudits: any[] = [];
  const fakeAdmin = {
    from(table: string) {
      return {
        insert(row: any) {
          if (table === 'email_audit_logs') insertedAudits.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  };

  const summary: ServiceMod.BatchCronSummary = {
    success: false,
    executionId: 'exec-123',
    type: 'daily_progress',
    dateKeyIst: '2026-12-30',
    scheduledAtIst: '2026-12-30T08:00:00+05:30',
    startedAt: '2026-12-30T03:00:00.000Z',
    completedAt: '2026-12-30T03:00:05.000Z',
    durationMs: 5000,
    eligibleCount: 28,
    scanned: 28,
    sent: 0,
    failed: 28,
    permanentFailed: 0,
    skipped: 0,
    suppressed: 0,
    duplicates: 0,
    retryCount: 28,
    finalStatus: 'failed',
    failureReason: 'SMTP ECONNECTION: connect timed out',
  };

  await recordCronExecutionAudit(fakeAdmin, summary, { triggerSource: 'github_schedule' });
  assert.equal(insertedAudits.length, 1);
  assert.equal(insertedAudits[0].action, 'cron_daily_progress');
  assert.equal(insertedAudits[0].target_summary.executionId, 'exec-123');
  assert.equal(insertedAudits[0].target_summary.triggerSource, 'github_schedule');
  assert.equal(insertedAudits[0].actor_email, null);

  // SMTP-related failures MUST NOT send an SMTP failure alert (prevents alert/retry loops)
  const alertedSmtp = await maybeSendCronFailureAlert(fakeAdmin, summary);
  assert.equal(alertedSmtp, false);

  // Non-failed status MUST NOT send an alert
  const alertedOk = await maybeSendCronFailureAlert(fakeAdmin, { ...summary, success: true, finalStatus: 'zero_eligible' });
  assert.equal(alertedOk, false);
});

test('daily email enforces TODAY-only IST contests, exact per-sheet leaderboard ranks, unranked fallback, and rolling 24h window', async () => {
  // Dec 31, 08:00 AM IST = 2026-12-31T02:30:00Z
  const reportTime = new Date('2026-12-31T02:30:00Z');
  const win = getRolling24HourWindow(reportTime, 'Asia/Kolkata');
  assert.equal(win.startIso, '2026-12-30T02:30:00.000Z'); // Dec 30, 8:00 AM IST
  assert.equal(win.endIso, '2026-12-31T02:30:00.000Z');   // Dec 31, 8:00 AM IST

  // 1) Today-only contest filtering: keeps Dec 31 IST, drops Dec 30 & Jan 1 & Jan 2!
  const filteredToday = filterContestsForTodayIst(
    [
      {
        title: 'Yesterday Round',
        platform: 'CODEFORCES',
        startTime: new Date('2026-12-30T14:00:00Z').getTime(),
        endTime: new Date('2026-12-30T16:00:00Z').getTime(),
        registerUrl: 'https://codeforces.com/contest/1',
        status: 'UPCOMING',
      },
      {
        title: 'Weekly Contest 263',
        platform: 'CODE360',
        startTime: new Date('2026-12-31T15:01:00Z').getTime(),
        endTime: new Date('2026-12-31T16:31:00Z').getTime(),
        registerUrl: 'https://www.naukri.com/code360/contests/weekly-263',
        status: 'UPCOMING',
      },
      {
        title: 'Tomorrow Contest',
        platform: 'LEETCODE',
        startTime: new Date('2027-01-01T02:30:00Z').getTime(),
        endTime: new Date('2027-01-01T04:00:00Z').getTime(),
        registerUrl: 'https://leetcode.com/contest/tomorrow',
        status: 'UPCOMING',
      },
      {
        title: 'Next Week Contest',
        platform: 'LEETCODE',
        startTime: new Date('2027-01-02T14:30:00Z').getTime(),
        endTime: new Date('2027-01-02T16:00:00Z').getTime(),
        registerUrl: 'https://leetcode.com/contest/next-week',
        status: 'UPCOMING',
      },
    ],
    reportTime
  );
  assert.equal(filteredToday.length, 1);
  assert.equal(filteredToday[0].title, 'Weekly Contest 263');

  // 2) Per-sheet leaderboard rank matching get_sheet_community_stats RPC (multi-sheet different ranks + unranked!)
  const uAditya = '11111111-1111-4111-8111-111111111111';
  const uShreya = '22222222-2222-4222-8222-222222222222';
  const uPragya = '33333333-3333-4333-8333-333333333333';

  const tables = {
    coding_sheet_enrollments: [
      { user_id: uAditya, sheet_id: 'done-sheet', coding_sheets: { id: 'done-sheet', title: 'Done Basics', slug: 'done-basics', sheet_type: 'DSA' } },
      { user_id: uAditya, sheet_id: 'beginner', coding_sheets: { id: 'beginner', title: 'Beginner Coder', slug: 'beginner-coder', sheet_type: 'DSA' } },
      { user_id: uAditya, sheet_id: 'unstarted', coding_sheets: { id: 'unstarted', title: 'Codeforces 900', slug: 'cf-900', sheet_type: 'DSA' } },
    ],
    coding_sheet_problems: [
      { sheet_id: 'done-sheet', problem_id: 'pd1', coding_problems: { id: 'pd1', title: 'Hello World' } },
      { sheet_id: 'beginner', problem_id: 'pa1', coding_problems: { id: 'pa1', title: 'Evening Solve' } },
      { sheet_id: 'beginner', problem_id: 'pa2', coding_problems: { id: 'pa2', title: 'Early Morning Solve' } },
      { sheet_id: 'beginner', problem_id: 'pa3', coding_problems: { id: 'pa3', title: 'Too Old Solve' } },
      { sheet_id: 'beginner', problem_id: 'pa4', coding_problems: { id: 'pa4', title: 'Pending Problem' } },
      { sheet_id: 'unstarted', problem_id: 'pu1', coding_problems: { id: 'pu1', title: 'CF Problem 1' } },
    ],
    coding_submissions: [
      { student_id: uAditya, problem_id: 'pd1', status: 'ACCEPTED', created_at: '2026-12-20T05:00:00Z' },
      { student_id: uAditya, problem_id: 'pa1', status: 'ACCEPTED', created_at: '2026-12-30T16:30:00Z' }, // Dec 30 10 PM IST (IN)
      { student_id: uAditya, problem_id: 'pa1', status: 'ACCEPTED', created_at: '2026-12-30T17:00:00Z' }, // Duplicate (NO double count)
      { student_id: uAditya, problem_id: 'pa2', status: 'ACCEPTED', created_at: '2026-12-31T00:30:00Z' }, // Dec 31 6 AM IST (IN)
      { student_id: uAditya, problem_id: 'pa3', status: 'ACCEPTED', created_at: '2026-12-30T01:30:00Z' }, // Dec 30 7 AM IST (OUT)
      { student_id: uAditya, problem_id: 'pa4', status: 'WRONG_ANSWER', created_at: '2026-12-31T01:00:00Z' }, // Failed (OUT)
    ],
  };

  let rpcCallCount = 0;
  const mockAdmin = createMockAdminClient(tables, {
    rpcImpl: async (name: string, args: any) => {
      if (name === 'get_sheet_community_stats') {
        rpcCallCount++;
        if (args.p_sheet_id === 'beginner') {
          return {
            data: {
              total_solvers: 3,
              top_solvers: [
                { user_id: uAditya, name: 'Aditya', solved_count: 53 },
                { user_id: uShreya, name: 'Shreya', solved_count: 43 },
                { user_id: uPragya, name: 'Pragya', solved_count: 18 },
              ],
            },
            error: null,
          };
        }
        if (args.p_sheet_id === 'done-sheet') {
          return {
            data: {
              total_solvers: 2,
              top_solvers: [
                { user_id: uShreya, name: 'Shreya', solved_count: 1 },
                { user_id: uAditya, name: 'Aditya', solved_count: 1 }, // Different rank (#2!) via user_id tie-break
              ],
            },
            error: null,
          };
        }
        return { data: { total_solvers: 0, top_solvers: [] }, error: null };
      }
      return { data: null, error: null };
    },
  });

  const cache = new Map<string, ProgressMod.SheetLeaderboardSnapshot>();
  const dataWithContest = await getStudentDailyReportData({
    adminClient: mockAdmin,
    userId: uAditya,
    studentName: 'Aditya',
    dateKey: '2026-12-31',
    dateLabel: 'Dec 31',
    siteUrl: 'https://example.com',
    weeklyContests: filteredToday,
    links: LINKS,
    now: reportTime,
    sheetLeaderboardCache: cache,
  });

  assert.equal(rpcCallCount, 3);
  assert.equal(dataWithContest.solvedLast24h, 2);
  assert.deepEqual(
    dataWithContest.sheets.map((s) => ({ title: s.sheetTitle, rank: s.leaderboardRank, solvers: s.totalSolvers })),
    [
      { title: 'Beginner Coder', rank: 1, solvers: 3 },
      { title: 'Codeforces 900', rank: null, solvers: 0 },
      { title: 'Done Basics', rank: 2, solvers: 2 },
    ]
  );

  // Calling again for same sheets reuses cache (0 extra RPCs!)
  await getStudentDailyReportData({
    adminClient: mockAdmin,
    userId: uAditya,
    studentName: 'Aditya',
    dateKey: '2026-12-31',
    dateLabel: 'Dec 31',
    siteUrl: 'https://example.com',
    weeklyContests: [],
    links: LINKS,
    now: reportTime,
    sheetLeaderboardCache: cache,
  });
  assert.equal(rpcCallCount, 3);

  const emailWithContest = buildDailyStudentReportEmail(dataWithContest);
  assert.ok(!emailWithContest.html.includes('My Courses'));
  assert.ok(!emailWithContest.html.includes('Continue Learning'));
  assert.ok(emailWithContest.html.includes('Questions Solved (Last 24 Hours)'));
  assert.ok(emailWithContest.html.includes('Sheet Leaderboard Rank:'));
  assert.ok(emailWithContest.html.includes('#1'));
  assert.ok(emailWithContest.html.includes('#2'));
  assert.ok(emailWithContest.html.includes('View Leaderboard'));
  assert.ok(emailWithContest.html.includes("Not ranked yet. Start solving questions to enter this sheet's leaderboard!"));
  assert.ok(emailWithContest.html.includes("Today&#39;s Contests"));
  assert.ok(emailWithContest.html.includes('Weekly Contest 263'));
  assert.ok(!emailWithContest.html.includes('Yesterday Round'));
  assert.ok(!emailWithContest.html.includes('Tomorrow Contest'));
  assert.ok(!emailWithContest.html.includes('Next Week Contest'));
  assert.ok(!emailWithContest.html.includes('Shreya'));
  assert.ok(!emailWithContest.html.includes('Pragya'));

  // Zero contests today -> entire contest section is completely hidden!
  const emailNoContest = buildDailyStudentReportEmail({ ...dataWithContest, contests: [] });
  assert.ok(!emailNoContest.html.includes("Today&#39;s Contests"));
  assert.ok(!emailNoContest.html.includes('Weekly Contest 263'));
  assert.ok(!emailNoContest.html.includes('Your leaderboard journey starts here!'));
});

test('New Year 2027 luxury celebration flyer stays lightweight, Gmail-safe, HTTPS-only, and zero blue/purple', () => {
  const flyer = buildNewYear2027FlyerEmail({
    firstName: 'Aditya Kumar Sah',
    siteUrl: 'https://institute-ashen.vercel.app',
    links: LINKS,
  });

  assert.ok(flyer.html.includes('Hi <span style="color:#fde68a;">Aditya</span>,'));
  assert.ok(flyer.html.includes('https://institute-ashen.vercel.app/images/ny2027-hero.gif'));
  assert.ok(flyer.html.includes('https://institute-ashen.vercel.app/images/debuggerzz-logo-email.png'));
  assert.ok(flyer.html.includes('https://institute-ashen.vercel.app/share/sheet/beginner-coder'));
  assert.ok(flyer.html.includes('https://institute-ashen.vercel.app/share/sheet/dsa-company-roadmap-520'));
  assert.ok(flyer.html.includes('CodeChef'));
  assert.ok(flyer.html.includes('Codeforces'));
  assert.ok(flyer.html.includes('LeetCode'));
  assert.ok(flyer.html.includes('START YOUR DSA JOURNEY'));
  assert.ok(flyer.html.includes('JOIN DEBUGGERZZ NOW'));
  assert.ok(flyer.html.includes('New year. New goals. New possibilities.'));
  assert.ok(flyer.html.includes('Team Debuggerzz'));
  assert.ok(flyer.html.includes(LINKS.unsubscribeUrl));
  assert.ok(flyer.text.includes('Hi Aditya,'));
  assert.ok(!/<script/i.test(flyer.html));
  assert.ok(!/http:\/\//i.test(flyer.html));
  assert.ok(flyer.html.includes('prefers-reduced-motion: no-preference'));

  // Zero blue/purple hex codes
  const hexMatches = flyer.html.match(/#[0-9a-fA-F]{6}/g) || [];
  for (const hex of hexMatches) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const isBlueOrPurple = b - g > 15 || (b >= g && b - r > 15);
    assert.equal(isBlueOrPurple, false, `Unexpected blue/purple hex code ${hex} in NY 2027 flyer`);
  }

  // Lightweight asset budget (<300 KB total for hero GIF + email logo!)
  const gifBytes = fs.statSync(new URL('../public/images/ny2027-hero.gif', import.meta.url)).size;
  const logoBytes = fs.statSync(new URL('../public/images/debuggerzz-logo-email.png', import.meta.url)).size;
  assert.ok(gifBytes + logoBytes < 300 * 1024, `Expected assets < 300KB, got ${gifBytes + logoBytes} bytes`);
});
