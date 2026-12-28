import {
  BREVO_FREE_DAILY_LIMIT,
  DEFAULT_EMAIL_TIMEZONE,
  EMAIL_CATEGORY_LABELS,
  MAX_EMAIL_ATTEMPTS,
  NOTIFICATION_PRIORITY,
  buildDedupKey,
  formatIstDateTime,
  getEmailRuntimeConfig,
  getLocalClockParts,
  getLocalDateKey,
  getNextSendingWindowIso,
  getRetryBackoffMs,
  mapNotificationTypeToCategory,
  normalizeEmail,
  type EmailAnalyticsCategoryKey,
  type EmailNotificationType,
} from './config';
import {
  countCourseTotalLessons,
  countSheetTotalQuestions,
  fetchVerifiedWeeklyContests,
  getStudentDailyReportData,
  getStudentWeeklyDigestStats,
  type WeeklyContestCardItem,
} from './progress';
import {
  buildBattleLifecycleEmail,
  buildCourseEnrollmentEmail,
  buildCustomCampaignEmail,
  buildDailyStudentReportEmail,
  buildEnrollmentEmail,
  buildWeeklySummaryEmail,
  type BattleLifecycleEvent,
  type RenderedEmail,
} from './templates';
import { buildUnsubscribeUrls } from './tokens';
import { sendTransactionalEmail } from './transport';

export interface EmailPreferencesRecord {
  user_id: string;
  enrollment_confirmation_enabled: boolean;
  daily_progress_enabled: boolean;
  weekly_summary_enabled: boolean;
  unsubscribed_all: boolean;
  unsubscribed_at: string | null;
  preferred_send_hour_ist: number;
  timezone: string;
}

export function defaultEmailPreferences(userId: string): EmailPreferencesRecord {
  return {
    user_id: userId,
    enrollment_confirmation_enabled: true,
    daily_progress_enabled: true,
    weekly_summary_enabled: true,
    unsubscribed_all: false,
    unsubscribed_at: null,
    preferred_send_hour_ist: 8,
    timezone: DEFAULT_EMAIL_TIMEZONE,
  };
}

export function isEligibleStudentProfile(
  profile: { role?: string | null; status?: string | null; email?: string | null } | null | undefined
): boolean {
  if (!profile) return false;
  const email = normalizeEmail(profile.email);
  const role = String(profile.role || '').toLowerCase();
  return Boolean(email && role === 'student' && profile.status !== 'suspended');
}

export function isNotificationAllowedByPrefs(
  prefs: EmailPreferencesRecord | null | undefined,
  type: EmailNotificationType
): boolean {
  if (!prefs) return true;
  if (prefs.unsubscribed_all) return false;
  if (type === 'sheet_enrollment' || type === 'course_enrollment') {
    return prefs.enrollment_confirmation_enabled !== false;
  }
  if (type === 'daily_progress') return prefs.daily_progress_enabled !== false;
  if (type === 'weekly_summary') return prefs.weekly_summary_enabled !== false;
  // All battle, contest, manual campaign, and auth/transactional notifications respect global unsubscribe only
  return true;
}

async function getPreferencesMap(
  adminClient: any,
  userIds: string[]
): Promise<Map<string, EmailPreferencesRecord>> {
  const map = new Map<string, EmailPreferencesRecord>();
  if (userIds.length === 0) return map;
  const { data } = await adminClient
    .from('student_email_preferences')
    .select(
      'user_id, enrollment_confirmation_enabled, daily_progress_enabled, weekly_summary_enabled, unsubscribed_all, unsubscribed_at, preferred_send_hour_ist, timezone'
    )
    .in('user_id', userIds);

  for (const row of data || []) {
    map.set(row.user_id, row as EmailPreferencesRecord);
  }
  return map;
}

async function isEmailSuppressed(adminClient: any, email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  if (!normalized) return true;
  const { data } = await adminClient
    .from('email_suppressions')
    .select('email, expires_at')
    .eq('email', normalized)
    .maybeSingle();

  if (!data) return false;
  if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) {
    return false;
  }
  return true;
}

async function recordSuppression(
  adminClient: any,
  email: string,
  reason: 'hard_bounce' | 'soft_bounce_limit' | 'complaint' | 'blocked' | 'invalid_email' | 'manual' | 'unsubscribed',
  provider: string,
  providerEventId?: string
) {
  const normalized = normalizeEmail(email);
  if (!normalized) return;
  await adminClient.from('email_suppressions').upsert(
    {
      email: normalized,
      reason,
      provider,
      provider_event_id: providerEventId || null,
      suppressed_at: new Date().toISOString(),
    },
    { onConflict: 'email' }
  );
}

async function getScheduleConfig(adminClient: any) {
  const envCfg = getEmailRuntimeConfig();
  const { data } = await adminClient
    .from('email_schedule_config')
    .select('timezone, daily_send_hour_ist, weekly_send_day_ist, weekly_send_hour_ist, daily_email_cap, platform_sync_ttl_minutes, is_enabled')
    .eq('id', 1)
    .maybeSingle();

  return {
    timezone: data?.timezone || envCfg.timezone,
    dailySendHourIst:
      typeof data?.daily_send_hour_ist === 'number' ? data.daily_send_hour_ist : envCfg.dailySendHourIst,
    weeklySendDayIst:
      typeof data?.weekly_send_day_ist === 'number' ? data.weekly_send_day_ist : envCfg.weeklySendDayIst,
    weeklySendHourIst:
      typeof data?.weekly_send_hour_ist === 'number' ? data.weekly_send_hour_ist : envCfg.weeklySendHourIst,
    dailyEmailCap:
      typeof data?.daily_email_cap === 'number' ? data.daily_email_cap : envCfg.dailyCap,
    platformSyncTtlMinutes:
      typeof data?.platform_sync_ttl_minutes === 'number' ? data.platform_sync_ttl_minutes : 360,
    isEnabled: data?.is_enabled !== false,
    envCfg,
  };
}

async function countSentTodayIst(adminClient: any, dateKey: string): Promise<number> {
  const { count } = await adminClient
    .from('email_delivery_logs')
    .select('*', { count: 'exact', head: true })
    .eq('scheduled_date_ist', dateKey)
    .eq('status', 'sent');
  return Number(count || 0);
}

async function reserveDailyQuota(
  adminClient: any,
  dateKey: string,
  cap: number
): Promise<boolean> {
  if (typeof adminClient.rpc === 'function') {
    const { data, error } = await adminClient.rpc('reserve_daily_email_quota', {
      p_date: dateKey,
      p_cap: cap,
    });
    if (!error) {
      return data === true;
    }
    throw new Error(`reserve_daily_email_quota failed: ${error.message}`);
  }
  const current = await countSentTodayIst(adminClient, dateKey);
  return current < cap;
}

async function releaseDailyQuota(adminClient: any, dateKey: string): Promise<void> {
  if (typeof adminClient.rpc === 'function') {
    await adminClient.rpc('release_daily_email_quota', { p_date: dateKey });
  }
}

function makeWorkerId(prefix: string): string {
  return `${prefix}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
}

async function claimDeliveryLogRow(args: {
  adminClient: any;
  userId: string;
  email: string;
  type: EmailNotificationType;
  dedupKey: string;
  scheduledDateIst: string;
  sheetId?: string | null;
  courseId?: string | null;
  battleId?: string | null;
  campaignId?: string | null;
  priority?: number;
  scheduledFor?: string | null;
  sentBy?: string | null;
  status?: 'pending' | 'processing' | 'suppressed' | 'skipped';
  lockedBy?: string | null;
  lastError?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<{ id: string; claimed: boolean }> {
  const rowStatus = args.status || 'pending';
  const payload: Record<string, unknown> = {
    user_id: args.userId,
    recipient_email: normalizeEmail(args.email),
    notification_type: args.type,
    dedup_key: args.dedupKey,
    sheet_id: args.sheetId || null,
    scheduled_date_ist: args.scheduledDateIst,
    status: rowStatus,
    locked_at: rowStatus === 'processing' ? new Date().toISOString() : null,
    locked_by: rowStatus === 'processing' ? args.lockedBy || 'worker' : null,
    last_error: args.lastError || null,
    metadata: args.metadata || {},
  };
  // Include optional newer migration columns only when supplied so legacy inserts keep working
  if (args.courseId) payload.course_id = args.courseId;
  if (args.battleId) payload.battle_id = args.battleId;
  if (args.campaignId) payload.campaign_id = args.campaignId;
  if (args.priority !== undefined) payload.priority = args.priority;
  if (args.scheduledFor) payload.scheduled_for = args.scheduledFor;
  if (args.sentBy) payload.sent_by = args.sentBy;

  const { data, error } = await args.adminClient
    .from('email_delivery_logs')
    .insert(payload)
    .select('id')
    .single();

  if (error) {
    // 23505 = unique violation -> already queued/sent (idempotent skip)
    if (error.code === '23505') {
      return { id: '', claimed: false };
    }
    throw new Error(`email_delivery_logs insert failed: ${error.message}`);
  }
  return { id: data.id, claimed: true };
}

async function dispatchAndFinalizeLog(args: {
  adminClient: any;
  logId: string;
  userId: string;
  email: string;
  name: string;
  type: EmailNotificationType;
  rendered: RenderedEmail;
  oneClickApiUrl: string;
  previousAttempts: number;
  maxAttempts?: number;
}): Promise<'sent' | 'failed' | 'permanent_failed' | 'skipped'> {
  const config = getEmailRuntimeConfig();
  const attempt = args.previousAttempts + 1;
  const maxAttempts = args.maxAttempts ?? MAX_EMAIL_ATTEMPTS;

  const result = await sendTransactionalEmail(
    {
      to: normalizeEmail(args.email),
      toName: args.name,
      subject: args.rendered.subject,
      html: args.rendered.html,
      text: args.rendered.text,
      tags: [args.type],
      headers: {
        'List-Unsubscribe': `<${args.oneClickApiUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    },
    config
  );

  if (result.ok) {
    await args.adminClient
      .from('email_delivery_logs')
      .update({
        status: 'sent',
        provider: result.provider,
        provider_message_id: result.messageId || null,
        attempts: attempt,
        next_retry_at: null,
        locked_at: null,
        locked_by: null,
        last_error: null,
        sent_at: new Date().toISOString(),
      })
      .eq('id', args.logId);
    return 'sent';
  }

  if (result.skipped) {
    await args.adminClient
      .from('email_delivery_logs')
      .update({
        status: 'skipped',
        provider: result.provider,
        attempts: attempt,
        next_retry_at: null,
        locked_at: null,
        locked_by: null,
        last_error: result.error || 'Provider not configured',
      })
      .eq('id', args.logId);
    return 'skipped';
  }

  if (result.suppressReason) {
    await recordSuppression(args.adminClient, args.email, result.suppressReason, result.provider);
  }

  const shouldRetry = result.transient && attempt < maxAttempts;
  const nextRetryAt = shouldRetry
    ? new Date(Date.now() + getRetryBackoffMs(attempt)).toISOString()
    : null;

  await args.adminClient
    .from('email_delivery_logs')
    .update({
      status: shouldRetry ? 'failed' : 'permanent_failed',
      provider: result.provider,
      attempts: attempt,
      next_retry_at: nextRetryAt,
      locked_at: null,
      locked_by: null,
      last_error: result.error || 'Delivery failed',
    })
    .eq('id', args.logId);

  return shouldRetry ? 'failed' : 'permanent_failed';
}

/**
 * Durably enqueue an enrollment confirmation email in PostgreSQL BEFORE the HTTP
 * response returns. Guarantees jobs survive serverless crashes or restarts.
 */
export async function enqueueSheetEnrollmentEmail(args: {
  adminClient: any;
  userId: string;
  sheetId: string;
}): Promise<{ logId: string | null; outcome: string }> {
  const { adminClient, userId, sheetId } = args;
  const dateKey = getLocalDateKey(new Date(), DEFAULT_EMAIL_TIMEZONE);
  const dedupKey = buildDedupKey('sheet_enrollment', userId, sheetId);

  const [{ data: profile }, { data: sheet }, prefsMap] = await Promise.all([
    adminClient.from('profiles').select('id, name, email, role, status').eq('id', userId).maybeSingle(),
    adminClient.from('coding_sheets').select('id, title, slug, sheet_type').eq('id', sheetId).maybeSingle(),
    getPreferencesMap(adminClient, [userId]),
  ]);

  if (!isEligibleStudentProfile(profile)) return { logId: null, outcome: 'non_student_skipped' };
  const email = normalizeEmail(profile?.email);
  if (!email || !sheet) return { logId: null, outcome: 'missing_profile_or_sheet' };

  const prefs = prefsMap.get(userId);
  if (!isNotificationAllowedByPrefs(prefs, 'sheet_enrollment')) {
    await claimDeliveryLogRow({
      adminClient,
      userId,
      email,
      type: 'sheet_enrollment',
      dedupKey,
      scheduledDateIst: dateKey,
      sheetId,
      status: 'suppressed',
      lastError: 'Opted out by user preference',
    });
    return { logId: null, outcome: 'opted_out' };
  }

  if (await isEmailSuppressed(adminClient, email)) {
    await claimDeliveryLogRow({
      adminClient,
      userId,
      email,
      type: 'sheet_enrollment',
      dedupKey,
      scheduledDateIst: dateKey,
      sheetId,
      status: 'suppressed',
      lastError: 'Recipient address is suppressed',
    });
    return { logId: null, outcome: 'suppressed' };
  }

  const claim = await claimDeliveryLogRow({
    adminClient,
    userId,
    email,
    type: 'sheet_enrollment',
    dedupKey,
    scheduledDateIst: dateKey,
    sheetId,
    status: 'pending',
    metadata: { sheetTitle: sheet.title, sheetSlug: sheet.slug || null },
  });
  if (!claim.claimed) return { logId: null, outcome: 'duplicate_skipped' };

  return { logId: claim.id, outcome: 'enqueued' };
}

/**
 * Durably enqueue a course enrollment confirmation email for students only.
 * Gracefully returns 'migration_166_pending' if migration 166 has not yet been applied.
 */
export async function enqueueCourseEnrollmentEmail(args: {
  adminClient: any;
  userId: string;
  courseId: string;
}): Promise<{ logId: string | null; outcome: string }> {
  const { adminClient, userId, courseId } = args;
  const dateKey = getLocalDateKey(new Date(), DEFAULT_EMAIL_TIMEZONE);
  const dedupKey = buildDedupKey('course_enrollment', userId, courseId);

  const [{ data: profile }, { data: course }, prefsMap] = await Promise.all([
    adminClient.from('profiles').select('id, name, email, role, status').eq('id', userId).maybeSingle(),
    adminClient.from('courses').select('id, title, lesson_count, is_deleted').eq('id', courseId).maybeSingle(),
    getPreferencesMap(adminClient, [userId]),
  ]);

  if (!isEligibleStudentProfile(profile)) return { logId: null, outcome: 'non_student_skipped' };
  const email = normalizeEmail(profile?.email);
  if (!email || !course || course.is_deleted === true) {
    return { logId: null, outcome: 'missing_profile_or_course' };
  }

  const prefs = prefsMap.get(userId);
  const tryInsert = async (status: 'pending' | 'suppressed', lastError?: string | null) => {
    try {
      return await claimDeliveryLogRow({
        adminClient,
        userId,
        email,
        type: 'course_enrollment',
        dedupKey,
        scheduledDateIst: dateKey,
        courseId,
        status,
        lastError,
        metadata: { courseTitle: course.title },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('course_id') || msg.includes('notification_type_check')) {
        console.warn('[COURSE ENROLL EMAIL] Skipping enqueue until migration 166 is applied.');
        return null;
      }
      throw err;
    }
  };

  if (!isNotificationAllowedByPrefs(prefs, 'course_enrollment')) {
    await tryInsert('suppressed', 'Opted out by user preference');
    return { logId: null, outcome: 'opted_out' };
  }

  if (await isEmailSuppressed(adminClient, email)) {
    await tryInsert('suppressed', 'Recipient address is suppressed');
    return { logId: null, outcome: 'suppressed' };
  }

  const claim = await tryInsert('pending');
  if (!claim) return { logId: null, outcome: 'migration_166_pending' };
  if (!claim.claimed) return { logId: null, outcome: 'duplicate_skipped' };

  return { logId: claim.id, outcome: 'enqueued' };
}

async function renderJobEmail(args: {
  adminClient: any;
  row: any;
  profile: any;
  envCfg: ReturnType<typeof getEmailRuntimeConfig>;
  now: Date;
  weeklyContests?: WeeklyContestCardItem[];
}): Promise<{ rendered: RenderedEmail | null; oneClickApiUrl: string }> {
  const { adminClient, row, profile, envCfg, now, weeklyContests } = args;
  const type = row.notification_type as EmailNotificationType;
  const links = buildUnsubscribeUrls(envCfg.siteUrl, row.user_id, type);

  if (type === 'sheet_enrollment' && row.sheet_id) {
    const { data: sheet } = await adminClient
      .from('coding_sheets')
      .select('id, title, slug, sheet_type')
      .eq('id', row.sheet_id)
      .maybeSingle();
    if (!sheet) return { rendered: null, oneClickApiUrl: links.oneClickApiUrl };
    const totalQuestions = await countSheetTotalQuestions(adminClient, sheet.id, sheet.sheet_type);
    return {
      rendered: buildEnrollmentEmail({
        studentName: profile?.name || 'Student',
        sheetTitle: sheet.title,
        sheetId: sheet.id,
        sheetSlug: sheet.slug || null,
        totalQuestions,
        enrolledDateLabel: formatIstDateTime(now.getTime(), DEFAULT_EMAIL_TIMEZONE),
        siteUrl: envCfg.siteUrl,
        links,
      }),
      oneClickApiUrl: links.oneClickApiUrl,
    };
  }

  if (type === 'course_enrollment' && row.course_id) {
    const { data: course } = await adminClient
      .from('courses')
      .select('id, title, lesson_count, is_deleted')
      .eq('id', row.course_id)
      .maybeSingle();
    if (!course || course.is_deleted === true) return { rendered: null, oneClickApiUrl: links.oneClickApiUrl };
    const totalLessons = await countCourseTotalLessons(adminClient, course.id, course.lesson_count);
    return {
      rendered: buildCourseEnrollmentEmail({
        studentName: profile?.name || 'Student',
        courseTitle: course.title,
        courseId: course.id,
        totalLessons,
        enrolledDateLabel: formatIstDateTime(now.getTime(), DEFAULT_EMAIL_TIMEZONE),
        siteUrl: envCfg.siteUrl,
        links,
      }),
      oneClickApiUrl: links.oneClickApiUrl,
    };
  }

  if (type === 'manual_campaign') {
    const meta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, any>;
    const rawCta = String(meta.ctaUrl || '/dashboard');
    const resolvedCta = rawCta.startsWith('/') ? `${envCfg.siteUrl}${rawCta}` : rawCta;
    const unsubLinks = buildUnsubscribeUrls(envCfg.siteUrl, row.user_id, 'all');
    return {
      rendered: buildCustomCampaignEmail({
        recipientName: profile?.name || 'Student',
        topic: meta.topic || 'Announcement',
        subject: String(meta.subject || 'Update from Debuggerzz'),
        heading: String(meta.heading || meta.subject || 'Update from Debuggerzz'),
        bodyHtml: String(meta.bodyHtml || ''),
        ctaLabel: String(meta.ctaLabel || 'Open Debuggerzz'),
        ctaUrl: resolvedCta,
        siteUrl: envCfg.siteUrl,
        links: unsubLinks,
      }),
      oneClickApiUrl: unsubLinks.oneClickApiUrl,
    };
  }

  if (
    type === 'battle_invitation' ||
    type === 'battle_reminder' ||
    type === 'battle_registration' ||
    type === 'battle_start' ||
    type === 'battle_result' ||
    type === 'battle_winner'
  ) {
    const meta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, any>;
    const battleId = row.battle_id || meta.battleId;
    const battleRes = battleId
      ? await adminClient
          .from('coding_battles')
          .select('id, title, start_time, duration_minutes, join_code')
          .eq('id', battleId)
          .maybeSingle()
      : { data: null };
    const b = battleRes?.data;
    const battleTitle = String(b?.title || meta.battleTitle || 'Coding Battle');
    const startMs = b?.start_time ? new Date(b.start_time).getTime() : NaN;
    const unsubLinks = buildUnsubscribeUrls(envCfg.siteUrl, row.user_id, 'all');
    return {
      rendered: buildBattleLifecycleEmail({
        eventType: type as BattleLifecycleEvent,
        studentName: profile?.name || 'Student',
        battleTitle,
        battleStartIstLabel: Number.isFinite(startMs)
          ? formatIstDateTime(startMs, DEFAULT_EMAIL_TIMEZONE)
          : null,
        durationMinutes: Number(b?.duration_minutes || meta.durationMinutes || 0) || null,
        joinCode: b?.join_code || meta.joinCode || null,
        rank: typeof meta.rank === 'number' ? meta.rank : null,
        score: typeof meta.score === 'number' ? meta.score : null,
        solvedCount: typeof meta.solvedCount === 'number' ? meta.solvedCount : null,
        siteUrl: envCfg.siteUrl,
        links: unsubLinks,
      }),
      oneClickApiUrl: unsubLinks.oneClickApiUrl,
    };
  }

  if (type === 'daily_progress') {
    const contests = weeklyContests ?? (await fetchVerifiedWeeklyContests(envCfg.siteUrl, now));
    const dateLabel = new Intl.DateTimeFormat('en-IN', {
      timeZone: DEFAULT_EMAIL_TIMEZONE,
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${row.scheduled_date_ist}T12:00:00+05:30`));
    const reportData = await getStudentDailyReportData({
      adminClient,
      userId: row.user_id,
      studentName: profile?.name || 'Student',
      dateKey: row.scheduled_date_ist,
      dateLabel,
      siteUrl: envCfg.siteUrl,
      weeklyContests: contests,
      links,
    });
    return {
      rendered: buildDailyStudentReportEmail(reportData),
      oneClickApiUrl: links.oneClickApiUrl,
    };
  }

  const stats = await getStudentWeeklyDigestStats(adminClient, row.user_id, now);
  return {
    rendered: buildWeeklySummaryEmail({
      studentName: profile?.name || 'Student',
      weekLabel: stats.weekLabel,
      totalSolvedThisWeek: stats.totalSolvedThisWeek,
      totalAttemptedThisWeek: stats.totalAttemptedThisWeek,
      totalEnrolledSheets: stats.totalEnrolledSheets,
      totalSolvedAcrossSheets: stats.totalSolvedAcrossSheets,
      totalQuestionsAcrossSheets: stats.totalQuestionsAcrossSheets,
      overallCompletionPct: stats.overallCompletionPct,
      dailyActivity: stats.dailyActivity,
      bestDayLabel: stats.bestDayLabel,
      bestDayCount: stats.bestDayCount,
      sheetBreakdown: stats.sheetBreakdown,
      courseBreakdown: stats.courseBreakdown,
      coursesProgressedCount: stats.coursesProgressedCount,
      coursesCompletedCount: stats.coursesCompletedCount,
      sheetsProgressedCount: stats.sheetsProgressedCount,
      sheetsCompletedCount: stats.sheetsCompletedCount,
      badgesEarnedThisWeek: stats.badgesEarnedThisWeek,
      weeklyXpEarned: stats.weeklyXpEarned,
      lifetimeXp: stats.lifetimeXp,
      currentRank: stats.currentRank,
      previousWeekRank: stats.previousWeekRank,
      bestAchievement: stats.bestAchievement,
      nextGoals: stats.nextGoals,
      externalPlatforms: stats.externalPlatforms,
      contestsParticipated: stats.contestsParticipated,
      siteUrl: envCfg.siteUrl,
      links,
    }),
    oneClickApiUrl: links.oneClickApiUrl,
  };
}

/**
 * Attempt immediate atomic delivery of one durably enqueued job (used inside Next.js `after()`).
 * Safe against concurrent cron workers because claim_email_job_by_id uses FOR UPDATE SKIP LOCKED.
 */
export async function deliverClaimedJobById(args: {
  adminClient: any;
  logId: string;
  now?: Date;
}): Promise<{ outcome: string }> {
  const { adminClient, logId, now = new Date() } = args;
  const workerId = makeWorkerId('inline');
  const { data: claimed, error } = await adminClient.rpc('claim_email_job_by_id', {
    p_job_id: logId,
    p_worker_id: workerId,
  });

  if (error || !Array.isArray(claimed) || claimed.length === 0) {
    return { outcome: 'already_claimed_or_missing' };
  }

  const row = claimed[0];
  const schedule = await getScheduleConfig(adminClient);
  const dateKey = getLocalDateKey(now, schedule.timezone);

  const reserved = await reserveDailyQuota(adminClient, dateKey, schedule.dailyEmailCap);
  if (!reserved) {
    // Re-queue cleanly as pending for the next day/window
    await adminClient
      .from('email_delivery_logs')
      .update({ status: 'pending', locked_at: null, locked_by: null, last_error: 'Daily cap reached; deferred' })
      .eq('id', row.id);
    return { outcome: 'daily_cap_deferred' };
  }

  const [{ data: profile }, prefsMap] = await Promise.all([
    adminClient.from('profiles').select('id, name, email, role, status').eq('id', row.user_id).maybeSingle(),
    getPreferencesMap(adminClient, [row.user_id]),
  ]);

  if (!isEligibleStudentProfile(profile)) {
    await releaseDailyQuota(adminClient, dateKey);
    await adminClient
      .from('email_delivery_logs')
      .update({
        status: 'suppressed',
        locked_at: null,
        locked_by: null,
        next_retry_at: null,
        last_error: 'Recipient is not an active student account',
      })
      .eq('id', row.id);
    return { outcome: 'non_student_skipped' };
  }

  const email = normalizeEmail(profile?.email || row.recipient_email);
  const type = row.notification_type as EmailNotificationType;
  if (!isNotificationAllowedByPrefs(prefsMap.get(row.user_id), type) || (await isEmailSuppressed(adminClient, email))) {
    await releaseDailyQuota(adminClient, dateKey);
    await adminClient
      .from('email_delivery_logs')
      .update({ status: 'suppressed', locked_at: null, locked_by: null, next_retry_at: null, last_error: 'Suppressed or opted out before send' })
      .eq('id', row.id);
    return { outcome: 'suppressed' };
  }

  const { rendered, oneClickApiUrl } = await renderJobEmail({
    adminClient,
    row,
    profile,
    envCfg: schedule.envCfg,
    now,
  });

  if (!rendered) {
    await releaseDailyQuota(adminClient, dateKey);
    await adminClient
      .from('email_delivery_logs')
      .update({ status: 'permanent_failed', locked_at: null, locked_by: null, next_retry_at: null, last_error: 'Source entity missing' })
      .eq('id', row.id);
    return { outcome: 'permanent_failed' };
  }

  const outcome = await dispatchAndFinalizeLog({
    adminClient,
    logId: row.id,
    userId: row.user_id,
    email,
    name: profile?.name || 'Coder',
    type,
    rendered,
    oneClickApiUrl,
    previousAttempts: row.attempts || 0,
    maxAttempts: row.max_attempts || MAX_EMAIL_ATTEMPTS,
  });

  if (outcome === 'skipped') {
    await releaseDailyQuota(adminClient, dateKey);
  }

  return { outcome };
}

/**
 * Trigger an enrollment confirmation email synchronously if desired (wrapper over durable enqueue + immediate attempt).
 */
export async function sendSheetEnrollmentEmail(args: {
  adminClient: any;
  userId: string;
  sheetId: string;
}): Promise<{ outcome: string }> {
  const enqueued = await enqueueSheetEnrollmentEmail(args);
  if (!enqueued.logId) return { outcome: enqueued.outcome };
  return deliverClaimedJobById({ adminClient: args.adminClient, logId: enqueued.logId });
}

export async function sendCourseEnrollmentEmail(args: {
  adminClient: any;
  userId: string;
  courseId: string;
}): Promise<{ outcome: string }> {
  const enqueued = await enqueueCourseEnrollmentEmail(args);
  if (!enqueued.logId) return { outcome: enqueued.outcome };
  return deliverClaimedJobById({ adminClient: args.adminClient, logId: enqueued.logId });
}

async function listEligibleStudentProfiles(
  adminClient: any,
  limit = 100
): Promise<Array<{ id: string; name: string | null; email: string; role: string; status: string | null }>> {
  const [sheetEnrolls, courseEnrolls] = await Promise.all([
    adminClient.from('coding_sheet_enrollments').select('user_id').limit(5000),
    adminClient.from('enrollments').select('user_id').eq('status', 'approved').limit(5000),
  ]);

  const uniqueIds = Array.from(
    new Set<string>(
      [
        ...(sheetEnrolls.data || []).map((r: any) => String(r.user_id || '')),
        ...(courseEnrolls.data || []).map((r: any) => String(r.user_id || '')),
      ].filter(Boolean)
    )
  ).sort();

  if (uniqueIds.length === 0) return [];

  const eligible: Array<{ id: string; name: string | null; email: string; role: string; status: string | null }> = [];
  for (let i = 0; i < uniqueIds.length; i += 200) {
    const chunk = uniqueIds.slice(i, i + 200);
    const { data: profiles } = await adminClient
      .from('profiles')
      .select('id, name, email, role, status')
      .in('id', chunk)
      .eq('role', 'student');

    for (const p of profiles || []) {
      if (isEligibleStudentProfile(p)) {
        eligible.push(p);
      }
    }
    if (eligible.length >= limit) break;
  }

  return eligible.sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit);
}

export interface BatchCronSummary {
  success: boolean;
  type: EmailNotificationType | 'retry_queue';
  dateKeyIst: string;
  scanned: number;
  sent: number;
  failed: number;
  permanentFailed: number;
  skipped: number;
  suppressed: number;
  duplicates: number;
  reason?: string;
}

/**
 * Process daily automated progress emails (maximum 1 per student per IST date).
 */
export async function processDailyProgressBatch(args: {
  adminClient: any;
  now?: Date;
  limit?: number;
  ignoreScheduleWindow?: boolean;
}): Promise<BatchCronSummary> {
  const { adminClient, now = new Date(), limit = 60, ignoreScheduleWindow = false } = args;
  const schedule = await getScheduleConfig(adminClient);
  const clock = getLocalClockParts(now, schedule.timezone);

  const summary: BatchCronSummary = {
    success: true,
    type: 'daily_progress',
    dateKeyIst: clock.dateKey,
    scanned: 0,
    sent: 0,
    failed: 0,
    permanentFailed: 0,
    skipped: 0,
    suppressed: 0,
    duplicates: 0,
  };

  if (!schedule.isEnabled) {
    return { ...summary, reason: 'email_automation_disabled' };
  }
  if (!ignoreScheduleWindow && clock.weekday === schedule.weeklySendDayIst) {
    return { ...summary, reason: 'sunday_replaced_by_weekly_report' };
  }
  if (!ignoreScheduleWindow && clock.hour < schedule.dailySendHourIst) {
    return { ...summary, reason: `before_send_hour_${schedule.dailySendHourIst}_ist` };
  }

  const workerId = makeWorkerId('daily');
  const studentProfiles = await listEligibleStudentProfiles(adminClient, Math.min(200, Math.max(1, limit)));
  if (studentProfiles.length === 0) return summary;

  const studentIds = studentProfiles.map((p) => p.id);
  const [prefsMap, weeklyContests] = await Promise.all([
    getPreferencesMap(adminClient, studentIds),
    fetchVerifiedWeeklyContests(schedule.envCfg.siteUrl, now),
  ]);
  const profileMap = new Map<string, any>(studentProfiles.map((p) => [p.id, p]));

  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: schedule.timezone,
    month: 'short',
    day: 'numeric',
  }).format(now);

  for (const userId of studentIds) {
    summary.scanned++;
    const profile = profileMap.get(userId);
    if (!isEligibleStudentProfile(profile)) {
      summary.skipped++;
      continue;
    }
    const email = normalizeEmail(profile.email);

    const prefs = prefsMap.get(userId);
    if (!isNotificationAllowedByPrefs(prefs, 'daily_progress')) {
      summary.suppressed++;
      continue;
    }
    if (await isEmailSuppressed(adminClient, email)) {
      summary.suppressed++;
      continue;
    }

    const dedupKey = buildDedupKey('daily_progress', userId, clock.dateKey);
    const claim = await claimDeliveryLogRow({
      adminClient,
      userId,
      email,
      type: 'daily_progress',
      dedupKey,
      scheduledDateIst: clock.dateKey,
      status: 'processing',
      lockedBy: workerId,
    });
    if (!claim.claimed) {
      summary.duplicates++;
      continue;
    }

    const reserved = await reserveDailyQuota(adminClient, clock.dateKey, schedule.dailyEmailCap);
    if (!reserved) {
      await adminClient
        .from('email_delivery_logs')
        .update({ status: 'pending', locked_at: null, locked_by: null, last_error: 'Daily cap reached; deferred' })
        .eq('id', claim.id);
      summary.reason = 'daily_email_cap_reached';
      break;
    }

    const links = buildUnsubscribeUrls(schedule.envCfg.siteUrl, userId, 'daily_progress');
    const reportData = await getStudentDailyReportData({
      adminClient,
      userId,
      studentName: profile?.name || 'Student',
      dateKey: clock.dateKey,
      dateLabel,
      siteUrl: schedule.envCfg.siteUrl,
      weeklyContests,
      links,
    });
    const rendered = buildDailyStudentReportEmail(reportData);

    const outcome = await dispatchAndFinalizeLog({
      adminClient,
      logId: claim.id,
      userId,
      email,
      name: profile?.name || 'Student',
      type: 'daily_progress',
      rendered,
      oneClickApiUrl: links.oneClickApiUrl,
      previousAttempts: 0,
    });

    if (outcome === 'sent') {
      summary.sent++;
    } else if (outcome === 'failed') {
      summary.failed++;
    } else if (outcome === 'permanent_failed') {
      summary.permanentFailed++;
    } else {
      await releaseDailyQuota(adminClient, clock.dateKey);
      summary.skipped++;
    }
  }

  return summary;
}

/**
 * Process Sunday consolidated weekly summaries (maximum 1 per student per week).
 */
export async function processWeeklySummaryBatch(args: {
  adminClient: any;
  now?: Date;
  limit?: number;
  ignoreScheduleWindow?: boolean;
}): Promise<BatchCronSummary> {
  const { adminClient, now = new Date(), limit = 60, ignoreScheduleWindow = false } = args;
  const schedule = await getScheduleConfig(adminClient);
  const clock = getLocalClockParts(now, schedule.timezone);

  const summary: BatchCronSummary = {
    success: true,
    type: 'weekly_summary',
    dateKeyIst: clock.dateKey,
    scanned: 0,
    sent: 0,
    failed: 0,
    permanentFailed: 0,
    skipped: 0,
    suppressed: 0,
    duplicates: 0,
  };

  if (!schedule.isEnabled) {
    return { ...summary, reason: 'email_automation_disabled' };
  }
  if (!ignoreScheduleWindow && (clock.weekday !== schedule.weeklySendDayIst || clock.hour < schedule.weeklySendHourIst)) {
    return { ...summary, reason: 'outside_weekly_schedule_window' };
  }

  const workerId = makeWorkerId('weekly');
  const studentProfiles = await listEligibleStudentProfiles(adminClient, Math.min(200, Math.max(1, limit)));
  if (studentProfiles.length === 0) return summary;

  const studentIds = studentProfiles.map((p) => p.id);
  const prefsMap = await getPreferencesMap(adminClient, studentIds);
  const profileMap = new Map<string, any>(studentProfiles.map((p) => [p.id, p]));

  for (const userId of studentIds) {
    summary.scanned++;
    const profile = profileMap.get(userId);
    if (!isEligibleStudentProfile(profile)) {
      summary.skipped++;
      continue;
    }
    const email = normalizeEmail(profile.email);

    const prefs = prefsMap.get(userId);
    if (!isNotificationAllowedByPrefs(prefs, 'weekly_summary')) {
      summary.suppressed++;
      continue;
    }
    if (await isEmailSuppressed(adminClient, email)) {
      summary.suppressed++;
      continue;
    }

    const dedupKey = buildDedupKey('weekly_summary', userId, clock.dateKey);
    const claim = await claimDeliveryLogRow({
      adminClient,
      userId,
      email,
      type: 'weekly_summary',
      dedupKey,
      scheduledDateIst: clock.dateKey,
      status: 'processing',
      lockedBy: workerId,
    });
    if (!claim.claimed) {
      summary.duplicates++;
      continue;
    }

    const reserved = await reserveDailyQuota(adminClient, clock.dateKey, schedule.dailyEmailCap);
    if (!reserved) {
      await adminClient
        .from('email_delivery_logs')
        .update({ status: 'pending', locked_at: null, locked_by: null, last_error: 'Daily cap reached; deferred' })
        .eq('id', claim.id);
      summary.reason = 'daily_email_cap_reached';
      break;
    }

    const stats = await getStudentWeeklyDigestStats(adminClient, userId, now);
    const links = buildUnsubscribeUrls(schedule.envCfg.siteUrl, userId, 'weekly_summary');
    const rendered = buildWeeklySummaryEmail({
      studentName: profile?.name || 'Student',
      weekLabel: stats.weekLabel,
      totalSolvedThisWeek: stats.totalSolvedThisWeek,
      totalAttemptedThisWeek: stats.totalAttemptedThisWeek,
      totalEnrolledSheets: stats.totalEnrolledSheets,
      totalSolvedAcrossSheets: stats.totalSolvedAcrossSheets,
      totalQuestionsAcrossSheets: stats.totalQuestionsAcrossSheets,
      overallCompletionPct: stats.overallCompletionPct,
      dailyActivity: stats.dailyActivity,
      bestDayLabel: stats.bestDayLabel,
      bestDayCount: stats.bestDayCount,
      sheetBreakdown: stats.sheetBreakdown,
      courseBreakdown: stats.courseBreakdown,
      coursesProgressedCount: stats.coursesProgressedCount,
      coursesCompletedCount: stats.coursesCompletedCount,
      sheetsProgressedCount: stats.sheetsProgressedCount,
      sheetsCompletedCount: stats.sheetsCompletedCount,
      badgesEarnedThisWeek: stats.badgesEarnedThisWeek,
      weeklyXpEarned: stats.weeklyXpEarned,
      lifetimeXp: stats.lifetimeXp,
      currentRank: stats.currentRank,
      previousWeekRank: stats.previousWeekRank,
      bestAchievement: stats.bestAchievement,
      nextGoals: stats.nextGoals,
      externalPlatforms: stats.externalPlatforms,
      contestsParticipated: stats.contestsParticipated,
      siteUrl: schedule.envCfg.siteUrl,
      links,
    });

    const outcome = await dispatchAndFinalizeLog({
      adminClient,
      logId: claim.id,
      userId,
      email,
      name: profile?.name || 'Student',
      type: 'weekly_summary',
      rendered,
      oneClickApiUrl: links.oneClickApiUrl,
      previousAttempts: 0,
    });

    if (outcome === 'sent') {
      summary.sent++;
      // Best-effort weekly rank snapshot for future rank-improvement comparisons (no-op if migration 166 pending)
      if (stats.currentRank != null) {
        try {
          const { error: snapErr } = await adminClient
            .from('weekly_leaderboard_snapshots')
            .upsert(
              {
                week_start_ist: stats.weekStartDateKey,
                user_id: userId,
                rank: stats.currentRank,
                xp: stats.lifetimeXp,
                captured_at: now.toISOString(),
              },
              { onConflict: 'week_start_ist,user_id' }
            );
          if (snapErr && snapErr.code !== '42P01') {
            console.warn('[WEEKLY SNAPSHOT] Non-critical upsert warning:', snapErr.message);
          }
        } catch {
          // Ignore snapshot errors before migration 166
        }
      }
    } else if (outcome === 'failed') {
      summary.failed++;
    } else if (outcome === 'permanent_failed') {
      summary.permanentFailed++;
    } else {
      await releaseDailyQuota(adminClient, clock.dateKey);
      summary.skipped++;
    }
  }

  return summary;
}

/**
 * Atomically claim pending jobs, retryable failed jobs, and stale crashed locks
 * using Postgres FOR UPDATE SKIP LOCKED (concurrent-worker safe).
 */
export async function processRetryQueueBatch(args: {
  adminClient: any;
  now?: Date;
  limit?: number;
  workerId?: string;
}): Promise<BatchCronSummary> {
  const { adminClient, now = new Date(), limit = 40 } = args;
  const workerId = args.workerId || makeWorkerId('queue-worker');
  const schedule = await getScheduleConfig(adminClient);
  const dateKey = getLocalDateKey(now, schedule.timezone);

  const summary: BatchCronSummary = {
    success: true,
    type: 'retry_queue',
    dateKeyIst: dateKey,
    scanned: 0,
    sent: 0,
    failed: 0,
    permanentFailed: 0,
    skipped: 0,
    suppressed: 0,
    duplicates: 0,
  };

  if (!schedule.isEnabled) {
    return { ...summary, reason: 'email_automation_disabled' };
  }

  const { data: candidates, error: claimErr } = await adminClient.rpc('claim_email_jobs', {
    p_limit: Math.min(100, Math.max(1, limit)),
    p_worker_id: workerId,
    p_stale_lock_minutes: 10,
  });

  if (claimErr) {
    return {
      ...summary,
      success: false,
      reason: `claim_email_jobs RPC failed: ${claimErr.message}`,
    };
  }

  for (const row of candidates || []) {
    summary.scanned++;
    if (!row.user_id || row.attempts >= row.max_attempts) {
      await adminClient
        .from('email_delivery_logs')
        .update({ status: 'permanent_failed', locked_at: null, locked_by: null, next_retry_at: null })
        .eq('id', row.id);
      summary.permanentFailed++;
      continue;
    }

    const reserved = await reserveDailyQuota(adminClient, dateKey, schedule.dailyEmailCap);
    if (!reserved) {
      // Never drop emails and never burst tomorrow: defer cleanly to tomorrow's sending window preserving priority
      const nextWindow = getNextSendingWindowIso(now, schedule.dailySendHourIst, schedule.timezone);
      const deferUpdate: Record<string, unknown> = {
        status: 'pending',
        scheduled_date_ist: nextWindow.dateKey,
        next_retry_at: nextWindow.scheduledForIso,
        locked_at: null,
        locked_by: null,
        last_error: 'Daily cap reached; rolled over to next sending day',
      };
      const res = await adminClient
        .from('email_delivery_logs')
        .update({ ...deferUpdate, scheduled_for: nextWindow.scheduledForIso })
        .eq('id', row.id);
      if (res?.error && /scheduled_for/i.test(res.error.message || '')) {
        await adminClient.from('email_delivery_logs').update(deferUpdate).eq('id', row.id);
      }
      summary.reason = 'daily_email_cap_reached';
      summary.skipped++;
      break;
    }

    const [{ data: profile }, prefsMap] = await Promise.all([
      adminClient.from('profiles').select('id, name, email, role, status').eq('id', row.user_id).maybeSingle(),
      getPreferencesMap(adminClient, [row.user_id]),
    ]);

    if (!isEligibleStudentProfile(profile)) {
      await releaseDailyQuota(adminClient, dateKey);
      await adminClient
        .from('email_delivery_logs')
        .update({
          status: 'suppressed',
          locked_at: null,
          locked_by: null,
          next_retry_at: null,
          last_error: 'Recipient is not an active student account',
        })
        .eq('id', row.id);
      summary.suppressed++;
      continue;
    }

    const email = normalizeEmail(profile?.email || row.recipient_email);
    const type = row.notification_type as EmailNotificationType;
    if (!isNotificationAllowedByPrefs(prefsMap.get(row.user_id), type) || (await isEmailSuppressed(adminClient, email))) {
      await releaseDailyQuota(adminClient, dateKey);
      await adminClient
        .from('email_delivery_logs')
        .update({
          status: 'suppressed',
          locked_at: null,
          locked_by: null,
          next_retry_at: null,
          last_error: 'Suppressed or unsubscribed before send',
        })
        .eq('id', row.id);
      summary.suppressed++;
      continue;
    }

    const { rendered, oneClickApiUrl } = await renderJobEmail({
      adminClient,
      row,
      profile,
      envCfg: schedule.envCfg,
      now,
    });

    if (!rendered) {
      await releaseDailyQuota(adminClient, dateKey);
      await adminClient
        .from('email_delivery_logs')
        .update({
          status: 'permanent_failed',
          locked_at: null,
          locked_by: null,
          next_retry_at: null,
          last_error: 'Source entity missing on retry',
        })
        .eq('id', row.id);
      summary.permanentFailed++;
      continue;
    }

    const outcome = await dispatchAndFinalizeLog({
      adminClient,
      logId: row.id,
      userId: row.user_id,
      email,
      name: profile?.name || 'Coder',
      type,
      rendered,
      oneClickApiUrl,
      previousAttempts: row.attempts || 0,
      maxAttempts: row.max_attempts || MAX_EMAIL_ATTEMPTS,
    });

    if (outcome === 'sent') summary.sent++;
    else if (outcome === 'failed') summary.failed++;
    else if (outcome === 'permanent_failed') summary.permanentFailed++;
    else {
      await releaseDailyQuota(adminClient, dateKey);
      summary.skipped++;
    }
  }

  return summary;
}

export interface EmailAdminAnalytics {
  totalEnrolledStudents: number;
  emailsSentToday: number;
  weeklySummariesSent: number;
  failedEmails: number;
  unsubscribedStudents: number;
  suppressedEmails: number;
  provider: string;
  platformSync: Array<{
    platform: 'LEETCODE' | 'CODEFORCES' | 'CODECHEF';
    ok: number;
    error: number;
    rateLimited: number;
    pending: number;
  }>;
  unavailable?: boolean;
}

export async function getEmailAdminAnalytics(adminClient: any): Promise<EmailAdminAnalytics> {
  const now = new Date();
  const todayIst = getLocalDateKey(now, DEFAULT_EMAIL_TIMEZONE);
  const weekAgoIst = getLocalDateKey(new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000), DEFAULT_EMAIL_TIMEZONE);
  const envCfg = getEmailRuntimeConfig();

  try {
    const [
      enrollmentsRes,
      courseEnrollmentsRes,
      sentTodayRes,
      weeklySentRes,
      failedRes,
      unsubRes,
      suppressedRes,
      syncRes,
    ] = await Promise.all([
      adminClient.from('coding_sheet_enrollments').select('user_id'),
      adminClient.from('enrollments').select('user_id').eq('status', 'approved'),
      adminClient
        .from('email_delivery_logs')
        .select('*', { count: 'exact', head: true })
        .eq('scheduled_date_ist', todayIst)
        .eq('status', 'sent'),
      adminClient
        .from('email_delivery_logs')
        .select('*', { count: 'exact', head: true })
        .eq('notification_type', 'weekly_summary')
        .eq('status', 'sent')
        .gte('scheduled_date_ist', weekAgoIst),
      adminClient
        .from('email_delivery_logs')
        .select('*', { count: 'exact', head: true })
        .in('status', ['failed', 'permanent_failed']),
      adminClient
        .from('student_email_preferences')
        .select('*', { count: 'exact', head: true })
        .eq('unsubscribed_all', true),
      adminClient.from('email_suppressions').select('*', { count: 'exact', head: true }),
      adminClient.from('external_platform_sync_state').select('platform, status'),
    ]);

    const missingTable =
      sentTodayRes.error?.code === '42P01' ||
      unsubRes.error?.code === '42P01' ||
      syncRes.error?.code === '42P01';

    const enrolledSet = new Set<string>([
      ...(enrollmentsRes.data || []).map((r: any) => String(r.user_id || '')),
      ...(courseEnrollmentsRes.data || []).map((r: any) => String(r.user_id || '')),
    ].filter(Boolean));

    const platformOrder: Array<'LEETCODE' | 'CODEFORCES' | 'CODECHEF'> = ['LEETCODE', 'CODEFORCES', 'CODECHEF'];
    const syncMap = new Map<string, { ok: number; error: number; rateLimited: number; pending: number }>();
    for (const p of platformOrder) syncMap.set(p, { ok: 0, error: 0, rateLimited: 0, pending: 0 });
    for (const row of syncRes.data || []) {
      const bucket = syncMap.get(row.platform);
      if (!bucket) continue;
      if (row.status === 'ok') bucket.ok++;
      else if (row.status === 'rate_limited') bucket.rateLimited++;
      else if (row.status === 'error' || row.status === 'not_found') bucket.error++;
      else bucket.pending++;
    }

    return {
      totalEnrolledStudents: enrolledSet.size,
      emailsSentToday: Number(sentTodayRes.count || 0),
      weeklySummariesSent: Number(weeklySentRes.count || 0),
      failedEmails: Number(failedRes.count || 0),
      unsubscribedStudents: Number(unsubRes.count || 0),
      suppressedEmails: Number(suppressedRes.count || 0),
      provider: envCfg.provider,
      platformSync: platformOrder.map((p) => ({ platform: p, ...syncMap.get(p)! })),
      unavailable: missingTable || undefined,
    };
  } catch {
    return {
      totalEnrolledStudents: 0,
      emailsSentToday: 0,
      weeklySummariesSent: 0,
      failedEmails: 0,
      unsubscribedStudents: 0,
      suppressedEmails: 0,
      provider: envCfg.provider,
      platformSync: [
        { platform: 'LEETCODE', ok: 0, error: 0, rateLimited: 0, pending: 0 },
        { platform: 'CODEFORCES', ok: 0, error: 0, rateLimited: 0, pending: 0 },
        { platform: 'CODECHEF', ok: 0, error: 0, rateLimited: 0, pending: 0 },
      ],
      unavailable: true,
    };
  }
}

export interface CategoryBreakdownItem {
  key: EmailAnalyticsCategoryKey;
  label: string;
  count: number;
}

export interface DailyUsagePoint {
  dateKey: string;
  label: string;
  sent: number;
  failed: number;
  pending: number;
}

export interface ComprehensiveEmailAnalytics extends EmailAdminAnalytics {
  sentToday: number;
  sentThisMonth: number;
  delivered: number;
  pending: number;
  scheduledForTomorrow: number;
  retried: number;
  bounced: number;
  dailyCap: number;
  remainingAppQuota: number;
  brevoPoolLimit: number;
  estimatedBrevoHeadroom: number;
  authEmailsNote: string;
  deliveryRatePct: number;
  failureRatePct: number;
  categories: CategoryBreakdownItem[];
  dailyUsage14d: DailyUsagePoint[];
  migration168Ready: boolean;
}

export async function getComprehensiveEmailAnalytics(
  adminClient: any
): Promise<ComprehensiveEmailAnalytics> {
  const base = await getEmailAdminAnalytics(adminClient);
  const now = new Date();
  const todayIst = getLocalDateKey(now, DEFAULT_EMAIL_TIMEZONE);
  const tomorrowKey = getLocalDateKey(
    new Date(new Date(`${todayIst}T00:00:00+05:30`).getTime() + 24 * 60 * 60 * 1000),
    DEFAULT_EMAIL_TIMEZONE
  );
  const monthPrefix = todayIst.slice(0, 7); // YYYY-MM
  const monthStart = `${monthPrefix}-01`;

  const dayKeys14: string[] = [];
  const todayStartMs = new Date(`${todayIst}T00:00:00+05:30`).getTime();
  for (let offset = 13; offset >= 0; offset--) {
    dayKeys14.push(
      getLocalDateKey(new Date(todayStartMs - offset * 24 * 60 * 60 * 1000), DEFAULT_EMAIL_TIMEZONE)
    );
  }
  const rangeStartKey = dayKeys14[0] < monthStart ? dayKeys14[0] : monthStart;

  const schedule = await getScheduleConfig(adminClient);
  const dailyCap = schedule.dailyEmailCap;
  const remainingAppQuota = Math.max(0, dailyCap - base.emailsSentToday);
  const estimatedBrevoHeadroom = Math.max(0, BREVO_FREE_DAILY_LIMIT - base.emailsSentToday);

  let logs: Array<{
    notification_type: string;
    status: string;
    scheduled_date_ist: string;
    attempts: number;
  }> = [];
  let bounced = 0;
  let migration168Ready = true;

  try {
    const [logsRes, bounceRes, m168Check] = await Promise.all([
      adminClient
        .from('email_delivery_logs')
        .select('notification_type, status, scheduled_date_ist, attempts')
        .gte('scheduled_date_ist', rangeStartKey)
        .limit(10000),
      adminClient
        .from('email_suppressions')
        .select('*', { count: 'exact', head: true })
        .in('reason', ['hard_bounce', 'soft_bounce_limit']),
      adminClient
        .from('email_campaigns')
        .select('id', { count: 'exact', head: true }),
    ]);
    logs = Array.isArray(logsRes?.data) ? logsRes.data : [];
    bounced = Number(bounceRes?.count || 0);
    if (m168Check?.error?.code === '42P01') migration168Ready = false;
  } catch {
    migration168Ready = false;
  }

  let sentThisMonth = 0;
  let delivered = 0;
  let pending = 0;
  let scheduledForTomorrow = 0;
  let retried = 0;

  const categoryCounts = new Map<EmailAnalyticsCategoryKey, number>();
  const categoryOrder = Object.keys(EMAIL_CATEGORY_LABELS) as EmailAnalyticsCategoryKey[];
  for (const k of categoryOrder) categoryCounts.set(k, 0);

  const dayMap = new Map<string, { sent: number; failed: number; pending: number }>();
  for (const k of dayKeys14) dayMap.set(k, { sent: 0, failed: 0, pending: 0 });

  for (const row of logs) {
    const d = String(row.scheduled_date_ist || '');
    const status = String(row.status || '');
    const attempts = Number(row.attempts || 0);

    if (d >= monthStart && d.startsWith(monthPrefix) && status === 'sent') {
      sentThisMonth++;
    }
    if (status === 'sent') delivered++;
    if (status === 'pending') {
      pending++;
      if (d === tomorrowKey) scheduledForTomorrow++;
    }
    if (attempts > 1) retried++;

    const catKey = mapNotificationTypeToCategory(row.notification_type);
    categoryCounts.set(catKey, (categoryCounts.get(catKey) || 0) + 1);

    const point = dayMap.get(d);
    if (point) {
      if (status === 'sent') point.sent++;
      else if (status === 'failed' || status === 'permanent_failed') point.failed++;
      else if (status === 'pending' || status === 'processing') point.pending++;
    }
  }

  const totalAttemptsOutcome = delivered + base.failedEmails;
  const deliveryRatePct =
    totalAttemptsOutcome > 0 ? Math.round((delivered / totalAttemptsOutcome) * 100) : 100;
  const failureRatePct =
    totalAttemptsOutcome > 0 ? Math.round((base.failedEmails / totalAttemptsOutcome) * 100) : 0;

  const dailyUsage14d: DailyUsagePoint[] = dayKeys14.map((dateKey) => {
    const label = new Intl.DateTimeFormat('en-IN', {
      timeZone: DEFAULT_EMAIL_TIMEZONE,
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${dateKey}T12:00:00+05:30`));
    const bucket = dayMap.get(dateKey) || { sent: 0, failed: 0, pending: 0 };
    return { dateKey, label, ...bucket };
  });

  return {
    ...base,
    sentToday: base.emailsSentToday,
    sentThisMonth,
    delivered,
    pending,
    scheduledForTomorrow,
    retried,
    bounced,
    dailyCap,
    remainingAppQuota,
    brevoPoolLimit: BREVO_FREE_DAILY_LIMIT,
    estimatedBrevoHeadroom,
    authEmailsNote:
      'Supabase Auth sends signup confirmation and password-reset emails independently through the same Brevo account (300/day shared pool). Application counters only track Debuggerzz app sends, so keep the 240/day safety buffer active.',
    deliveryRatePct,
    failureRatePct,
    categories: categoryOrder.map((key) => ({
      key,
      label: EMAIL_CATEGORY_LABELS[key],
      count: categoryCounts.get(key) || 0,
    })),
    dailyUsage14d,
    migration168Ready,
  };
}

export { NOTIFICATION_PRIORITY };

