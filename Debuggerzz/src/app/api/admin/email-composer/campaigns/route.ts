import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import {
  DEFAULT_EMAIL_TIMEZONE,
  NOTIFICATION_PRIORITY,
  buildDedupKey,
  getEmailRuntimeConfig,
  getLocalDateKey,
  getNextSendingWindowIso,
  normalizeEmail,
  type EmailNotificationType,
} from '@/lib/email/config';
import { sanitizeEmailHtml, sanitizeEmailHref, sanitizeHeaderText } from '@/lib/email/sanitize';
import { isEligibleStudentProfile } from '@/lib/email/service';
import { buildCustomCampaignEmail } from '@/lib/email/templates';
import { buildUnsubscribeUrls } from '@/lib/email/tokens';
import { sendTransactionalEmail } from '@/lib/email/transport';

export const dynamic = 'force-dynamic';

const MAX_MANUAL_EMAILS = 25;
const MAX_IMMEDIATE_SEND_PER_REQUEST = 60;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const campaignPostSchema = z.object({
  mode: z.enum(['draft', 'test', 'schedule', 'send_now']),
  campaignId: z.string().uuid().optional(),
  topic: z.string().trim().min(1).max(120).default('Custom Announcement'),
  category: z
    .enum([
      'manual_campaign',
      'contest_notification',
      'coding_battle',
      'battle_invitation',
      'battle_reminder',
      'battle_result',
      'battle_winner',
      'transactional',
    ])
    .default('manual_campaign'),
  battleId: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(200),
  heading: z.string().trim().min(1).max(200),
  bodyHtml: z.string().trim().min(1).max(16000),
  ctaLabel: z.string().trim().min(1).max(60).default('Open Debuggerzz'),
  ctaUrl: z.string().trim().min(1).max(500).refine((v) => Boolean(sanitizeEmailHref(v)), {
    message: 'CTA URL must be a safe relative /path or https:// URL.',
  }),
  audienceMode: z
    .enum(['participants', 'all_students', 'selected_ids', 'filters', 'manual_emails'])
    .default('selected_ids'),
  selectedUserIds: z.array(z.string().uuid()).max(500).optional(),
  audienceFilter: z
    .object({
      role: z.string().optional(),
      courseId: z.string().optional(),
      sheetId: z.string().optional(),
      activity: z.string().optional(),
    })
    .optional(),
  manualEmails: z.array(z.string()).max(MAX_MANUAL_EMAILS).optional(),
  scheduledFor: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(10).optional(),
  confirmBulk: z.boolean().optional(),
});

function authErrorResponse(err: unknown) {
  const e = err as { status?: number; message?: string };
  const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 403;
  return NextResponse.json(
    { success: false, error: e?.message || 'Admin or Developer access required.' },
    { status }
  );
}

export async function GET() {
  try {
    await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const [modernRes, legacyBattleRes, battlesRes] = await Promise.all([
    adminClient
      .from('email_campaigns')
      .select('id, topic, category, battle_id, subject, heading, body_html, cta_label, cta_url, audience_mode, scheduled_for, priority, status, total_targeted, sent_count, failed_count, skipped_count, sent_at, updated_at')
      .order('updated_at', { ascending: false })
      .limit(50),
    adminClient
      .from('coding_battle_email_campaigns')
      .select('id, battle_id, subject, heading, body_text, cta_label, cta_url, audience, status, sent_count, failed_count, skipped_count, last_sent_at, updated_at')
      .order('updated_at', { ascending: false })
      .limit(30),
    adminClient
      .from('coding_battles')
      .select('id, title, status, start_time, duration_minutes, join_code, coding_battle_participants(count)')
      .order('created_at', { ascending: false })
      .limit(40),
  ]);

  const storageReady = !(modernRes.error && modernRes.error.code === '42P01');
  const campaigns = storageReady
    ? modernRes.data || []
    : (legacyBattleRes.data || []).map((c: any) => ({
        id: c.id,
        topic: 'Coding Battle',
        category: 'coding_battle',
        battle_id: c.battle_id,
        subject: c.subject,
        heading: c.heading,
        body_html: `<p>${String(c.body_text || '').replace(/\n/g, '<br/>')}</p>`,
        cta_label: c.cta_label,
        cta_url: c.cta_url,
        audience_mode: c.audience,
        scheduled_for: null,
        priority: 6,
        status: c.status === 'sent' ? 'completed' : 'draft',
        total_targeted: Number(c.sent_count || 0) + Number(c.failed_count || 0) + Number(c.skipped_count || 0),
        sent_count: Number(c.sent_count || 0),
        failed_count: Number(c.failed_count || 0),
        skipped_count: Number(c.skipped_count || 0),
        sent_at: c.last_sent_at,
        updated_at: c.updated_at,
      }));

  const battles = (battlesRes.data || []).map((b: any) => {
    const arr = Array.isArray(b.coding_battle_participants) ? b.coding_battle_participants : [];
    return {
      id: String(b.id),
      title: String(b.title || 'Coding Battle'),
      status: String(b.status || 'DRAFT'),
      start_time: b.start_time || null,
      duration_minutes: Number(b.duration_minutes || 0) || null,
      join_code: b.join_code || null,
      participant_count: Number(arr[0]?.count ?? 0),
    };
  });

  return NextResponse.json({
    success: true,
    storageReady,
    campaigns,
    battles,
  });
}

async function resolveTargetRecipients(
  adminClient: any,
  payload: z.infer<typeof campaignPostSchema>
): Promise<{
  recipients: Array<{ userId: string; name: string; email: string }>;
  invalidManualEmails: string[];
}> {
  if (payload.audienceMode === 'manual_emails') {
    const raw = (payload.manualEmails || []).map((e) => normalizeEmail(e)).filter(Boolean);
    const unique = Array.from(new Set(raw)).slice(0, MAX_MANUAL_EMAILS);
    const valid: Array<{ userId: string; name: string; email: string }> = [];
    const invalidManualEmails: string[] = [];
    for (const email of unique) {
      if (EMAIL_REGEX.test(email)) {
        valid.push({ userId: '', name: 'Learner', email });
      } else {
        invalidManualEmails.push(email);
      }
    }
    return { recipients: valid, invalidManualEmails };
  }

  let candidateIds: string[] = [];
  if (payload.audienceMode === 'selected_ids') {
    candidateIds = Array.from(new Set(payload.selectedUserIds || []));
  } else if (payload.audienceMode === 'participants' && payload.battleId) {
    const { data } = await adminClient
      .from('coding_battle_participants')
      .select('student_id')
      .eq('battle_id', payload.battleId)
      .limit(1000);
    candidateIds = Array.from(new Set<string>((data || []).map((r: any) => String(r.student_id || '')).filter(Boolean)));
  } else if (payload.audienceMode === 'filters') {
    const filter = payload.audienceFilter || {};
    const [courseRes, sheetRes, profRes] = await Promise.all([
      filter.courseId
        ? adminClient.from('enrollments').select('user_id').eq('course_id', filter.courseId).eq('status', 'approved')
        : Promise.resolve({ data: null }),
      filter.sheetId
        ? adminClient.from('coding_sheet_enrollments').select('user_id').eq('sheet_id', filter.sheetId)
        : Promise.resolve({ data: null }),
      adminClient.from('profiles').select('id, role, status, email, last_active_at').limit(1500),
    ]);
    const cSet = courseRes.data ? new Set<string>(courseRes.data.map((r: any) => String(r.user_id))) : null;
    const sSet = sheetRes.data ? new Set<string>(sheetRes.data.map((r: any) => String(r.user_id))) : null;
    const sevenDaysMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const roleWant = String(filter.role || 'student').toLowerCase();

    candidateIds = (profRes.data || [])
      .filter((p: any) => {
        if (roleWant !== 'all' && String(p.role || '').toLowerCase() !== roleWant) return false;
        if (cSet && !cSet.has(String(p.id))) return false;
        if (sSet && !sSet.has(String(p.id))) return false;
        if (filter.activity === 'active_7d') {
          const ts = p.last_active_at ? new Date(p.last_active_at).getTime() : NaN;
          if (!Number.isFinite(ts) || ts < sevenDaysMs) return false;
        } else if (filter.activity === 'inactive_7d') {
          const ts = p.last_active_at ? new Date(p.last_active_at).getTime() : NaN;
          if (Number.isFinite(ts) && ts >= sevenDaysMs) return false;
        }
        return true;
      })
      .map((p: any) => String(p.id));
  } else {
    const { data } = await adminClient
      .from('profiles')
      .select('id')
      .eq('role', 'student')
      .limit(1500);
    candidateIds = Array.from(new Set<string>((data || []).map((r: any) => String(r.id || '')).filter(Boolean)));
  }

  if (candidateIds.length === 0) return { recipients: [], invalidManualEmails: [] };

  const out: Array<{ userId: string; name: string; email: string }> = [];
  const seenEmails = new Set<string>();
  const allowNonStudents =
    payload.audienceMode === 'selected_ids' ||
    (payload.audienceMode === 'filters' && payload.audienceFilter?.role && payload.audienceFilter.role !== 'student');

  for (let i = 0; i < candidateIds.length; i += 200) {
    const chunk = candidateIds.slice(i, i + 200);
    const { data: profs } = await adminClient
      .from('profiles')
      .select('id, name, email, role, status')
      .in('id', chunk);

    for (const p of profs || []) {
      const normalized = normalizeEmail(p.email);
      if (!normalized || seenEmails.has(normalized) || p.status === 'suspended') continue;
      if (!allowNonStudents && !isEligibleStudentProfile(p)) continue;
      seenEmails.add(normalized);
      out.push({ userId: String(p.id), name: String(p.name || 'Student'), email: normalized });
    }
  }

  return { recipients: out, invalidManualEmails: [] };
}

export async function POST(request: Request) {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = campaignPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid campaign payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const cfg = getEmailRuntimeConfig();
  const safeSubject = sanitizeHeaderText(payload.subject, 200);
  const safeHeading = sanitizeHeaderText(payload.heading, 200);
  const safeTopic = sanitizeHeaderText(payload.topic, 120);
  const safeBodyHtml = sanitizeEmailHtml(payload.bodyHtml);
  const safeCtaLabel = sanitizeHeaderText(payload.ctaLabel, 60);
  const safeCtaUrl = sanitizeEmailHref(payload.ctaUrl) || '/dashboard';
  const resolvedCtaUrl = safeCtaUrl.startsWith('/') ? `${cfg.siteUrl}${safeCtaUrl}` : safeCtaUrl;
  const priority =
    payload.priority ?? NOTIFICATION_PRIORITY[payload.category as EmailNotificationType] ?? 8;

  // Mode: TEST -> strictly to logged-in admin/developer's own email
  if (payload.mode === 'test') {
    if (cfg.provider === 'unconfigured') {
      return NextResponse.json({ success: false, error: 'SMTP is not configured on the server.' }, { status: 503 });
    }
    const adminEmail = normalizeEmail(actor.email);
    const links = buildUnsubscribeUrls(cfg.siteUrl, actor.id, 'all');
    const rendered = buildCustomCampaignEmail({
      recipientName: 'Admin Preview',
      topic: safeTopic,
      subject: `[TEST] ${safeSubject}`,
      heading: safeHeading,
      bodyHtml: safeBodyHtml,
      ctaLabel: safeCtaLabel,
      ctaUrl: resolvedCtaUrl,
      siteUrl: cfg.siteUrl,
      links,
    });
    const res = await sendTransactionalEmail(
      {
        to: adminEmail,
        toName: 'Admin Test',
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        tags: ['manual_campaign_test'],
        headers: {
          'List-Unsubscribe': `<${links.oneClickApiUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      },
      cfg
    );
    if (!res.ok) {
      return NextResponse.json({ success: false, error: res.error || 'Test email failed.' }, { status: 502 });
    }
    return NextResponse.json({ success: true, mode: 'test', recipient: adminEmail });
  }

  // Mode: DRAFT -> persist draft in email_campaigns
  if (payload.mode === 'draft') {
    const draftRow = {
      topic: safeTopic,
      category: payload.category,
      battle_id: payload.battleId || null,
      subject: safeSubject,
      heading: safeHeading,
      body_html: safeBodyHtml,
      cta_label: safeCtaLabel,
      cta_url: safeCtaUrl,
      audience_mode: payload.audienceMode,
      audience_filter: payload.audienceFilter || {},
      manual_emails: payload.manualEmails || [],
      priority,
      scheduled_for: payload.scheduledFor || null,
      status: 'draft',
      updated_by: actor.id,
      updated_at: new Date().toISOString(),
    };
    const res = payload.campaignId
      ? await adminClient.from('email_campaigns').update(draftRow).eq('id', payload.campaignId).select().single()
      : await adminClient.from('email_campaigns').insert({ ...draftRow, created_by: actor.id }).select().single();

    if (res.error) {
      if (res.error.code === '42P01') {
        return NextResponse.json(
          { success: false, code: 'MIGRATION_168_PENDING', error: 'Campaign persistence requires migration 168.' },
          { status: 503 }
        );
      }
      return NextResponse.json({ success: false, error: res.error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, mode: 'draft', data: res.data });
  }

  // Mode: SCHEDULE or SEND_NOW
  const { recipients, invalidManualEmails } = await resolveTargetRecipients(adminClient, payload);
  if (recipients.length === 0) {
    return NextResponse.json(
      { success: false, error: 'No eligible recipients matched the selection.', invalidManualEmails },
      { status: 400 }
    );
  }
  if (recipients.length > 5 && payload.confirmBulk !== true) {
    return NextResponse.json(
      {
        success: false,
        code: 'CONFIRM_BULK_REQUIRED',
        error: `Explicit confirmation is required before sending to ${recipients.length} recipients.`,
        recipientCount: recipients.length,
      },
      { status: 409 }
    );
  }

  const now = new Date();
  const isScheduled = payload.mode === 'schedule';
  const targetScheduledDate = isScheduled && payload.scheduledFor ? new Date(payload.scheduledFor) : null;
  if (isScheduled && (!targetScheduledDate || !Number.isFinite(targetScheduledDate.getTime()) || targetScheduledDate.getTime() <= now.getTime())) {
    return NextResponse.json(
      { success: false, error: 'Scheduled date/time must be a valid future timestamp.' },
      { status: 400 }
    );
  }

  const targetDateKey = getLocalDateKey(targetScheduledDate || now, DEFAULT_EMAIL_TIMEZONE);
  const campaignIdRef = payload.campaignId || `${Date.now()}`;

  // Audit log (best effort before/after migration 168)
  try {
    await adminClient.from('email_audit_logs').insert({
      actor_id: actor.id,
      actor_email: actor.email,
      action: isScheduled ? 'campaign_scheduled' : 'campaign_sent',
      target_summary: {
        topic: safeTopic,
        category: payload.category,
        audienceMode: payload.audienceMode,
        recipientCount: recipients.length,
        scheduledFor: targetScheduledDate?.toISOString() || null,
      },
    });
  } catch {
    // Non-blocking if migration 168 pending
  }

  // If scheduling future delivery -> enqueue durably into email_delivery_logs (never burst!)
  if (isScheduled) {
    let queued = 0;
    let skipped = 0;
    for (const r of recipients) {
      if (!r.userId) {
        skipped++; // Manual non-user emails require immediate send or user row (no user_id FK for prefs)
        continue;
      }
      const { error } = await adminClient.from('email_delivery_logs').insert({
        user_id: r.userId,
        recipient_email: r.email,
        notification_type: payload.category,
        dedup_key: buildDedupKey(payload.category, r.userId, `sched:${campaignIdRef}`),
        battle_id: payload.battleId || null,
        scheduled_date_ist: targetDateKey,
        scheduled_for: targetScheduledDate!.toISOString(),
        priority,
        status: 'pending',
        sent_by: actor.id,
        metadata: {
          topic: safeTopic,
          subject: safeSubject,
          heading: safeHeading,
          bodyHtml: safeBodyHtml,
          ctaLabel: safeCtaLabel,
          ctaUrl: safeCtaUrl,
        },
      });
      if (!error) queued++;
      else if (error.code === '42703' || error.code === '23514') {
        return NextResponse.json(
          { success: false, code: 'MIGRATION_168_PENDING', error: 'Scheduled custom campaigns require migration 168.' },
          { status: 503 }
        );
      } else {
        skipped++;
      }
    }
    return NextResponse.json({
      success: true,
      mode: 'schedule',
      queued,
      skipped,
      scheduledFor: targetScheduledDate!.toISOString(),
    });
  }

  // SEND_NOW: send up to MAX_IMMEDIATE_SEND_PER_REQUEST respecting quota, unsubscribes & suppressions;
  // roll any overflow cleanly into tomorrow's IST sending window (NEVER drop, NEVER burst!)
  if (cfg.provider === 'unconfigured') {
    return NextResponse.json({ success: false, error: 'SMTP is not configured on the server.' }, { status: 503 });
  }

  const emailsToCheck = recipients.map((r) => r.email);
  const userIdsToCheck = recipients.map((r) => r.userId).filter(Boolean);

  const [suppRes, prefsRes] = await Promise.all([
    adminClient.from('email_suppressions').select('email, expires_at').in('email', emailsToCheck),
    userIdsToCheck.length > 0
      ? adminClient.from('student_email_preferences').select('user_id, unsubscribed_all').in('user_id', userIdsToCheck)
      : Promise.resolve({ data: [] }),
  ]);
  const nowMs = Date.now();
  const suppressedSet = new Set<string>(
    (suppRes.data || [])
      .filter((r: any) => !r.expires_at || new Date(r.expires_at).getTime() > nowMs)
      .map((r: any) => normalizeEmail(r.email))
  );
  const unsubSet = new Set<string>(
    (prefsRes.data || []).filter((r: any) => r.unsubscribed_all === true).map((r: any) => String(r.user_id))
  );

  let sent = 0;
  let failed = 0;
  let suppressed = 0;
  let deferredTomorrow = 0;
  const nextWindow = getNextSendingWindowIso(now, cfg.dailySendHourIst, cfg.timezone);

  for (let i = 0; i < recipients.length; i++) {
    const r = recipients[i];
    if (suppressedSet.has(r.email) || (r.userId && unsubSet.has(r.userId))) {
      suppressed++;
      continue;
    }

    const overImmediateBatch = i >= MAX_IMMEDIATE_SEND_PER_REQUEST;
    let quotaOk = false;
    if (!overImmediateBatch) {
      const { data: reserved } = await adminClient.rpc('reserve_daily_email_quota', {
        p_date: targetDateKey,
        p_cap: cfg.dailyCap,
      });
      quotaOk = reserved === true;
    }

    if (!quotaOk) {
      // Defer to tomorrow's sending window cleanly (for account holders with user_id)
      if (r.userId) {
        const { error: qErr } = await adminClient.from('email_delivery_logs').insert({
          user_id: r.userId,
          recipient_email: r.email,
          notification_type: payload.category,
          dedup_key: buildDedupKey(payload.category, r.userId, `roll:${campaignIdRef}`),
          battle_id: payload.battleId || null,
          scheduled_date_ist: nextWindow.dateKey,
          scheduled_for: nextWindow.scheduledForIso,
          priority,
          status: 'pending',
          sent_by: actor.id,
          metadata: {
            topic: safeTopic,
            subject: safeSubject,
            heading: safeHeading,
            bodyHtml: safeBodyHtml,
            ctaLabel: safeCtaLabel,
            ctaUrl: safeCtaUrl,
          },
        });
        if (!qErr) deferredTomorrow++;
      }
      continue;
    }

    const links = r.userId
      ? buildUnsubscribeUrls(cfg.siteUrl, r.userId, 'all')
      : {
          unsubscribeUrl: `${cfg.siteUrl}/settings/preferences`,
          oneClickApiUrl: `${cfg.siteUrl}/settings/preferences`,
          managePreferencesUrl: `${cfg.siteUrl}/settings/preferences`,
        };

    const rendered = buildCustomCampaignEmail({
      recipientName: r.name,
      topic: safeTopic,
      subject: safeSubject,
      heading: safeHeading,
      bodyHtml: safeBodyHtml,
      ctaLabel: safeCtaLabel,
      ctaUrl: resolvedCtaUrl,
      siteUrl: cfg.siteUrl,
      links,
    });

    const result = await sendTransactionalEmail(
      {
        to: r.email,
        toName: r.name,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        tags: [payload.category],
        headers: r.userId
          ? {
              'List-Unsubscribe': `<${links.oneClickApiUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            }
          : undefined,
      },
      cfg
    );

    if (result.ok) sent++;
    else if (result.skipped) {
      await adminClient.rpc('release_daily_email_quota', { p_date: targetDateKey });
    } else failed++;

    if (r.userId) {
      try {
        await adminClient.from('email_delivery_logs').insert({
          user_id: r.userId,
          recipient_email: r.email,
          notification_type: payload.category,
          dedup_key: buildDedupKey(payload.category, r.userId, `camp:${campaignIdRef}`),
          battle_id: payload.battleId || null,
          scheduled_date_ist: targetDateKey,
          status: result.ok ? 'sent' : result.skipped ? 'skipped' : 'failed',
          provider: result.provider,
          provider_message_id: result.messageId || null,
          sent_at: result.ok ? new Date().toISOString() : null,
          last_error: result.ok ? null : result.error || null,
        });
      } catch {
        // Non-blocking pre-migration 168
      }
    }
  }

  return NextResponse.json({
    success: true,
    mode: 'send_now',
    sent,
    failed,
    suppressed,
    deferredTomorrow,
    invalidManualEmails,
  });
}

