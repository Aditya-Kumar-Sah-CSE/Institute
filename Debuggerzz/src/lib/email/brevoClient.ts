import crypto from 'node:crypto';
import { DEFAULT_EMAIL_TIMEZONE, getLocalDateKey, normalizeEmail } from './config';

export type NormalizedBrevoEventType =
  | 'request'
  | 'delivered'
  | 'opened'
  | 'clicked'
  | 'hard_bounce'
  | 'soft_bounce'
  | 'blocked'
  | 'spam'
  | 'invalid_email'
  | 'error'
  | 'deferred'
  | 'unsubscribed';

export type BrevoSourceAttribution =
  | 'automated_student'
  | 'manual_campaign'
  | 'debuggerzz_app'
  | 'supabase_auth'
  | 'unattributed';

const BREVO_API_BASE = 'https://api.brevo.com/v3';

const EVENT_ALIAS_MAP: Record<string, NormalizedBrevoEventType> = {
  request: 'request',
  requests: 'request',
  sent: 'request',
  delivered: 'delivered',
  opened: 'opened',
  open: 'opened',
  unique_opened: 'opened',
  uniqueopened: 'opened',
  clicked: 'clicked',
  click: 'clicked',
  hard_bounce: 'hard_bounce',
  hardbounce: 'hard_bounce',
  soft_bounce: 'soft_bounce',
  softbounce: 'soft_bounce',
  blocked: 'blocked',
  spam: 'spam',
  complaint: 'spam',
  invalid_email: 'invalid_email',
  invalid: 'invalid_email',
  error: 'error',
  deferred: 'deferred',
  unsubscribed: 'unsubscribed',
  unsubscribe: 'unsubscribed',
};

const AUTOMATED_STUDENT_TAGS = new Set([
  'daily_progress',
  'weekly_summary',
  'sheet_enrollment',
  'course_enrollment',
]);

const MANUAL_CAMPAIGN_TAGS = new Set([
  'manual_campaign',
  'manual_campaign_test',
  'coding_battle',
  'coding_battle_test',
  'battle_invitation',
  'battle_reminder',
  'battle_registration',
  'battle_start',
  'battle_result',
  'battle_winner',
  'contest_notification',
]);

const SUPABASE_AUTH_SUBJECT_RE =
  /\b(confirm your|verify your email|reset your password|magic link|invite|change email|one-time password|otp)\b/i;

export function normalizeBrevoEventType(raw: unknown): NormalizedBrevoEventType | null {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase().replace(/[\s-]+/g, '_');
  return EVENT_ALIAS_MAP[key] || null;
}

export function buildBrevoEventDedupKey(args: {
  messageId?: string | null;
  eventType: NormalizedBrevoEventType;
  recipientEmail: string;
  occurredAtIso: string;
  providerEventId?: string | null;
  linkUrl?: string | null;
}): string {
  const parts = [
    String(args.messageId || '').trim(),
    args.eventType,
    normalizeEmail(args.recipientEmail),
    args.occurredAtIso.slice(0, 19),
    String(args.providerEventId || '').trim(),
    String(args.linkUrl || '').trim(),
  ].join('|');
  return crypto.createHash('sha256').update(parts, 'utf8').digest('hex');
}

export function classifyBrevoSourceAttribution(args: {
  messageId?: string | null;
  tag?: string | null;
  subject?: string | null;
  appNotificationType?: string | null;
}): BrevoSourceAttribution {
  const appType = String(args.appNotificationType || '').trim().toLowerCase();
  if (appType) {
    if (AUTOMATED_STUDENT_TAGS.has(appType)) return 'automated_student';
    if (MANUAL_CAMPAIGN_TAGS.has(appType)) return 'manual_campaign';
    return 'debuggerzz_app';
  }

  const tagParts = String(args.tag || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  for (const t of tagParts) {
    if (AUTOMATED_STUDENT_TAGS.has(t)) return 'automated_student';
    if (MANUAL_CAMPAIGN_TAGS.has(t)) return 'manual_campaign';
    if (t === 'manual_test' || t === 'transactional') return 'debuggerzz_app';
  }

  if (tagParts.length === 0 && args.subject && SUPABASE_AUTH_SUBJECT_RE.test(args.subject)) {
    return 'supabase_auth';
  }

  return 'unattributed';
}

export function parseBrevoEventTimestamp(ev: any): Date {
  const tsEpoch = Number(ev?.ts_epoch);
  if (Number.isFinite(tsEpoch) && tsEpoch > 1_000_000_000_000) return new Date(tsEpoch);
  const ts = Number(ev?.ts);
  if (Number.isFinite(ts) && ts > 1_000_000_000) {
    return new Date(ts > 1_000_000_000_000 ? ts : ts * 1000);
  }
  if (typeof ev?.date === 'string') {
    const dt = new Date(ev.date);
    if (Number.isFinite(dt.getTime())) return dt;
  }
  return new Date();
}

export function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getBrevoApiKey(env: Record<string, string | undefined> = process.env): string {
  return String(env.BREVO_API_KEY || '').trim();
}

function redactKey(text: string, apiKey: string): string {
  if (!apiKey) return text;
  return text.split(apiKey).join('[REDACTED]');
}

async function brevoGetJson(
  pathWithQuery: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; data: any } | { ok: false; status: number; rateLimited: boolean; error: string }> {
  try {
    const res = await fetchImpl(`${BREVO_API_BASE}${pathWithQuery}`, {
      method: 'GET',
      headers: {
        'api-key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });

    if (res.status === 429) {
      return { ok: false, status: 429, rateLimited: true, error: 'Brevo API rate limit reached (HTTP 429).' };
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        rateLimited: false,
        error: redactKey(`Brevo API HTTP ${res.status}: ${txt.slice(0, 200)}`, apiKey),
      };
    }

    const data = await res.json();
    return { ok: true, data };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Brevo API request failed';
    return { ok: false, status: 0, rateLimited: false, error: redactKey(msg.slice(0, 200), apiKey) };
  }
}

export interface BrevoDailyReportRow {
  date_utc: string;
  requests: number;
  delivered: number;
  opens: number;
  unique_opens: number;
  clicks: number;
  unique_clicks: number;
  hard_bounces: number;
  soft_bounces: number;
  blocked: number;
  spam_reports: number;
  invalid: number;
  unsubscribed: number;
  deferred: number;
  errors: number;
}

export function normalizeBrevoDailyReport(raw: any): BrevoDailyReportRow | null {
  const dateUtc = typeof raw?.date === 'string' ? raw.date.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateUtc)) return null;
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  return {
    date_utc: dateUtc,
    requests: n(raw.requests),
    delivered: n(raw.delivered),
    opens: n(raw.opens),
    unique_opens: n(raw.uniqueOpens),
    clicks: n(raw.clicks),
    unique_clicks: n(raw.uniqueClicks),
    hard_bounces: n(raw.hardBounces),
    soft_bounces: n(raw.softBounces),
    blocked: n(raw.blocked),
    spam_reports: n(raw.spamReports),
    invalid: n(raw.invalid),
    unsubscribed: n(raw.unsubscribed),
    deferred: n(raw.deferred),
    errors: n(raw.errors),
  };
}

export interface BrevoSyncResult {
  ok: boolean;
  status: 'ok' | 'unconfigured' | 'error' | 'rate_limited';
  daysSynced: number;
  eventsFetched: number;
  accountPlanType: string | null;
  accountCreditsRemaining: number | null;
  error?: string;
}

export async function syncBrevoAnalytics(
  adminClient: any,
  options?: {
    daysBack?: number;
    maxEventPages?: number;
    pageLimit?: number;
    apiKey?: string;
    fetchImpl?: typeof fetch;
    now?: Date;
  }
): Promise<BrevoSyncResult> {
  const apiKey = options?.apiKey ?? getBrevoApiKey();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const now = options?.now ?? new Date();
  const daysBack = Math.min(90, Math.max(1, options?.daysBack ?? 30));
  const maxEventPages = Math.min(10, Math.max(1, options?.maxEventPages ?? 5));
  const pageLimit = Math.min(100, Math.max(10, options?.pageLimit ?? 100));

  const saveSyncState = async (patch: Record<string, unknown>) => {
    try {
      await adminClient.from('brevo_sync_state').upsert(
        { id: 1, ...patch, updated_at: now.toISOString() },
        { onConflict: 'id' }
      );
    } catch {
      // Non-blocking if migration 169 not applied yet
    }
  };

  if (!apiKey) {
    await saveSyncState({
      status: 'unconfigured',
      last_attempted_at: now.toISOString(),
      last_error: 'BREVO_API_KEY is not configured on the server.',
    });
    return {
      ok: false,
      status: 'unconfigured',
      daysSynced: 0,
      eventsFetched: 0,
      accountPlanType: null,
      accountCreditsRemaining: null,
      error: 'BREVO_API_KEY is not configured on the server (SMTP key cannot call the Brevo REST API).',
    };
  }

  const endDate = toUtcDateKey(now);
  const startDate = toUtcDateKey(new Date(now.getTime() - (daysBack - 1) * 24 * 60 * 60 * 1000));

  await saveSyncState({ status: 'idle', last_attempted_at: now.toISOString() });

  // 1) Account info (plan + credits remaining if exposed by Brevo)
  let accountPlanType: string | null = null;
  let accountCreditsRemaining: number | null = null;
  const acctRes = await brevoGetJson('/account', apiKey, fetchImpl);
  if (acctRes.ok) {
    const plans = Array.isArray(acctRes.data?.plan) ? acctRes.data.plan : [];
    const freeOrPrimary = plans.find((p: any) => p?.type === 'free') || plans[0];
    if (freeOrPrimary) {
      accountPlanType = typeof freeOrPrimary.type === 'string' ? freeOrPrimary.type : null;
      if (typeof freeOrPrimary.credits === 'number' && Number.isFinite(freeOrPrimary.credits)) {
        accountCreditsRemaining = Math.max(0, Math.floor(freeOrPrimary.credits));
      }
    }
  } else if (acctRes.status === 401 || acctRes.rateLimited) {
    const st = acctRes.rateLimited ? 'rate_limited' : 'error';
    await saveSyncState({ status: st, last_attempted_at: now.toISOString(), last_error: acctRes.error });
    return {
      ok: false,
      status: st,
      daysSynced: 0,
      eventsFetched: 0,
      accountPlanType: null,
      accountCreditsRemaining: null,
      error: acctRes.error,
    };
  }

  // 2) Daily aggregated reports (stored strictly in brevo_daily_stats — never overwrites webhook events)
  const reportRes = await brevoGetJson(
    `/smtp/statistics/reports?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
    apiKey,
    fetchImpl
  );
  if (!reportRes.ok) {
    const st = reportRes.rateLimited ? 'rate_limited' : 'error';
    await saveSyncState({ status: st, last_attempted_at: now.toISOString(), last_error: reportRes.error });
    return {
      ok: false,
      status: st,
      daysSynced: 0,
      eventsFetched: 0,
      accountPlanType,
      accountCreditsRemaining,
      error: reportRes.error,
    };
  }

  const normalizedDays: BrevoDailyReportRow[] = [];
  for (const row of Array.isArray(reportRes.data?.reports) ? reportRes.data.reports : []) {
    const parsed = normalizeBrevoDailyReport(row);
    if (parsed) normalizedDays.push(parsed);
  }
  if (normalizedDays.length > 0) {
    await adminClient
      .from('brevo_daily_stats')
      .upsert(
        normalizedDays.map((r) => ({ ...r, fetched_at: now.toISOString() })),
        { onConflict: 'date_utc' }
      );
  }

  // 3) Paginated transactional events (insert-only with ignoreDuplicates so API snapshots NEVER overwrite webhook rows!)
  const fetchedEvents: any[] = [];
  for (let page = 0; page < maxEventPages; page++) {
    const offset = page * pageLimit;
    const evRes = await brevoGetJson(
      `/smtp/statistics/events?limit=${pageLimit}&offset=${offset}&startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}&sort=desc`,
      apiKey,
      fetchImpl
    );
    if (!evRes.ok) break;
    const list = Array.isArray(evRes.data?.events) ? evRes.data.events : [];
    fetchedEvents.push(...list);
    if (list.length < pageLimit) break;
  }

  // Lookup matching app delivery log types by message_id (batch query, zero N+1)
  const messageIds = Array.from(
    new Set(
      fetchedEvents
        .map((e) => String(e?.messageId || e?.['message-id'] || '').trim())
        .filter(Boolean)
    )
  );
  const appMsgTypeMap = new Map<string, string>();
  for (let i = 0; i < messageIds.length; i += 200) {
    const chunk = messageIds.slice(i, i + 200);
    const { data: logs } = await adminClient
      .from('email_delivery_logs')
      .select('provider_message_id, notification_type')
      .in('provider_message_id', chunk);
    for (const l of logs || []) {
      if (l.provider_message_id) {
        appMsgTypeMap.set(String(l.provider_message_id), String(l.notification_type || ''));
      }
    }
  }

  const eventRows = [];
  for (const ev of fetchedEvents) {
    const eventType = normalizeBrevoEventType(ev?.event);
    const recipientEmail = normalizeEmail(ev?.email);
    if (!eventType || !recipientEmail) continue;
    const occurred = parseBrevoEventTimestamp(ev);
    const occurredAtIso = occurred.toISOString();
    const messageId = String(ev?.messageId || ev?.['message-id'] || '').trim() || null;
    const tag = ev?.tag ? String(ev.tag) : null;
    const subject = ev?.subject ? String(ev.subject) : null;
    const linkUrl = ev?.link ? String(ev.link) : null;

    eventRows.push({
      event_dedup_key: buildBrevoEventDedupKey({
        messageId,
        eventType,
        recipientEmail,
        occurredAtIso,
        providerEventId: ev?.id ? String(ev.id) : null,
        linkUrl,
      }),
      brevo_event_id: ev?.id ? String(ev.id) : null,
      message_id: messageId,
      event_type: eventType,
      recipient_email: recipientEmail,
      source_attribution: classifyBrevoSourceAttribution({
        messageId,
        tag,
        subject,
        appNotificationType: messageId ? appMsgTypeMap.get(messageId) || null : null,
      }),
      tag,
      reason: ev?.reason ? String(ev.reason).slice(0, 300) : null,
      link_url: linkUrl ? linkUrl.slice(0, 500) : null,
      occurred_at: occurredAtIso,
      occurred_date_utc: toUtcDateKey(occurred),
      occurred_date_ist: getLocalDateKey(occurred, DEFAULT_EMAIL_TIMEZONE),
      ingest_source: 'api_sync',
      raw_payload: {
        subject: subject ? subject.slice(0, 200) : null,
        from: ev?.from ? normalizeEmail(ev.from) : null,
      },
    });
  }

  if (eventRows.length > 0) {
    await adminClient
      .from('brevo_webhook_events')
      .upsert(eventRows, { onConflict: 'event_dedup_key', ignoreDuplicates: true });
  }

  await saveSyncState({
    status: 'ok',
    last_attempted_at: now.toISOString(),
    last_succeeded_at: now.toISOString(),
    last_error: null,
    account_plan_type: accountPlanType,
    account_credits_remaining: accountCreditsRemaining,
    events_fetched_count: eventRows.length,
    days_synced_count: normalizedDays.length,
  });

  return {
    ok: true,
    status: 'ok',
    daysSynced: normalizedDays.length,
    eventsFetched: eventRows.length,
    accountPlanType,
    accountCreditsRemaining,
  };
}

export interface BrevoAnalyticsDashboardData {
  apiConfigured: boolean;
  migration169Ready: boolean;
  syncState: {
    status: string;
    lastAttemptedAt: string | null;
    lastSucceededAt: string | null;
    lastError: string | null;
    accountPlanType: string | null;
    accountCreditsRemaining: number | null;
    eventsFetchedCount: number;
    daysSyncedCount: number;
  };
  accountWideTotals: {
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    hardBounced: number;
    softBounced: number;
    blocked: number;
    invalid: number;
    spam: number;
    unsubscribed: number;
  };
  todayUtcStats: BrevoDailyReportRow | null;
  dailyReports: BrevoDailyReportRow[];
  monthlySummary: Array<{
    monthUtc: string;
    requests: number;
    delivered: number;
    opens: number;
    clicks: number;
    bounces: number;
    blocked: number;
  }>;
  sourceBreakdown: {
    automated_student: number;
    manual_campaign: number;
    debuggerzz_app: number;
    supabase_auth: number;
    unattributed: number;
  };
  recentWebhookEventsCount: number;
}

export async function getBrevoAnalyticsDashboardData(
  adminClient: any
): Promise<BrevoAnalyticsDashboardData> {
  const apiConfigured = Boolean(getBrevoApiKey());
  const empty: BrevoAnalyticsDashboardData = {
    apiConfigured,
    migration169Ready: true,
    syncState: {
      status: apiConfigured ? 'idle' : 'unconfigured',
      lastAttemptedAt: null,
      lastSucceededAt: null,
      lastError: apiConfigured ? null : 'BREVO_API_KEY not configured on server.',
      accountPlanType: null,
      accountCreditsRemaining: null,
      eventsFetchedCount: 0,
      daysSyncedCount: 0,
    },
    accountWideTotals: {
      sent: 0,
      delivered: 0,
      opened: 0,
      clicked: 0,
      hardBounced: 0,
      softBounced: 0,
      blocked: 0,
      invalid: 0,
      spam: 0,
      unsubscribed: 0,
    },
    todayUtcStats: null,
    dailyReports: [],
    monthlySummary: [],
    sourceBreakdown: {
      automated_student: 0,
      manual_campaign: 0,
      debuggerzz_app: 0,
      supabase_auth: 0,
      unattributed: 0,
    },
    recentWebhookEventsCount: 0,
  };

  try {
    const [syncRes, dailyRes, evRes] = await Promise.all([
      adminClient.from('brevo_sync_state').select('*').eq('id', 1).maybeSingle(),
      adminClient
        .from('brevo_daily_stats')
        .select('*')
        .order('date_utc', { ascending: false })
        .limit(90),
      adminClient
        .from('brevo_webhook_events')
        .select('event_type, source_attribution, occurred_date_utc')
        .order('occurred_at', { ascending: false })
        .limit(5000),
    ]);

    if (
      syncRes?.error?.code === '42P01' ||
      dailyRes?.error?.code === '42P01' ||
      evRes?.error?.code === '42P01'
    ) {
      return { ...empty, migration169Ready: false };
    }

    const syncRow = syncRes?.data;
    const dailyReports: BrevoDailyReportRow[] = Array.isArray(dailyRes?.data)
      ? dailyRes.data
      : [];
    const todayUtc = toUtcDateKey(new Date());
    const todayUtcStats = dailyReports.find((r) => r.date_utc === todayUtc) || null;

    const totals = { ...empty.accountWideTotals };
    const monthMap = new Map<
      string,
      { requests: number; delivered: number; opens: number; clicks: number; bounces: number; blocked: number }
    >();

    for (const r of dailyReports) {
      totals.sent += Number(r.requests || 0);
      totals.delivered += Number(r.delivered || 0);
      totals.opened += Number(r.opens || 0);
      totals.clicked += Number(r.clicks || 0);
      totals.hardBounced += Number(r.hard_bounces || 0);
      totals.softBounced += Number(r.soft_bounces || 0);
      totals.blocked += Number(r.blocked || 0);
      totals.invalid += Number(r.invalid || 0);
      totals.spam += Number(r.spam_reports || 0);
      totals.unsubscribed += Number(r.unsubscribed || 0);

      const mKey = String(r.date_utc || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(mKey)) {
        const cur = monthMap.get(mKey) || { requests: 0, delivered: 0, opens: 0, clicks: 0, bounces: 0, blocked: 0 };
        cur.requests += Number(r.requests || 0);
        cur.delivered += Number(r.delivered || 0);
        cur.opens += Number(r.opens || 0);
        cur.clicks += Number(r.clicks || 0);
        cur.bounces += Number(r.hard_bounces || 0) + Number(r.soft_bounces || 0);
        cur.blocked += Number(r.blocked || 0);
        monthMap.set(mKey, cur);
      }
    }

    const sourceBreakdown = { ...empty.sourceBreakdown };
    const events = Array.isArray(evRes?.data) ? evRes.data : [];
    for (const ev of events) {
      const s = String(ev.source_attribution || 'unattributed') as BrevoSourceAttribution;
      if (s in sourceBreakdown) sourceBreakdown[s]++;
    }

    return {
      apiConfigured,
      migration169Ready: true,
      syncState: {
        status: syncRow?.status || (apiConfigured ? 'idle' : 'unconfigured'),
        lastAttemptedAt: syncRow?.last_attempted_at || null,
        lastSucceededAt: syncRow?.last_succeeded_at || null,
        lastError: syncRow?.last_error || null,
        accountPlanType: syncRow?.account_plan_type || null,
        accountCreditsRemaining:
          typeof syncRow?.account_credits_remaining === 'number'
            ? syncRow.account_credits_remaining
            : null,
        eventsFetchedCount: Number(syncRow?.events_fetched_count || 0),
        daysSyncedCount: Number(syncRow?.days_synced_count || 0),
      },
      accountWideTotals: totals,
      todayUtcStats,
      dailyReports: dailyReports.slice(0, 14),
      monthlySummary: Array.from(monthMap.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([monthUtc, vals]) => ({ monthUtc, ...vals })),
      sourceBreakdown,
      recentWebhookEventsCount: events.length,
    };
  } catch {
    return { ...empty, migration169Ready: false };
  }
}

/**
 * Mask an email address for non-expanded table views (e.g. `adityakumarsah@gmail.com` -> `ad***@gmail.com`).
 */
export function maskEmailAddress(email: string | null | undefined): string {
  const clean = normalizeEmail(email);
  if (!clean || !clean.includes('@')) return 'hidden';
  const [local, domain] = clean.split('@');
  if (!domain) return 'hidden';
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export interface BrevoNativeCampaignItem {
  id: number;
  name: string;
  type: string;
  status: string;
  subject: string;
  senderName: string | null;
  senderEmail: string | null;
  listIds: number[];
  exclusionListIds: number[];
  recipientCount: number | null;
  scheduledAtUtc: string | null;
  scheduledAtIstLabel: string | null;
  sentAtUtc?: string | null;
  sentAtIstLabel?: string | null;
  createdAtUtc: string | null;
  createdAtIstLabel: string | null;
  modifiedAtUtc: string | null;
  hasHtmlContent: boolean;
  statsAvailable: boolean;
  sent: number;
  delivered: number;
  opens: number;
  uniqueOpens: number;
  clicks: number;
  uniqueClicks: number;
  hardBounces: number;
  softBounces: number;
  unsubscriptions: number;
  complaints: number;
}

export interface BrevoSampleDeliveryItem {
  messageId: string;
  subject: string;
  recipientMasked: string;
  requested: boolean;
  delivered: boolean;
  opened: boolean;
  clicked: boolean;
  bounced: boolean;
  blocked: boolean;
  sentAtIso: string | null;
  lastEventAtIso: string | null;
  lastEventType: string;
}

export interface BrevoLiveOverview {
  apiConfigured: boolean;
  status: 'ok' | 'partial' | 'unconfigured' | 'rate_limited' | 'error';
  fetchedAt: string;
  accountPlanType: string | null;
  accountCreditsRemaining: number | null;
  campaigns: BrevoNativeCampaignItem[];
  sampleDeliveries: BrevoSampleDeliveryItem[];
  errors: string[];
  listCounts: Record<number, number>;
  smtpDailyReports?: BrevoDailyReportRow[];
}

/**
 * Extract accurate campaign stats from Brevo /v3/emailCampaigns response.
 * Live Brevo API responses can leave statistics.globalStats at all 0s while
 * populating statistics.campaignStats[] per list — taking max(global, sum(list))
 * avoids both silent zeros and double counting.
 */
export function extractBrevoCampaignStats(c: any): {
  statsAvailable: boolean;
  sent: number;
  delivered: number;
  opens: number;
  uniqueOpens: number;
  clicks: number;
  uniqueClicks: number;
  hardBounces: number;
  softBounces: number;
  unsubscriptions: number;
  complaints: number;
} {
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  const gs = c?.statistics?.globalStats || {};
  const listStats = Array.isArray(c?.statistics?.campaignStats) ? c.statistics.campaignStats : [];

  const sum = {
    sent: 0,
    delivered: 0,
    opens: 0,
    uniqueOpens: 0,
    clicks: 0,
    uniqueClicks: 0,
    hardBounces: 0,
    softBounces: 0,
    unsubscriptions: 0,
    complaints: 0,
  };
  for (const s of listStats) {
    sum.sent += n(s?.sent);
    sum.delivered += n(s?.delivered);
    sum.opens += n(s?.viewed);
    sum.uniqueOpens += n(s?.uniqueViews);
    sum.clicks += n(s?.clickers ?? s?.uniqueClicks);
    sum.uniqueClicks += n(s?.uniqueClicks);
    sum.hardBounces += n(s?.hardBounces);
    sum.softBounces += n(s?.softBounces);
    sum.unsubscriptions += n(s?.unsubscriptions);
    sum.complaints += n(s?.complaints);
  }

  const sent = Math.max(n(gs?.sent), sum.sent);
  const delivered = Math.max(n(gs?.delivered), sum.delivered);
  const statusStr = String(c?.status || 'draft').toLowerCase();
  const statsAvailable =
    (Boolean(gs) || listStats.length > 0) &&
    (sent > 0 || delivered > 0 || statusStr === 'sent' || statusStr === 'in_process');

  return {
    statsAvailable,
    sent,
    delivered,
    opens: Math.max(n(gs?.viewed), sum.opens),
    uniqueOpens: Math.max(n(gs?.uniqueViews), sum.uniqueOpens),
    clicks: Math.max(n(gs?.uniqueClicks ?? gs?.clickers), sum.clicks),
    uniqueClicks: Math.max(n(gs?.uniqueClicks), sum.uniqueClicks),
    hardBounces: Math.max(n(gs?.hardBounces), sum.hardBounces),
    softBounces: Math.max(n(gs?.softBounces), sum.softBounces),
    unsubscriptions: Math.max(n(gs?.unsubscriptions), sum.unsubscriptions),
    complaints: Math.max(n(gs?.complaints), sum.complaints),
  };
}

const LIVE_CACHE_TTL_MS = 60_000;
let liveOverviewCache: { at: number; data: BrevoLiveOverview } | null = null;
const campaignPreviewCache = new Map<
  number,
  {
    at: number;
    data: {
      ok: boolean;
      html: string | null;
      subject: string | null;
      sender: string | null;
      status: string | null;
      modifiedAt: string | null;
      error?: string;
    };
  }
>();

function formatIstShort(iso: string | null | undefined): string | null {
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
}

function toValidIso(raw: unknown): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/**
 * Fetch live Brevo account credits, list sizes, native campaigns, and recent sample delivery events.
 * Uses a 60s server-side cache and partial-failure isolation so a single API failure never blocks the dashboard.
 */
export async function fetchBrevoLiveOverview(options?: {
  apiKey?: string;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<BrevoLiveOverview> {
  const apiKey = options?.apiKey ?? getBrevoApiKey();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const now = options?.now ?? new Date();
  const useCache = !options?.forceRefresh && !options?.fetchImpl;

  if (!apiKey) {
    return {
      apiConfigured: false,
      status: 'unconfigured',
      fetchedAt: now.toISOString(),
      accountPlanType: null,
      accountCreditsRemaining: null,
      campaigns: [],
      sampleDeliveries: [],
      errors: ['BREVO_API_KEY is not configured on the server.'],
      listCounts: {},
    };
  }

  if (useCache && liveOverviewCache && Date.now() - liveOverviewCache.at < LIVE_CACHE_TTL_MS) {
    return liveOverviewCache.data;
  }

  const smtpEnd = toUtcDateKey(now);
  // Brevo /smtp/statistics/reports enforces max 30 days difference between startDate and endDate
  const smtpStart = toUtcDateKey(new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000));

  const [acctSettled, listsSettled, campsSettled, eventsSettled, reportsSettled] = await Promise.allSettled([
    brevoGetJson('/account', apiKey, fetchImpl),
    brevoGetJson('/contacts/lists?limit=50', apiKey, fetchImpl),
    brevoGetJson('/emailCampaigns?limit=30&sort=desc', apiKey, fetchImpl),
    brevoGetJson('/smtp/statistics/events?limit=100&sort=desc', apiKey, fetchImpl),
    brevoGetJson(
      `/smtp/statistics/reports?startDate=${encodeURIComponent(smtpStart)}&endDate=${encodeURIComponent(smtpEnd)}`,
      apiKey,
      fetchImpl
    ),
  ]);

  const errors: string[] = [];
  let rateLimited = false;
  let successCount = 0;

  let accountPlanType: string | null = null;
  let accountCreditsRemaining: number | null = null;
  if (acctSettled.status === 'fulfilled' && acctSettled.value.ok) {
    successCount++;
    const plans = Array.isArray(acctSettled.value.data?.plan) ? acctSettled.value.data.plan : [];
    const primary = plans.find((p: any) => p?.type === 'free') || plans[0];
    if (primary) {
      accountPlanType = typeof primary.type === 'string' ? primary.type : null;
      if (typeof primary.credits === 'number' && Number.isFinite(primary.credits)) {
        accountCreditsRemaining = Math.max(0, Math.floor(primary.credits));
      }
    }
  } else {
    const err = acctSettled.status === 'fulfilled' && !acctSettled.value.ok ? acctSettled.value : null;
    if (err?.rateLimited) rateLimited = true;
    errors.push(err ? err.error : 'Brevo /account check failed');
  }

  const listCounts: Record<number, number> = {};
  let listLookupOk = false;
  if (listsSettled.status === 'fulfilled' && listsSettled.value.ok) {
    successCount++;
    listLookupOk = true;
    for (const l of Array.isArray(listsSettled.value.data?.lists) ? listsSettled.value.data.lists : []) {
      const id = Number(l?.id);
      if (Number.isFinite(id)) {
        const count = Number(l?.uniqueSubscribers ?? l?.totalSubscribers ?? 0);
        listCounts[id] = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
      }
    }
  } else {
    const err = listsSettled.status === 'fulfilled' && !listsSettled.value.ok ? listsSettled.value : null;
    if (err?.rateLimited) rateLimited = true;
    errors.push(err ? err.error : 'Brevo /contacts/lists check failed');
  }

  const campaigns: BrevoNativeCampaignItem[] = [];
  if (campsSettled.status === 'fulfilled' && campsSettled.value.ok) {
    successCount++;
    for (const c of Array.isArray(campsSettled.value.data?.campaigns) ? campsSettled.value.data.campaigns : []) {
      const id = Number(c?.id);
      if (!Number.isFinite(id)) continue;
      const listIds: number[] = Array.isArray(c?.recipients?.lists)
        ? c.recipients.lists.map((x: unknown) => Number(x)).filter((x: number) => Number.isFinite(x))
        : [];
      const exclusionListIds: number[] = Array.isArray(c?.recipients?.exclusionLists)
        ? c.recipients.exclusionLists.map((x: unknown) => Number(x)).filter((x: number) => Number.isFinite(x))
        : [];
      const recipientCount =
        listIds.length === 0
          ? 0
          : listLookupOk
          ? listIds.reduce((sum, lid) => sum + (listCounts[lid] ?? 0), 0)
          : null;
      const extracted = extractBrevoCampaignStats(c);
      const statusStr = String(c?.status || 'draft').toLowerCase();
      const schedUtc = toValidIso(c?.scheduledAt);
      const sentUtc = toValidIso(c?.sentDate);
      const createdUtc = toValidIso(c?.createdAt);

      campaigns.push({
        id,
        name: String(c?.name || `Campaign #${id}`),
        type: String(c?.type || 'classic'),
        status: statusStr,
        subject: String(c?.subject || ''),
        senderName: c?.sender?.name ? String(c.sender.name) : null,
        senderEmail: c?.sender?.email ? normalizeEmail(c.sender.email) : null,
        listIds,
        exclusionListIds,
        recipientCount,
        scheduledAtUtc: schedUtc,
        scheduledAtIstLabel: formatIstShort(schedUtc),
        sentAtUtc: sentUtc,
        sentAtIstLabel: formatIstShort(sentUtc),
        createdAtUtc: createdUtc,
        createdAtIstLabel: formatIstShort(createdUtc),
        modifiedAtUtc: toValidIso(c?.modifiedAt),
        hasHtmlContent: Boolean(c?.htmlContent && String(c.htmlContent).trim().length > 0),
        statsAvailable: extracted.statsAvailable,
        sent: extracted.sent,
        delivered: extracted.delivered,
        opens: extracted.opens,
        uniqueOpens: extracted.uniqueOpens,
        clicks: extracted.clicks,
        uniqueClicks: extracted.uniqueClicks,
        hardBounces: extracted.hardBounces,
        softBounces: extracted.softBounces,
        unsubscriptions: extracted.unsubscriptions,
        complaints: extracted.complaints,
      });
    }
  } else {
    const err = campsSettled.status === 'fulfilled' && !campsSettled.value.ok ? campsSettled.value : null;
    if (err?.rateLimited) rateLimited = true;
    errors.push(err ? err.error : 'Brevo /emailCampaigns check failed');
  }

  // Extract actual [SAMPLE ...] / [TEST] email delivery statuses from Brevo transactional events
  const sampleMap = new Map<string, BrevoSampleDeliveryItem>();
  if (eventsSettled.status === 'fulfilled' && eventsSettled.value.ok) {
    successCount++;
    const rawEvents = Array.isArray(eventsSettled.value.data?.events) ? eventsSettled.value.data.events : [];
    for (const ev of rawEvents) {
      const subject = String(ev?.subject || '').trim();
      if (!/^\[(sample|test|preview)/i.test(subject)) continue;
      const msgId = String(ev?.messageId || ev?.['message-id'] || '').trim();
      if (!msgId) continue;
      const evType = normalizeBrevoEventType(ev?.event);
      if (!evType) continue;
      const occurredIso = parseBrevoEventTimestamp(ev).toISOString();

      let item = sampleMap.get(msgId);
      if (!item) {
        item = {
          messageId: msgId,
          subject,
          recipientMasked: maskEmailAddress(ev?.email),
          requested: false,
          delivered: false,
          opened: false,
          clicked: false,
          bounced: false,
          blocked: false,
          sentAtIso: null,
          lastEventAtIso: null,
          lastEventType: evType,
        };
        sampleMap.set(msgId, item);
      }
      if (evType === 'request') {
        item.requested = true;
        if (!item.sentAtIso || occurredIso < item.sentAtIso) item.sentAtIso = occurredIso;
      } else if (evType === 'delivered') {
        item.delivered = true;
      } else if (evType === 'opened') {
        item.opened = true;
      } else if (evType === 'clicked') {
        item.clicked = true;
      } else if (evType === 'hard_bounce' || evType === 'soft_bounce') {
        item.bounced = true;
      } else if (evType === 'blocked' || evType === 'invalid_email' || evType === 'error') {
        item.blocked = true;
      }
      if (!item.lastEventAtIso || occurredIso >= item.lastEventAtIso) {
        item.lastEventAtIso = occurredIso;
        item.lastEventType = evType;
      }
    }
  } else {
    const err = eventsSettled.status === 'fulfilled' && !eventsSettled.value.ok ? eventsSettled.value : null;
    if (err?.rateLimited) rateLimited = true;
    errors.push(err ? err.error : 'Brevo /smtp/statistics/events check failed');
  }

  const sampleDeliveries = Array.from(sampleMap.values())
    .sort((a, b) => String(b.lastEventAtIso || '').localeCompare(String(a.lastEventAtIso || '')))
    .slice(0, 12);

  const status: BrevoLiveOverview['status'] =
    successCount === 0
      ? rateLimited
        ? 'rate_limited'
        : 'error'
      : errors.length > 0
      ? 'partial'
      : 'ok';

  const smtpDailyReports: BrevoDailyReportRow[] = [];
  if (reportsSettled.status === 'fulfilled' && reportsSettled.value.ok) {
    successCount++;
    for (const raw of Array.isArray(reportsSettled.value.data?.reports) ? reportsSettled.value.data.reports : []) {
      const parsed = normalizeBrevoDailyReport(raw);
      if (parsed) smtpDailyReports.push(parsed);
    }
  } else if (reportsSettled.status === 'fulfilled' && !reportsSettled.value.ok) {
    if (reportsSettled.value.rateLimited) rateLimited = true;
    errors.push(reportsSettled.value.error);
  }

  const result: BrevoLiveOverview = {
    apiConfigured: true,
    status,
    fetchedAt: now.toISOString(),
    accountPlanType,
    accountCreditsRemaining,
    campaigns,
    sampleDeliveries,
    errors,
    listCounts,
    smtpDailyReports,
  };

  if (useCache) {
    liveOverviewCache = { at: Date.now(), data: result };
  }
  return result;
}

/**
 * Fetch exact stored HTML of a native Brevo email campaign server-side (API key never leaves server).
 */
export async function fetchBrevoCampaignPreviewHtml(
  campaignId: number,
  options?: { apiKey?: string; forceRefresh?: boolean; fetchImpl?: typeof fetch }
): Promise<{
  ok: boolean;
  html: string | null;
  subject: string | null;
  sender: string | null;
  status: string | null;
  modifiedAt: string | null;
  error?: string;
}> {
  const apiKey = options?.apiKey ?? getBrevoApiKey();
  const fetchImpl = options?.fetchImpl ?? fetch;
  if (!apiKey) {
    return {
      ok: false,
      html: null,
      subject: null,
      sender: null,
      status: null,
      modifiedAt: null,
      error: 'BREVO_API_KEY not configured on server.',
    };
  }
  const useCache = !options?.forceRefresh && !options?.fetchImpl;
  const cached = campaignPreviewCache.get(campaignId);
  if (useCache && cached && Date.now() - cached.at < LIVE_CACHE_TTL_MS) {
    return cached.data;
  }

  const res = await brevoGetJson(`/emailCampaigns/${campaignId}`, apiKey, fetchImpl);
  if (!res.ok) {
    return {
      ok: false,
      html: null,
      subject: null,
      sender: null,
      status: null,
      modifiedAt: null,
      error: res.error,
    };
  }

  const c = res.data;
  const data = {
    ok: true,
    html: typeof c?.htmlContent === 'string' && c.htmlContent.trim() ? c.htmlContent : null,
    subject: c?.subject ? String(c.subject) : null,
    sender: c?.sender?.email
      ? `${c.sender.name ? `${c.sender.name} ` : ''}<${normalizeEmail(c.sender.email)}>`
      : null,
    status: c?.status ? String(c.status).toLowerCase() : null,
    modifiedAt: toValidIso(c?.modifiedAt),
  };
  if (useCache) campaignPreviewCache.set(campaignId, { at: Date.now(), data });
  return data;
}

