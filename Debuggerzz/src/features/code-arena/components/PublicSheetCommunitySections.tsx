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
import Modal from '@/components/ui/Modal';
import UserAvatar from '@/components/shared/UserAvatar';
import SheetLeaderboardList, { type SheetLeaderboardRow } from './SheetLeaderboardList';
import type { PublicSheetCommunitySummary } from '@/lib/sheet-cache';

const STUDENTS_PER_PAGE = 10;

interface PublicSheetCommunitySectionsProps {
  community: PublicSheetCommunitySummary;
  totalProblems: number;
  currentUserId?: string | null;
}

function formatDateIst(iso: string | null | undefined, includeTime = false): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  if (includeTime) {
    return `${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d)} IST`;
  }
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export default function PublicSheetCommunitySections({
  community,
  totalProblems,
  currentUserId = null,
}: PublicSheetCommunitySectionsProps) {
  const [activeModal, setActiveModal] = useState<'enrolled' | 'solvers' | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const [solverSearch, setSolverSearch] = useState('');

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
    const q = solverSearch.trim().toLowerCase();
    if (!q) return fullLeaderboardRows;
    return fullLeaderboardRows.filter((row) => row.name.toLowerCase().includes(q));
  }, [fullLeaderboardRows, solverSearch]);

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
    return { ranked: false as const };
  }, [currentUserId, fullLeaderboardRows]);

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

  const updatedLabel = formatDateIst(community.lastUpdatedAt, true);
  const avgSolved =
    community.totalSolvers > 0
      ? (community.totalSolvedSum / community.totalSolvers).toFixed(1)
      : '0.0';

  const closeModal = () => setActiveModal(null);

  return (
    <>
      {/* Two compact trigger buttons only — zero large inline cards */}
      <div className="pub-comm-actions" role="group" aria-label="Sheet community">
        <button
          type="button"
          className="pub-comm-trigger"
          onClick={() => {
            setStudentSearch('');
            setStudentPage(1);
            setActiveModal('enrolled');
          }}
        >
          <Users size={15} className="pub-comm-trigger-icon" aria-hidden="true" />
          <span>Enrolled Students</span>
          <span className="pub-comm-trigger-count">{community.totalEnrolledStudents}</span>
        </button>

        <button
          type="button"
          className="pub-comm-trigger pub-comm-trigger-gold"
          onClick={() => {
            setSolverSearch('');
            setActiveModal('solvers');
          }}
        >
          <Trophy size={15} className="pub-comm-trigger-icon-gold" aria-hidden="true" />
          <span>Active Solvers</span>
          <span className="pub-comm-trigger-count pub-comm-trigger-count-gold">
            {community.totalSolvers}
          </span>
        </button>
      </div>

      {/* Enrolled Students Modal */}
      <Modal
        isOpen={activeModal === 'enrolled'}
        onClose={closeModal}
        title={`Enrolled Students (${community.totalEnrolledStudents})`}
        size="md"
        hideScrollbar
      >
        <div className="pub-modal-stack">
          <div className="pub-modal-meta-row">
            <span className="pub-comm-count-badge">
              {community.totalEnrolledStudents} enrolled
            </span>
            {community.enrolledTruncated && (
              <span className="pub-comm-note">
                Showing {community.enrolledStudents.length} most recent
              </span>
            )}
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
            <div className="pub-modal-student-list">
              {pagedStudents.map((student) => {
                const isSelf = Boolean(currentUserId && student.id === currentUserId);
                const href = isSelf ? '/profile' : `/users/${encodeURIComponent(student.id)}`;
                const enrolledDate = formatDateIst(student.enrolled_at, false);
                return (
                  <Link
                    key={student.id}
                    href={href}
                    className={`pub-modal-student-row${isSelf ? ' is-self' : ''}`}
                    aria-label={`View ${student.name}'s profile`}
                  >
                    <UserAvatar url={student.avatar_url} name={student.name} size={34} />
                    <div className="pub-modal-student-info">
                      <div className="pub-student-name">
                        <span>{student.name}</span>
                        {isSelf && <span className="pub-self-tag">YOU</span>}
                      </div>
                      {enrolledDate && (
                        <div className="pub-modal-student-sub">Enrolled {enrolledDate}</div>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}

          {filteredStudents.length > 0 && (
            <div className="pub-comm-pager">
              <span>
                Page {safeStudentPage} of {totalStudentPages} · {filteredStudents.length} total
              </span>
              <div style={{ display: 'inline-flex', gap: '6px' }}>
                <button
                  type="button"
                  className="pub-comm-page-btn"
                  disabled={safeStudentPage <= 1}
                  onClick={() => setStudentPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={13} /> Prev
                </button>
                <button
                  type="button"
                  className="pub-comm-page-btn"
                  disabled={safeStudentPage >= totalStudentPages}
                  onClick={() => setStudentPage((p) => Math.min(totalStudentPages, p + 1))}
                  aria-label="Next page"
                >
                  Next <ChevronRight size={13} />
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Active Solvers Modal (reuses SheetLeaderboardList + get_sheet_community_stats RPC) */}
      <Modal
        isOpen={activeModal === 'solvers'}
        onClose={closeModal}
        title={`Active Solvers (${community.totalSolvers})`}
        size="lg"
        hideScrollbar
        contentClassName="lb-leaderboard-modal"
      >
        <div className="pub-modal-stack">
          <div className="pub-modal-meta-row">
            <span className="pub-comm-count-badge pub-comm-count-badge-gold">
              {community.totalSolvers} active solver{community.totalSolvers === 1 ? '' : 's'} · Avg {avgSolved} solved
            </span>
            {updatedLabel && (
              <span className="pub-comm-updated" title="Leaderboard snapshot refresh time">
                <Clock size={11} aria-hidden="true" /> {updatedLabel}
              </span>
            )}
          </div>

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

          {fullLeaderboardRows.length > 0 && (
            <div className="pub-comm-search-wrap">
              <Search size={14} className="pub-comm-search-icon" aria-hidden="true" />
              <input
                type="text"
                className="pub-comm-search-input"
                placeholder="Search active solvers by name..."
                aria-label="Search active solvers by name"
                value={solverSearch}
                onChange={(e) => setSolverSearch(e.target.value)}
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
              emptyMessage={`No active solvers matching "${solverSearch.trim()}".`}
            />
          )}
        </div>
      </Modal>
    </>
  );
}
