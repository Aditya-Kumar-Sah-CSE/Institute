'use client';

import React, { memo, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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

function getProfileHref(row: SheetLeaderboardRow): string | null {
  if (row.isCurrentUser) return '/profile';
  const rawId = (row.userId || row.id || '').trim();
  if (!rawId || /^(?:solver|row)-\d+$/i.test(rawId)) return null;
  return `/users/${encodeURIComponent(rawId)}`;
}

const SheetLeaderboardRowItem = memo(function SheetLeaderboardRowItem({
  row,
  computedRank,
  totalItemsCount,
  showProgressBar,
}: {
  row: SheetLeaderboardRow;
  computedRank: number;
  totalItemsCount: number;
  showProgressBar: boolean;
}) {
  const pct = totalItemsCount > 0 ? Math.min(100, Math.round((row.solvedCount / totalItemsCount) * 100)) : 0;
  const isPerfect = pct === 100 && totalItemsCount > 0;
  const displayName = row.name || 'Learner';
  const profileHref = getProfileHref(row);
  const rankClass = computedRank <= 3 ? ` is-${computedRank}` : '';
  const medal = computedRank === 1 ? '🥇' : computedRank === 2 ? '🥈' : computedRank === 3 ? '🥉' : null;

  const identityContent = (
    <>
      <div className="lb-row-avatar-shell">
        <UserAvatar url={row.avatar_url || null} name={displayName} size={34} />
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="lb-row-name">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
          {row.isCurrentUser && <span className="lb-you-pill">YOU</span>}
        </div>
        {showProgressBar && (
          <div className="lb-row-sub">
            {pct}% completed ({row.solvedCount}/{totalItemsCount})
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className={`lb-row-card${row.isCurrentUser ? ' is-self' : ''}${isPerfect ? ' is-perfect' : ''}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 180px' }}>
        <span className={`lb-row-rank${rankClass}`} aria-label={`Rank ${computedRank}`}>
          {medal ? `${medal}` : `#${computedRank}`}
        </span>

        {profileHref ? (
          <Link
            href={profileHref}
            className="lb-profile-link"
            aria-label={`View ${displayName}'s profile (Rank ${computedRank}, ${row.solvedCount} solved)`}
          >
            {identityContent}
          </Link>
        ) : (
          <div className="lb-profile-link" style={{ cursor: 'default' }}>
            {identityContent}
          </div>
        )}
      </div>

      {showProgressBar ? (
        <div className="lb-progress-wrap">
          <div className="lb-progress-track">
            <div
              className={`lb-progress-fill${computedRank === 1 ? ' is-1' : ''}`}
              style={{ width: `${pct}%` }}
            />
            <ProgressBarMascot percent={pct} />
          </div>
          <span className={`lb-progress-count${computedRank === 1 ? ' is-1' : ''}`}>
            {row.solvedCount}
          </span>
        </div>
      ) : (
        <span style={{ fontSize: '12.5px', fontWeight: 800, color: computedRank === 1 ? '#facc15' : 'var(--primary)', flexShrink: 0 }}>
          {row.solvedCount} / {totalItemsCount}
        </span>
      )}
    </div>
  );
});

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

  const firstKey = entries[0] ? `${entries[0].userId || entries[0].id || ''}:${entries.length}` : '0';
  useEffect(() => {
    setCurrentPage(1);
  }, [firstKey]);

  const rankSource = fullEntriesForRank || entries;

  const rankById = useMemo(() => {
    const map = new Map<string, number>();
    rankSource.forEach((row, idx) => {
      const key = row.userId || row.id;
      if (key && !map.has(key)) {
        map.set(key, idx + 1);
      }
    });
    return map;
  }, [rankSource]);

  const podiumEntries = useMemo<SteppedPodiumEntry[]>(() => {
    return rankSource.slice(0, 3).map((row, idx) => ({
      id: row.userId || row.id || `solver-${idx}`,
      rank: idx + 1,
      name: row.name || 'Learner',
      avatar_url: row.avatar_url || null,
      primaryMetric:
        totalItemsCount > 0
          ? `${row.solvedCount} / ${totalItemsCount}${unitLabel ? ` ${unitLabel}` : ''}`
          : `${row.solvedCount}`,
      isCurrentUser: row.isCurrentUser,
      profileHref: getProfileHref(row),
    }));
  }, [rankSource, totalItemsCount, unitLabel]);

  const totalPages = Math.max(1, Math.ceil(entries.length / LEADERBOARD_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * LEADERBOARD_PAGE_SIZE;
  const pagedEntries = useMemo(
    () => entries.slice(startIndex, startIndex + LEADERBOARD_PAGE_SIZE),
    [entries, startIndex]
  );

  if (entries.length === 0) {
    return (
      <p style={{ color: 'var(--muted-foreground)', fontSize: '13.5px', textAlign: 'center', padding: '20px 0', margin: 0 }}>
        {emptyMessage}
      </p>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <LeaderboardCelebration triggerKey={celebrateTick} intensity="standard" />

      {podiumEntries.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#facc15', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              🏆 Top Performers
            </span>
            <button
              type="button"
              onClick={() => setCelebrateTick((t) => t + 1)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '999px',
                background: 'rgba(250, 204, 21, 0.14)',
                border: '1px solid rgba(250, 204, 21, 0.45)',
                color: '#fde047',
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        {pagedEntries.map((row, idx) => {
          const rowKey = row.userId || row.id || `row-${idx}`;
          const computedRank = fullEntriesForRank
            ? rankById.get(row.userId || row.id || '') || startIndex + idx + 1
            : startIndex + idx + 1;

          return (
            <SheetLeaderboardRowItem
              key={rowKey}
              row={row}
              computedRank={computedRank}
              totalItemsCount={totalItemsCount}
              showProgressBar={showProgressBar}
            />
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
