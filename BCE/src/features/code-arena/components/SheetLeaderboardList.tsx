'use client';

import React, { useEffect, useState } from 'react';
import { PartyPopper } from 'lucide-react';
import UserAvatar from '@/components/shared/UserAvatar';
import ProgressBarMascot from '@/components/shared/ProgressBarMascot';
import LeaderboardCelebration from '@/components/shared/LeaderboardCelebration';
import {
  LEADERBOARD_PAGE_SIZE,
  LeaderboardPaginationBar,
  LeaderboardPodium,
  type SteppedPodiumEntry,
} from '@/components/shared/LeaderboardPodium';

export interface SheetLeaderboardRow {
  id?: string;
  userId?: string;
  name: string;
  avatar_url?: string | null;
  solvedCount: number;
  isCurrentUser?: boolean;
}

interface SheetLeaderboardListProps {
  entries: SheetLeaderboardRow[];
  totalItemsCount: number;
  emptyMessage?: string;
  itemLabel?: string;
  unitLabel?: string;
  showProgressBar?: boolean;
  fullEntriesForRank?: SheetLeaderboardRow[];
}

export default function SheetLeaderboardList({
  entries,
  totalItemsCount,
  emptyMessage = 'Be the first to solve questions on this sheet!',
  itemLabel = 'students',
  unitLabel = '',
  showProgressBar = false,
  fullEntriesForRank,
}: SheetLeaderboardListProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [celebrateTick, setCelebrateTick] = useState(0);

  useEffect(() => {
    setCurrentPage(1);
  }, [entries]);

  const rankSource = fullEntriesForRank || entries;
  const totalPages = Math.max(1, Math.ceil(entries.length / LEADERBOARD_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * LEADERBOARD_PAGE_SIZE;
  const pagedEntries = entries.slice(startIndex, startIndex + LEADERBOARD_PAGE_SIZE);

  const podiumSource = rankSource.slice(0, 3);
  const podiumEntries: SteppedPodiumEntry[] = podiumSource.map((row, idx) => ({
    id: row.userId || row.id || `solver-${idx}`,
    rank: idx + 1,
    name: row.name || 'Learner',
    avatar_url: row.avatar_url || null,
    primaryMetric: totalItemsCount > 0 ? `${row.solvedCount} / ${totalItemsCount}${unitLabel ? ` ${unitLabel}` : ''}` : `${row.solvedCount}`,
    isCurrentUser: row.isCurrentUser,
  }));

  if (entries.length === 0) {
    return (
      <p style={{ color: 'var(--text-secondary)', fontSize: '13.5px', textAlign: 'center', padding: '20px 0' }}>
        {emptyMessage}
      </p>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <LeaderboardCelebration triggerKey={celebrateTick} intensity="standard" />

      {podiumEntries.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#fbbf24', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
              🏆 Top Performers
            </span>
            <button
              type="button"
              onClick={() => setCelebrateTick((t) => t + 1)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '3px 9px',
                borderRadius: '999px',
                background: 'rgba(251, 191, 36, 0.14)',
                border: '1px solid rgba(251, 191, 36, 0.4)',
                color: '#fde68a',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <PartyPopper size={12} /> Celebrate
            </button>
          </div>
          <LeaderboardPodium entries={podiumEntries} compact={true} />
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {pagedEntries.map((row, idx) => {
          const rowId = row.userId || row.id || `row-${idx}`;
          const computedRank =
            fullEntriesForRank
              ? Math.max(1, rankSource.findIndex((s) => (s.userId || s.id) === (row.userId || row.id)) + 1)
              : startIndex + idx + 1;
          const pct = totalItemsCount > 0 ? Math.round((row.solvedCount / totalItemsCount) * 100) : 0;
          const isPerfect = pct === 100 && totalItemsCount > 0;

          return (
            <div
              key={rowId}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '10px',
                background: row.isCurrentUser
                  ? 'rgba(6, 182, 212, 0.12)'
                  : isPerfect
                  ? 'rgba(34, 197, 94, 0.05)'
                  : 'var(--bg-secondary, rgba(255, 255, 255, 0.02))',
                border: row.isCurrentUser
                  ? '1px solid rgba(6, 182, 212, 0.35)'
                  : isPerfect
                  ? '1px solid rgba(34, 197, 94, 0.3)'
                  : '1px solid var(--border-default, var(--glass-border))',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 160px' }}>
                <span
                  style={{
                    fontWeight: 800,
                    fontSize: '12px',
                    width: '28px',
                    flexShrink: 0,
                    color:
                      computedRank === 1
                        ? '#facc15'
                        : computedRank === 2
                        ? '#cbd5e1'
                        : computedRank === 3
                        ? '#fbbf24'
                        : 'var(--text-secondary)',
                  }}
                >
                  #{computedRank}
                </span>
                <UserAvatar url={row.avatar_url || null} name={row.name} size={32} />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: 'var(--text-primary, var(--text-main))',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {row.name} {row.isCurrentUser ? '(You)' : ''}
                  </div>
                  {showProgressBar && (
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      {pct}% Completed ({row.solvedCount}/{totalItemsCount})
                    </div>
                  )}
                </div>
              </div>

              {showProgressBar ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '120px', flexShrink: 0 }}>
                  <div style={{ position: 'relative', flex: 1, height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'visible' }}>
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        background: isPerfect
                          ? 'linear-gradient(90deg, #22c55e, #4ade80)'
                          : 'linear-gradient(90deg, var(--neon-cyan), var(--neon-purple))',
                        borderRadius: '3px',
                      }}
                    />
                    <ProgressBarMascot percent={pct} />
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: isPerfect ? '#22c55e' : 'var(--neon-cyan)' }}>
                    {row.solvedCount}
                  </span>
                </div>
              ) : (
                <span className="sql-color-query" style={{ fontSize: '13px', fontWeight: 800, flexShrink: 0 }}>
                  {row.solvedCount} / {totalItemsCount}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <LeaderboardPaginationBar
        currentPage={safePage}
        totalPages={totalPages}
        totalItems={entries.length}
        pageSize={LEADERBOARD_PAGE_SIZE}
        itemLabel={itemLabel}
        onPageChange={setCurrentPage}
      />
    </div>
  );
}

