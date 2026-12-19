'use client';

import React from 'react';
import { PartyPopper, Trophy } from 'lucide-react';
import type { SteppedPodiumEntry } from './LeaderboardPodium';

const MEDAL_LABELS = [
  { rank: 1, medal: '🥇', place: '1st Place — Gold', accent: '#facc15', bg: 'rgba(250, 204, 21, 0.14)', border: 'rgba(250, 204, 21, 0.42)' },
  { rank: 2, medal: '🥈', place: '2nd Place — Silver', accent: '#cbd5e1', bg: 'rgba(148, 163, 184, 0.14)', border: 'rgba(148, 163, 184, 0.36)' },
  { rank: 3, medal: '🥉', place: '3rd Place — Bronze', accent: '#fdba74', bg: 'rgba(217, 119, 6, 0.14)', border: 'rgba(217, 119, 6, 0.36)' },
];

export default function BattleWinnerAnnouncement({
  battleTitle,
  topThree,
  onReplayCelebration,
}: {
  battleTitle?: string | null;
  topThree: SteppedPodiumEntry[];
  onReplayCelebration?: () => void;
}) {
  if (!topThree || topThree.length === 0) {
    return (
      <div
        style={{
          padding: '14px 16px',
          borderRadius: 'var(--radius-md)',
          background: 'var(--card)',
          border: '1px solid var(--border)',
          marginBottom: '14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Trophy size={18} style={{ color: 'var(--muted-foreground)' }} />
          <div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--foreground)' }}>
              Official Battle Results Finalized
            </div>
            <div style={{ fontSize: '12px', color: 'var(--muted-foreground)' }}>
              No eligible ranked contestants qualified for the Top 3 podium in this battle.
            </div>
          </div>
        </div>
      </div>
    );
  }

  const champion = topThree.find((entry) => entry.rank === 1) ?? topThree[0];

  return (
    <div
      style={{
        padding: '16px',
        borderRadius: 'var(--radius-lg, 12px)',
        background:
          'linear-gradient(135deg, rgba(250, 204, 21, 0.14) 0%, rgba(16, 185, 129, 0.08) 55%, rgba(56, 189, 248, 0.08) 100%)',
        border: '1px solid rgba(250, 204, 21, 0.42)',
        marginBottom: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
      data-testid="battle-winner-announcement"
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              background: 'rgba(250, 204, 21, 0.18)',
              border: '1px solid rgba(250, 204, 21, 0.48)',
              display: 'grid',
              placeItems: 'center',
              fontSize: '20px',
              flexShrink: 0,
            }}
            aria-hidden="true"
          >
            🏆
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: '#facc15',
              }}
            >
              Winner Announcement • Official Results
            </div>
            <div
              style={{
                fontSize: '16px',
                fontWeight: 800,
                color: 'var(--foreground)',
                lineHeight: 1.3,
              }}
            >
              🥇 {champion.name} wins {battleTitle || 'the Live Battle'} ({champion.primaryMetric})!
            </div>
          </div>
        </div>

        {onReplayCelebration && (
          <button
            type="button"
            onClick={onReplayCelebration}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(250, 204, 21, 0.16)',
              border: '1px solid rgba(250, 204, 21, 0.45)',
              color: 'var(--foreground)',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <PartyPopper size={14} style={{ color: '#facc15' }} /> Celebrate
          </button>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))',
          gap: '8px',
        }}
      >
        {MEDAL_LABELS.map((tier) => {
          const entry = topThree.find((item) => item.rank === tier.rank);
          if (!entry) return null;
          return (
            <div
              key={tier.rank}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: 'var(--radius-md)',
                background: tier.bg,
                border: `1px solid ${tier.border}`,
                minWidth: 0,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '10px', fontWeight: 800, color: tier.accent }}>
                  {tier.medal} {tier.place}
                </div>
                <div
                  style={{
                    fontSize: '13px',
                    fontWeight: 700,
                    color: 'var(--foreground)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {entry.name}
                  {entry.isCurrentUser ? ' (You)' : ''}
                </div>
              </div>
              <span style={{ fontSize: '12px', fontWeight: 800, color: tier.accent, flexShrink: 0 }}>
                {entry.primaryMetric}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

