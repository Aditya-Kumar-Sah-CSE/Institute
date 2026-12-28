import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { getBrevoAnalyticsDashboardData, syncBrevoAnalytics } from '@/lib/email/brevoClient';

export const dynamic = 'force-dynamic';

function authErrorResponse(err: unknown) {
  const e = err as { status?: number; message?: string };
  const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 403;
  return NextResponse.json(
    { success: false, error: e?.message || 'Admin or Developer access required.' },
    { status }
  );
}

/**
 * Admin/Developer-only paginated transactional event history and sync telemetry.
 */
export async function GET(request: Request) {
  try {
    await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(50, Math.max(5, Number.parseInt(searchParams.get('pageSize') || '20', 10) || 20));
  const eventType = (searchParams.get('eventType') || '').trim().toLowerCase();
  const source = (searchParams.get('source') || '').trim().toLowerCase();
  const offset = (page - 1) * pageSize;

  let query = adminClient
    .from('brevo_webhook_events')
    .select(
      'id, event_type, recipient_email, source_attribution, tag, reason, link_url, occurred_at, occurred_date_utc, occurred_date_ist, ingest_source',
      { count: 'exact' }
    )
    .order('occurred_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (eventType && eventType !== 'all') query = query.eq('event_type', eventType);
  if (source && source !== 'all') query = query.eq('source_attribution', source);

  const [eventsRes, dashboard] = await Promise.all([
    query,
    getBrevoAnalyticsDashboardData(adminClient),
  ]);

  if (eventsRes.error?.code === '42P01') {
    return NextResponse.json({
      success: true,
      migration169Ready: false,
      dashboard,
      events: [],
      page,
      pageSize,
      total: 0,
      hasNextPage: false,
    });
  }

  if (eventsRes.error) {
    return NextResponse.json({ success: false, error: eventsRes.error.message }, { status: 500 });
  }

  const total = Number(eventsRes.count || 0);
  return NextResponse.json({
    success: true,
    migration169Ready: true,
    dashboard,
    events: eventsRes.data || [],
    page,
    pageSize,
    total,
    hasNextPage: offset + pageSize < total,
  });
}

/**
 * Trigger an incremental server-side Brevo REST API sync (API key never leaves server).
 */
export async function POST(request: Request) {
  try {
    await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  let daysBack = 30;
  try {
    const body = await request.json();
    if (typeof body?.daysBack === 'number') {
      daysBack = Math.min(90, Math.max(1, Math.floor(body.daysBack)));
    }
  } catch {
    // Use default 30d window
  }

  const result = await syncBrevoAnalytics(adminClient, { daysBack, maxEventPages: 5 });
  const dashboard = await getBrevoAnalyticsDashboardData(adminClient);

  return NextResponse.json(
    {
      success: result.ok,
      sync: result,
      dashboard,
    },
    { status: result.ok ? 200 : result.status === 'unconfigured' ? 503 : result.status === 'rate_limited' ? 429 : 502 }
  );
}

