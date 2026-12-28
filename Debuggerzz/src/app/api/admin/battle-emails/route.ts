import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import {
  DEFAULT_EMAIL_TIMEZONE,
  getEmailRuntimeConfig,
  getLocalDateKey,
  isSafeExternalUrl,
} from '@/lib/email/config';

export const dynamic = 'force-dynamic';

function isSafeCtaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  return isSafeExternalUrl(trimmed);
}

const campaignSchema = z.object({
  battle_id: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(200),
  heading: z.string().trim().min(1).max(200),
  body_text: z.string().trim().min(1).max(8000),
  cta_label: z.string().trim().min(1).max(60).default('Join Coding Battle'),
  cta_url: z.string().trim().min(1).max(500).refine(isSafeCtaUrl, {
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

  const cfg = getEmailRuntimeConfig();
  const todayIst = getLocalDateKey(new Date(), DEFAULT_EMAIL_TIMEZONE);

  const [battlesRes, campaignsRes, sentTodayRes] = await Promise.all([
    adminClient
      .from('coding_battles')
      .select('id, title, description, status, start_time, end_time, duration_minutes, join_code, coding_battle_participants(count)')
      .order('created_at', { ascending: false })
      .limit(40),
    adminClient
      .from('coding_battle_email_campaigns')
      .select('id, battle_id, subject, heading, body_text, cta_label, cta_url, audience, status, sent_count, failed_count, skipped_count, last_sent_at, updated_at')
      .order('updated_at', { ascending: false })
      .limit(50),
    adminClient
      .from('email_delivery_logs')
      .select('*', { count: 'exact', head: true })
      .eq('scheduled_date_ist', todayIst)
      .eq('status', 'sent'),
  ]);

  const storageReady = !(campaignsRes.error && campaignsRes.error.code === '42P01');

  const battles = (battlesRes.data || []).map((b: any) => {
    const countArr = Array.isArray(b.coding_battle_participants) ? b.coding_battle_participants : [];
    const participantCount = Number(countArr[0]?.count ?? 0);
    return {
      id: String(b.id),
      title: String(b.title || 'Coding Battle'),
      status: String(b.status || 'DRAFT'),
      start_time: b.start_time || null,
      duration_minutes: Number(b.duration_minutes || 0) || null,
      join_code: b.join_code || null,
      participant_count: participantCount,
    };
  });

  return NextResponse.json({
    success: true,
    storageReady,
    provider: cfg.provider,
    siteUrl: cfg.siteUrl,
    dailyCap: cfg.dailyCap,
    sentToday: Number(sentTodayRes.count || 0),
    battles,
    campaigns: storageReady ? campaignsRes.data || [] : [],
  });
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

  const parsed = campaignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid battle email fields', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { data, error } = await adminClient
    .from('coding_battle_email_campaigns')
    .insert({
      ...parsed.data,
      battle_id: parsed.data.battle_id || null,
      status: 'draft',
      created_by: adminActor.id,
      updated_by: adminActor.id,
    })
    .select('id, battle_id, subject, heading, body_text, cta_label, cta_url, audience, status, sent_count, failed_count, skipped_count, last_sent_at, updated_at')
    .single();

  if (error) {
    if (error.code === '42P01') {
      return NextResponse.json(
        {
          success: false,
          code: 'MIGRATION_167_PENDING',
          error: 'Draft persistence requires migration 167_coding_battle_email_campaigns.sql. You can still preview and send immediately.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, data }, { status: 201 });
}

