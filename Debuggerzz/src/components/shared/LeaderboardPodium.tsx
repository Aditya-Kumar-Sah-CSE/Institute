'use client';

import React, { memo } from 'react';
import Link from 'next/link';
import UserAvatar from '@/components/shared/UserAvatar';
import { ChevronLeft, ChevronRight, Clock, Crown } from 'lucide-react';
import './LeaderboardPodium.css';

export const LEADERBOARD_PAGE_SIZE = 20;

export interface SteppedPodiumEntry {
  id: string;
  rank: number;
  name: string;
  avatar_url?: string | null;
  primaryMetric: string;
  secondaryMetric?: string | null;
  exactTimeLabel?: string | null;
  exactTimeTooltip?: string | null;
  isCurrentUser?: boolean;
  profileHref?: string | null;
}

export function formatExactElapsedMs(ms?: number | null): string | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${seconds}s`;
}

export function formatExactTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function getLeaderboardPageNumbers(currentPage: number, totalPages: number): (number | '...')[] {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: (number | '...')[] = [1];
  if (currentPage > 3) pages.push('...');

  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let i = start; i <= end; i++) {
    if (!pages.includes(i)) pages.push(i);
  }

  if (currentPage < totalPages - 2) pages.push('...');
  if (!pages.includes(totalPages)) pages.push(totalPages);
  return pages;
}

/**
 * Displays Rank 2 (Left) - Rank 1 (Tallest Center) - Rank 3 (Right) stepped podium steps.
 */
export const LeaderboardPodium = memo(function LeaderboardPodium({
  entries,
  compact = false,
}: {
  entries: SteppedPodiumEntry[];
  compact?: boolean;
}) {
  if (!entries || entries.length === 0) return null;

  const first = entries.find((e) => e.rank === 1) ?? entries[0];
  const second = entries.find((e) => e.rank === 2) ?? entries[1] ?? null;
  const third = entries.find((e) => e.rank === 3) ?? entries[2] ?? null;

  const renderSlot = (entry: SteppedPodiumEntry | null, position: 'rank-2' | 'rank-1' | 'rank-3') => {
    if (!entry) {
      return <div className={`lb-step-slot lb-step-empty ${position}`} aria-hidden="true" />;
    }

    const badgeText = position === 'rank-1' ? '1' : position === 'rank-2' ? '2' : '3';
    const medalIcon = position === 'rank-1' ? '🥇' : position === 'rank-2' ? '🥈' : '🥉';
    const tierLabel =
      position === 'rank-1'
        ? '1st Place — Gold'
        : position === 'rank-2'
          ? '2nd Place — Silver'
          : '3rd Place — Bronze';
    const avatarSize = compact ? (position === 'rank-1' ? 50 : 40) : position === 'rank-1' ? 62 : 48;
    const displayName = entry.name || 'Learner';
    const avatarNode = (
      <div className="lb-step-avatar-wrap">
        <UserAvatar url={entry.avatar_url || null} name={displayName} size={avatarSize} />
        <span className="lb-step-medal" aria-hidden="true">
          {medalIcon}
        </span>
      </div>
    );

    return (
      <div
        className={`lb-step-slot ${position} ${entry.isCurrentUser ? 'is-self' : ''}`}
        title={entry.exactTimeTooltip || displayName}
      >
        <div className="lb-step-profile">
          {position === 'rank-1' && (
            <span className="lb-step-crown" aria-hidden="true">
              <Crown size={compact ? 17 : 20} />
            </span>
          )}
          {entry.profileHref ? (
            <Link
              href={entry.profileHref}
              className="lb-podium-profile-link"
              aria-label={`View ${displayName}'s profile`}
            >
              {avatarNode}
              <div className={`lb-step-tier ${position}-tier`}>
                <span>{medalIcon}</span>
                <span>{tierLabel}</span>
              </div>
              <div className="lb-step-name">
                {displayName}
                {entry.isCurrentUser ? ' (You)' : ''}
              </div>
            </Link>
          ) : (
            <>
              {avatarNode}
              <div className={`lb-step-tier ${position}-tier`}>
                <span>{medalIcon}</span>
                <span>{tierLabel}</span>
              </div>
              <div className="lb-step-name">
                {displayName}
                {entry.isCurrentUser ? ' (You)' : ''}
              </div>
            </>
          )}
          <div className="lb-step-score">{entry.primaryMetric}</div>
          {entry.exactTimeLabel && (
            <div className="lb-step-time">
              <Clock size={10} />
              <span>{entry.exactTimeLabel}</span>
            </div>
          )}
          {entry.secondaryMetric && !entry.exactTimeLabel && (
            <div className="lb-step-sub">{entry.secondaryMetric}</div>
          )}
        </div>

        <div className={`lb-step-pedestal ${position}-pillar`}>
          <span className="lb-step-rank-label">#{badgeText}</span>
        </div>
      </div>
    );
  };

  return (
    <div className={`lb-stepped-podium ${compact ? 'is-compact' : ''}`} aria-label="Top 3 Podium">
      {renderSlot(second, 'rank-2')}
      {renderSlot(first, 'rank-1')}
      {renderSlot(third, 'rank-3')}
    </div>
  );
});

export function LeaderboardPaginationBar({
  currentPage,
  totalPages,
  totalItems,
  pageSize = LEADERBOARD_PAGE_SIZE,
  itemLabel = 'students',
  onPageChange,
}: {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize?: number;
  itemLabel?: string;
  onPageChange: (page: number) => void;
}) {
  if (totalItems === 0 || totalPages <= 1) return null;

  const safePage = Math.max(1, Math.min(totalPages, currentPage));
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);
  const pageNums = getLeaderboardPageNumbers(safePage, totalPages);

  return (
    <div className="lb-pagination-bar">
      <div className="lb-pagination-info">
        Showing <span className="lb-pagination-hi">{startIndex + 1}</span>–
        <span className="lb-pagination-hi">{endIndex}</span> of{' '}
        <span className="lb-pagination-hi">{totalItems}</span> {itemLabel}
      </div>

      <div className="lb-pagination-controls">
        <button
          type="button"
          className="lb-page-btn"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Previous Page"
        >
          <ChevronLeft size={15} />
          <span className="lb-btn-text">Prev</span>
        </button>

        <div className="lb-page-numbers">
          {pageNums.map((p, idx) =>
            p === '...' ? (
              <span key={`dots-${idx}`} className="lb-page-dots">
                ...
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className={`lb-page-num ${safePage === p ? 'active' : ''}`}
                onClick={() => onPageChange(p)}
                aria-current={safePage === p ? 'page' : undefined}
              >
                {p}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          className="lb-page-btn"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Next Page"
        >
          <span className="lb-btn-text">Next</span>
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}

