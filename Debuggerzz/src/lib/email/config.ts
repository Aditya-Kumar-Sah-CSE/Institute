export const DEFAULT_EMAIL_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_CANONICAL_APP_URL = 'https://institute-ashen.vercel.app';
export const DEFAULT_CANONICAL_APP_HOST = 'institute-ashen.vercel.app';
export const DEFAULT_DAILY_SEND_HOUR_IST = 8;
export const DEFAULT_WEEKLY_SEND_DAY_IST = 0; // Sunday
export const DEFAULT_WEEKLY_SEND_HOUR_IST = 8; // Sunday 8:00 AM IST (replaces daily report)
export const BREVO_FREE_DAILY_LIMIT = 300;
export const DEFAULT_DAILY_EMAIL_CAP = 240; // Leaves 60/day headroom for Supabase Auth SMTP sharing Brevo's 300/day free tier
export const DEFAULT_PLATFORM_SYNC_TTL_MINUTES = 360; // 6 hours
export const MAX_EMAIL_ATTEMPTS = 3;

export const DEFAULT_SMTP_HOST = 'smtp-relay.brevo.com';
export const DEFAULT_SMTP_PORT = 587;
export const DEFAULT_EMAIL_FROM_ADDRESS = 'iamsmartlearner4@gmail.com';
export const DEFAULT_EMAIL_FROM_NAME = 'Debuggerzz';

export type EmailNotificationType =
  | 'signup_confirmation'
  | 'password_reset'
  | 'sheet_enrollment'
  | 'course_enrollment'
  | 'daily_progress'
  | 'weekly_summary'
  | 'contest_notification'
  | 'coding_battle'
  | 'battle_invitation'
  | 'battle_reminder'
  | 'battle_registration'
  | 'battle_start'
  | 'battle_result'
  | 'battle_winner'
  | 'manual_campaign'
  | 'transactional';
export type UnsubscribeScope = 'all' | EmailNotificationType;

export type EmailAnalyticsCategoryKey =
  | 'signup_confirmation'
  | 'password_reset'
  | 'enrollment_confirmation'
  | 'daily_progress'
  | 'weekly_wrap_up'
  | 'contest_notifications'
  | 'battle_notifications'
  | 'manual_campaigns'
  | 'other_transactional';

export const EMAIL_CATEGORY_LABELS: Record<EmailAnalyticsCategoryKey, string> = {
  signup_confirmation: 'Signup confirmation',
  password_reset: 'Password reset',
  enrollment_confirmation: 'Enrollment confirmation',
  daily_progress: 'Daily progress',
  weekly_wrap_up: 'Weekly wrap-up',
  contest_notifications: 'Contest notifications',
  battle_notifications: 'Battle notifications',
  manual_campaigns: 'Manual campaigns',
  other_transactional: 'Other transactional emails',
};

export function mapNotificationTypeToCategory(type: string | null | undefined): EmailAnalyticsCategoryKey {
  switch (String(type || '').toLowerCase()) {
    case 'signup_confirmation':
      return 'signup_confirmation';
    case 'password_reset':
      return 'password_reset';
    case 'sheet_enrollment':
    case 'course_enrollment':
      return 'enrollment_confirmation';
    case 'daily_progress':
      return 'daily_progress';
    case 'weekly_summary':
      return 'weekly_wrap_up';
    case 'contest_notification':
      return 'contest_notifications';
    case 'coding_battle':
    case 'battle_invitation':
    case 'battle_reminder':
    case 'battle_registration':
    case 'battle_start':
    case 'battle_result':
    case 'battle_winner':
      return 'battle_notifications';
    case 'manual_campaign':
      return 'manual_campaigns';
    default:
      return 'other_transactional';
  }
}

/**
 * Queue priority (1 = highest, 10 = lowest).
 * Ensures critical transactional/auth/enrollment/live-battle sends go before bulk manual campaigns.
 */
export const NOTIFICATION_PRIORITY: Record<EmailNotificationType, number> = {
  signup_confirmation: 1,
  password_reset: 1,
  battle_start: 1,
  battle_registration: 1,
  sheet_enrollment: 2,
  course_enrollment: 2,
  battle_result: 3,
  battle_winner: 3,
  contest_notification: 4,
  daily_progress: 5,
  weekly_summary: 5,
  battle_reminder: 5,
  battle_invitation: 6,
  coding_battle: 6,
  transactional: 4,
  manual_campaign: 8,
};

export function getCanonicalAppUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.NEXT_PUBLIC_SITE_URL || env.NEXT_PUBLIC_APP_URL || DEFAULT_CANONICAL_APP_URL).trim();
  const clean = raw.replace(/\/+$/, '');
  return clean || DEFAULT_CANONICAL_APP_URL;
}

export interface EmailRuntimeConfig {
  provider: 'brevo_smtp' | 'unconfigured';
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
  smtpSecure: boolean;
  fromAddress: string;
  fromName: string;
  replyTo?: string;
  siteUrl: string;
  dailyCap: number;
  dailySendHourIst: number;
  weeklySendDayIst: number;
  weeklySendHourIst: number;
  timezone: string;
}

export function getEmailRuntimeConfig(env: Record<string, string | undefined> = process.env): EmailRuntimeConfig {
  const smtpHost = (env.SMTP_HOST || DEFAULT_SMTP_HOST).trim();
  const parsedPort = Number.parseInt(env.SMTP_PORT || '', 10);
  const smtpPort =
    Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
      ? parsedPort
      : DEFAULT_SMTP_PORT;
  const smtpUser = (env.SMTP_USER || '').trim();
  const smtpPassword = (env.SMTP_PASSWORD || '').trim();
  const isConfigured = Boolean(smtpHost && smtpUser && smtpPassword);

  const siteUrl = getCanonicalAppUrl(env);

  const parsedCap = Number.parseInt(env.EMAIL_DAILY_CAP || '', 10);
  const parsedDailyHour = Number.parseInt(env.EMAIL_DAILY_SEND_HOUR_IST || '', 10);
  const parsedWeeklyDay = Number.parseInt(env.EMAIL_WEEKLY_SEND_DAY_IST || '', 10);
  const parsedWeeklyHour = Number.parseInt(env.EMAIL_WEEKLY_SEND_HOUR_IST || '', 10);

  return {
    provider: isConfigured ? 'brevo_smtp' : 'unconfigured',
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPassword,
    smtpSecure: smtpPort === 465,
    fromAddress: (env.EMAIL_FROM_ADDRESS || DEFAULT_EMAIL_FROM_ADDRESS).trim(),
    fromName: (env.EMAIL_FROM_NAME || DEFAULT_EMAIL_FROM_NAME).trim(),
    replyTo: (env.EMAIL_REPLY_TO || '').trim() || undefined,
    siteUrl,
    dailyCap: Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : DEFAULT_DAILY_EMAIL_CAP,
    dailySendHourIst:
      Number.isFinite(parsedDailyHour) && parsedDailyHour >= 0 && parsedDailyHour <= 23
        ? parsedDailyHour
        : DEFAULT_DAILY_SEND_HOUR_IST,
    weeklySendDayIst:
      Number.isFinite(parsedWeeklyDay) && parsedWeeklyDay >= 0 && parsedWeeklyDay <= 6
        ? parsedWeeklyDay
        : DEFAULT_WEEKLY_SEND_DAY_IST,
    weeklySendHourIst:
      Number.isFinite(parsedWeeklyHour) && parsedWeeklyHour >= 0 && parsedWeeklyHour <= 23
        ? parsedWeeklyHour
        : DEFAULT_WEEKLY_SEND_HOUR_IST,
    timezone: (env.EMAIL_TIMEZONE || DEFAULT_EMAIL_TIMEZONE).trim(),
  };
}

/**
 * Format a Date into YYYY-MM-DD in Asia/Kolkata (or supplied IANA timezone).
 */
export function getLocalDateKey(date: Date = new Date(), timeZone = DEFAULT_EMAIL_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value || '1970';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

/**
 * Return local hour (0..23) and weekday (0=Sun..6=Sat) in the target timezone.
 */
export function getLocalClockParts(
  date: Date = new Date(),
  timeZone = DEFAULT_EMAIL_TIMEZONE
): { dateKey: string; hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value || '1970';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  const rawHour = Number.parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
  const hour = rawHour === 24 ? 0 : rawHour;
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value || 'Sun';

  return {
    dateKey: `${year}-${month}-${day}`,
    hour: Number.isFinite(hour) ? hour : 0,
    weekday: weekdayMap[weekdayStr] ?? 0,
  };
}

/**
 * Compute exact rolling 24-hour UTC ISO bounds ending at `now` (never resets at midnight).
 */
export function getRolling24HourWindow(
  now: Date = new Date(),
  timeZone = DEFAULT_EMAIL_TIMEZONE
): { startIso: string; endIso: string; startMs: number; endMs: number; windowLabelIst: string } {
  const endMs = now.getTime();
  const startMs = endMs - 24 * 60 * 60 * 1000;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    startMs,
    endMs,
    windowLabelIst: `${formatIstDateTime(startMs, timeZone)} – ${formatIstDateTime(endMs, timeZone)}`,
  };
}

/**
 * Compute UTC ISO bounds covering the exact IST calendar day [start, endExclusive).
 */
export function getIstDayBounds(dateKey: string): { startIso: string; endIso: string } {
  const start = new Date(`${dateKey}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Return the 7-day rolling window ending at the IST day containing `now`.
 * Used on Sunday morning summaries to cover Mon..Sun cleanly.
 */
export function getWeeklyIstWindow(now: Date = new Date()): {
  weekStartDateKey: string;
  weekEndDateKey: string;
  dayKeys: string[];
  startIso: string;
  endIso: string;
} {
  const endKey = getLocalDateKey(now, DEFAULT_EMAIL_TIMEZONE);
  const endStart = new Date(`${endKey}T00:00:00+05:30`);
  const dayKeys: string[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(endStart.getTime() - offset * 24 * 60 * 60 * 1000);
    dayKeys.push(getLocalDateKey(d, DEFAULT_EMAIL_TIMEZONE));
  }
  const startIso = new Date(`${dayKeys[0]}T00:00:00+05:30`).toISOString();
  const endIso = new Date(endStart.getTime() + 24 * 60 * 60 * 1000).toISOString();
  return {
    weekStartDateKey: dayKeys[0],
    weekEndDateKey: dayKeys[6],
    dayKeys,
    startIso,
    endIso,
  };
}

export function buildDedupKey(
  type: EmailNotificationType,
  userId: string,
  suffix: string
): string {
  return `${type}:${userId}:${suffix}`;
}

/**
 * Exponential backoff delay for transient delivery failures:
 * attempt 1 -> 5m, attempt 2 -> 20m, attempt 3 -> 60m.
 */
export function getRetryBackoffMs(attemptNumber: number): number {
  const scheduleMinutes = [5, 20, 60];
  const idx = Math.max(0, Math.min(scheduleMinutes.length - 1, attemptNumber - 1));
  return scheduleMinutes[idx] * 60 * 1000;
}

export function normalizeEmail(email: string | null | undefined): string {
  return String(email || '').trim().toLowerCase();
}

const VERIFIED_CONTEST_HOSTS = new Set([
  'codeforces.com',
  'www.codeforces.com',
  'codechef.com',
  'www.codechef.com',
  'leetcode.com',
  'www.leetcode.com',
  'geeksforgeeks.org',
  'www.geeksforgeeks.org',
  'practice.geeksforgeeks.org',
  'naukri.com',
  'www.naukri.com',
  'codingninjas.com',
  'www.codingninjas.com',
]);

/**
 * Validate external URLs before placing them in student emails.
 * Accepts only HTTPS links (optionally restricted to verified contest hosts).
 */
export function isSafeExternalUrl(
  rawUrl: string | null | undefined,
  options?: { verifiedContestHostOnly?: boolean }
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (options?.verifiedContestHostOnly) {
      return VERIFIED_CONTEST_HOSTS.has(parsed.hostname.toLowerCase());
    }
    return true;
  } catch {
    return false;
  }
}

export function getNextSendingWindowIso(
  now: Date = new Date(),
  sendHourIst: number = DEFAULT_DAILY_SEND_HOUR_IST,
  timeZone: string = DEFAULT_EMAIL_TIMEZONE
): { dateKey: string; scheduledForIso: string } {
  const todayKey = getLocalDateKey(now, timeZone);
  const todayStart = new Date(`${todayKey}T00:00:00+05:30`);
  const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowKey = getLocalDateKey(tomorrowStart, timeZone);
  const clampedHour = Math.max(0, Math.min(23, Math.floor(sendHourIst)));
  const scheduled = new Date(tomorrowStart.getTime() + clampedHour * 60 * 60 * 1000);
  return { dateKey: tomorrowKey, scheduledForIso: scheduled.toISOString() };
}

export function formatIstDateTime(ms: number, timeZone = DEFAULT_EMAIL_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms)) + ' IST';
}
