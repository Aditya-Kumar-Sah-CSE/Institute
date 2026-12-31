'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnalyticsRangePreset,
  EmailTemplatePreviewItem,
  RecipientAnalyticsRow,
  UnifiedEmailAnalyticsPayload,
} from '@/lib/email/analyticsDashboard';
import { withHiddenPreviewScrollbars } from '@/lib/email/sanitize';
import EmailAnalyticsCharts from './EmailAnalyticsCharts';
import BrevoAnalyticsSection from './BrevoAnalyticsSection';
import {
  Mail,
  Send,
  CheckCircle2,
  Eye,
  MousePointerClick,
  AlertTriangle,
  ShieldAlert,
  Clock,
  CalendarClock,
  BellOff,
  RotateCcw,
  RefreshCw,
  Gauge,
  Info,
  Layers,
  Monitor,
  Smartphone,
  X,
  Users,
  Search,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  FileCode2,
  FlaskConical,
} from 'lucide-react';

const KPI_ICONS: Record<string, typeof Mail> = {
  total_sent: Send,
  delivered: CheckCircle2,
  opened: Eye,
  clicked: MousePointerClick,
  failed: AlertTriangle,
  bounced: ShieldAlert,
  pending: Clock,
  scheduled: CalendarClock,
  unsubscribed: BellOff,
  retried: RotateCcw,
};

function fmtIstDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d)} IST`;
}

function statusPillStyle(status: string): React.CSSProperties {
  const s = status.toLowerCase();
  if (s === 'queued' || s === 'scheduled' || s === 'delivered' || s === 'ok' || s === 'opened' || s === 'clicked') {
    return { background: 'var(--success-subtle)', border: '1px solid var(--success-border)', color: 'var(--success)' };
  }
  if (s === 'sent' || s === 'completed' || s === 'accepted_smtp' || s === 'active') {
    return { background: 'var(--subtle-green)', border: '1px solid var(--subtle-green-border)', color: 'var(--primary)' };
  }
  if (s === 'failed' || s === 'bounced' || s === 'blocked' || s === 'error' || s === 'permanent_failed') {
    return { background: 'var(--destructive-subtle)', border: '1px solid var(--destructive-border)', color: 'var(--destructive)' };
  }
  return { background: 'var(--secondary)', border: '1px solid var(--border)', color: 'var(--text-secondary)' };
}

export default function EmailAnalyticsDashboard({
  initial,
}: {
  initial: UnifiedEmailAnalyticsPayload;
}) {
  const [data, setData] = useState<UnifiedEmailAnalyticsPayload>(initial);
  const [preset, setPreset] = useState<AnalyticsRangePreset>(initial.range.preset);
  const [customStart, setCustomStart] = useState(initial.range.startIst);
  const [customEnd, setCustomEnd] = useState(initial.range.endIst);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openTooltipKey, setOpenTooltipKey] = useState<string | null>(null);
  const overviewAbortRef = useRef<AbortController | null>(null);

  // Lazy-loaded Email Templates & Previews state
  const [previewsOpen, setPreviewsOpen] = useState(false);
  const [previewsLoaded, setPreviewsLoaded] = useState(false);
  const [previewsLoading, setPreviewsLoading] = useState(false);
  const [previewsError, setPreviewsError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<EmailTemplatePreviewItem[]>([]);
  const [activePreview, setActivePreview] = useState<EmailTemplatePreviewItem | null>(null);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');

  // Lazy-loaded Recipient Details state
  const [recipientsOpen, setRecipientsOpen] = useState(false);
  const [recipientsLoaded, setRecipientsLoaded] = useState(false);
  const [recipientsLoading, setRecipientsLoading] = useState(false);
  const [recipientsError, setRecipientsError] = useState<string | null>(null);
  const [recipientRows, setRecipientRows] = useState<RecipientAnalyticsRow[]>([]);
  const [recipientTotal, setRecipientTotal] = useState(0);
  const [recipientPage, setRecipientPage] = useState(1);
  const [recipientHasNext, setRecipientHasNext] = useState(false);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [recipientStatus, setRecipientStatus] = useState('all');
  const [recipientCampaign, setRecipientCampaign] = useState('all');
  const [availableCampaigns, setAvailableCampaigns] = useState<string[]>([]);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [showLegacyBrevoSection, setShowLegacyBrevoSection] = useState(false);

  const fetchOverview = useCallback(
    async (opts: { range: AnalyticsRangePreset; start?: string; end?: string; refresh?: boolean }) => {
      overviewAbortRef.current?.abort();
      const ctrl = new AbortController();
      overviewAbortRef.current = ctrl;
      setLoading(true);
      setErrorMsg(null);
      try {
        const sp = new URLSearchParams({ view: 'overview', range: opts.range });
        if (opts.range === 'custom' && opts.start && opts.end) {
          sp.set('start', opts.start);
          sp.set('end', opts.end);
        }
        if (opts.refresh) sp.set('refresh', '1');
        const res = await fetch(`/api/admin/email-analytics?${sp.toString()}`, {
          cache: 'no-store',
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const j = await res.json().catch(() => null);
          throw new Error(j?.error || `HTTP ${res.status}`);
        }
        const json = await res.json();
        if (!ctrl.signal.aborted && json?.data) {
          setData(json.data);
        }
      } catch (err: unknown) {
        if ((err as { name?: string } | null)?.name === 'AbortError' || ctrl.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to refresh email analytics.');
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    []
  );

  const loadPreviews = useCallback(async (forceRefresh = false) => {
    setPreviewsLoading(true);
    setPreviewsError(null);
    try {
      const sp = new URLSearchParams({ view: 'previews' });
      if (forceRefresh) sp.set('refresh', '1');
      const res = await fetch(`/api/admin/email-analytics?${sp.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setPreviews(Array.isArray(json?.data?.previews) ? json.data.previews : []);
      setPreviewsLoaded(true);
    } catch (err: unknown) {
      setPreviewsError(err instanceof Error ? err.message : 'Could not load template previews.');
    } finally {
      setPreviewsLoading(false);
    }
  }, []);

  const loadRecipients = useCallback(
    async (pageNum: number, search: string, status: string, campaign: string) => {
      setRecipientsLoading(true);
      setRecipientsError(null);
      try {
        const sp = new URLSearchParams({
          view: 'recipients',
          page: String(pageNum),
          pageSize: '15',
        });
        if (search.trim()) sp.set('search', search.trim());
        if (status !== 'all') sp.set('status', status);
        if (campaign !== 'all') sp.set('campaign', campaign);
        sp.set('start', data.range.startIst);
        sp.set('end', data.range.endIst);
        const res = await fetch(`/api/admin/email-analytics?${sp.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        setRecipientRows(Array.isArray(json?.data?.rows) ? json.data.rows : []);
        setRecipientTotal(Number(json?.data?.total || 0));
        setRecipientHasNext(Boolean(json?.data?.hasNextPage));
        setAvailableCampaigns(Array.isArray(json?.data?.availableCampaigns) ? json.data.availableCampaigns : []);
        setRecipientsLoaded(true);
      } catch (err: unknown) {
        setRecipientsError(err instanceof Error ? err.message : 'Could not load recipient details.');
      } finally {
        setRecipientsLoading(false);
      }
    },
    [data.range.startIst, data.range.endIst]
  );

  useEffect(() => {
    return () => overviewAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!activePreview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePreview(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePreview]);

  const handleRangeChange = (next: AnalyticsRangePreset) => {
    setPreset(next);
    if (next !== 'custom') {
      void fetchOverview({ range: next });
    }
  };

  const handleApplyCustom = () => {
    if (!customStart || !customEnd) return;
    setPreset('custom');
    void fetchOverview({ range: 'custom', start: customStart, end: customEnd });
  };

  const togglePreviewsSection = () => {
    const next = !previewsOpen;
    setPreviewsOpen(next);
    if (next && !previewsLoaded) void loadPreviews(false);
  };

  const toggleRecipientsSection = () => {
    const next = !recipientsOpen;
    setRecipientsOpen(next);
    if (next && !recipientsLoaded) {
      void loadRecipients(1, recipientSearch, recipientStatus, recipientCampaign);
    }
  };

  const q = data.quota;
  const appQuotaPct = q.appDailyCap > 0 ? Math.min(100, Math.round((q.appSentTodayIst / q.appDailyCap) * 100)) : 0;
  const brevoUsedEst =
    q.brevoCreditsRemainingActual !== null
      ? Math.max(0, q.brevoFreePoolLimit - q.brevoCreditsRemainingActual)
      : null;
  const brevoBarPct =
    brevoUsedEst !== null ? Math.min(100, Math.round((brevoUsedEst / q.brevoFreePoolLimit) * 100)) : 0;

  const controlInputStyle: React.CSSProperties = {
    padding: '6px 10px',
    borderRadius: '7px',
    border: '1px solid var(--border)',
    background: 'var(--bg-primary)',
    color: 'var(--text-primary)',
    fontSize: '12px',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header + Date Filters + Refresh */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Mail size={20} style={{ color: '#22c55e', flexShrink: 0 }} />
            <span>Email Analytics &amp; Quota Dashboard</span>
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '11.5px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span>Admin / Developer only</span>
            <span>·</span>
            <span>Range: <strong style={{ color: 'var(--text-primary)' }}>{data.range.label}</strong></span>
            <span>·</span>
            <span>Last synced: <strong style={{ color: 'var(--text-primary)' }}>{fmtIstDateTime(data.generatedAt)}</strong></span>
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
          <span style={{ ...statusPillStyle(data.sourcesHealth.supabase === 'ok' ? 'ok' : 'error'), fontSize: '10.5px', fontWeight: 700, padding: '3px 8px', borderRadius: '999px' }}>
            Supabase: {data.sourcesHealth.supabase.toUpperCase()}
          </span>
          <span style={{ ...statusPillStyle(data.sourcesHealth.brevoApi === 'ok' ? 'ok' : data.sourcesHealth.brevoApi === 'partial' ? 'sent' : 'error'), fontSize: '10.5px', fontWeight: 700, padding: '3px 8px', borderRadius: '999px' }}>
            Brevo API: {data.sourcesHealth.brevoApi.toUpperCase()}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchOverview({ range: preset, start: customStart, end: customEnd, refresh: true })}
            style={{
              ...controlInputStyle,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontWeight: 700,
              cursor: loading ? 'wait' : 'pointer',
              borderColor: 'rgba(34,197,94,0.45)',
            }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} style={{ color: '#22c55e' }} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
          {(
            [
              { id: 'today', label: 'Today (IST)' },
              { id: '7d', label: 'Last 7 days' },
              { id: '30d', label: 'Last 30 days' },
              { id: 'custom', label: 'Custom' },
            ] as Array<{ id: AnalyticsRangePreset; label: string }>
          ).map((item) => {
            const active = preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleRangeChange(item.id)}
                style={{
                  padding: '5px 11px',
                  borderRadius: '7px',
                  fontSize: '11.5px',
                  fontWeight: active ? 800 : 600,
                  border: active ? '1px solid #22c55e' : '1px solid var(--border)',
                  background: active ? 'rgba(34, 197, 94, 0.14)' : 'var(--secondary)',
                  color: active ? '#22c55e' : 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {preset === 'custom' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
            <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} style={controlInputStyle} aria-label="Start date" />
            <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>to</span>
            <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} style={controlInputStyle} aria-label="End date" />
            <button type="button" onClick={handleApplyCustom} style={{ ...controlInputStyle, background: 'var(--primary)', borderColor: 'var(--primary)', color: 'var(--primary-foreground)', fontWeight: 700, cursor: 'pointer' }}>
              Apply
            </button>
          </div>
        )}

        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          Enrolled learners: <strong style={{ color: 'var(--primary)', fontVariantNumeric: 'tabular-nums' }}>{data.enrolledLearners}</strong> · Suppressed: <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{data.suppressedCount}</strong>
        </div>
      </div>

      {/* Partial Source Error Notices */}
      {(errorMsg || data.sourcesHealth.brevoErrors.length > 0) && (
        <div style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--destructive-border)', background: 'var(--destructive-subtle)', fontSize: '11.5px', color: 'var(--destructive)', display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          <div>
            {errorMsg ? <div>{errorMsg}</div> : null}
            {data.sourcesHealth.brevoErrors.length > 0 ? (
              <div>Brevo partial warning (app metrics remain unaffected): {data.sourcesHealth.brevoErrors.join(' · ')}</div>
            ) : null}
          </div>
        </div>
      )}

      {/* Dual Quota Card (App 240/day IST vs Brevo 300/day UTC) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '10px' }}>
        <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '12px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Gauge size={14} style={{ color: '#22c55e' }} />
              App Daily Safety Quota (IST)
            </span>
            <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-secondary)' }}>Supabase counter</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '6px', fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {q.appSentTodayIst} <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>/ {q.appDailyCap}</span>
            </span>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#22c55e' }}>
              {q.appRemainingToday} remaining
            </span>
          </div>
          <div style={{ height: '6px', borderRadius: '999px', background: 'var(--secondary)', overflow: 'hidden', marginTop: '8px' }}>
            <div style={{ width: `${appQuotaPct}%`, height: '100%', background: appQuotaPct >= 90 ? '#dc2626' : '#15803d', borderRadius: '999px' }} />
          </div>
          <p style={{ margin: '7px 0 0 0', fontSize: '10.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            Scheduled tomorrow (IST): <strong style={{ color: 'var(--text-primary)' }}>{q.scheduledTomorrowIstEstimate}</strong> (includes Brevo queued + DB pending).
          </p>
        </div>

        <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '12px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Layers size={14} style={{ color: '#22c55e' }} />
              Brevo Free Shared Pool (UTC {q.todayUtcKey})
            </span>
            <span style={{ fontSize: '10px', fontWeight: 600, color: q.brevoCreditsRemainingActual !== null ? '#22c55e' : 'var(--text-secondary)' }}>
              {q.brevoCreditsRemainingActual !== null ? 'Actual /account API' : 'Estimated only'}
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '6px', fontVariantNumeric: 'tabular-nums', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {q.brevoCreditsRemainingActual !== null ? q.brevoCreditsRemainingActual : '—'}
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}> / {q.brevoFreePoolLimit} credits left</span>
            </span>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: q.estimatedHeadroomAfterScheduled !== null && q.estimatedHeadroomAfterScheduled < 40 ? 'var(--destructive)' : 'var(--primary)' }}>
              {q.estimatedHeadroomAfterScheduled !== null ? `Est. ${q.estimatedHeadroomAfterScheduled} after queued` : 'Unavailable'}
            </span>
          </div>
          <div style={{ height: '6px', borderRadius: '999px', background: 'var(--secondary)', overflow: 'hidden', marginTop: '8px' }}>
            {brevoUsedEst !== null && (
              <div style={{ width: `${brevoBarPct}%`, height: '100%', background: '#22c55e', borderRadius: '999px' }} />
            )}
          </div>
          <p style={{ margin: '7px 0 0 0', fontSize: '10.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            Scheduled today UTC: <strong style={{ color: 'var(--text-primary)' }}>{q.scheduledTodayUtcEstimate}</strong> · Resets: <strong style={{ color: 'var(--text-primary)' }}>{q.utcResetLabelIst}</strong>.
          </p>
        </div>
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '-8px', lineHeight: 1.45 }}>
        {q.authEmailsNote}
      </div>

      {/* 10 Balanced KPI Cards (5×2 on desktop, 2×5 on mobile — zero orphan row!) */}
      <style>{`
        .ea-kpi-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
        @media (max-width: 1100px) { .ea-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
        @media (max-width: 640px) { .ea-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @keyframes eaPulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 0.85; } }
        .ea-skel { background: var(--secondary); border-radius: 6px; animation: eaPulse 1.4s ease-in-out infinite; }
      `}</style>

      <div className="ea-kpi-grid" style={{ opacity: loading ? 0.7 : 1, transition: 'opacity 150ms ease' }}>
        {data.kpis.map((m) => {
          const Icon = KPI_ICONS[m.key] || Mail;
          const isNegative = (m.key === 'failed' || m.key === 'bounced') && (m.value ?? 0) > 0;
          const valColor = isNegative ? 'var(--destructive)' : m.key === 'delivered' || m.key === 'total_sent' || m.key === 'scheduled' ? 'var(--primary)' : 'var(--text-primary)';
          const deltaStr =
            m.delta === null
              ? null
              : `${m.delta >= 0 ? '+' : ''}${m.delta} vs prev`;
          const tooltipOpen = openTooltipKey === m.key;

          return (
            <div
              key={m.key}
              style={{
                position: 'relative',
                padding: '11px 12px',
                borderRadius: '10px',
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '4px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {m.label}
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                  <button
                    type="button"
                    aria-label={`Info: ${m.label}`}
                    title={m.tooltip}
                    onClick={() => setOpenTooltipKey(tooltipOpen ? null : m.key)}
                    style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-secondary)', display: 'inline-flex' }}
                  >
                    <Info size={12} />
                  </button>
                  <Icon size={13} style={{ color: isNegative ? 'var(--destructive)' : 'var(--primary)' }} />
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                {m.trackingAvailable && m.value !== null ? (
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: valColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                    {m.value}
                  </span>
                ) : (
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', lineHeight: 1.2 }}>
                    Tracking unavailable
                  </span>
                )}
                {m.trackingAvailable && m.secondaryValue !== null && m.secondaryValue !== undefined && (
                  <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                    / {m.secondaryValue} {m.secondaryLabel}
                  </span>
                )}
                {m.trackingAvailable && (m.secondaryValue === null || m.secondaryValue === undefined) && m.secondaryLabel && (
                  <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>{m.secondaryLabel}</span>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', flexWrap: 'wrap', fontSize: '10px', color: 'var(--text-secondary)' }}>
                <span>
                  {m.pct !== null ? `${m.pct}% ${m.pctLabel || ''}` : m.pctLabel || m.sourceLabel}
                </span>
                {deltaStr && (
                  <span style={{ fontWeight: 700, color: m.delta === 0 ? 'var(--text-secondary)' : '#22c55e', fontVariantNumeric: 'tabular-nums' }}>
                    {deltaStr}
                  </span>
                )}
              </div>

              <div style={{ fontSize: '9.5px', color: 'var(--text-secondary)', opacity: 0.85, borderTop: '1px solid var(--border)', paddingTop: '4px', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Source: {m.sourceLabel}
              </div>

              {tooltipOpen && (
                <div style={{ marginTop: '4px', padding: '6px 8px', borderRadius: '6px', background: 'var(--bg-primary)', border: '1px solid #22c55e', fontSize: '10.5px', color: 'var(--text-primary)', lineHeight: 1.4 }}>
                  {m.tooltip}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Charts Section */}
      <EmailAnalyticsCharts
        dailyUsage={data.charts.dailyUsage}
        hasAnyDailyData={data.charts.hasAnyDailyData}
        funnel={data.charts.funnel}
        campaignComparison={data.charts.campaignComparison}
        categories={data.charts.categories}
        totalCategoryLogs={data.charts.totalCategoryLogs}
      />

      {/* Native Brevo Campaigns & Reconciliation Table */}
      <div style={{ border: '1px solid var(--border)', borderRadius: '10px', background: 'var(--bg-primary)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '11px 14px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
            <Send size={14} style={{ color: '#22c55e' }} />
            Native Brevo Campaigns &amp; Reconciled Schedules ({data.campaigns.length})
          </div>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
            Reconciled by Brevo ID · {data.supersededCampaignsCount > 0 ? `${data.supersededCampaignsCount} superseded SMTP schedule(s) hidden to prevent double-counting` : 'No duplicate schedules'}
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', textAlign: 'left', minWidth: '820px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-secondary)', background: 'var(--secondary)' }}>
                <th style={{ padding: '8px 10px' }}>Campaign</th>
                <th style={{ padding: '8px 10px' }}>Subject &amp; Sender</th>
                <th style={{ padding: '8px 10px' }}>Recipients</th>
                <th style={{ padding: '8px 10px' }}>Scheduled (IST)</th>
                <th style={{ padding: '8px 10px' }}>Status</th>
                <th style={{ padding: '8px 10px' }}>Sent / Deliv</th>
                <th style={{ padding: '8px 10px' }}>Opens / Clicks</th>
                <th style={{ padding: '8px 10px' }}>Bounces</th>
                <th style={{ padding: '8px 10px' }}>Created (IST)</th>
              </tr>
            </thead>
            <tbody>
              {data.campaigns.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: '16px', color: 'var(--text-secondary)', textAlign: 'center' }}>
                    No Brevo or application campaigns found.
                  </td>
                </tr>
              ) : (
                data.campaigns.map((c) => (
                  <tr key={c.key} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '9px 10px', verticalAlign: 'top' }}>
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{c.name}</div>
                      <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {c.brevoCampaignId !== null ? `Brevo ID: ${c.brevoCampaignId}` : 'App SMTP'} · {c.type}
                      </div>
                    </td>
                    <td style={{ padding: '9px 10px', verticalAlign: 'top', maxWidth: '240px' }}>
                      <div style={{ color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.subject}>
                        {c.subject}
                      </div>
                      <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '2px' }}>{c.sender || '—'}</div>
                    </td>
                    <td style={{ padding: '9px 10px', fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', verticalAlign: 'top' }}>
                      {c.recipientCount ?? '—'}
                    </td>
                    <td style={{ padding: '9px 10px', color: 'var(--text-primary)', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                      {c.scheduledAtIstLabel || '—'}
                    </td>
                    <td style={{ padding: '9px 10px', verticalAlign: 'top' }}>
                      <span style={{ ...statusPillStyle(c.status), fontSize: '10px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', textTransform: 'uppercase' }}>
                        {c.status}
                      </span>
                    </td>
                    <td style={{ padding: '9px 10px', fontVariantNumeric: 'tabular-nums', verticalAlign: 'top', color: 'var(--text-primary)' }}>
                      {c.trackingAvailable ? `${c.sent} / ${c.delivered ?? '—'}` : `${c.sent} / —`}
                    </td>
                    <td style={{ padding: '9px 10px', fontVariantNumeric: 'tabular-nums', verticalAlign: 'top', color: 'var(--text-secondary)' }}>
                      {c.trackingAvailable ? `${c.uniqueOpens ?? 0} (${c.opens ?? 0}) / ${c.uniqueClicks ?? 0}` : 'Pending send'}
                    </td>
                    <td style={{ padding: '9px 10px', fontVariantNumeric: 'tabular-nums', verticalAlign: 'top', color: (c.failed ?? 0) > 0 ? 'var(--destructive)' : 'var(--text-secondary)' }}>
                      {c.trackingAvailable ? `${c.hardBounces ?? 0}H · ${c.softBounces ?? 0}S` : '—'}
                    </td>
                    <td style={{ padding: '9px 10px', color: 'var(--text-secondary)', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                      {c.createdAtIstLabel || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Email Templates & Previews (lazy-loaded on expand!) */}
      <div style={{ border: '1px solid var(--border)', borderRadius: '10px', background: 'var(--bg-primary)', overflow: 'hidden' }}>
        <button
          type="button"
          onClick={togglePreviewsSection}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 14px',
            background: 'var(--secondary)',
            border: 'none',
            color: 'var(--text-primary)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '13px', fontWeight: 800 }}>
            <FileCode2 size={15} style={{ color: '#22c55e' }} />
            Email Templates &amp; Previews
            <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
              (Live Brevo HTML + Sample Delivery Status)
            </span>
          </span>
          {previewsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {previewsOpen && (
          <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {data.samples.length > 0 && (
              <div style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--secondary)' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                  <FlaskConical size={13} style={{ color: '#22c55e' }} />
                  Recent Sample / Test Email Deliveries (from Brevo events)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {data.samples.slice(0, 5).map((s) => (
                    <div key={s.messageId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '11px', padding: '6px 8px', borderRadius: '6px', background: 'var(--bg-primary)', border: '1px solid var(--border)' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', background: 'rgba(34,197,94,0.14)', color: '#22c55e', marginRight: '6px' }}>SAMPLE</span>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{s.subject}</span>
                        <span style={{ color: 'var(--text-secondary)', marginLeft: '6px' }}>({s.recipientMasked})</span>
                      </div>
                      <div style={{ display: 'flex', gap: '5px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {s.delivered && <span style={{ ...statusPillStyle('delivered'), fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px' }}>Delivered</span>}
                        {s.opened && <span style={{ ...statusPillStyle('opened'), fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px' }}>Opened</span>}
                        {s.clicked && <span style={{ ...statusPillStyle('clicked'), fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px' }}>Clicked</span>}
                        {s.bounced && <span style={{ ...statusPillStyle('bounced'), fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px' }}>Bounced</span>}
                        {!s.delivered && !s.bounced && <span style={{ ...statusPillStyle('pending'), fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px' }}>{s.lastEventType}</span>}
                        <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>{fmtIstDateTime(s.lastEventAtIso)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {previewsError && (
              <div style={{ fontSize: '12px', color: 'var(--destructive)', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--destructive-border)', background: 'var(--destructive-subtle)' }}>
                {previewsError}
              </div>
            )}

            {previewsLoading ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '10px' }}>
                {[1, 2, 3].map((k) => (
                  <div key={k} className="ea-skel" style={{ height: '120px' }} />
                ))}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap: '10px' }}>
                {previews.map((p) => (
                  <div key={p.id} style={{ padding: '12px', borderRadius: '9px', border: '1px solid var(--border)', background: 'var(--secondary)', display: 'flex', flexDirection: 'column', gap: '6px', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <strong style={{ fontSize: '12.5px', color: 'var(--text-primary)' }}>{p.title}</strong>
                        <span style={{ ...statusPillStyle(p.status), fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', textTransform: 'uppercase' }}>{p.status}</span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{p.subtitle}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-primary)' }}><strong>Subject:</strong> {p.subject}</div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>Sender: {p.sender}</div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>Updated: {fmtIstDateTime(p.lastUpdatedIso)} · {p.sourceLabel}</div>
                      {p.error && <div style={{ fontSize: '10.5px', color: 'var(--destructive)' }}>{p.error}</div>}
                    </div>
                    <button
                      type="button"
                      disabled={!p.html}
                      onClick={() => { setActivePreview(p); setPreviewViewport('desktop'); }}
                      style={{
                        marginTop: '6px',
                        padding: '7px 10px',
                        borderRadius: '7px',
                        border: '1px solid #22c55e',
                        background: p.html ? 'rgba(34,197,94,0.14)' : 'var(--bg-primary)',
                        color: p.html ? '#22c55e' : 'var(--text-secondary)',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: p.html ? 'pointer' : 'not-allowed',
                      }}
                    >
                      {p.html ? 'Open Desktop / Mobile Preview' : 'Preview unavailable'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recipient Details (lazy-loaded on expand!) */}
      <div style={{ border: '1px solid var(--border)', borderRadius: '10px', background: 'var(--bg-primary)', overflow: 'hidden' }}>
        <button
          type="button"
          onClick={toggleRecipientsSection}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 14px',
            background: 'var(--secondary)',
            border: 'none',
            color: 'var(--text-primary)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '13px', fontWeight: 800 }}>
            <Users size={15} style={{ color: '#22c55e' }} />
            Recipient Delivery Details
            <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
              (Masked by default · Admin/Dev reveal · Lazy-loaded)
            </span>
          </span>
          {recipientsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {recipientsOpen && (
          <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 0 }}>
                <Search size={13} style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  placeholder="Search email..."
                  value={recipientSearch}
                  onChange={(e) => setRecipientSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setRecipientPage(1);
                      void loadRecipients(1, recipientSearch, recipientStatus, recipientCampaign);
                    }
                  }}
                  style={{ ...controlInputStyle, width: '100%', paddingLeft: '28px', boxSizing: 'border-box' }}
                />
              </div>
              <select
                value={recipientStatus}
                onChange={(e) => {
                  const v = e.target.value;
                  setRecipientStatus(v);
                  setRecipientPage(1);
                  void loadRecipients(1, recipientSearch, v, recipientCampaign);
                }}
                style={controlInputStyle}
              >
                <option value="all">All statuses</option>
                <option value="sent">Accepted (SMTP)</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
                <option value="skipped">Skipped</option>
                <option value="suppressed">Suppressed</option>
              </select>
              <select
                value={recipientCampaign}
                onChange={(e) => {
                  const v = e.target.value;
                  setRecipientCampaign(v);
                  setRecipientPage(1);
                  void loadRecipients(1, recipientSearch, recipientStatus, v);
                }}
                style={controlInputStyle}
              >
                <option value="all">All categories</option>
                {availableCampaigns.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setRecipientPage(1);
                  void loadRecipients(1, recipientSearch, recipientStatus, recipientCampaign);
                }}
                style={{ ...controlInputStyle, borderColor: '#22c55e', color: '#22c55e', fontWeight: 700, cursor: 'pointer' }}
              >
                Apply
              </button>
            </div>

            {recipientsError && (
              <div style={{ fontSize: '11.5px', color: 'var(--destructive)' }}>{recipientsError}</div>
            )}

            <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: '8px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', textAlign: 'left', minWidth: '680px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--secondary)', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: '8px 10px' }}>Recipient</th>
                    <th style={{ padding: '8px 10px' }}>Campaign / Category</th>
                    <th style={{ padding: '8px 10px' }}>Sent Time (IST)</th>
                    <th style={{ padding: '8px 10px' }}>Delivery</th>
                    <th style={{ padding: '8px 10px' }}>Open</th>
                    <th style={{ padding: '8px 10px' }}>Click</th>
                    <th style={{ padding: '8px 10px' }}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {recipientsLoading ? (
                    <tr><td colSpan={7} style={{ padding: '16px', color: 'var(--text-secondary)', textAlign: 'center' }}>Loading recipients...</td></tr>
                  ) : recipientRows.length === 0 ? (
                    <tr><td colSpan={7} style={{ padding: '16px', color: 'var(--text-secondary)', textAlign: 'center' }}>No matching recipient records in this range.</td></tr>
                  ) : (
                    recipientRows.map((row) => {
                      const revealed = Boolean(revealedIds[row.id]);
                      return (
                        <tr key={row.id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>
                            <span style={{ marginRight: '6px' }}>{revealed ? row.fullEmail : row.maskedEmail}</span>
                            <button
                              type="button"
                              aria-label={revealed ? 'Mask email' : 'Reveal email'}
                              onClick={() => setRevealedIds((m) => ({ ...m, [row.id]: !m[row.id] }))}
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, verticalAlign: 'middle' }}
                            >
                              {revealed ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                          </td>
                          <td style={{ padding: '7px 10px', color: 'var(--text-secondary)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{row.category}</strong>
                          </td>
                          <td style={{ padding: '7px 10px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {row.sentAt ? fmtIstDateTime(row.sentAt) : row.scheduledDateIst}
                          </td>
                          <td style={{ padding: '7px 10px' }}>
                            <span style={{ ...statusPillStyle(row.deliveryStatus), fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', textTransform: 'uppercase' }}>
                              {row.deliveryStatus === 'accepted_smtp' ? 'SMTP Accepted' : row.deliveryStatus}
                            </span>
                          </td>
                          <td style={{ padding: '7px 10px', color: row.openStatus === 'opened' ? '#22c55e' : 'var(--text-secondary)' }}>
                            {row.openStatus === 'opened' ? 'Opened' : row.openStatus === 'not_tracked' ? 'Untracked' : '—'}
                          </td>
                          <td style={{ padding: '7px 10px', color: row.clickStatus === 'clicked' ? '#22c55e' : 'var(--text-secondary)' }}>
                            {row.clickStatus === 'clicked' ? 'Clicked' : row.clickStatus === 'not_tracked' ? 'Untracked' : '—'}
                          </td>
                          <td style={{ padding: '7px 10px', color: 'var(--text-secondary)', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.reason || ''}>
                            {row.reason || '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
              <span>{recipientTotal} record(s) · Page {recipientPage}</span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  disabled={recipientPage <= 1 || recipientsLoading}
                  onClick={() => {
                    const p = Math.max(1, recipientPage - 1);
                    setRecipientPage(p);
                    void loadRecipients(p, recipientSearch, recipientStatus, recipientCampaign);
                  }}
                  style={{ ...controlInputStyle, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: recipientPage <= 1 ? 'not-allowed' : 'pointer' }}
                >
                  <ChevronLeft size={13} /> Prev
                </button>
                <button
                  type="button"
                  disabled={!recipientHasNext || recipientsLoading}
                  onClick={() => {
                    const p = recipientPage + 1;
                    setRecipientPage(p);
                    void loadRecipients(p, recipientSearch, recipientStatus, recipientCampaign);
                  }}
                  style={{ ...controlInputStyle, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: !recipientHasNext ? 'not-allowed' : 'pointer' }}
                >
                  Next <ChevronRight size={13} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* External Platform Sync Status (preserved) */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
          <RefreshCw size={13} /> External Platform Sync Status
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '8px' }}>
          {data.platformSync.map((p) => (
            <div key={p.platform} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-primary)', border: '1px solid var(--border)', fontSize: '12px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{p.platform}</strong>
              <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                <span style={{ color: '#22c55e' }}>{p.ok} ok</span>
                {p.rateLimited > 0 ? ` · ${p.rateLimited} 429` : ''}
                {p.error > 0 ? <span style={{ color: 'var(--destructive)' }}>{` · ${p.error} err`}</span> : ''}
                {p.pending > 0 ? ` · ${p.pending} idle` : ''}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Collapsible Brevo Sync & Raw Webhook Event History (preserves existing component) */}
      <div style={{ border: '1px solid var(--border)', borderRadius: '10px', background: 'var(--bg-primary)', overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setShowLegacyBrevoSection((v) => !v)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '11px 14px',
            background: 'var(--secondary)',
            border: 'none',
            color: 'var(--text-primary)',
            cursor: 'pointer',
            fontSize: '12.5px',
            fontWeight: 700,
          }}
        >
          <span>Brevo Account-Wide Sync &amp; Webhook Event Log</span>
          {showLegacyBrevoSection ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
        {showLegacyBrevoSection && (
          <div style={{ padding: '0 14px 14px 14px' }}>
            <BrevoAnalyticsSection initial={data.brevo} />
          </div>
        )}
      </div>

      {/* Sandboxed Email Preview Modal */}
      {activePreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview: ${activePreview.title}`}
          onClick={() => setActivePreview(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(0,0,0,0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '780px',
              maxHeight: '90vh',
              background: 'var(--bg-modal)',
              border: '1px solid var(--border-strong)',
              borderRadius: '12px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: '12px 16px', borderBottom: '1px solid var(--border)', background: 'var(--card)' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--text-primary)' }}>{activePreview.title}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                  Subject: {activePreview.subject} · {activePreview.sender}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  style={{
                    padding: '5px 9px',
                    borderRadius: '6px',
                    border: previewViewport === 'desktop' ? '1px solid var(--primary)' : '1px solid var(--border)',
                    background: previewViewport === 'desktop' ? 'var(--subtle-green)' : 'var(--secondary)',
                    color: previewViewport === 'desktop' ? 'var(--primary)' : 'var(--text-secondary)',
                    fontSize: '11px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer',
                  }}
                >
                  <Monitor size={12} /> Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  style={{
                    padding: '5px 9px',
                    borderRadius: '6px',
                    border: previewViewport === 'mobile' ? '1px solid var(--primary)' : '1px solid var(--border)',
                    background: previewViewport === 'mobile' ? 'var(--subtle-green)' : 'var(--secondary)',
                    color: previewViewport === 'mobile' ? 'var(--primary)' : 'var(--text-secondary)',
                    fontSize: '11px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer',
                  }}
                >
                  <Smartphone size={12} /> 375px
                </button>
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setActivePreview(null)}
                  style={{ padding: '5px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--secondary)', color: 'var(--text-primary)', cursor: 'pointer', display: 'inline-flex' }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="no-scrollbar" style={{ flex: 1, overflow: 'auto', background: 'var(--bg-primary)', padding: '16px', display: 'flex', justifyContent: 'center' }}>
              <iframe
                title={activePreview.title}
                sandbox=""
                className="no-scrollbar"
                srcDoc={withHiddenPreviewScrollbars(activePreview.html || '')}
                style={{
                  width: previewViewport === 'mobile' ? '375px' : '100%',
                  maxWidth: previewViewport === 'mobile' ? '375px' : '640px',
                  height: 'min(72vh, 680px)',
                  minHeight: '420px',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  background: 'var(--card)',
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

