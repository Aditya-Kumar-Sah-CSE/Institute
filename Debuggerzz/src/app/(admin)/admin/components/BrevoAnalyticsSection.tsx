'use client';

import { useCallback, useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import type { BrevoAnalyticsDashboardData } from '@/lib/email/brevoClient';
import { RefreshCw, AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Server } from 'lucide-react';

interface EventItem {
  id: string;
  event_type: string;
  recipient_email: string;
  source_attribution: string;
  tag: string | null;
  reason: string | null;
  occurred_at: string;
  occurred_date_utc: string;
  occurred_date_ist: string;
  ingest_source: string;
}

function fmtDualTime(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return 'Never';
  const ist = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${ist} IST (${d.toISOString().slice(11, 16)} UTC)`;
}

export default function BrevoAnalyticsSection({
  initial,
}: {
  initial: BrevoAnalyticsDashboardData;
}) {
  const [data, setData] = useState<BrevoAnalyticsDashboardData>(initial);
  const [syncing, setSyncing] = useState(false);
  const [syncBanner, setSyncBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [events, setEvents] = useState<EventItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalEvents, setTotalEvents] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [eventFilter, setEventFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [loadingEvents, setLoadingEvents] = useState(false);

  const loadEvents = useCallback(
    async (targetPage: number, evType: string, src: string, signal?: AbortSignal) => {
      setLoadingEvents(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: '15',
        });
        if (evType !== 'all') params.set('eventType', evType);
        if (src !== 'all') params.set('source', src);
        const res = await fetch(`/api/admin/brevo-sync?${params.toString()}`, {
          cache: 'no-store',
          signal,
        });
        if (!res.ok) return;
        const json = await res.json();
        if (signal?.aborted) return;
        if (json.dashboard) setData(json.dashboard);
        setEvents(Array.isArray(json.events) ? json.events : []);
        setTotalEvents(Number(json.total || 0));
        setHasNextPage(Boolean(json.hasNextPage));
      } catch (err: unknown) {
        if ((err as { name?: string } | null)?.name === 'AbortError' || signal?.aborted) {
          return;
        }
        setSyncBanner({
          kind: 'err',
          text: 'Could not load Brevo event history (network interrupted or server restarting).',
        });
      } finally {
        if (!signal?.aborted) setLoadingEvents(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!data.migration169Ready) return;
    const controller = new AbortController();
    void loadEvents(page, eventFilter, sourceFilter, controller.signal);
    return () => controller.abort();
  }, [data.migration169Ready, page, eventFilter, sourceFilter, loadEvents]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncBanner(null);
    try {
      const res = await fetch('/api/admin/brevo-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ daysBack: 30 }),
      });
      const json = await res.json();
      if (json.dashboard) setData(json.dashboard);
      if (!res.ok || !json.success) {
        setSyncBanner({
          kind: 'err',
          text: json?.sync?.error || json?.error || 'Brevo sync failed.',
        });
        return;
      }
      setSyncBanner({
        kind: 'ok',
        text: `Synced ${json.sync.daysSynced} daily report(s) and ${json.sync.eventsFetched} transactional event(s) from Brevo API.`,
      });
      await loadEvents(1, eventFilter, sourceFilter);
      setPage(1);
    } catch {
      setSyncBanner({ kind: 'err', text: 'Network error during Brevo sync.' });
    } finally {
      setSyncing(false);
    }
  };

  const t = data.accountWideTotals;
  const brevoKpis = [
    { label: 'Brevo Sent (Req)', value: t.sent },
    { label: 'Delivered', value: t.delivered },
    { label: 'Opened', value: t.opened },
    { label: 'Clicked', value: t.clicked },
    { label: 'Hard Bounced', value: t.hardBounced },
    { label: 'Soft Bounced', value: t.softBounced },
    { label: 'Blocked', value: t.blocked },
    { label: 'Invalid', value: t.invalid },
  ];

  const inputStyle: React.CSSProperties = {
    padding: '5px 9px',
    borderRadius: '6px',
    border: '1px solid var(--border)',
    background: 'var(--bg-input, var(--secondary))',
    color: 'var(--text-primary)',
    fontSize: '12px',
  };

  return (
    <div style={{ borderTop: '1px solid var(--border)', marginTop: '18px', paddingTop: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '7px', color: 'var(--text-primary)' }}>
            <Server size={16} style={{ color: 'var(--primary)' }} />
            Brevo Account-Wide Stats &amp; Real-Time Webhooks
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
            Status: <strong style={{ color: data.syncState.status === 'ok' ? 'var(--primary)' : 'var(--text-primary)' }}>{data.syncState.status}</strong>
            {' · '}Last sync: <strong style={{ color: 'var(--text-primary)' }}>{fmtDualTime(data.syncState.lastSucceededAt)}</strong>
            {data.syncState.accountPlanType ? ` · Plan: ${data.syncState.accountPlanType}` : ''}
            {data.syncState.accountCreditsRemaining !== null ? ` · Account credits: ${data.syncState.accountCreditsRemaining}` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          {!data.apiConfigured && (
            <span style={{ fontSize: '11px', padding: '4px 9px', borderRadius: '999px', border: '1px solid var(--border)', background: 'var(--secondary)', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Set BREVO_API_KEY (server-only)
            </span>
          )}
          {!data.migration169Ready && (
            <span style={{ fontSize: '11px', padding: '4px 9px', borderRadius: '999px', border: '1px solid var(--border)', background: 'var(--secondary)', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Migration 169 pending
            </span>
          )}
          <Button type="button" variant="secondary" disabled={syncing || !data.apiConfigured || !data.migration169Ready} onClick={handleSync} style={{ gap: '6px', padding: '6px 12px', fontSize: '12px' }}>
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing...' : 'Sync Brevo'}
          </Button>
        </div>
      </div>

      {/* Explicit Data Separation & Quota Honesty Warning */}
      <div style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-primary)', fontSize: '11.5px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        <strong style={{ color: 'var(--text-primary)' }}>Strict Data Separation:</strong> Metrics below come from the shared <strong>Brevo account-wide</strong> API/webhooks (UTC dates) and include <strong>Supabase Auth</strong> or other senders using this Brevo account. They are <strong>never added</strong> to Debuggerzz application counters above.
        {data.todayUtcStats ? (
          <span> Brevo API reports <strong>{data.todayUtcStats.requests}</strong> account-wide send(s) today (UTC {data.todayUtcStats.date_utc}).</span>
        ) : (
          <span> Provider today-UTC count is unavailable — do not infer remaining Brevo quota from app counters alone.</span>
        )}
      </div>

      {(syncBanner || data.syncState.lastError) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 12px',
            borderRadius: '8px',
            border: syncBanner?.kind === 'ok' ? '1px solid var(--primary)' : '1px solid var(--border)',
            background: 'var(--secondary)',
            fontSize: '12px',
            color: syncBanner?.kind === 'ok' ? 'var(--primary)' : 'var(--text-secondary)',
          }}
        >
          {syncBanner?.kind === 'ok' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          <span>{syncBanner?.text || data.syncState.lastError}</span>
        </div>
      )}

      {/* Account-wide Brevo KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))', gap: '8px' }}>
        {brevoKpis.map((k) => (
          <div key={k.label} style={{ padding: '10px 11px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-primary)' }}>
            <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 600 }}>{k.label}</div>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '3px', fontVariantNumeric: 'tabular-nums' }}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Source Attribution Breakdown (Webhook + Synced Events) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 155px), 1fr))', gap: '8px' }}>
        {[
          { label: 'Automated Student Events', value: data.sourceBreakdown.automated_student },
          { label: 'Manual / Battle Events', value: data.sourceBreakdown.manual_campaign },
          { label: 'Other App Events', value: data.sourceBreakdown.debuggerzz_app },
          { label: 'Supabase Auth (inferred)', value: data.sourceBreakdown.supabase_auth },
          { label: 'Unattributed Account Traffic', value: data.sourceBreakdown.unattributed },
        ].map((item) => (
          <div key={item.label} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--secondary)', fontSize: '11.5px', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ color: 'var(--text-secondary)' }}>{item.label}</span>
            <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{item.value}</strong>
          </div>
        ))}
      </div>

      {/* Monthly Brevo Summary (UTC) */}
      {data.monthlySummary.length > 0 && (
        <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-primary)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left', minWidth: '460px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
                <th style={{ padding: '8px 10px' }}>Month (UTC)</th>
                <th style={{ padding: '8px 10px' }}>Sent</th>
                <th style={{ padding: '8px 10px' }}>Delivered</th>
                <th style={{ padding: '8px 10px' }}>Opened</th>
                <th style={{ padding: '8px 10px' }}>Clicked</th>
                <th style={{ padding: '8px 10px' }}>Bounces</th>
                <th style={{ padding: '8px 10px' }}>Blocked</th>
              </tr>
            </thead>
            <tbody>
              {data.monthlySummary.map((m) => (
                <tr key={m.monthUtc} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '7px 10px', fontWeight: 700, color: 'var(--text-primary)' }}>{m.monthUtc}</td>
                  <td style={{ padding: '7px 10px', fontVariantNumeric: 'tabular-nums' }}>{m.requests}</td>
                  <td style={{ padding: '7px 10px', fontVariantNumeric: 'tabular-nums', color: 'var(--primary)' }}>{m.delivered}</td>
                  <td style={{ padding: '7px 10px', fontVariantNumeric: 'tabular-nums' }}>{m.opens}</td>
                  <td style={{ padding: '7px 10px', fontVariantNumeric: 'tabular-nums' }}>{m.clicks}</td>
                  <td style={{ padding: '7px 10px', fontVariantNumeric: 'tabular-nums' }}>{m.bounces}</td>
                  <td style={{ padding: '7px 10px', fontVariantNumeric: 'tabular-nums' }}>{m.blocked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Paginated Transactional Event History (Admin-only) */}
      {data.migration169Ready && (
        <div style={{ border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-primary)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '10px 12px', borderBottom: '1px solid var(--border)' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Brevo Transactional Event History ({totalEvents})
            </span>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <select value={eventFilter} onChange={(e) => { setEventFilter(e.target.value); setPage(1); }} style={inputStyle}>
                <option value="all">All events</option>
                <option value="delivered">Delivered</option>
                <option value="opened">Opened</option>
                <option value="clicked">Clicked</option>
                <option value="hard_bounce">Hard bounce</option>
                <option value="soft_bounce">Soft bounce</option>
                <option value="blocked">Blocked</option>
                <option value="spam">Spam</option>
                <option value="invalid_email">Invalid</option>
                <option value="error">Error</option>
              </select>
              <select value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }} style={inputStyle}>
                <option value="all">All sources</option>
                <option value="automated_student">Automated student</option>
                <option value="manual_campaign">Manual / Battle</option>
                <option value="debuggerzz_app">Other app</option>
                <option value="supabase_auth">Supabase Auth (inferred)</option>
                <option value="unattributed">Unattributed</option>
              </select>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', textAlign: 'left', minWidth: '580px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: '7px 10px' }}>Event</th>
                  <th style={{ padding: '7px 10px' }}>Recipient</th>
                  <th style={{ padding: '7px 10px' }}>Source</th>
                  <th style={{ padding: '7px 10px' }}>Ingest</th>
                  <th style={{ padding: '7px 10px' }}>Time (IST / UTC)</th>
                </tr>
              </thead>
              <tbody>
                {loadingEvents ? (
                  <tr><td colSpan={5} style={{ padding: '12px', color: 'var(--text-secondary)' }}>Loading events...</td></tr>
                ) : events.length === 0 ? (
                  <tr><td colSpan={5} style={{ padding: '12px', color: 'var(--text-secondary)' }}>No Brevo webhook/API events stored yet.</td></tr>
                ) : (
                  events.map((ev) => (
                    <tr key={ev.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '7px 10px', fontWeight: 700, color: ev.event_type === 'delivered' ? 'var(--primary)' : ev.event_type === 'hard_bounce' || ev.event_type === 'blocked' ? 'var(--destructive)' : 'var(--text-primary)' }}>
                        {ev.event_type}
                      </td>
                      <td style={{ padding: '7px 10px', color: 'var(--text-primary)' }}>{ev.recipient_email}</td>
                      <td style={{ padding: '7px 10px', color: 'var(--text-secondary)' }}>{ev.source_attribution}</td>
                      <td style={{ padding: '7px 10px', color: 'var(--text-secondary)' }}>{ev.ingest_source}</td>
                      <td style={{ padding: '7px 10px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{fmtDualTime(ev.occurred_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
            <span>Page {page}</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} style={{ ...inputStyle, cursor: page <= 1 ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <ChevronLeft size={13} /> Prev
              </button>
              <button type="button" disabled={!hasNextPage} onClick={() => setPage((p) => p + 1)} style={{ ...inputStyle, cursor: !hasNextPage ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                Next <ChevronRight size={13} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

