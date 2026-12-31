'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  Trophy,
  Search,
  ChevronLeft,
  ChevronRight,
  Clock,
} from 'lucide-react';
import UserAvatar from '@/components/shared/UserAvatar';
import SheetLeaderboardList, { type SheetLeaderboardRow } from './SheetLeaderboardList';
import type { PublicSheetCommunitySummary } from '@/lib/sheet-cache';

const STUDENTS_PER_PAGE = 12;

interface PublicSheetCommunitySectionsProps {
  community: PublicSheetCommunitySummary;
  totalProblems: number;
  currentUserId?: string | null;
}

function formatUpdatedIst(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d)} IST`;
}

export default function PublicSheetCommunitySections({
  community,
  totalProblems,
  currentUserId = null,
}: PublicSheetCommunitySectionsProps) {
  const [studentSearch, setStudentSearch] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const [leaderSearch, setLeaderSearch] = useState('');

  const fullLeaderboardRows = useMemo<SheetLeaderboardRow[]>(
    () =>
      (community.leaderboard || []).map((entry) => ({
        id: entry.id,
        userId: entry.userId,
        name: entry.name,
        avatar_url: entry.avatar_url,
        solvedCount: entry.solvedCount,
        isCurrentUser: Boolean(currentUserId && entry.userId === currentUserId),
      })),
    [community.leaderboard, currentUserId]
  );

  const filteredLeaderboardRows = useMemo(() => {
    const q = leaderSearch.trim().toLowerCase();
    if (!q) return fullLeaderboardRows;
    return fullLeaderboardRows.filter((row) => row.name.toLowerCase().includes(q));
  }, [fullLeaderboardRows, leaderSearch]);

  const currentUserRankInfo = useMemo(() => {
    if (!currentUserId) return null;
    const idx = fullLeaderboardRows.findIndex((r) => r.userId === currentUserId);
    if (idx >= 0) {
      return {
        ranked: true as const,
        rank: idx + 1,
        solvedCount: fullLeaderboardRows[idx].solvedCount,
      };
    }
    const isEnrolled = (community.enrolledStudents || []).some((s) => s.id === currentUserId);
    return {
      ranked: false as const,
      isEnrolled,
    };
  }, [currentUserId, fullLeaderboardRows, community.enrolledStudents]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    const list = community.enrolledStudents || [];
    if (!q) return list;
    return list.filter((s) => s.name.toLowerCase().includes(q));
  }, [community.enrolledStudents, studentSearch]);

  const totalStudentPages = Math.max(1, Math.ceil(filteredStudents.length / STUDENTS_PER_PAGE));
  const safeStudentPage = Math.min(studentPage, totalStudentPages);
  const pagedStudents = useMemo(() => {
    const start = (safeStudentPage - 1) * STUDENTS_PER_PAGE;
    return filteredStudents.slice(start, start + STUDENTS_PER_PAGE);
  }, [filteredStudents, safeStudentPage]);

  const updatedLabel = formatUpdatedIst(community.lastUpdatedAt);
  const avgSolved =
    community.totalSolvers > 0
      ? (community.totalSolvedSum / community.totalSolvers).toFixed(1)
      : '0.0';

  return (
    <section
      className="pub-community-grid"
      aria-label="Enrolled students and sheet leaderboard"
    >
      {/* 1. Enrolled Students */}
      <div className="pub-comm-card">
        <div className="pub-comm-header">
          <div className="pub-comm-title-wrap">
            <span className="pub-comm-icon" aria-hidden="true">
              <Users size={15} />
            </span>
            <div>
              <h2 className="pub-comm-title">Enrolled Students</h2>
              <p className="pub-comm-sub">
                Active learners enrolled in this sheet
              </p>
            </div>
          </div>
          <span className="pub-comm-count-badge">
            {community.totalEnrolledStudents} enrolled
          </span>
        </div>

        {community.enrolledStudents.length > 0 && (
          <div className="pub-comm-search-wrap">
            <Search size={14} className="pub-comm-search-icon" aria-hidden="true" />
            <input
              type="text"
              className="pub-comm-search-input"
              placeholder="Search enrolled students..."
              aria-label="Search enrolled students"
              value={studentSearch}
              onChange={(e) => {
                setStudentSearch(e.target.value);
                setStudentPage(1);
              }}
            />
          </div>
        )}

        {filteredStudents.length === 0 ? (
          <div className="pub-comm-empty">
            {community.totalEnrolledStudents === 0
              ? 'No students enrolled yet. Be the first to enroll and start solving!'
              : `No students matching "${studentSearch.trim()}".`}
          </div>
        ) : (
          <div className="pub-students-grid">
            {pagedStudents.map((student) => {
              const isSelf = Boolean(currentUserId && student.id === currentUserId);
              const href = isSelf ? '/profile' : `/users/${encodeURIComponent(student.id)}`;
              return (
                <Link
                  key={student.id}
                  href={href}
                  className={`pub-student-chip${isSelf ? ' is-self' : ''}`}
                  aria-label={`View ${student.name}'s profile`}
                >
                  <UserAvatar
                    url={student.avatar_url}
                    name={student.name}
                    size={32}
                  />
                  <span className="pub-student-name">
                    {student.name}
                    {isSelf && <span className="pub-self-tag">YOU</span>}
                  </span>
                </Link>
              );
            })}
          </div>
        )}

        {totalStudentPages > 1 && (
          <div className="pub-comm-pager">
            <span>
              Page {safeStudentPage} of {totalStudentPages} ({filteredStudents.length} shown)
            </span>
            <div style={{ display: 'inline-flex', gap: '6px' }}>
              <button
                type="button"
                className="pub-comm-page-btn"
                disabled={safeStudentPage <= 1}
                onClick={() => setStudentPage((p) => Math.max(1, p - 1))}
                aria-label="Previous students page"
              >
                <ChevronLeft size={13} /> Prev
              </button>
              <button
                type="button"
                className="pub-comm-page-btn"
                disabled={safeStudentPage >= totalStudentPages}
                onClick={() => setStudentPage((p) => Math.min(totalStudentPages, p + 1))}
                aria-label="Next students page"
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}

        {community.enrolledTruncated && (
          <p className="pub-comm-note">
            Showing the {community.enrolledStudents.length} most recently enrolled students of {community.totalEnrolledStudents}.
          </p>
        )}
      </div>

      {/* 2. Sheet Leaderboard (reuses SheetLeaderboardList + get_sheet_community_stats RPC) */}
      <div className="pub-comm-card">
        <div className="pub-comm-header">
          <div className="pub-comm-title-wrap">
            <span className="pub-comm-icon pub-comm-icon-gold" aria-hidden="true">
              <Trophy size={15} />
            </span>
            <div>
              <h2 className="pub-comm-title">Sheet Leaderboard</h2>
              <p className="pub-comm-sub">
                {community.totalSolvers} solver{community.totalSolvers === 1 ? '' : 's'} · Avg {avgSolved} solved · This sheet only
              </p>
            </div>
          </div>
          {updatedLabel && (
            <span className="pub-comm-updated" title="Leaderboard snapshot refresh time">
              <Clock size={11} aria-hidden="true" /> {updatedLabel}
            </span>
          )}
        </div>

        {/* Logged-in student standing banner (shown even if outside top page or unranked) */}
        {currentUserRankInfo && (
          <div className="pub-self-rank-bar">
            {currentUserRankInfo.ranked ? (
              <span>
                Your Rank: <strong style={{ color: '#22c55e' }}>#{currentUserRankInfo.rank}</strong> of {community.totalSolvers} solver{community.totalSolvers === 1 ? '' : 's'} · <strong>{currentUserRankInfo.solvedCount} / {totalProblems}</strong> solved
              </span>
            ) : (
              <span>
                Not ranked yet on this sheet — solve your first accepted problem to join the leaderboard!
              </span>
            )}
          </div>
        )}

        {fullLeaderboardRows.length > 3 && (
          <div className="pub-comm-search-wrap">
            <Search size={14} className="pub-comm-search-icon" aria-hidden="true" />
            <input
              type="text"
              className="pub-comm-search-input"
              placeholder="Search leaderboard by student name..."
              aria-label="Search leaderboard by student name"
              value={leaderSearch}
              onChange={(e) => setLeaderSearch(e.target.value)}
            />
          </div>
        )}

        {fullLeaderboardRows.length === 0 ? (
          <div className="pub-comm-empty">
            No accepted submissions on this sheet yet. Start solving to claim Rank #1!
          </div>
        ) : (
          <SheetLeaderboardList
            entries={filteredLeaderboardRows}
            fullEntriesForRank={fullLeaderboardRows}
            totalItemsCount={totalProblems}
            showProgressBar={true}
            itemLabel="solvers"
            emptyMessage={`No ranked students matching "${leaderSearch.trim()}".`}
          />
        )}
      </div>
    </section>
  );
}

