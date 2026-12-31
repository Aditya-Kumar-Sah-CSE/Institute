'use client';

import { useState } from 'react';
import type {
  DailySeriesPoint,
  FunnelStepItem,
  UnifiedEmailAnalyticsPayload,
} from '@/lib/email/analyticsDashboard';
import {
  BarChart3,
  Filter,
  GitCompareArrows,
  PieChart,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface EmailAnalyticsChartsProps {
  dailyUsage: DailySeriesPoint[];
  hasAnyDailyData: boolean;
  funnel: FunnelStepItem[];
  campaignComparison: UnifiedEmailAnalyticsPayload['charts']['campaignComparison'];
  categories: UnifiedEmailAnalyticsPayload['charts']['categories'];
  totalCategoryLogs: number;
}

export default function EmailAnalyticsCharts({
  dailyUsage,
  hasAnyDailyData,
  funnel,
  campaignComparison,
  categories,
  totalCategoryLogs,
}: EmailAnalyticsChartsProps) {
  const [showDiagram, setShowDiagram] = useState(false);

  const maxDaily = Math.max(
    1,
    ...dailyUsage.map((d) => Math.max(d.sent + d.pending + d.failed, d.delivered ?? 0))
  );
  const maxCat = Math.max(1, ...categories.map((c) => c.count));
  const maxFunnelVal = Math.max(1, ...funnel.map((s) => s.value ?? 0));
  const maxCampRecipients = Math.max(1, ...campaignComparison.map((c) => c.recipients));

  const labelStep = dailyUsage.length <= 8 ? 1 : dailyUsage.length <= 16 ? 2 : Math.ceil(dailyUsage.length / 8);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Row 1: Daily Email Usage + Delivery Funnel */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))',
          gap: '12px',
        }}
      >
        {/* A. Daily Email Usage (real proportional bars only; empty state when no events) */}
        <div
          style={{
            padding: '14px',
            borderRadius: '10px',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border)',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <BarChart3 size={14} style={{ color: '#22c55e' }} />
              Daily Email Usage
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '10px', color: 'var(--text-secondary)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: '#15803d', display: 'inline-block' }} />
                Sent
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: '#22c55e', display: 'inline-block' }} />
                Delivered
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--text-secondary)', display: 'inline-block' }} />
                Pending
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: '#dc2626', display: 'inline-block' }} />
                Failed
              </span>
            </div>
          </div>

          {!hasAnyDailyData ? (
            <div
              style={{
                padding: '28px 16px',
                borderRadius: '8px',
                border: '1px dashed var(--border)',
                textAlign: 'center',
                fontSize: '12px',
                color: 'var(--text-secondary)',
              }}
            >
              No email activity recorded in this date range.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <svg
                viewBox="0 0 480 148"
                role="img"
                aria-label="Daily email usage bar chart"
                style={{ width: '100%', minWidth: dailyUsage.length > 14 ? '440px' : '260px', height: 'auto', display: 'block' }}
              >
                {/* Horizontal gridlines */}
                {[0, 0.5, 1].map((t) => {
                  const y = 114 - t * 92;
                  return (
                    <g key={t}>
                      <line x1="26" x2="474" y1={y} y2={y} stroke="var(--border)" strokeDasharray={t === 0 ? undefined : '2 3'} strokeWidth="1" />
                      <text x="22" y={y + 3} textAnchor="end" fontSize="8" fill="#737373">
                        {Math.round(t * maxDaily)}
                      </text>
                    </g>
                  );
                })}
                {dailyUsage.map((d, idx) => {
                  const plotW = 444;
                  const slotW = plotW / Math.max(1, dailyUsage.length);
                  const pairGap = 1.5;
                  const barW = Math.max(2.5, Math.min(18, (slotW - 6 - pairGap) / 2));
                  const groupX = 28 + idx * slotW + (slotW - (barW * 2 + pairGap)) / 2;
                  const base = 114;
                  const sentH = (d.sent / maxDaily) * 92;
                  const pendingH = (d.pending / maxDaily) * 92;
                  const failedH = (d.failed / maxDaily) * 92;
                  const delivVal = d.delivered ?? 0;
                  const delivH = (delivVal / maxDaily) * 92;

                  return (
                    <g key={d.dateKey}>
                      <title>
                        {`${d.label}: Sent(App)=${d.sent}, Delivered(Brevo)=${d.delivered ?? 'N/A'}, Pending=${d.pending}, Failed=${d.failed}`}
                      </title>
                      {d.sent > 0 && (
                        <rect x={groupX} y={base - sentH} width={barW} height={Math.max(2, sentH)} rx={1.5} fill="#15803d" />
                      )}
                      {d.pending > 0 && (
                        <rect x={groupX} y={base - sentH - pendingH} width={barW} height={Math.max(2, pendingH)} rx={1.5} fill="var(--text-secondary)" />
                      )}
                      {d.failed > 0 && (
                        <rect x={groupX} y={base - sentH - pendingH - failedH} width={barW} height={Math.max(2, failedH)} rx={1.5} fill="var(--destructive)" />
                      )}
                      {delivVal > 0 && (
                        <rect x={groupX + barW + pairGap} y={base - delivH} width={barW} height={Math.max(2, delivH)} rx={1.5} fill="var(--primary)" />
                      )}
                      {(idx % labelStep === 0 || idx === dailyUsage.length - 1) && (
                        <text x={28 + idx * slotW + slotW / 2} y="132" textAnchor="middle" fontSize="8" fill="var(--text-secondary)">
                          {d.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
          <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
            Left bar: App SMTP logs (IST). Right bar: Brevo confirmed delivered (account-wide UTC). Empty days show no bar.
          </div>
        </div>

        {/* B. Delivery Funnel */}
        <div
          style={{
            padding: '14px',
            borderRadius: '10px',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border)',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Filter size={14} style={{ color: '#22c55e' }} />
              Delivery Funnel
            </span>
            <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>Source-separated stages</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
            {funnel.map((step, i) => {
              const barPct = step.trackingAvailable && step.value !== null && step.value > 0
                ? Math.max(4, Math.round((step.value / maxFunnelVal) * 100))
                : 0;
              const fillColor = i <= 1 ? '#15803d' : i === 2 ? '#22c55e' : '#525252';
              return (
                <div key={step.key} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', fontSize: '11.5px' }}>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                      {step.label}
                      <span style={{ color: 'var(--text-secondary)', fontWeight: 400, fontSize: '10px', marginLeft: '5px' }}>
                        ({step.sourceLabel})
                      </span>
                    </span>
                    <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {step.trackingAvailable && step.value !== null ? (
                        <>
                          {step.value}
                          {step.pctOfBase !== null && (
                            <span style={{ fontSize: '10px', fontWeight: 500, color: 'var(--text-secondary)', marginLeft: '4px' }}>
                              ({step.pctOfBase}%)
                            </span>
                          )}
                        </>
                      ) : (
                        <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          Tracking unavailable
                        </span>
                      )}
                    </span>
                  </div>
                  <div style={{ height: '7px', borderRadius: '999px', background: 'var(--secondary)', overflow: 'hidden' }}>
                    {barPct > 0 && (
                      <div style={{ width: `${barPct}%`, height: '100%', background: fillColor, borderRadius: '999px', transition: 'width 240ms ease' }} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
            SMTP acceptance never implies delivery; delivery never implies open. Unavailable tracking is never shown as 0%.
          </div>
        </div>
      </div>

      {/* Row 2: Campaign Comparison + Category Distribution */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))',
          gap: '12px',
        }}
      >
        {/* C. Campaign Comparison */}
        <div
          style={{
            padding: '14px',
            borderRadius: '10px',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border)',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <GitCompareArrows size={14} style={{ color: '#22c55e' }} />
              Campaign Comparison
            </span>
            <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>Live Brevo campaigns</span>
          </div>

          {campaignComparison.length === 0 ? (
            <div style={{ padding: '24px 14px', borderRadius: '8px', border: '1px dashed var(--border)', textAlign: 'center', fontSize: '12px', color: 'var(--text-secondary)' }}>
              No active or completed campaigns to compare yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {campaignComparison.map((c) => {
                const recW = Math.max(4, Math.round((c.recipients / maxCampRecipients) * 100));
                const delivW = c.trackingAvailable ? Math.round((c.delivered / Math.max(1, c.recipients)) * 100) : 0;
                const openW = c.trackingAvailable && c.delivered > 0 ? Math.round((c.uniqueOpens / c.delivered) * 100) : 0;
                return (
                  <div key={`${c.brevoCampaignId ?? c.label}`} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--secondary)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <strong style={{ fontSize: '12px', color: 'var(--text-primary)' }}>
                        {c.label}
                        {c.brevoCampaignId !== null && (
                          <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-secondary)', marginLeft: '5px' }}>
                            #{c.brevoCampaignId}
                          </span>
                        )}
                      </strong>
                      <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: c.status === 'queued' || c.status === 'sent' ? '#22c55e' : 'var(--text-secondary)', textTransform: 'uppercase' }}>
                        {c.status}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '11px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                        <span>Audience</span>
                        <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{c.recipients} recipients</strong>
                      </div>
                      <div style={{ height: '6px', borderRadius: '999px', background: 'var(--bg-primary)', overflow: 'hidden' }}>
                        <div style={{ width: `${recW}%`, height: '100%', background: '#22c55e', borderRadius: '999px' }} />
                      </div>
                      {c.trackingAvailable ? (
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginTop: '2px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                          <span>Delivered: <strong style={{ color: 'var(--text-primary)' }}>{c.delivered} ({delivW}%)</strong></span>
                          <span>Unique Opens: <strong style={{ color: 'var(--text-primary)' }}>{c.uniqueOpens} ({openW}%)</strong></span>
                          <span>Clicks: <strong style={{ color: 'var(--text-primary)' }}>{c.uniqueClicks}</strong></span>
                        </div>
                      ) : (
                        <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          {c.status === 'queued' || c.status === 'scheduled'
                            ? 'Awaiting scheduled dispatch — delivery & engagement metrics will populate after send.'
                            : 'Engagement tracking unavailable.'}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* D. Email Category Distribution */}
        <div
          style={{
            padding: '14px',
            borderRadius: '10px',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border)',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <PieChart size={14} style={{ color: '#22c55e' }} />
              Email Category Distribution
            </span>
            <span style={{ fontSize: '10px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
              {totalCategoryLogs} app log(s)
            </span>
          </div>

          {totalCategoryLogs === 0 ? (
            <div style={{ padding: '24px 14px', borderRadius: '8px', border: '1px dashed var(--border)', textAlign: 'center', fontSize: '12px', color: 'var(--text-secondary)' }}>
              No app delivery logs in this date range.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              {categories.map((cat) => {
                const pct = cat.count > 0 ? Math.max(4, Math.round((cat.count / maxCat) * 100)) : 0;
                return (
                  <div key={cat.key} style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', gap: '8px' }}>
                      <span style={{ color: cat.count > 0 ? 'var(--text-primary)' : 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cat.label}
                      </span>
                      <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                        {cat.count}
                        <span style={{ fontSize: '10px', fontWeight: 500, color: 'var(--text-secondary)', marginLeft: '4px' }}>
                          {cat.count > 0 ? `(${cat.sharePct}%)` : ''}
                        </span>
                      </strong>
                    </div>
                    <div style={{ height: '5px', borderRadius: '999px', background: 'var(--secondary)', overflow: 'hidden' }}>
                      {pct > 0 && (
                        <div style={{ width: `${pct}%`, height: '100%', background: '#15803d', borderRadius: '999px' }} />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Email Rules & Content Summary Diagram (preserved) */}
      <div style={{ borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--bg-primary)', overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setShowDiagram((v) => !v)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 14px',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-primary)',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <ImageIcon size={14} style={{ color: '#22c55e' }} />
            Email Rules &amp; Content Summary Diagram
          </span>
          {showDiagram ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
        {showDiagram && (
          <div style={{ padding: '0 14px 14px 14px' }}>
            <img
              src="/images/email-rules-summary.jpg"
              alt="Debuggerzz Automated Email Rules and Content Summary Diagram"
              loading="lazy"
              decoding="async"
              style={{ width: '100%', height: 'auto', display: 'block', borderRadius: '8px', border: '1px solid var(--border)' }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
