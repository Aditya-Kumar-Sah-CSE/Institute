import {
  BREVO_FREE_DAILY_LIMIT,
  DEFAULT_EMAIL_TIMEZONE,
  EMAIL_CATEGORY_LABELS,
  getLocalDateKey,
  mapNotificationTypeToCategory,
  normalizeEmail,
  type EmailAnalyticsCategoryKey,
} from './config';
import {
  fetchBrevoCampaignPreviewHtml,
  fetchBrevoLiveOverview,
  getBrevoAnalyticsDashboardData,
  maskEmailAddress,
  toUtcDateKey,
  type BrevoAnalyticsDashboardData,
  type BrevoLiveOverview,
  type BrevoNativeCampaignItem,
  type BrevoSampleDeliveryItem,
} from './brevoClient';
import { fetchVerifiedTodayContests, getStudentDailyReportData } from './progress';
import { getScheduleConfig } from './service';
import { buildDailyStudentReportEmail } from './templates';

export type AnalyticsRangePreset = 'today' | '7d' | '30d' | 'custom';

export interface ResolvedDateRange {
  preset: AnalyticsRangePreset;
  startIst: string;
  endIst: string;
  prevStartIst: string;
  prevEndIst: string;
  daysCount: number;
  dayKeys: string[];
  label: string;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function shiftIstDateKey(dateKey: string, deltaDays: number): string {
  const baseMs = new Date(`${dateKey}T12:00:00+05:30`).getTime();
  return getLocalDateKey(new Date(baseMs + deltaDays * 24 * 60 * 60 * 1000), DEFAULT_EMAIL_TIMEZONE);
}

function diffDaysInclusive(startKey: string, endKey: string): number {
  const s = new Date(`${startKey}T00:00:00+05:30`).getTime();
  const e = new Date(`${endKey}T00:00:00+05:30`).getTime();
  return Math.max(1, Math.round((e - s) / (24 * 60 * 60 * 1000)) + 1);
}

export function resolveAnalyticsDateRange(
  params?: { preset?: string | null; start?: string | null; end?: string | null },
  now: Date = new Date()
): ResolvedDateRange {
  const todayIst = getLocalDateKey(now, DEFAULT_EMAIL_TIMEZONE);
  const rawPreset = String(params?.preset || '7d').toLowerCase();
  let preset: AnalyticsRangePreset =
    rawPreset === 'today' || rawPreset === '7d' || rawPreset === '30d' || rawPreset === 'custom'
      ? rawPreset
      : '7d';

  let startIst = todayIst;
  let endIst = todayIst;
  let label = 'Today (IST)';

  if (preset === 'today') {
    startIst = todayIst;
    endIst = todayIst;
    label = 'Today (IST)';
  } else if (preset === '7d') {
    startIst = shiftIstDateKey(todayIst, -6);
    endIst = todayIst;
    label = 'Last 7 days';
  } else if (preset === '30d') {
    startIst = shiftIstDateKey(todayIst, -29);
    endIst = todayIst;
    label = 'Last 30 days';
  } else {
    const reqStart = String(params?.start || '').trim();
    const reqEnd = String(params?.end || '').trim();
    if (DATE_KEY_RE.test(reqStart) && DATE_KEY_RE.test(reqEnd)) {
      startIst = reqStart <= reqEnd ? reqStart : reqEnd;
      endIst = reqStart <= reqEnd ? reqEnd : reqStart;
      // Cap custom spans at 90 days to protect query latency
      if (diffDaysInclusive(startIst, endIst) > 90) {
        startIst = shiftIstDateKey(endIst, -89);
      }
      label = `${startIst} to ${endIst}`;
    } else {
      preset = '7d';
      startIst = shiftIstDateKey(todayIst, -6);
      endIst = todayIst;
      label = 'Last 7 days';
    }
  }

  const daysCount = diffDaysInclusive(startIst, endIst);
  const prevEndIst = shiftIstDateKey(startIst, -1);
  const prevStartIst = shiftIstDateKey(prevEndIst, -(daysCount - 1));
  const dayKeys: string[] = [];
  for (let i = 0; i < daysCount; i++) {
    dayKeys.push(shiftIstDateKey(startIst, i));
  }

  return { preset, startIst, endIst, prevStartIst, prevEndIst, daysCount, dayKeys, label };
}

export interface KpiCardMetric {
  key: string;
  label: string;
  value: number | null;
  secondaryLabel?: string | null;
  secondaryValue?: number | null;
  pct: number | null;
  pctLabel?: string | null;
  prevValue: number | null;
  delta: number | null;
  source: 'supabase_app' | 'brevo_api' | 'reconciled';
  sourceLabel: string;
  trackingAvailable: boolean;
  tooltip: string;
}

export interface ReconciledCampaignItem {
  key: string;
  brevoCampaignId: number | null;
  dbCampaignId: string | null;
  name: string;
  type: string;
  subject: string;
  sender: string | null;
  recipientCount: number | null;
  scheduledAtUtc: string | null;
  scheduledAtIstLabel: string | null;
  createdAtIstLabel: string | null;
  status: string;
  sent: number;
  delivered: number | null;
  opens: number | null;
  uniqueOpens: number | null;
  clicks: number | null;
  uniqueClicks: number | null;
  hardBounces: number | null;
  softBounces: number | null;
  failed: number | null;
  unsubscriptions: number | null;
  hasHtmlContent: boolean;
  trackingAvailable: boolean;
  source: 'brevo_native' | 'supabase_smtp' | 'reconciled';
}

export interface DailySeriesPoint {
  dateKey: string;
  label: string;
  sent: number;
  delivered: number | null;
  pending: number;
  failed: number;
  hasData: boolean;
}

export interface FunnelStepItem {
  key: string;
  label: string;
  value: number | null;
  pctOfBase: number | null;
  sourceLabel: string;
  trackingAvailable: boolean;
  note?: string;
}

export interface UnifiedEmailAnalyticsPayload {
  generatedAt: string;
  range: ResolvedDateRange;
  provider: string;
  sourcesHealth: {
    supabase: 'ok' | 'partial' | 'error';
    brevoApi: BrevoLiveOverview['status'];
    brevoErrors: string[];
    migration165Ready: boolean;
    migration168Ready: boolean;
    migration169Ready: boolean;
  };
  quota: {
    appDailyCap: number;
    appSentTodayIst: number;
    appRemainingToday: number;
    brevoFreePoolLimit: number;
    brevoCreditsRemainingActual: number | null;
    brevoTodayUtcRequestsActual: number | null;
    todayUtcKey: string;
    scheduledTodayUtcEstimate: number;
    scheduledTomorrowIstEstimate: number;
    estimatedHeadroomAfterScheduled: number | null;
    utcResetLabelIst: string;
    authEmailsNote: string;
  };
  kpis: KpiCardMetric[];
  campaigns: ReconciledCampaignItem[];
  supersededCampaignsCount: number;
  samples: BrevoSampleDeliveryItem[];
  charts: {
    dailyUsage: DailySeriesPoint[];
    hasAnyDailyData: boolean;
    funnel: FunnelStepItem[];
    campaignComparison: Array<{
      label: string;
      brevoCampaignId: number | null;
      status: string;
      recipients: number;
      sent: number;
      delivered: number;
      uniqueOpens: number;
      uniqueClicks: number;
      trackingAvailable: boolean;
    }>;
    categories: Array<{
      key: EmailAnalyticsCategoryKey;
      label: string;
      count: number;
      sharePct: number;
    }>;
    totalCategoryLogs: number;
  };
  enrolledLearners: number;
  suppressedCount: number;
  platformSync: Array<{
    platform: 'LEETCODE' | 'CODEFORCES' | 'CODECHEF';
    ok: number;
    error: number;
    rateLimited: number;
    pending: number;
  }>;
  brevo: BrevoAnalyticsDashboardData;
}

/**
 * Pure helper to reconcile live Brevo native campaigns with Supabase `email_campaigns`
 * without double-counting campaigns or recipients.
 */
export function reconcileCampaignRecords(
  brevoCampaigns: BrevoNativeCampaignItem[],
  dbCampaigns: Array<{
    id: string;
    topic?: string | null;
    category?: string | null;
    subject?: string | null;
    status?: string | null;
    scheduled_for?: string | null;
    total_targeted?: number | null;
    sent_count?: number | null;
    failed_count?: number | null;
    skipped_count?: number | null;
    created_at?: string | null;
    audience_filter?: Record<string, any> | null;
  }>
): { campaigns: ReconciledCampaignItem[]; supersededCount: number } {
  const dbByBrevoId = new Map<number, (typeof dbCampaigns)[number]>();
  const unmatchedDb: typeof dbCampaigns = [];
  let supersededCount = 0;

  for (const row of dbCampaigns) {
    const af = row.audience_filter && typeof row.audience_filter === 'object' ? row.audience_filter : {};
    const brevoIdRaw = Number(af.brevoCampaignId);
    if (String(row.status || '') === 'cancelled' && af.supersededBy === 'brevo_native_campaigns') {
      supersededCount++;
      continue;
    }
    if (Number.isFinite(brevoIdRaw) && brevoIdRaw > 0) {
      dbByBrevoId.set(brevoIdRaw, row);
    } else {
      unmatchedDb.push(row);
    }
  }

  const out: ReconciledCampaignItem[] = [];
  const matchedDbIds = new Set<string>();

  for (const bc of brevoCampaigns) {
    const dbRow = dbByBrevoId.get(bc.id);
    if (dbRow) matchedDbIds.add(dbRow.id);
    const senderText = bc.senderEmail
      ? `${bc.senderName ? `${bc.senderName} ` : ''}<${bc.senderEmail}>`
      : null;

    out.push({
      key: `brevo-${bc.id}`,
      brevoCampaignId: bc.id,
      dbCampaignId: dbRow?.id || null,
      name: bc.name,
      type: bc.type,
      subject: bc.subject || String(dbRow?.subject || '(No subject)'),
      sender: senderText,
      recipientCount:
        bc.recipientCount !== null && bc.recipientCount >= 0
          ? bc.recipientCount
          : dbRow?.total_targeted ?? null,
      scheduledAtUtc: bc.scheduledAtUtc || (dbRow?.scheduled_for ? new Date(dbRow.scheduled_for).toISOString() : null),
      scheduledAtIstLabel: bc.scheduledAtIstLabel,
      createdAtIstLabel: bc.createdAtIstLabel,
      status: bc.status,
      sent: bc.sent,
      delivered: bc.statsAvailable ? bc.delivered : null,
      opens: bc.statsAvailable ? bc.opens : null,
      uniqueOpens: bc.statsAvailable ? bc.uniqueOpens : null,
      clicks: bc.statsAvailable ? bc.clicks : null,
      uniqueClicks: bc.statsAvailable ? bc.uniqueClicks : null,
      hardBounces: bc.statsAvailable ? bc.hardBounces : null,
      softBounces: bc.statsAvailable ? bc.softBounces : null,
      failed: bc.statsAvailable ? bc.hardBounces + bc.softBounces : null,
      unsubscriptions: bc.statsAvailable ? bc.unsubscriptions : null,
      hasHtmlContent: bc.hasHtmlContent,
      trackingAvailable: bc.statsAvailable,
      source: dbRow ? 'reconciled' : 'brevo_native',
    });
  }

  for (const row of unmatchedDb) {
    if (matchedDbIds.has(row.id)) continue;
    const schedUtc = row.scheduled_for ? new Date(row.scheduled_for).toISOString() : null;
    const createdUtc = row.created_at ? new Date(row.created_at).toISOString() : null;
    const istFmt = (iso: string | null) => {
      if (!iso) return null;
      const d = new Date(iso);
      if (!Number.isFinite(d.getTime())) return null;
      return `${new Intl.DateTimeFormat('en-IN', {
        timeZone: DEFAULT_EMAIL_TIMEZONE,
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(d)} IST`;
    };
    out.push({
      key: `db-${row.id}`,
      brevoCampaignId: null,
      dbCampaignId: row.id,
      name: String(row.topic || 'App Campaign'),
      type: String(row.category || 'manual_campaigns'),
      subject: String(row.subject || '(No subject)'),
      sender: null,
      recipientCount: Number(row.total_targeted ?? 0),
      scheduledAtUtc: schedUtc,
      scheduledAtIstLabel: istFmt(schedUtc),
      createdAtIstLabel: istFmt(createdUtc),
      status: String(row.status || 'draft'),
      sent: Number(row.sent_count || 0),
      delivered: null, // SMTP log alone never confirms delivered
      opens: null,
      uniqueOpens: null,
      clicks: null,
      uniqueClicks: null,
      hardBounces: null,
      softBounces: null,
      failed: Number(row.failed_count || 0),
      unsubscriptions: null,
      hasHtmlContent: false,
      trackingAvailable: false,
      source: 'supabase_smtp',
    });
  }

  // Sort: queued/scheduled first (soonest first), then sent/completed, then draft/cancelled
  const rank = (s: string) => {
    if (s === 'queued' || s === 'scheduled' || s === 'in_process' || s === 'sending') return 0;
    if (s === 'sent' || s === 'completed') return 1;
    if (s === 'draft') return 2;
    return 3;
  };
  out.sort((a, b) => {
    const ra = rank(a.status);
    const rb = rank(b.status);
    if (ra !== rb) return ra - rb;
    return String(b.scheduledAtUtc || b.createdAtIstLabel || '').localeCompare(
      String(a.scheduledAtUtc || a.createdAtIstLabel || '')
    );
  });

  return { campaigns: out, supersededCount };
}

function pctSafe(num: number, denom: number): number | null {
  if (!Number.isFinite(num) || !Number.isFinite(denom) || denom <= 0) return null;
  return Math.round((num / denom) * 1000) / 10;
}

function formatDayShort(dateKey: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: DEFAULT_EMAIL_TIMEZONE,
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${dateKey}T12:00:00+05:30`));
}

export async function getUnifiedEmailAnalytics(
  adminClient: any,
  options?: {
    preset?: string | null;
    start?: string | null;
    end?: string | null;
    forceRefresh?: boolean;
    now?: Date;
  }
): Promise<UnifiedEmailAnalyticsPayload> {
  const now = options?.now ?? new Date();
  const range = resolveAnalyticsDateRange(
    { preset: options?.preset, start: options?.start, end: options?.end },
    now
  );
  const todayIst = getLocalDateKey(now, DEFAULT_EMAIL_TIMEZONE);
  const tomorrowIst = shiftIstDateKey(todayIst, 1);
  const todayUtcKey = toUtcDateKey(now);

  const [
    schedule,
    brevoLive,
    brevoData,
    logsRes,
    prevLogsRes,
    dbCampsRes,
    sheetEnrollsRes,
    courseEnrollsRes,
    unsubRes,
    suppressedRes,
    syncRes,
    brevoDailyRangeRes,
    prevBrevoDailyRes,
  ] = await Promise.all([
    getScheduleConfig(adminClient),
    fetchBrevoLiveOverview({ forceRefresh: options?.forceRefresh, now }),
    getBrevoAnalyticsDashboardData(adminClient),
    adminClient
      .from('email_delivery_logs')
      .select('notification_type, status, scheduled_date_ist, attempts')
      .gte('scheduled_date_ist', range.startIst)
      .lte('scheduled_date_ist', range.endIst)
      .limit(10000),
    adminClient
      .from('email_delivery_logs')
      .select('status, attempts')
      .gte('scheduled_date_ist', range.prevStartIst)
      .lte('scheduled_date_ist', range.prevEndIst)
      .limit(10000),
    adminClient
      .from('email_campaigns')
      .select('id, topic, category, subject, status, scheduled_for, total_targeted, sent_count, failed_count, skipped_count, created_at, audience_filter')
      .order('created_at', { ascending: false })
      .limit(50),
    adminClient.from('coding_sheet_enrollments').select('user_id').limit(5000),
    adminClient.from('enrollments').select('user_id').eq('status', 'approved').limit(5000),
    adminClient.from('student_email_preferences').select('*', { count: 'exact', head: true }).eq('unsubscribed_all', true),
    adminClient.from('email_suppressions').select('*', { count: 'exact', head: true }),
    adminClient.from('external_platform_sync_state').select('platform, status'),
    adminClient
      .from('brevo_daily_stats')
      .select('*')
      .gte('date_utc', shiftIstDateKey(range.startIst, -1))
      .lte('date_utc', range.endIst)
      .order('date_utc', { ascending: true }),
    adminClient
      .from('brevo_daily_stats')
      .select('*')
      .gte('date_utc', shiftIstDateKey(range.prevStartIst, -1))
      .lte('date_utc', range.prevEndIst),
  ]);

  const migration165Ready = logsRes?.error?.code !== '42P01';
  const migration168Ready = dbCampsRes?.error?.code !== '42P01';
  const migration169Ready = brevoData.migration169Ready;

  const logs = Array.isArray(logsRes?.data) ? logsRes.data : [];
  const prevLogs = Array.isArray(prevLogsRes?.data) ? prevLogsRes.data : [];
  const dbCampaigns = Array.isArray(dbCampsRes?.data) ? dbCampsRes.data : [];
  const brevoDailyRows = Array.isArray(brevoDailyRangeRes?.data) ? brevoDailyRangeRes.data : [];
  const prevBrevoDailyRows = Array.isArray(prevBrevoDailyRes?.data) ? prevBrevoDailyRes.data : [];

  // Reconcile native Brevo campaigns with Supabase email_campaigns (zero double counting)
  const { campaigns, supersededCount } = reconcileCampaignRecords(brevoLive.campaigns, dbCampaigns);

  // Separate current app SMTP logs metrics (never confuse SMTP 'sent' with Brevo 'delivered'!)
  let appSentInRange = 0;
  let appFailedInRange = 0;
  let appPendingInRange = 0;
  let appRetriedInRange = 0;
  let appSentTodayIst = 0;
  let appPendingTomorrowIst = 0;

  const categoryCounts = new Map<EmailAnalyticsCategoryKey, number>();
  const categoryOrder = Object.keys(EMAIL_CATEGORY_LABELS) as EmailAnalyticsCategoryKey[];
  for (const k of categoryOrder) categoryCounts.set(k, 0);

  const dayMap = new Map<string, { sent: number; pending: number; failed: number }>();
  for (const dk of range.dayKeys) dayMap.set(dk, { sent: 0, pending: 0, failed: 0 });

  for (const row of logs) {
    const dk = String(row.scheduled_date_ist || '').slice(0, 10);
    const st = String(row.status || '');
    const attempts = Number(row.attempts || 0);
    if (st === 'sent') {
      appSentInRange++;
      if (dk === todayIst) appSentTodayIst++;
    } else if (st === 'failed' || st === 'permanent_failed') {
      appFailedInRange++;
    } else if (st === 'pending' || st === 'processing') {
      appPendingInRange++;
      if (dk === tomorrowIst) appPendingTomorrowIst++;
    }
    if (attempts > 1) appRetriedInRange++;

    if (st !== 'skipped') {
      const cat = mapNotificationTypeToCategory(row.notification_type);
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
    }

    const bucket = dayMap.get(dk);
    if (bucket) {
      if (st === 'sent') bucket.sent++;
      else if (st === 'failed' || st === 'permanent_failed') bucket.failed++;
      else if (st === 'pending' || st === 'processing') bucket.pending++;
    }
  }

  // Always compute true sentTodayIst even if selected range doesn't include today
  if (range.endIst < todayIst || range.startIst > todayIst) {
    const todayCountRes = await adminClient
      .from('email_delivery_logs')
      .select('*', { count: 'exact', head: true })
      .eq('scheduled_date_ist', todayIst)
      .eq('status', 'sent');
    appSentTodayIst = Number(todayCountRes?.count || 0);
  }

  // Always compute true DB pending queue across all future dates (not just selected range)
  let totalDbPending = appPendingInRange;
  try {
    const pendRes = await adminClient
      .from('email_delivery_logs')
      .select('scheduled_date_ist')
      .in('status', ['pending', 'processing'])
      .limit(5000);
    const pendRows = Array.isArray(pendRes?.data) ? pendRes.data : [];
    totalDbPending = pendRows.length;
    appPendingTomorrowIst = pendRows.filter(
      (r: any) => String(r.scheduled_date_ist || '').slice(0, 10) === tomorrowIst
    ).length;
  } catch {
    // Keep range fallback
  }

  // Previous equivalent period app SMTP totals
  let prevAppSent = 0;
  let prevAppFailed = 0;
  let prevAppRetried = 0;
  for (const row of prevLogs) {
    const st = String(row.status || '');
    if (st === 'sent') prevAppSent++;
    else if (st === 'failed' || st === 'permanent_failed') prevAppFailed++;
    if (Number(row.attempts || 0) > 1) prevAppRetried++;
  }

  // Merge fresher live Brevo SMTP daily reports over potentially stale DB brevo_daily_stats snapshots
  const mergedBrevoByDate = new Map<string, any>();
  for (const r of brevoDailyRows) {
    const dk = String(r.date_utc || '').slice(0, 10);
    if (dk) mergedBrevoByDate.set(dk, r);
  }
  for (const r of prevBrevoDailyRows) {
    const dk = String(r.date_utc || '').slice(0, 10);
    if (dk && !mergedBrevoByDate.has(dk)) mergedBrevoByDate.set(dk, r);
  }
  for (const liveRow of brevoLive.smtpDailyReports || []) {
    mergedBrevoByDate.set(liveRow.date_utc, liveRow);
  }
  const allMergedBrevoDays = Array.from(mergedBrevoByDate.values());

  const filterBrevoDate = (rowDate: unknown, startKey: string, endKey: string) => {
    const dk = String(rowDate || '').slice(0, 10);
    return dk >= startKey && dk <= endKey;
  };
  const brevoDaysInRange = allMergedBrevoDays.filter((r: any) =>
    filterBrevoDate(r.date_utc, range.startIst, range.endIst)
  );
  const brevoDaysPrev = allMergedBrevoDays.filter((r: any) =>
    filterBrevoDate(r.date_utc, range.prevStartIst, range.prevEndIst)
  );

  const sumBrevo = (rows: any[]) =>
    rows.reduce(
      (acc, r) => {
        acc.requests += Number(r.requests || 0);
        acc.delivered += Number(r.delivered || 0);
        acc.opens += Number(r.opens || 0);
        acc.uniqueOpens += Number(r.unique_opens || 0);
        acc.clicks += Number(r.clicks || 0);
        acc.uniqueClicks += Number(r.unique_clicks || 0);
        acc.hardBounces += Number(r.hard_bounces || 0);
        acc.softBounces += Number(r.soft_bounces || 0);
        acc.blocked += Number(r.blocked || 0);
        acc.unsubscribed += Number(r.unsubscribed || 0);
        return acc;
      },
      {
        requests: 0,
        delivered: 0,
        opens: 0,
        uniqueOpens: 0,
        clicks: 0,
        uniqueClicks: 0,
        hardBounces: 0,
        softBounces: 0,
        blocked: 0,
        unsubscribed: 0,
      }
    );

  // Sum disjoint sent native Brevo marketing campaigns (never overlaps with /smtp/statistics/reports!)
  const campByIstDay = new Map<string, { sent: number; delivered: number }>();
  const sumSentCampaigns = (startKey: string, endKey: string, recordDaily: boolean) => {
    const acc = {
      sent: 0,
      delivered: 0,
      opens: 0,
      uniqueOpens: 0,
      clicks: 0,
      uniqueClicks: 0,
      hardBounces: 0,
      softBounces: 0,
      unsubscribed: 0,
      count: 0,
    };
    for (const bc of brevoLive.campaigns) {
      if (bc.status !== 'sent' && bc.status !== 'in_process') continue;
      if (!bc.statsAvailable || (bc.sent <= 0 && bc.delivered <= 0)) continue;
      const eventIso = bc.sentAtUtc || bc.scheduledAtUtc || bc.createdAtUtc;
      if (!eventIso) continue;
      const istKey = getLocalDateKey(new Date(eventIso), DEFAULT_EMAIL_TIMEZONE);
      if (istKey < startKey || istKey > endKey) continue;
      acc.sent += bc.sent;
      acc.delivered += bc.delivered;
      acc.opens += bc.opens;
      acc.uniqueOpens += bc.uniqueOpens;
      acc.clicks += bc.clicks;
      acc.uniqueClicks += bc.uniqueClicks;
      acc.hardBounces += bc.hardBounces;
      acc.softBounces += bc.softBounces;
      acc.unsubscribed += bc.unsubscriptions;
      acc.count++;
      if (recordDaily) {
        const cur = campByIstDay.get(istKey) || { sent: 0, delivered: 0 };
        cur.sent += bc.sent;
        cur.delivered += bc.delivered;
        campByIstDay.set(istKey, cur);
      }
    }
    return acc;
  };

  const bSmtpRange = sumBrevo(brevoDaysInRange);
  const bSmtpPrev = sumBrevo(brevoDaysPrev);
  const bCampRange = sumSentCampaigns(range.startIst, range.endIst, true);
  const bCampPrev = sumSentCampaigns(range.prevStartIst, range.prevEndIst, false);

  const bRange = {
    requests: bSmtpRange.requests + bCampRange.sent,
    delivered: bSmtpRange.delivered + bCampRange.delivered,
    opens: bSmtpRange.opens + bCampRange.opens,
    uniqueOpens: bSmtpRange.uniqueOpens + bCampRange.uniqueOpens,
    clicks: bSmtpRange.clicks + bCampRange.clicks,
    uniqueClicks: bSmtpRange.uniqueClicks + bCampRange.uniqueClicks,
    hardBounces: bSmtpRange.hardBounces + bCampRange.hardBounces,
    softBounces: bSmtpRange.softBounces + bCampRange.softBounces,
    blocked: bSmtpRange.blocked,
    unsubscribed: bSmtpRange.unsubscribed + bCampRange.unsubscribed,
  };
  const bPrev = {
    requests: bSmtpPrev.requests + bCampPrev.sent,
    delivered: bSmtpPrev.delivered + bCampPrev.delivered,
    opens: bSmtpPrev.opens + bCampPrev.opens,
    uniqueOpens: bSmtpPrev.uniqueOpens + bCampPrev.uniqueOpens,
    clicks: bSmtpPrev.clicks + bCampPrev.clicks,
    uniqueClicks: bSmtpPrev.uniqueClicks + bCampPrev.uniqueClicks,
    hardBounces: bSmtpPrev.hardBounces + bCampPrev.hardBounces,
    softBounces: bSmtpPrev.softBounces + bCampPrev.softBounces,
    blocked: bSmtpPrev.blocked,
    unsubscribed: bSmtpPrev.unsubscribed + bCampPrev.unsubscribed,
  };

  const hasBrevoRangeTracking =
    bCampRange.count > 0 ||
    ((migration169Ready || (brevoLive.smtpDailyReports?.length ?? 0) > 0) &&
      brevoDaysInRange.length > 0 &&
      (bSmtpRange.requests > 0 || bSmtpRange.delivered > 0));
  const hasPrevBrevoTracking =
    bCampPrev.count > 0 ||
    ((migration169Ready || (brevoLive.smtpDailyReports?.length ?? 0) > 0) &&
      brevoDaysPrev.length > 0 &&
      (bSmtpPrev.requests > 0 || bSmtpPrev.delivered > 0));
  const brevoSourceLabel =
    bCampRange.count > 0 ? 'Brevo SMTP + Campaigns' : 'Brevo Account Stats (UTC)';

  // Scheduled campaigns (Brevo queued/scheduled + DB pending, zero double counting)
  let scheduledRecipientsTotal = 0;
  let scheduledTodayUtcEstimate = 0;
  let scheduledTomorrowBrevoCount = 0;
  for (const c of campaigns) {
    if (c.status === 'queued' || c.status === 'scheduled') {
      const recCount = Number(c.recipientCount || 0);
      if (c.source !== 'supabase_smtp') {
        scheduledRecipientsTotal += recCount;
      }
      if (c.scheduledAtUtc) {
        const sUtc = c.scheduledAtUtc.slice(0, 10);
        const sIst = getLocalDateKey(new Date(c.scheduledAtUtc), DEFAULT_EMAIL_TIMEZONE);
        if (sUtc === todayUtcKey && c.source !== 'supabase_smtp') {
          scheduledTodayUtcEstimate += recCount;
        }
        if (sIst === tomorrowIst && c.source !== 'supabase_smtp') {
          scheduledTomorrowBrevoCount += recCount;
        }
      }
    }
  }
  const totalScheduled = scheduledRecipientsTotal + totalDbPending;
  const scheduledTomorrowIstEstimate = scheduledTomorrowBrevoCount + appPendingTomorrowIst;

  // Quota calculations (strictly distinguishing actual Brevo reported values from estimates)
  const appDailyCap = schedule.dailyEmailCap;
  const appRemainingToday = Math.max(0, appDailyCap - appSentTodayIst);
  const brevoCreditsActual =
    brevoLive.accountCreditsRemaining !== null
      ? brevoLive.accountCreditsRemaining
      : brevoData.syncState.accountCreditsRemaining;
  const brevoTodayUtcRequestsActual = brevoData.todayUtcStats?.requests ?? null;
  const estimatedHeadroomAfterScheduled =
    brevoCreditsActual !== null ? Math.max(0, brevoCreditsActual - scheduledTodayUtcEstimate) : null;

  // Unsubscribed count (DB app preferences + Brevo reported in range if tracked)
  const dbUnsubCount = Number(unsubRes?.count || 0);
  const totalBounced = bRange.hardBounces + bRange.softBounces;
  const prevBounced = bPrev.hardBounces + bPrev.softBounces;

  // Build 10 balanced KPI cards (5x2 desktop, 2x5 mobile)
  const kpis: KpiCardMetric[] = [
    {
      key: 'total_sent',
      label: 'Total Sent (App)',
      value: appSentInRange,
      secondaryLabel: bCampRange.sent > 0 ? 'Brevo camp' : null,
      secondaryValue: bCampRange.sent > 0 ? bCampRange.sent : null,
      pct: null,
      pctLabel: bCampRange.sent > 0 ? 'SMTP + native campaigns shown separately' : null,
      prevValue: prevLogs.length > 0 ? prevAppSent : null,
      delta: prevLogs.length > 0 ? appSentInRange - prevAppSent : null,
      source: 'supabase_app',
      sourceLabel: bCampRange.sent > 0 ? 'Supabase SMTP · +Brevo Camp' : 'Supabase SMTP Logs',
      trackingAvailable: migration165Ready,
      tooltip: 'Debuggerzz app emails accepted by Brevo SMTP in the selected IST range (shown separately from native Brevo marketing campaigns).',
    },
    {
      key: 'delivered',
      label: 'Delivered (Brevo)',
      value: hasBrevoRangeTracking ? bRange.delivered : null,
      pct: hasBrevoRangeTracking ? pctSafe(bRange.delivered, bRange.requests) : null,
      pctLabel: hasBrevoRangeTracking ? 'of Brevo requests' : 'Tracking unavailable',
      prevValue: hasPrevBrevoTracking ? bPrev.delivered : null,
      delta: hasPrevBrevoTracking ? bRange.delivered - bPrev.delivered : null,
      source: 'brevo_api',
      sourceLabel: brevoSourceLabel,
      trackingAvailable: hasBrevoRangeTracking,
      tooltip: 'Provider-confirmed deliveries combining Brevo transactional SMTP reports and sent marketing campaigns (zero overlap).',
    },
    {
      key: 'opened',
      label: 'Opened / Unique',
      value: hasBrevoRangeTracking ? bRange.uniqueOpens : null,
      secondaryLabel: 'total',
      secondaryValue: hasBrevoRangeTracking ? bRange.opens : null,
      pct: hasBrevoRangeTracking ? pctSafe(bRange.uniqueOpens, bRange.delivered) : null,
      pctLabel: hasBrevoRangeTracking ? 'unique open rate' : 'Tracking unavailable',
      prevValue: hasPrevBrevoTracking ? bPrev.uniqueOpens : null,
      delta: hasPrevBrevoTracking ? bRange.uniqueOpens - bPrev.uniqueOpens : null,
      source: 'brevo_api',
      sourceLabel: brevoSourceLabel,
      trackingAvailable: hasBrevoRangeTracking,
      tooltip: 'Unique opens vs total opens reported by Brevo across SMTP and sent marketing campaigns.',
    },
    {
      key: 'clicked',
      label: 'Clicked / Unique',
      value: hasBrevoRangeTracking ? bRange.uniqueClicks : null,
      secondaryLabel: 'total',
      secondaryValue: hasBrevoRangeTracking ? bRange.clicks : null,
      pct: hasBrevoRangeTracking ? pctSafe(bRange.uniqueClicks, bRange.delivered) : null,
      pctLabel: hasBrevoRangeTracking ? 'unique CTR' : 'Tracking unavailable',
      prevValue: hasPrevBrevoTracking ? bPrev.uniqueClicks : null,
      delta: hasPrevBrevoTracking ? bRange.uniqueClicks - bPrev.uniqueClicks : null,
      source: 'brevo_api',
      sourceLabel: brevoSourceLabel,
      trackingAvailable: hasBrevoRangeTracking,
      tooltip: 'Unique clicks vs total clicks reported by Brevo across SMTP and sent marketing campaigns.',
    },
    {
      key: 'failed',
      label: 'Failed (App)',
      value: appFailedInRange,
      pct: pctSafe(appFailedInRange, appSentInRange + appFailedInRange),
      pctLabel: 'failure rate',
      prevValue: prevLogs.length > 0 ? prevAppFailed : null,
      delta: prevLogs.length > 0 ? appFailedInRange - prevAppFailed : null,
      source: 'supabase_app',
      sourceLabel: 'Supabase SMTP Logs',
      trackingAvailable: migration165Ready,
      tooltip: 'Debuggerzz app emails marked failed or permanent_failed inside email_delivery_logs in this IST range.',
    },
    {
      key: 'bounced',
      label: 'Bounced (Hard / Soft)',
      value: hasBrevoRangeTracking ? totalBounced : null,
      secondaryLabel: hasBrevoRangeTracking ? `H:${bRange.hardBounces} S:${bRange.softBounces}` : null,
      pct: hasBrevoRangeTracking ? pctSafe(totalBounced, bRange.requests) : null,
      pctLabel: hasBrevoRangeTracking ? 'bounce rate' : 'Tracking unavailable',
      prevValue: hasPrevBrevoTracking ? prevBounced : null,
      delta: hasPrevBrevoTracking ? totalBounced - prevBounced : null,
      source: 'brevo_api',
      sourceLabel: brevoSourceLabel,
      trackingAvailable: hasBrevoRangeTracking,
      tooltip: 'Combined hard and soft bounces reported by Brevo across SMTP and sent marketing campaigns.',
    },
    {
      key: 'pending',
      label: 'Pending Queue',
      value: totalDbPending,
      pct: null,
      pctLabel: 'SMTP queue',
      prevValue: null,
      delta: null,
      source: 'supabase_app',
      sourceLabel: 'Supabase Durable Queue',
      trackingAvailable: migration165Ready,
      tooltip: 'Current pending/processing jobs waiting in email_delivery_logs (excludes queued native Brevo campaigns).',
    },
    {
      key: 'scheduled',
      label: 'Scheduled (Total)',
      value: totalScheduled,
      secondaryLabel: 'Brevo queued',
      secondaryValue: scheduledRecipientsTotal,
      pct: null,
      pctLabel: `Tomorrow IST: ${scheduledTomorrowIstEstimate}`,
      prevValue: null,
      delta: null,
      source: 'reconciled',
      sourceLabel: 'Brevo Campaigns + DB Queue',
      trackingAvailable: true,
      tooltip: 'Deduplicated total of queued native Brevo campaign recipients plus pending Supabase SMTP jobs — visible even when SMTP queue is 0.',
    },
    {
      key: 'unsubscribed',
      label: 'Unsubscribed',
      value: dbUnsubCount,
      secondaryLabel: hasBrevoRangeTracking ? 'Brevo range' : null,
      secondaryValue: hasBrevoRangeTracking ? bRange.unsubscribed : null,
      pct: null,
      pctLabel: 'app global opt-outs',
      prevValue: null,
      delta: null,
      source: 'reconciled',
      sourceLabel: 'student_email_preferences',
      trackingAvailable: true,
      tooltip: 'Registered students with unsubscribed_all = true in Supabase (plus Brevo campaign/range unsubscribes when tracked).',
    },
    {
      key: 'retried',
      label: 'Retried (attempts > 1)',
      value: appRetriedInRange,
      pct: pctSafe(appRetriedInRange, logs.length),
      pctLabel: 'of range jobs',
      prevValue: prevLogs.length > 0 ? prevAppRetried : null,
      delta: prevLogs.length > 0 ? appRetriedInRange - prevAppRetried : null,
      source: 'supabase_app',
      sourceLabel: 'Supabase SMTP Logs',
      trackingAvailable: migration165Ready,
      tooltip: 'Jobs in email_delivery_logs that required more than one delivery attempt due to transient SMTP errors.',
    },
  ];

  // Daily usage chart (includes live Brevo SMTP + sent marketing campaigns by IST date!)
  const brevoByDate = new Map<string, number>();
  for (const r of brevoDaysInRange) {
    const dk = String(r.date_utc).slice(0, 10);
    brevoByDate.set(dk, (brevoByDate.get(dk) || 0) + Number(r.delivered || 0));
  }
  const dailyUsage: DailySeriesPoint[] = range.dayKeys.map((dk) => {
    const b = dayMap.get(dk) || { sent: 0, pending: 0, failed: 0 };
    const camp = campByIstDay.get(dk);
    const totalSentDay = b.sent + (camp?.sent || 0);
    const smtpDeliv = brevoByDate.has(dk) ? brevoByDate.get(dk)! : 0;
    const deliv = brevoByDate.has(dk) || camp ? smtpDeliv + (camp?.delivered || 0) : null;
    const hasData = totalSentDay > 0 || b.pending > 0 || b.failed > 0 || (deliv !== null && deliv > 0);
    return {
      dateKey: dk,
      label: formatDayShort(dk),
      sent: totalSentDay,
      delivered: deliv,
      pending: b.pending,
      failed: b.failed,
      hasData,
    };
  });
  const hasAnyDailyData = dailyUsage.some((d) => d.hasData);

  // Delivery Funnel (explicitly distinguishing App queue vs Brevo confirmed events!)
  const funnelBase = Math.max(1, totalScheduled + appSentInRange, bRange.requests);
  const funnel: FunnelStepItem[] = [
    {
      key: 'queued',
      label: 'Queued / Scheduled',
      value: totalScheduled,
      pctOfBase: totalScheduled > 0 ? pctSafe(totalScheduled, Math.max(totalScheduled, appSentInRange)) : 0,
      sourceLabel: 'Brevo + App Queue',
      trackingAvailable: true,
      note: 'Includes native Brevo queued campaigns + pending SMTP jobs',
    },
    {
      key: 'sent',
      label: 'Sent / Accepted (App)',
      value: appSentInRange,
      pctOfBase: pctSafe(appSentInRange, Math.max(appSentInRange + appFailedInRange, appSentInRange)),
      sourceLabel: 'Supabase SMTP',
      trackingAvailable: migration165Ready,
      note: 'Accepted by Brevo SMTP (not yet confirmed delivered)',
    },
    {
      key: 'delivered',
      label: 'Delivered (Brevo)',
      value: hasBrevoRangeTracking ? bRange.delivered : null,
      pctOfBase: hasBrevoRangeTracking ? pctSafe(bRange.delivered, Math.max(1, bRange.requests)) : null,
      sourceLabel: brevoSourceLabel,
      trackingAvailable: hasBrevoRangeTracking,
    },
    {
      key: 'opened',
      label: 'Unique Opens (Brevo)',
      value: hasBrevoRangeTracking ? bRange.uniqueOpens : null,
      pctOfBase: hasBrevoRangeTracking ? pctSafe(bRange.uniqueOpens, Math.max(1, bRange.delivered)) : null,
      sourceLabel: brevoSourceLabel,
      trackingAvailable: hasBrevoRangeTracking,
    },
    {
      key: 'clicked',
      label: 'Unique Clicks (Brevo)',
      value: hasBrevoRangeTracking ? bRange.uniqueClicks : null,
      pctOfBase: hasBrevoRangeTracking ? pctSafe(bRange.uniqueClicks, Math.max(1, bRange.delivered)) : null,
      sourceLabel: brevoSourceLabel,
      trackingAvailable: hasBrevoRangeTracking,
    },
  ];
  void funnelBase;

  // Campaign comparison (real campaigns only — queued/sent, skips empty drafts!)
  const campaignComparison = campaigns
    .filter((c) => c.status !== 'draft' && c.status !== 'cancelled' && Number(c.recipientCount || 0) > 0)
    .slice(0, 6)
    .map((c) => ({
      label: c.name.replace(/^Debuggerzz NY2027 - /i, '').trim() || c.name,
      brevoCampaignId: c.brevoCampaignId,
      status: c.status,
      recipients: Number(c.recipientCount || 0),
      sent: c.sent,
      delivered: c.delivered ?? 0,
      uniqueOpens: c.uniqueOpens ?? 0,
      uniqueClicks: c.uniqueClicks ?? 0,
      trackingAvailable: c.trackingAvailable,
    }));

  // Categories
  const totalCategoryLogs = Array.from(categoryCounts.values()).reduce((a, b) => a + b, 0);
  const categories = categoryOrder.map((key) => {
    const count = categoryCounts.get(key) || 0;
    return {
      key,
      label: EMAIL_CATEGORY_LABELS[key],
      count,
      sharePct: totalCategoryLogs > 0 ? Math.round((count / totalCategoryLogs) * 1000) / 10 : 0,
    };
  });

  // External platform sync status (preserved)
  const enrolledSet = new Set<string>(
    [
      ...(sheetEnrollsRes?.data || []).map((r: any) => String(r.user_id || '')),
      ...(courseEnrollsRes?.data || []).map((r: any) => String(r.user_id || '')),
    ].filter(Boolean)
  );
  const platformOrder: Array<'LEETCODE' | 'CODEFORCES' | 'CODECHEF'> = ['LEETCODE', 'CODEFORCES', 'CODECHEF'];
  const syncMap = new Map<string, { ok: number; error: number; rateLimited: number; pending: number }>();
  for (const p of platformOrder) syncMap.set(p, { ok: 0, error: 0, rateLimited: 0, pending: 0 });
  for (const row of syncRes?.data || []) {
    const bucket = syncMap.get(row.platform);
    if (!bucket) continue;
    if (row.status === 'ok') bucket.ok++;
    else if (row.status === 'rate_limited') bucket.rateLimited++;
    else if (row.status === 'error' || row.status === 'not_found') bucket.error++;
    else bucket.pending++;
  }

  return {
    generatedAt: now.toISOString(),
    range,
    provider: schedule.envCfg.provider,
    sourcesHealth: {
      supabase: logsRes?.error ? 'partial' : 'ok',
      brevoApi: brevoLive.status,
      brevoErrors: brevoLive.errors,
      migration165Ready,
      migration168Ready,
      migration169Ready,
    },
    quota: {
      appDailyCap,
      appSentTodayIst,
      appRemainingToday,
      brevoFreePoolLimit: BREVO_FREE_DAILY_LIMIT,
      brevoCreditsRemainingActual: brevoCreditsActual,
      brevoTodayUtcRequestsActual,
      todayUtcKey,
      scheduledTodayUtcEstimate,
      scheduledTomorrowIstEstimate,
      estimatedHeadroomAfterScheduled,
      utcResetLabelIst: '05:30 AM IST (00:00 UTC)',
      authEmailsNote:
        'Supabase Auth sends signup confirmation and password-reset emails independently through the same Brevo account (300/day shared UTC pool). Application counters only track Debuggerzz app sends, so keep the 240/day safety buffer active.',
    },
    kpis,
    campaigns,
    supersededCampaignsCount: supersededCount,
    samples: brevoLive.sampleDeliveries,
    charts: {
      dailyUsage,
      hasAnyDailyData,
      funnel,
      campaignComparison,
      categories,
      totalCategoryLogs,
    },
    enrolledLearners: enrolledSet.size,
    suppressedCount: Number(suppressedRes?.count || 0),
    platformSync: platformOrder.map((platform) => ({ platform, ...syncMap.get(platform)! })),
    brevo: brevoData,
  };
}

export interface EmailTemplatePreviewItem {
  id: string;
  title: string;
  subtitle: string;
  templateType: 'brevo_campaign' | 'daily_report';
  subject: string;
  sender: string;
  status: string;
  lastUpdatedIso: string | null;
  html: string | null;
  error?: string | null;
  sourceLabel: string;
  sampleMatches: BrevoSampleDeliveryItem[];
}

export async function getEmailTemplatePreviews(
  adminClient: any,
  actor: { id: string; email?: string | null; name?: string | null },
  options?: { forceRefresh?: boolean }
): Promise<{ previews: EmailTemplatePreviewItem[]; generatedAt: string }> {
  const now = new Date();
  const schedule = await getScheduleConfig(adminClient);
  const brevoLive = await fetchBrevoLiveOverview({ forceRefresh: options?.forceRefresh, now });

  // Identify latest active/queued/sent Brevo campaigns dynamically (zero hardcoded IDs!)
  const existingUserCamp =
    brevoLive.campaigns.find((c) => /existing\s+app\s+users/i.test(c.name) && c.status !== 'draft') ||
    brevoLive.campaigns.find((c) => c.status !== 'draft') ||
    null;
  const newStudentCamp =
    brevoLive.campaigns.find((c) => /new\s+students/i.test(c.name) && c.status !== 'draft') ||
    brevoLive.campaigns.find((c) => c.status !== 'draft' && c.id !== existingUserCamp?.id) ||
    null;

  const [prevA, prevB] = await Promise.all([
    existingUserCamp
      ? fetchBrevoCampaignPreviewHtml(existingUserCamp.id, { forceRefresh: options?.forceRefresh })
      : Promise.resolve(null),
    newStudentCamp
      ? fetchBrevoCampaignPreviewHtml(newStudentCamp.id, { forceRefresh: options?.forceRefresh })
      : Promise.resolve(null),
  ]);

  const firstName = String(actor.name || 'Aditya').trim().split(/\s+/)[0] || 'Aditya';
  const hydratePreviewHtml = (raw: string | null | undefined) => {
    if (!raw) return null;
    return raw
      .replace(/\{\{\s*contact\.FIRSTNAME\s*\|\s*default\s*:\s*"[^"]*"\s*\}\}/g, firstName)
      .replace(/\{\{\s*unsubscribe\s*\}\}/g, `${schedule.envCfg.siteUrl}/settings/preferences`);
  };

  // Render live Daily Learning Report using actual DB data for current admin/developer
  let dailyPreview: EmailTemplatePreviewItem;
  try {
    const dateKey = getLocalDateKey(now, DEFAULT_EMAIL_TIMEZONE);
    const dateLabel = new Intl.DateTimeFormat('en-IN', {
      timeZone: DEFAULT_EMAIL_TIMEZONE,
      month: 'short',
      day: 'numeric',
    }).format(now);
    const todayContests = await fetchVerifiedTodayContests(schedule.envCfg.siteUrl, now);
    const reportData = await getStudentDailyReportData({
      adminClient,
      userId: actor.id,
      studentName: String(actor.name || 'Admin Preview'),
      dateKey,
      dateLabel,
      siteUrl: schedule.envCfg.siteUrl,
      weeklyContests: todayContests,
      links: {
        unsubscribeUrl: `${schedule.envCfg.siteUrl}/settings/preferences`,
        managePreferencesUrl: `${schedule.envCfg.siteUrl}/settings/preferences`,
      },
      now,
      sheetLeaderboardCache: new Map(),
    });
    const rendered = buildDailyStudentReportEmail(reportData);
    dailyPreview = {
      id: 'daily-learning-report',
      title: 'Daily Learning Report',
      subtitle: 'Automated daily digest (Mon–Sat, 8:00 AM IST)',
      templateType: 'daily_report',
      subject: rendered.subject,
      sender: `${schedule.envCfg.fromName} <${schedule.envCfg.fromAddress}>`,
      status: 'active',
      lastUpdatedIso: now.toISOString(),
      html: rendered.html,
      sourceLabel: 'Live App Template Renderer',
      sampleMatches: brevoLive.sampleDeliveries.filter((s) => /daily\s+learning\s+report/i.test(s.subject)),
    };
  } catch (err: unknown) {
    dailyPreview = {
      id: 'daily-learning-report',
      title: 'Daily Learning Report',
      subtitle: 'Automated daily digest (Mon–Sat, 8:00 AM IST)',
      templateType: 'daily_report',
      subject: 'Daily Learning Report',
      sender: `${schedule.envCfg.fromName} <${schedule.envCfg.fromAddress}>`,
      status: 'error',
      lastUpdatedIso: null,
      html: null,
      error: err instanceof Error ? err.message.slice(0, 180) : 'Could not render live daily report.',
      sourceLabel: 'Live App Template Renderer',
      sampleMatches: [],
    };
  }

  const previews: EmailTemplatePreviewItem[] = [
    {
      id: existingUserCamp ? `brevo-camp-${existingUserCamp.id}` : 'brevo-camp-a',
      title: existingUserCamp ? existingUserCamp.name : 'Campaign A — Existing App Users',
      subtitle: existingUserCamp
        ? `Brevo Campaign #${existingUserCamp.id} · ${existingUserCamp.recipientCount ?? '—'} recipients`
        : 'No active Brevo campaign found',
      templateType: 'brevo_campaign',
      subject: prevA?.subject || existingUserCamp?.subject || '—',
      sender: prevA?.sender || (existingUserCamp?.senderEmail ? `${existingUserCamp.senderName || 'Debuggerzz'} <${existingUserCamp.senderEmail}>` : '—'),
      status: prevA?.status || existingUserCamp?.status || 'unavailable',
      lastUpdatedIso: prevA?.modifiedAt || existingUserCamp?.modifiedAtUtc || null,
      html: hydratePreviewHtml(prevA?.html),
      error: prevA?.error || null,
      sourceLabel: 'Brevo Campaign API (live HTML)',
      sampleMatches: brevoLive.sampleDeliveries.filter(
        (s) => /keep\s+coding/i.test(s.subject) || /sample\s*1\/3/i.test(s.subject)
      ),
    },
    {
      id: newStudentCamp ? `brevo-camp-${newStudentCamp.id}` : 'brevo-camp-b',
      title: newStudentCamp ? newStudentCamp.name : 'Campaign B — New Students',
      subtitle: newStudentCamp
        ? `Brevo Campaign #${newStudentCamp.id} · ${newStudentCamp.recipientCount ?? '—'} recipients`
        : 'No active Brevo campaign found',
      templateType: 'brevo_campaign',
      subject: prevB?.subject || newStudentCamp?.subject || '—',
      sender: prevB?.sender || (newStudentCamp?.senderEmail ? `${newStudentCamp.senderName || 'Debuggerzz'} <${newStudentCamp.senderEmail}>` : '—'),
      status: prevB?.status || newStudentCamp?.status || 'unavailable',
      lastUpdatedIso: prevB?.modifiedAt || newStudentCamp?.modifiedAtUtc || null,
      html: hydratePreviewHtml(prevB?.html),
      error: prevB?.error || null,
      sourceLabel: 'Brevo Campaign API (live HTML)',
      sampleMatches: brevoLive.sampleDeliveries.filter(
        (s) => /start\s+your\s+dsa/i.test(s.subject) || /sample\s*2\/3/i.test(s.subject)
      ),
    },
    dailyPreview,
  ];

  return { previews, generatedAt: now.toISOString() };
}

export interface RecipientAnalyticsRow {
  id: string;
  maskedEmail: string;
  fullEmail: string;
  category: string;
  campaignLabel: string;
  sentAt: string | null;
  scheduledDateIst: string;
  deliveryStatus: 'delivered' | 'accepted_smtp' | 'pending' | 'failed' | 'skipped' | 'suppressed' | 'bounced';
  openStatus: 'opened' | 'not_tracked' | 'none';
  clickStatus: 'clicked' | 'not_tracked' | 'none';
  reason: string | null;
  source: 'supabase_app' | 'brevo_reconciled';
}

export async function getRecipientAnalyticsPage(
  adminClient: any,
  params: {
    search?: string;
    status?: string;
    campaign?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
  }
): Promise<{
  rows: RecipientAnalyticsRow[];
  total: number;
  page: number;
  pageSize: number;
  hasNextPage: boolean;
  availableCampaigns: string[];
}> {
  const page = Math.max(1, Math.floor(params.page || 1));
  const pageSize = Math.min(50, Math.max(5, Math.floor(params.pageSize || 15)));
  const offset = (page - 1) * pageSize;
  const search = normalizeEmail(params.search || '');
  const statusFilter = String(params.status || 'all').toLowerCase();
  const campaignFilter = String(params.campaign || 'all').trim();

  let query = adminClient
    .from('email_delivery_logs')
    .select(
      'id, recipient_email, notification_type, status, provider_message_id, scheduled_date_ist, sent_at, created_at, last_error, campaign_id',
      { count: 'exact' }
    )
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (search) query = query.ilike('recipient_email', `%${search}%`);
  if (params.startDate && DATE_KEY_RE.test(params.startDate)) query = query.gte('scheduled_date_ist', params.startDate);
  if (params.endDate && DATE_KEY_RE.test(params.endDate)) query = query.lte('scheduled_date_ist', params.endDate);
  if (statusFilter && statusFilter !== 'all') {
    if (statusFilter === 'sent' || statusFilter === 'accepted_smtp') query = query.eq('status', 'sent');
    else if (statusFilter === 'failed') query = query.in('status', ['failed', 'permanent_failed']);
    else query = query.eq('status', statusFilter);
  }
  if (campaignFilter && campaignFilter !== 'all') {
    query = query.eq('notification_type', campaignFilter);
  }

  const res = await query;
  if (res.error || !Array.isArray(res.data)) {
    return { rows: [], total: 0, page, pageSize, hasNextPage: false, availableCampaigns: [] };
  }

  const rawRows = res.data;
  const msgIds = Array.from(
    new Set(rawRows.map((r: any) => String(r.provider_message_id || '').trim()).filter(Boolean))
  );
  const evByMsg = new Map<string, Set<string>>();
  const reasonByMsg = new Map<string, string>();
  if (msgIds.length > 0) {
    try {
      const evRes = await adminClient
        .from('brevo_webhook_events')
        .select('message_id, event_type, reason')
        .in('message_id', msgIds);
      for (const ev of evRes?.data || []) {
        const mid = String(ev.message_id || '').trim();
        if (!mid) continue;
        if (!evByMsg.has(mid)) evByMsg.set(mid, new Set());
        evByMsg.get(mid)!.add(String(ev.event_type || ''));
        if (ev.reason && !reasonByMsg.has(mid)) reasonByMsg.set(mid, String(ev.reason));
      }
    } catch {
      // Non-blocking if migration 169 absent
    }
  }

  const rows: RecipientAnalyticsRow[] = rawRows.map((r: any) => {
    const mid = String(r.provider_message_id || '').trim();
    const evs = mid ? evByMsg.get(mid) : undefined;
    const rawSt = String(r.status || '');
    const catKey = mapNotificationTypeToCategory(r.notification_type);

    let deliveryStatus: RecipientAnalyticsRow['deliveryStatus'] = 'pending';
    if (evs?.has('hard_bounce') || evs?.has('soft_bounce')) deliveryStatus = 'bounced';
    else if (evs?.has('delivered')) deliveryStatus = 'delivered';
    else if (rawSt === 'sent') deliveryStatus = 'accepted_smtp';
    else if (rawSt === 'failed' || rawSt === 'permanent_failed') deliveryStatus = 'failed';
    else if (rawSt === 'skipped') deliveryStatus = 'skipped';
    else if (rawSt === 'suppressed') deliveryStatus = 'suppressed';

    const openStatus: RecipientAnalyticsRow['openStatus'] = !evs
      ? rawSt === 'sent'
        ? 'not_tracked'
        : 'none'
      : evs.has('opened')
      ? 'opened'
      : 'none';
    const clickStatus: RecipientAnalyticsRow['clickStatus'] = !evs
      ? rawSt === 'sent'
        ? 'not_tracked'
        : 'none'
      : evs.has('clicked')
      ? 'clicked'
      : 'none';

    return {
      id: String(r.id),
      maskedEmail: maskEmailAddress(r.recipient_email),
      fullEmail: normalizeEmail(r.recipient_email),
      category: EMAIL_CATEGORY_LABELS[catKey],
      campaignLabel: String(r.notification_type || 'transactional'),
      sentAt: r.sent_at || null,
      scheduledDateIst: String(r.scheduled_date_ist || '').slice(0, 10),
      deliveryStatus,
      openStatus,
      clickStatus,
      reason: (mid && reasonByMsg.get(mid)) || (r.last_error ? String(r.last_error).slice(0, 200) : null),
      source: evs ? 'brevo_reconciled' : 'supabase_app',
    };
  });

  const total = Number(res.count || 0);
  return {
    rows,
    total,
    page,
    pageSize,
    hasNextPage: offset + pageSize < total,
    availableCampaigns: [
      'daily_progress',
      'weekly_summary',
      'sheet_enrollment',
      'course_enrollment',
      'manual_campaign',
      'coding_battle',
      'contest_notification',
      'signup_confirmation',
      'password_reset',
      'transactional',
    ],
  };
}

