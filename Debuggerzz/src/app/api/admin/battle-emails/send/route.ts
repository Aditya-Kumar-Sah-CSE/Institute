import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import {
  DEFAULT_EMAIL_TIMEZONE,
  buildDedupKey,
  formatIstDateTime,
  getEmailRuntimeConfig,
  getLocalDateKey,
  isSafeExternalUrl,
  normalizeEmail,
} from '@/lib/email/config';
import { isEligibleStudentProfile } from '@/lib/email/service';
import { buildCodingBattleEmail } from '@/lib/email/templates';
import { buildUnsubscribeUrls } from '@/lib/email/tokens';
import { sendTransactionalEmail } from '@/lib/email/transport';

export const dynamic = 'force-dynamic';

const MAX_RECIPIENTS_PER_REQUEST = 60;

function isSafeCtaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  return isSafeExternalUrl(trimmed);
}

const sendSchema = z.object({
  mode: z.enum(['test', 'send']),
  campaignId: z.string().uuid().nullable().optional(),
  battleId: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(200),
  heading: z.string().trim().min(1).max(200),
  bodyText: z.string().trim().min(1).max(8000),
  ctaLabel: z.string().trim().min(1).max(60).default('Join Coding Battle'),
  ctaUrl: z.string().trim().min(1).max(500).refine(isSafeCtaUrl, {
    message: 'CTA URL must be a relative path (/...) or an https:// URL.',
  }),
  audience: z.enum(['participants', 'all_students']).default('participants'),
});

function authErrorResponse(err: unknown) {
  const e = err as { status?: number; message?: string };
  const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 403;
  return NextResponse.json(
    { success: false, error: e?.message || 'Admin or Developer access required.' },
    { status }
  );
}

async function resolveBattleMeta(adminClient: any, battleId?: string | null) {
  if (!battleId) return null;
  const { data } = await adminClient
    .from('coding_battles')
    .select('id, title, start_time, duration_minutes, join_code')
    .eq('id', battleId)
    .maybeSingle();
  if (!data) return null;
  const startMs = data.start_time ? new Date(data.start_time).getTime() : NaN;
  return {
    battleTitle: String(data.title || 'Coding Battle'),
    battleStartIstLabel: Number.isFinite(startMs)
      ? formatIstDateTime(startMs, DEFAULT_EMAIL_TIMEZONE)
      : null,
    durationMinutes: Number(data.duration_minutes || 0) || null,
    joinCode: data.join_code ? String(data.join_code) : null,
  };
}

export async function POST(request: Request) {
  let adminActor;
  try {
    adminActor = await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid send payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const cfg = getEmailRuntimeConfig();
  if (cfg.provider === 'unconfigured') {
    return NextResponse.json(
      { success: false, error: 'SMTP is not configured on the server.' },
      { status: 503 }
    );
  }

  const resolvedCtaUrl = payload.ctaUrl.startsWith('/')
    ? `${cfg.siteUrl}${payload.ctaUrl}`
    : payload.ctaUrl;
  const dateKey = getLocalDateKey(new Date(), DEFAULT_EMAIL_TIMEZONE);
  const battleMeta = await resolveBattleMeta(adminClient, payload.battleId);

  // Mode 1: Safe test send strictly to the logged-in admin/developer's own email
  if (payload.mode === 'test') {
    const adminEmail = normalizeEmail(adminActor.email);
    if (!adminEmail) {
      return NextResponse.json({ success: false, error: 'Admin email not available.' }, { status: 400 });
    }
    const links = buildUnsubscribeUrls(cfg.siteUrl, adminActor.id, 'all');
    const rendered = buildCodingBattleEmail({
      studentName: 'Admin Preview',
      subject: `[TEST] ${payload.subject}`,
      heading: payload.heading,
      bodyText: payload.bodyText,
      battleTitle: battleMeta?.battleTitle,
      battleStartIstLabel: battleMeta?.battleStartIstLabel,
      durationMinutes: battleMeta?.durationMinutes,
      joinCode: battleMeta?.joinCode,
      ctaLabel: payload.ctaLabel,
      ctaUrl: resolvedCtaUrl,
      links,
    });

    const result = await sendTransactionalEmail(
      {
        to: adminEmail,
        toName: 'Admin Test',
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        tags: ['coding_battle_test'],
        headers: {
          'List-Unsubscribe': `<${links.oneClickApiUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      },
      cfg
    );

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error || 'Test send failed.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      mode: 'test',
      recipient: adminEmail,
      messageId: result.messageId || null,
    });
  }

  // Mode 2: Send to eligible students ONLY (never faculty/admins unless test mode)
  if (payload.audience === 'participants' && !payload.battleId) {
    return NextResponse.json(
      { success: false, error: 'Select a coding battle to target registered participants.' },
      { status: 400 }
    );
  }

  let candidateIds: string[] = [];
  if (payload.audience === 'participants' && payload.battleId) {
    const { data: rows } = await adminClient
      .from('coding_battle_participants')
      .select('student_id')
      .eq('battle_id', payload.battleId)
      .limit(2000);
    candidateIds = Array.from(
      new Set<string>((rows || []).map((r: any) => String(r.student_id || '')).filter(Boolean))
    );
  } else {
    const { data: students } = await adminClient
      .from('profiles')
      .select('id')
      .eq('role', 'student')
      .limit(2000);
    candidateIds = Array.from(
      new Set<string>((students || []).map((r: any) => String(r.id || '')).filter(Boolean))
    );
  }

  if (candidateIds.length === 0) {
    return NextResponse.json({
      success: true,
      mode: 'send',
      sent: 0,
      failed: 0,
      skipped: 0,
      suppressed: 0,
      capReached: false,
      remainingEligible: 0,
      logWarning: null,
    });
  }

  const eligibleProfiles: Array<{ id: string; name: string | null; email: string; role: string; status: string | null }> = [];
  for (let i = 0; i < candidateIds.length; i += 200) {
    const chunk = candidateIds.slice(i, i + 200);
    const { data: profs } = await adminClient
      .from('profiles')
      .select('id, name, email, role, status')
      .in('id', chunk)
      .eq('role', 'student');
    for (const p of profs || []) {
      if (isEligibleStudentProfile(p)) eligibleProfiles.push(p);
    }
  }

  // Deduplicate by email and cap batch per HTTP invocation
  const seenEmails = new Set<string>();
  const dedupedRecipients = eligibleProfiles.filter((p) => {
    const normalized = normalizeEmail(p.email);
    if (!normalized || seenEmails.has(normalized)) return false;
    seenEmails.add(normalized);
    return true;
  });

  const batch = dedupedRecipients.slice(0, MAX_RECIPIENTS_PER_REQUEST);
  const remainingEligible = Math.max(0, dedupedRecipients.length - batch.length);
  const batchIds = batch.map((p) => p.id);
  const batchEmails = batch.map((p) => normalizeEmail(p.email));

  const [prefsRes, suppRes] = await Promise.all([
    batchIds.length > 0
      ? adminClient
          .from('student_email_preferences')
          .select('user_id, unsubscribed_all')
          .in('user_id', batchIds)
      : Promise.resolve({ data: [] }),
    batchEmails.length > 0
      ? adminClient
          .from('email_suppressions')
          .select('email, expires_at')
          .in('email', batchEmails)
      : Promise.resolve({ data: [] }),
  ]);

  const unsubSet = new Set<string>(
    (prefsRes.data || [])
      .filter((r: any) => r.unsubscribed_all === true)
      .map((r: any) => String(r.user_id))
  );
  const nowMs = Date.now();
  const suppressedSet = new Set<string>(
    (suppRes.data || [])
      .filter((r: any) => !r.expires_at || new Date(r.expires_at).getTime() > nowMs)
      .map((r: any) => normalizeEmail(r.email))
  );

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let suppressed = 0;
  let capReached = false;
  let logWarning: string | null = null;
  const campaignRef = payload.campaignId || payload.battleId || 'custom';

  for (const recipient of batch) {
    const email = normalizeEmail(recipient.email);
    if (unsubSet.has(recipient.id) || suppressedSet.has(email)) {
      suppressed++;
      continue;
    }

    const { data: reserved, error: quotaErr } = await adminClient.rpc('reserve_daily_email_quota', {
      p_date: dateKey,
      p_cap: cfg.dailyCap,
    });
    if (quotaErr || reserved !== true) {
      capReached = true;
      break;
    }

    // Use scope='all' so RFC 8058 one-click unsubscribe works immediately even before migration 167
    const links = buildUnsubscribeUrls(cfg.siteUrl, recipient.id, 'all');
    const rendered = buildCodingBattleEmail({
      studentName: recipient.name || 'Student',
      subject: payload.subject,
      heading: payload.heading,
      bodyText: payload.bodyText,
      battleTitle: battleMeta?.battleTitle,
      battleStartIstLabel: battleMeta?.battleStartIstLabel,
      durationMinutes: battleMeta?.durationMinutes,
      joinCode: battleMeta?.joinCode,
      ctaLabel: payload.ctaLabel,
      ctaUrl: resolvedCtaUrl,
      links,
    });

    const result = await sendTransactionalEmail(
      {
        to: email,
        toName: recipient.name || 'Student',
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        tags: ['coding_battle'],
        headers: {
          'List-Unsubscribe': `<${links.oneClickApiUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      },
      cfg
    );

    if (result.ok) {
      sent++;
    } else if (result.skipped) {
      await adminClient.rpc('release_daily_email_quota', { p_date: dateKey });
      skipped++;
    } else {
      failed++;
    }

    // Best-effort log entry (gracefully ignores pre-migration-167 constraint errors)
    try {
      const { error: logErr } = await adminClient.from('email_delivery_logs').insert({
        user_id: recipient.id,
        recipient_email: email,
        notification_type: 'coding_battle',
        dedup_key: buildDedupKey('coding_battle', recipient.id, `${campaignRef}:${dateKey}`),
        battle_id: payload.battleId || null,
        scheduled_date_ist: dateKey,
        status: result.ok ? 'sent' : result.skipped ? 'skipped' : 'failed',
        provider: result.provider,
        provider_message_id: result.messageId || null,
        sent_at: result.ok ? new Date().toISOString() : null,
        last_error: result.ok ? null : result.error || null,
      });
      if (logErr && logErr.code !== '23505') {
        if (logErr.code === '23514' || logErr.code === '42703') {
          logWarning = 'Migration 167 is pending; battle sends were not logged under notification_type=coding_battle.';
        }
      }
    } catch {
      logWarning = 'Migration 167 is pending; battle sends were not logged under notification_type=coding_battle.';
    }
  }

  if (payload.campaignId) {
    try {
      await adminClient
        .from('coding_battle_email_campaigns')
        .update({
          status: 'sent',
          sent_count: sent,
          failed_count: failed,
          skipped_count: skipped + suppressed,
          last_sent_at: new Date().toISOString(),
          updated_by: adminActor.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', payload.campaignId);
    } catch {
      // Ignore if migration 167 not applied
    }
  }

  return NextResponse.json({
    success: true,
    mode: 'send',
    sent,
    failed,
    skipped,
    suppressed,
    capReached,
    remainingEligible,
    logWarning,
  });
}

