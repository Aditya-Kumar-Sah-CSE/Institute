'use client';

import { useState } from 'react';
import type { CategoryBreakdownItem, DailyUsagePoint } from '@/lib/email/service';
import { BarChart3, PieChart, Image as ImageIcon, ChevronDown, ChevronUp } from 'lucide-react';

interface EmailAnalyticsChartsProps {
  dailyUsage14d: DailyUsagePoint[];
  categories: CategoryBreakdownItem[];
  deliveryRatePct: number;
  failureRatePct: number;
  delivered: number;
  failed: number;
}

export default function EmailAnalyticsCharts({
  dailyUsage14d,
  categories,
  deliveryRatePct,
  failureRatePct,
  delivered,
  failed,
}: EmailAnalyticsChartsProps) {
  const [showDiagram, setShowDiagram] = useState(false);

  const maxDaily = Math.max(
    1,
    ...dailyUsage14d.map((d) => d.sent + d.failed + d.pending)
  );
  const maxCat = Math.max(1, ...categories.map((c) => c.count));

  const donutRadius = 38;
  const circumference = 2 * Math.PI * donutRadius;
  const deliveredStroke = (Math.min(100, Math.max(0, deliveryRatePct)) / 100) * circumference;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '16px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '12px' }}>
        {/* 14-day Daily Email Usage Bar Chart (Pure SVG) */}
        <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border)', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <BarChart3 size={14} style={{ color: 'var(--primary)' }} /> Daily Email Usage (14d)
            </span>
            <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>
              Green: Sent · Gray: Pending · Dark: Failed
            </span>
          </div>
          <svg
            viewBox="0 0 420 120"
            role="img"
            aria-label="14-day daily email usage chart"
            style={{ width: '100%', height: 'auto', display: 'block' }}
          >
            {dailyUsage14d.map((d, idx) => {
              const slotW = 420 / Math.max(1, dailyUsage14d.length);
              const barW = Math.max(8, slotW - 8);
              const x = idx * slotW + 4;
              const sentH = (d.sent / maxDaily) * 82;
              const pendingH = (d.pending / maxDaily) * 82;
              const failedH = (d.failed / maxDaily) * 82;
              const baseLine = 96;
              return (
                <g key={d.dateKey}>
                  <rect x={x} y={14} width={barW} height={82} rx={3} fill="var(--secondary)" />
                  {d.sent > 0 && (
                    <rect x={x} y={baseLine - sentH} width={barW} height={sentH} rx={2} fill="#15803d" />
                  )}
                  {d.pending > 0 && (
                    <rect x={x} y={baseLine - sentH - pendingH} width={barW} height={pendingH} rx={2} fill="#737373" />
                  )}
                  {d.failed > 0 && (
                    <rect x={x} y={baseLine - sentH - pendingH - failedH} width={barW} height={failedH} rx={2} fill="#dc2626" />
                  )}
                  {(idx % 2 === 0 || idx === dailyUsage14d.length - 1) && (
                    <text x={x + barW / 2} y={111} textAnchor="middle" fontSize="8" fill="#737373">
                      {d.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Delivery Rate & Failure Donut */}
        <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minWidth: 0 }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
            <PieChart size={14} style={{ color: 'var(--primary)' }} /> Delivery &amp; Failure Rate
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <svg width="96" height="96" viewBox="0 0 96 96" role="img" aria-label="Delivery rate donut chart">
              <circle cx="48" cy="48" r={donutRadius} fill="none" stroke="var(--secondary)" strokeWidth="10" />
              <circle
                cx="48"
                cy="48"
                r={donutRadius}
                fill="none"
                stroke="#15803d"
                strokeWidth="10"
                strokeDasharray={`${deliveredStroke} ${circumference}`}
                transform="rotate(-90 48 48)"
                strokeLinecap="round"
              />
              <text x="48" y="52" textAnchor="middle" fontSize="15" fontWeight="800" fill="currentColor">
                {deliveryRatePct}%
              </text>
            </svg>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', minWidth: 0 }}>
              <div style={{ color: 'var(--text-primary)' }}>
                Delivered: <strong style={{ color: '#15803d', fontVariantNumeric: 'tabular-nums' }}>{delivered}</strong> ({deliveryRatePct}%)
              </div>
              <div style={{ color: 'var(--text-primary)' }}>
                Failed: <strong style={{ color: failed > 0 ? '#dc2626' : 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>{failed}</strong> ({failureRatePct}%)
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                Computed from Debuggerzz app delivery logs only.
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Category Distribution (All 9 Categories) */}
      <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border)', minWidth: 0 }}>
        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '10px' }}>
          Email Category Distribution
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '8px 16px' }}>
          {categories.map((cat) => {
            const pct = cat.count > 0 ? Math.max(4, Math.round((cat.count / maxCat) * 100)) : 0;
            return (
              <div key={cat.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', gap: '8px' }}>
                  <span style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {cat.label}
                  </span>
                  <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                    {cat.count}
                  </strong>
                </div>
                <div style={{ height: '6px', borderRadius: '999px', background: 'var(--secondary)', overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: '#15803d', borderRadius: '999px' }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Collapsible Email Rules & Content Summary Diagram */}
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
            <ImageIcon size={14} style={{ color: 'var(--primary)' }} />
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

