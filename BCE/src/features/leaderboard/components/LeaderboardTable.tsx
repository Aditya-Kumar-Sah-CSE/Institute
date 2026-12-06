'use client';

import React, { useState, useEffect, useRef } from 'react';
import LevelBadge from '@/components/shared/LevelBadge';
import UserAvatar from '@/components/shared/UserAvatar';
import { MessageSquare, Loader2, ChevronLeft, ChevronDown, PartyPopper } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createDirectChat } from '@/features/chat/actions/chat';
import type { LeaderboardEntry } from '@/types';
import {
  LEADERBOARD_PAGE_SIZE,
  LeaderboardPaginationBar,
  LeaderboardPodium,
} from '@/components/shared/LeaderboardPodium';
import LeaderboardCelebration from '@/components/shared/LeaderboardCelebration';
import './Leaderboard.css';

interface LeaderboardTableProps {
  entries: LeaderboardEntry[];
  currentUserId?: string;
}

const ITEMS_PER_PAGE = LEADERBOARD_PAGE_SIZE;

export default function LeaderboardTable({ entries, currentUserId }: LeaderboardTableProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const router = useRouter();
  const [isSpawningChat, setIsSpawningChat] = useState<string | null>(null);
  const [celebrateTick, setCelebrateTick] = useState<number>(entries.length > 0 ? 1 : 0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Reset to page 1 when entries change (e.g. filter change)
  useEffect(() => {
    setCurrentPage(1);
    setExpandedRows({});
  }, [entries]);

  const startChat = async (userId: string) => {
    setIsSpawningChat(userId);
    try {
      await createDirectChat(userId);
      router.push('/dashboard/chat');
    } catch(err) {
      console.error(err);
      setIsSpawningChat(null);
    }
  };

  const toggleRow = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setExpandedRows(prev => ({...prev, [id]: !prev[id]}));
  };

  const totalPages = Math.max(1, Math.ceil(entries.length / ITEMS_PER_PAGE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
  const displayedEntries = entries.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    if (containerRef.current) {
      containerRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const podiumEntries = entries.slice(0, 3).map((e) => ({
    id: e.id,
    rank: e.rank,
    name: e.name || 'Anonymous User',
    avatar_url: e.avatar_url || null,
    primaryMetric: `${e.xp.toLocaleString('en-US')} XP`,
    secondaryMetric: `${e.level} • 🏆 ${e.badge_count}`,
    isCurrentUser: e.id === currentUserId,
  }));

  return (
    <div ref={containerRef} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
      <LeaderboardCelebration triggerKey={celebrateTick} intensity="standard" />

      {podiumEntries.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#fbbf24', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
              🎉 Champions Podium
            </span>
            <button
              type="button"
              onClick={() => setCelebrateTick((t) => t + 1)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '999px',
                background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.16), rgba(168, 85, 247, 0.18))',
                border: '1px solid rgba(251, 191, 36, 0.45)',
                color: '#fde68a',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <PartyPopper size={14} /> Celebrate Winners
            </button>
          </div>
          <LeaderboardPodium entries={podiumEntries} />
        </div>
      )}

      <div className="leaderboard-container glass-card" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
        <div className="leaderboard-min-width-wrapper">
        <div className="leaderboard-header">
          <div className="col-rank">Rank</div>
          <div className="col-user">Learner</div>
          <div className="col-level">Level</div>
          <div className="col-badges">Badges</div>
          <div className="col-xp">XP</div>
        </div>
      
        <div className="leaderboard-body">
          {displayedEntries.length > 0 ? displayedEntries.map((entry) => {
            const isCurrentUser = entry.id === currentUserId;
            const isTop3 = entry.rank <= 3;
            
            return (
              <React.Fragment key={entry.id}>
                <div 
                  className={`leaderboard-row ${isCurrentUser ? 'current-user' : ''} ${isTop3 ? `top-${entry.rank}` : ''}`}
                >
                  <div className="col-rank">
                    <button 
                      className="mobile-accordion-btn"
                      onClick={(e) => toggleRow(entry.id, e)}
                      title={expandedRows[entry.id] ? "Collapse details" : "Expand details"}
                    >
                      {expandedRows[entry.id] ? <ChevronDown size={18} /> : <ChevronLeft size={18} />}
                    </button>

                    <span className="rank-num-badge">
                      {entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : `#${entry.rank}`}
                    </span>

                    {!isCurrentUser && (
                      <button 
                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); startChat(entry.id); }}
                        disabled={isSpawningChat === entry.id}
                        className="rank-chat-btn"
                        title="Direct Message"
                      >
                        {isSpawningChat === entry.id ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                      </button>
                    )}
                  </div>
                  
                  <Link href={isCurrentUser ? '/profile' : `/users/${entry.id}`} className="col-user" style={{ textDecoration: 'none', color: 'inherit' }}>
                    <div className="user-avatar-sm">
                      <UserAvatar url={entry.avatar_url} name={entry.name} size={32} />
                    </div>
                    <span className="user-name">
                      {entry.name || 'Anonymous User'} {isCurrentUser && '(You)'}
                    </span>
                  </Link>
                  
                  <div className="col-level desktop-only-col">
                    <LevelBadge level={entry.level} size="sm" />
                  </div>
                  
                  <div className="col-badges desktop-only-col">
                    <span className="badge-count-pill">🏆 {entry.badge_count}</span>
                  </div>
                  
                  <div suppressHydrationWarning className="col-xp text-gradient desktop-only-col">
                    {entry.xp.toLocaleString('en-US')}
                  </div>
                </div>

                {expandedRows[entry.id] && (
                  <div className="mobile-expanded-details" style={{ padding: '12px 16px', background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border-divider)', display: 'flex', justifyContent: 'space-around', alignItems: 'center' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>Level</span>
                      <LevelBadge level={entry.level} size="sm" />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>Badges</span>
                      <span className="badge-count-pill" style={{ margin: 0 }}>🏆 {entry.badge_count}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>XP</span>
                      <span suppressHydrationWarning className="text-gradient" style={{ fontWeight: 'bold' }}>{entry.xp.toLocaleString('en-US')}</span>
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          }) : (
            <div className="leaderboard-empty">
              No learners found for this category yet.
            </div>
          )}
        </div>

        <LeaderboardPaginationBar
          currentPage={safeCurrentPage}
          totalPages={totalPages}
          totalItems={entries.length}
          pageSize={ITEMS_PER_PAGE}
          itemLabel="students"
          onPageChange={handlePageChange}
        />
      </div>
    </div>
    </div>
  );
}
