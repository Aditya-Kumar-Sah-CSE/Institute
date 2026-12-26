'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  Trophy, ArrowLeft, BookOpen, CheckCircle2, Circle,
  ExternalLink, Code2, ArrowRight, Award, Play, Pencil, Users,
  Lock, Shield, Globe, KeyRound, AlertCircle, Video, FileText, Share2, Check, BarChart2, Search, Image,
  RefreshCw, RotateCcw, Eye, Copy, ChevronLeft, ChevronRight, Star, Edit3, X
} from 'lucide-react';
import {
  useSheetProblemsQuery,
  useDebouncedValue,
  fetchProblemSolutionCached,
  invalidateSheetSolutionCache,
  type SheetCatalogueResponse,
} from '../hooks/useSheetProblemsQuery';
import Card from '@/components/ui/Card';
import { useRouter } from 'next/navigation';
import CreateSheetWizard from './CreateSheetWizard';
import Modal from '@/components/ui/Modal';
import MarkdownRenderer from '@/components/ui/MarkdownRenderer';
import SolutionEditor from './SolutionEditor';
import SheetReviewsSection from './SheetReviewsSection';
import { RoadmapRevisionView, RoadmapTheoryModulesView } from './roadmap/RoadmapTheoryAndRevision';
import type { RoadmapLevel, RoadmapProblem, RoadmapProblemProgress } from '../data/roadmapSheetTypes';
import './roadmap/RoadmapSheet.css';
import { calculateMotivationalAnalytics } from '../lib/motivational-engine';
import { SolvedStatusMap } from '@/lib/coding-platforms/solved-matcher';
import { useLivePageContext } from '@/features/analytics/context/LivePageContext';
import './CodeArena.css';
import ProgressBarMascot from '@/components/shared/ProgressBarMascot';
import SheetLeaderboardList from './SheetLeaderboardList';
import PlatformLinkIcons from './PlatformLinkIcons';
import { getProblemExternalLinks } from '../utils/externalLinks';

type Problem = {
  id: string;
  title: string;
  difficulty: string;
  source_type: string;
  external_platform?: string;
  external_problem_id?: string;
  external_url?: string;
  tags?: string[];
  order_index: number;
  youtube_url?: string | null;
  has_text_solution?: boolean;
  text_solution?: string | null;
  metadata?: Record<string, any> | null;
};

type Sheet = {
  id: string;
  slug?: string;
  title: string;
  description: string;
  created_by: string;
  enrollment_access?: string;
  enrollment_passcode?: string;
  problems: Problem[];
  attachment_url?: string | null;
  attachment_type?: string | null;
  youtube_url?: string | null;
};

type Solver = {
  id: string;
  name: string;
  avatar_url?: string;
  solvedCount: number;
};

export default function SheetDetailClient({
  sheet,
  solvedProblemIds,
  solvedStatusMap = {},
  isInstructor,
  currentUser,
  totalStudentsSolving = 0,
  totalEnrolledSolvers = 0,
  totalEnrolled = 0,
  avgQuestionsSolved = '0',
  solversLeaderboard = [],
  enrolledStudents = [],
  enrollmentAccess = 'public',
  isEnrolled: initialIsEnrolled = false,
  reviewsData,
  roadmapLevels = [],
  initialProblemsPage,
  initialTotalCount,
  initialLevelSolvedCounts,
}: {
  sheet: Sheet;
  solvedProblemIds: string[];
  solvedStatusMap?: SolvedStatusMap;
  isInstructor?: boolean;
  currentUser?: any;
  totalStudentsSolving?: number;
  totalEnrolledSolvers?: number;
  totalEnrolled?: number;
  avgQuestionsSolved?: string;
  solversLeaderboard?: Solver[];
  enrolledStudents?: { id: string; name: string; avatar_url?: string | null; email: string; enrolled_at?: string }[];
  enrollmentAccess?: string;
  isEnrolled?: boolean;
  reviewsData?: any;
  roadmapLevels?: RoadmapLevel[];
  initialProblemsPage?: SheetCatalogueResponse;
  initialTotalCount?: number;
  initialLevelSolvedCounts?: Record<number, number>;
}) {
  const router = useRouter();
  const [showRoadmapTheoryModal, setShowRoadmapTheoryModal] = useState(false);
  const [showRoadmapRevisionModal, setShowRoadmapRevisionModal] = useState(false);
  const unlockedRoadmapLevels = roadmapLevels.filter((l) => l.is_unlocked);
  const [activeRoadmapLevelNum, setActiveRoadmapLevelNum] = useState<number>(
    unlockedRoadmapLevels[0]?.level_number || roadmapLevels[0]?.level_number || 1
  );
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<'ALL' | number>('ALL');
  const [selectedTopicFilter, setSelectedTopicFilter] = useState<string>('ALL');
  const activeRoadmapLevel =
    unlockedRoadmapLevels.find((l) => l.level_number === activeRoadmapLevelNum) ||
    unlockedRoadmapLevels[0] ||
    roadmapLevels[0];

  const getProblemLevelNumber = (p: Problem): number | null => {
    const lvlTag = (p.tags || []).find((t) => /^Level\s+\d+$/i.test(t));
    if (lvlTag) return Number(lvlTag.replace(/\D+/g, '')) || null;
    const codeMatch = String(p.external_problem_id || '').match(/^L(\d+)-/i);
    return codeMatch ? Number(codeMatch[1]) : null;
  };
  const [isMounted, setIsMounted] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isEnrolled, setIsEnrolled] = useState(initialIsEnrolled);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);
  const [showSolversModal, setShowSolversModal] = useState(false);
  const [solverSearch, setSolverSearch] = useState('');
  const [showEnrolledModal, setShowEnrolledModal] = useState(false);
  const [enrolledSearch, setEnrolledSearch] = useState('');
  const [showReviewsModal, setShowReviewsModal] = useState(false);
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);

  // 20 problems per page pagination + server-side search/filter state
  const [currentProblemPage, setCurrentProblemPage] = useState(1);
  const PROBLEMS_PER_PAGE = 20;
  const serverPaginated = Boolean(initialProblemsPage);
  const [problemSearch, setProblemSearch] = useState('');
  const debouncedProblemSearch = useDebouncedValue(problemSearch, 350);
  const [difficultyFilter, setDifficultyFilter] = useState<'ALL' | 'EASY' | 'MEDIUM' | 'HARD'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'solved' | 'unsolved'>('all');
  const problemsSectionRef = useRef<HTMLElement | null>(null);

  const filteredSolvers = solversLeaderboard.filter(s =>
    s.name.toLowerCase().includes(solverSearch.toLowerCase())
  );

  const filteredEnrolled = enrolledStudents.filter(s =>
    s.name.toLowerCase().includes(enrolledSearch.toLowerCase()) ||
    s.email.toLowerCase().includes(enrolledSearch.toLowerCase())
  );

  const { setLiveContext } = useLivePageContext();

  useEffect(() => {
    setIsMounted(true);

    const visibleProblems = (sheet.problems || []).map((p, idx) => ({
      id: p.id,
      number: p.order_index || (idx + 1),
      title: p.title,
      topic: p.tags?.[0] || p.source_type || 'DSA',
      difficulty: p.difficulty || 'Medium',
      solved: solvedProblemIds.includes(p.id)
    }));

    const totalProbs = initialTotalCount ?? sheet.problems?.length ?? 0;
    const solvedProbs = solvedProblemIds.length;
    const pct = totalProbs > 0 ? Math.round((solvedProbs / totalProbs) * 100) : 0;

    setLiveContext({
      route: `/code-arena/sheets/${sheet.id}`,
      pageType: 'dsa_sheet_detail',
      pageTitle: sheet.title,
      loadState: 'ready',
      currentEntity: {
        type: 'sheet',
        id: sheet.id,
        title: sheet.title,
        metadata: {
          totalProblems: totalProbs,
          solvedProblems: solvedProbs,
          progress: pct
        }
      },
      visibleEntities: {
        problems: visibleProblems
      },
      availableActions: ['open_problem', 'search_youtube', 'filter_problems']
    });
  }, [sheet, solvedProblemIds, initialTotalCount, setLiveContext]);

  const handleCopyShareLink = async () => {
    const shareUrl = `${window.location.origin}/share/sheet/${sheet.slug || sheet.id}`;
    try {
      if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        await navigator.share({
          title: sheet.title,
          text: `Check out this coding practice sheet: ${sheet.title}`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    } catch {
      prompt('Copy public share link:', shareUrl);
    }
  };

  // Modals for YT Video and Text Solution
  const [activeVideoProblem, setActiveVideoProblem] = useState<Problem | null>(null);
  const [activeSolutionProblem, setActiveSolutionProblem] = useState<Problem | null>(null);
  const [loadingSolution, setLoadingSolution] = useState(false);
  const [editProblem, setEditProblem] = useState<Problem | null>(null);

  // Last Solution Modal State
  const [activeLastSubmissionProblem, setActiveLastSubmissionProblem] = useState<Problem | null>(null);
  const [lastSubmissionData, setLastSubmissionData] = useState<{
    id?: string;
    code?: string;
    language?: string;
    status?: string;
    runtime?: number;
    memory?: number;
    createdAt?: string;
    externalInfo?: { platform?: string; externalUrl?: string; title?: string } | null;
  } | null>(null);
  const [loadingLastSubmission, setLoadingLastSubmission] = useState(false);
  const [syncingAccounts, setSyncingAccounts] = useState(false);
  const [copiedSubmissionCode, setCopiedSubmissionCode] = useState(false);

  // Edit fields
  const [editProblemTitle, setEditProblemTitle] = useState('');
  const [editProblemDifficulty, setEditProblemDifficulty] = useState('Medium');
  const [editYoutubeUrl, setEditYoutubeUrl] = useState('');
  const [editSolutionText, setEditSolutionText] = useState('');
  const [savingSolution, setSavingSolution] = useState(false);

  const handleSyncAccounts = async () => {
    setSyncingAccounts(true);
    try {
      await Promise.allSettled([
        fetch('/api/coding/accounts/LEETCODE/sync', { method: 'POST' }),
        fetch('/api/coding/accounts/CODEFORCES/sync', { method: 'POST' }),
        fetch('/api/coding/accounts/CODECHEF/sync', { method: 'POST' }),
        fetch('/api/coding/accounts/GEEKSFORGEEKS/sync', { method: 'POST' }),
      ]);
      router.refresh();
    } catch {
      // Ignore network errors
    } finally {
      setSyncingAccounts(false);
    }
  };

  const handleViewLastSolution = async (problem: Problem) => {
    setActiveLastSubmissionProblem(problem);
    setLoadingLastSubmission(true);
    setLastSubmissionData(null);
    setCopiedSubmissionCode(false);

    try {
      const res = await fetch(`/api/coding/problems/${problem.id}/last-submission`);
      const json = await res.json();

      if (res.ok && json.success) {
        if (json.data) {
          setLastSubmissionData(json.data);
        } else {
          setLastSubmissionData({ externalInfo: json.externalInfo });
        }
      } else {
        setLastSubmissionData(null);
      }
    } catch {
      setLastSubmissionData(null);
    } finally {
      setLoadingLastSubmission(false);
    }
  };
  
  // Motivational Engine State
  const [activityLog, setActivityLog] = useState<{date: string, problems_solved: number}[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [avgTimeSolveStr, setAvgTimeSolveStr] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('smartlearn_solved_problem_times');
      if (raw) {
        const map = JSON.parse(raw);
        const times = (Object.values(map) as any[]).map(i => Number(i.timeSeconds) || 0).filter(t => t > 0);
        if (times.length > 0) {
          const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
          const mins = Math.floor(avg / 60);
          const secs = avg % 60;
          setAvgTimeSolveStr(mins > 0 ? `${mins}m ${secs}s` : `${secs}s`);
        }
      }
    } catch {}
  }, []);

  const problems = sheet.problems || [];
  const totalProblems = initialTotalCount ?? problems.length;
  const solvedProblems = serverPaginated
    ? solvedProblemIds.length
    : problems.filter(p => solvedProblemIds.includes(p.id)).length;
  const progressPct = totalProblems > 0 ? Math.round((solvedProblems / totalProblems) * 100) : 0;
  const isCompleted = progressPct === 100 && totalProblems > 0;

  useEffect(() => {
    if (currentUser?.id) {
      fetch('/api/coding/activity')
        .then(res => res.json())
        .then(data => {
          if (data.activity) {
            setActivityLog(data.activity);
            setAnalytics(calculateMotivationalAnalytics(data.activity, totalProblems, solvedProblems));
          }
        })
        .catch(() => {});
    }
  }, [currentUser?.id, totalProblems, solvedProblems]);

  const isCreator = currentUser?.id === sheet.created_by;
  const canEdit = isInstructor || isCreator;
  // Instructors/admins and creators bypass enrollment gate
  const hasAccess = canEdit || isEnrolled || enrollmentAccess === 'public';

  const queryParams = useMemo(
    () => ({
      page: currentProblemPage,
      limit: PROBLEMS_PER_PAGE,
      q: debouncedProblemSearch,
      difficulty: difficultyFilter === 'ALL' ? '' : difficultyFilter,
      topic: selectedTopicFilter === 'ALL' ? '' : selectedTopicFilter,
      level: selectedLevelFilter,
      status: statusFilter,
    }),
    [currentProblemPage, debouncedProblemSearch, difficultyFilter, selectedTopicFilter, selectedLevelFilter, statusFilter]
  );

  const {
    data: serverPageData,
    isLoading: isLoadingPage,
    isFetching: isFetchingPage,
    error: pageFetchError,
    prefetch: prefetchProblemsPage,
    refetch: refetchProblemsPage,
    patchLocalProblem,
  } = useSheetProblemsQuery({
    sheetId: sheet.id,
    params: queryParams,
    initialData: initialProblemsPage,
    enabled: serverPaginated && hasAccess,
  });

  // Reset to page 1 when search changes
  const prevSearchRef = useRef(debouncedProblemSearch);
  useEffect(() => {
    if (prevSearchRef.current !== debouncedProblemSearch) {
      prevSearchRef.current = debouncedProblemSearch;
      setCurrentProblemPage(1);
    }
  }, [debouncedProblemSearch]);

  // Prefetch next page in background after current page finishes loading
  useEffect(() => {
    if (!serverPaginated || !hasAccess || !serverPageData?.has_next_page) return;
    const t = setTimeout(() => {
      prefetchProblemsPage({
        ...queryParams,
        page: currentProblemPage + 1,
        cursor: null,
      });
    }, 180);
    return () => clearTimeout(t);
  }, [serverPaginated, hasAccess, serverPageData?.has_next_page, queryParams, currentProblemPage, prefetchProblemsPage]);

  const effectiveSolvedMap: SolvedStatusMap = useMemo(
    () => ({
      ...solvedStatusMap,
      ...(serverPageData?.solved_status_map || {}),
    }),
    [solvedStatusMap, serverPageData?.solved_status_map]
  );

  useEffect(() => {
    if (!canEdit || typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).get('edit') === '1') {
      setIsEditing(true);
    }
  }, [canEdit]);

  const getYoutubeEmbedUrl = (url: string) => {
    if (!url) return '';
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = url.match(regExp);
    const videoId = (match && match[2].length === 11) ? match[2] : null;
    if (videoId) {
      return `https://www.youtube.com/embed/${videoId}`;
    }
    return '';
  };

  const handleWatchVideo = (problem: Problem) => {
    setActiveVideoProblem(problem);
  };

  const handleReadSolution = async (problem: Problem) => {
    setActiveSolutionProblem(problem);
    if (!problem.text_solution && (problem.has_text_solution || serverPaginated)) {
      setLoadingSolution(true);
      try {
        const detail = await fetchProblemSolutionCached(sheet.id, problem.id);
        setActiveSolutionProblem((prev) =>
          prev && prev.id === problem.id
            ? { ...prev, text_solution: detail.text_solution, youtube_url: detail.youtube_url ?? prev.youtube_url }
            : prev
        );
      } catch {
        // Modal gracefully shows fallback message
      } finally {
        setLoadingSolution(false);
      }
    }
  };

  const handleEditSolution = async (problem: Problem) => {
    setEditProblem(problem);
    setEditProblemTitle(problem.title || '');
    setEditProblemDifficulty(problem.difficulty || 'Medium');
    setEditYoutubeUrl(problem.youtube_url || '');
    setEditSolutionText(problem.text_solution || '');
    if (!problem.text_solution && (problem.has_text_solution || serverPaginated)) {
      try {
        const detail = await fetchProblemSolutionCached(sheet.id, problem.id);
        setEditYoutubeUrl((prev) => prev || detail.youtube_url || '');
        setEditSolutionText(detail.text_solution || '');
      } catch {
        // Keep current fields editable
      }
    }
  };

  const handleSaveProblemSolution = async () => {
    if (!editProblem) return;
    setSavingSolution(true);
    try {
      const nextTitle = editProblemTitle.trim() || editProblem.title;
      const nextYoutube = editYoutubeUrl.trim();
      const nextSol = editSolutionText.trim();
      const res = await fetch(`/api/coding/sheets/${sheet.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          editTarget: 'dsa_problem',
          questionData: {
            id: editProblem.id,
            title: nextTitle,
            difficulty: editProblemDifficulty,
            youtube_url: nextYoutube,
            text_solution: nextSol,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error?.message || 'Failed to save problem.');
      } else {
        invalidateSheetSolutionCache(sheet.id, editProblem.id);
        patchLocalProblem(editProblem.id, {
          title: nextTitle,
          difficulty: editProblemDifficulty,
          youtube_url: nextYoutube || null,
          has_text_solution: Boolean(nextSol),
        });
        setEditProblem(null);
        router.refresh();
      }
    } catch {
      alert('Network error. Failed to save problem.');
    } finally {
      setSavingSolution(false);
    }
  };

  const [claimingCert, setClaimingCert] = useState(false);
  const [certError, setCertError] = useState('');

  const handleClaimCertificate = async () => {
    setClaimingCert(true);
    setCertError('');
    try {
      const res = await fetch(`/api/coding/sheets/${sheet.id}/certificate`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setCertError(json.error || 'Failed to generate certificate.');
      } else if (json.data?.id) {
        router.push(`/certificates/${json.data.id}`);
      }
    } catch {
      setCertError('Network error while claiming certificate.');
    } finally {
      setClaimingCert(false);
    }
  };

  const handleEnroll = async () => {
    setEnrolling(true);
    setEnrollError('');
    try {
      const body: any = {};
      if (enrollmentAccess === 'restricted') {
        body.passcode = passcodeInput.trim();
      }

      const res = await fetch(`/api/coding/sheets/${sheet.id}/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setEnrollError(json.error?.message || 'Enrollment failed.');
      } else {
        setIsEnrolled(true);
        router.refresh();
      }
    } catch {
      setEnrollError('Network error. Please try again.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleOpenReviewsModal = () => {
    setShowReviewsModal(true);
  };

  return (
    <div className="code-arena-page" suppressHydrationWarning style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingBottom: '2rem' }}>
      {/* Header Bar */}
      <header className="code-arena-header-compact" style={{ marginTop: '0px' }}>
        <div className="code-arena-header-left">
          <Link
            href="/code-arena/sheets"
            className="oj-icon-btn"
            title="Back to Sheets"
            style={{ display: 'inline-flex', alignItems: 'center', color: 'inherit', textDecoration: 'none', marginRight: '6px' }}
          >
            <ArrowLeft size={16} />
          </Link>
          <div className="code-arena-logo-box">
            <BookOpen size={18} />
          </div>
          <h1 className="code-arena-header-title">
            DSA Sheet
            <span className="code-arena-badge-sub">Code Arena</span>
          </h1>
        </div>

        <div className="code-arena-header-actions" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }} suppressHydrationWarning>
          <button
            type="button"
            onClick={handleSyncAccounts}
            disabled={syncingAccounts}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: syncingAccounts ? 'var(--subtle-green)' : 'var(--secondary)',
              border: syncingAccounts ? '1px solid var(--primary)' : '1px solid var(--border)',
              color: syncingAccounts ? 'var(--primary)' : 'var(--foreground)',
              padding: '4px 12px',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: syncingAccounts ? 'wait' : 'pointer',
              transition: 'all 0.2s ease',
            }}
            title="Sync solved problems from connected LeetCode and Codeforces accounts"
          >
            <RefreshCw size={12} className={syncingAccounts ? 'spin-icon' : ''} />
            {syncingAccounts ? 'Syncing...' : 'Sync Connected Accounts'}
          </button>

          <button
            type="button"
            onClick={handleCopyShareLink}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: copiedShare ? 'rgba(34, 197, 94, 0.15)' : 'rgba(255,255,255,0.05)',
              border: copiedShare ? '1px solid rgba(34, 197, 94, 0.4)' : '1px solid var(--glass-border)',
              color: copiedShare ? '#4ade80' : 'var(--text-main)',
              padding: '4px 12px',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            {copiedShare ? <Check size={12} /> : <Share2 size={12} />}
            {copiedShare ? 'Copied Link!' : 'Share Link'}
          </button>

          <button
            type="button"
            onClick={() => setIsHeaderCollapsed((v) => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: isHeaderCollapsed ? 'var(--subtle-green)' : 'var(--secondary)',
              border: isHeaderCollapsed ? '1px solid var(--primary)' : '1px solid var(--border)',
              color: isHeaderCollapsed ? 'var(--primary)' : 'var(--foreground)',
              padding: '4px 12px',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
            title={isHeaderCollapsed ? 'Show Sheet Overview & Stats' : 'Hide Overview Hero (Focus Problems)'}
          >
            <BarChart2 size={12} />
            {isHeaderCollapsed ? `Overview (${progressPct}%)` : 'Focus List'}
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-main)',
                padding: '4px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'background 0.2s ease',
              }}
              onMouseOver={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
              onMouseOut={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
            >
              <Pencil size={12} /> Edit Sheet
            </button>
          )}
          {/* Access type badge */}
          {enrollmentAccess === 'public' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#4ade80', background: 'rgba(34,197,94,0.08)', padding: '3px 10px', borderRadius: '10px', fontWeight: 600 }}>
              <Globe size={12} /> Public
            </div>
          )}
          {enrollmentAccess === 'restricted' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#facc15', background: 'rgba(250,204,21,0.08)', padding: '3px 10px', borderRadius: '10px', fontWeight: 600 }}>
              <Shield size={12} /> Restricted
            </div>
          )}
          {enrollmentAccess === 'private' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#f87171', background: 'rgba(248,113,113,0.08)', padding: '3px 10px', borderRadius: '10px', fontWeight: 600 }}>
              <Lock size={12} /> Private
            </div>
          )}
        </div>
      </header>

      {/* Creator Analytics Panel */}
      {!isHeaderCollapsed && isCreator && (
        <div style={{ background: 'rgba(34, 197, 94, 0.05)', border: '1px solid rgba(34, 197, 94, 0.2)', padding: '16px 20px', borderRadius: 'var(--radius-md)', display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>Creator Analytics</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#22c55e' }}>{sheet.title}</div>
          </div>
          <div style={{ height: '30px', width: '1px', background: 'rgba(255,255,255,0.1)' }} />
          <div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>Total Problems</div>
            <div style={{ fontSize: '14px', fontWeight: 700 }}>{totalProblems}</div>
          </div>
          <div style={{ height: '30px', width: '1px', background: 'rgba(255,255,255,0.1)' }} />
          <div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>Students Solving</div>
            <div style={{ fontSize: '14px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Users size={14} className="text-neon-cyan" /> {totalStudentsSolving}
            </div>
          </div>
          <div style={{ height: '30px', width: '1px', background: 'rgba(255,255,255,0.1)' }} />
          <div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>Access</div>
            <div style={{ fontSize: '14px', fontWeight: 700, textTransform: 'capitalize' }}>{enrollmentAccess}</div>
          </div>
        </div>
      )}

      {/* Hero Overview */}
      {!isHeaderCollapsed && (
      <div className="sheet-hero-overview">
        <div className="sheet-hero-left">
          <h2 style={{ fontSize: 'var(--text-xl)', fontWeight: 800, margin: '0 0 6px 0' }} className="text-gradient">
            {sheet.title}
          </h2>
          <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: '0 0 12px 0', maxWidth: '520px' }}>
            {sheet.description || 'Practice curated coding questions.'}
          </p>

          {/* Reference Material & Video Explanation Section */}
          {(sheet.attachment_url || sheet.youtube_url || activeRoadmapLevel) && (
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px' }}>
              {activeRoadmapLevel && (activeRoadmapLevel.theory_modules?.length || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRoadmapTheoryModal(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    background: 'var(--subtle-green)',
                    border: '1px solid var(--border)',
                    color: 'var(--primary)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <BookOpen size={14} /> Level {activeRoadmapLevel.level_number} Theory ({activeRoadmapLevel.theory_modules.length})
                </button>
              )}
              {activeRoadmapLevel && activeRoadmapLevel.revision_data && Object.keys(activeRoadmapLevel.revision_data).length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRoadmapRevisionModal(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    background: 'var(--secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--foreground)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <BookOpen size={14} /> Level {activeRoadmapLevel.level_number} Revision & Cheat Sheet
                </button>
              )}
              {sheet.youtube_url && (
                <button
                  type="button"
                  onClick={() => setActiveVideoProblem({ id: 'sheet-overview-video', title: sheet.title, difficulty: '', source_type: '', order_index: -1, youtube_url: sheet.youtube_url })}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: '#ef4444',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.2)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.12)'; }}
                >
                  <Video size={14} fill="currentColor" style={{ opacity: 0.8 }} /> Watch Explanation Video
                </button>
              )}

              {sheet.attachment_url && (
                <a
                  href={sheet.attachment_url}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    background: sheet.attachment_type === 'pdf' ? 'rgba(239,68,68,0.06)' : 'var(--subtle-green)',
                    border: sheet.attachment_type === 'pdf' ? '1px solid rgba(239,68,68,0.2)' : '1px solid var(--border)',
                    color: sheet.attachment_type === 'pdf' ? '#ef4444' : 'var(--primary)',
                    fontSize: '12px',
                    fontWeight: 700,
                    textDecoration: 'none',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = sheet.attachment_type === 'pdf' ? 'rgba(239,68,68,0.12)' : 'var(--secondary)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = sheet.attachment_type === 'pdf' ? 'rgba(239,68,68,0.06)' : 'var(--subtle-green)'; }}
                >
                  {sheet.attachment_type === 'pdf' ? <FileText size={14} /> : <Image size={14} />}
                  {sheet.attachment_type === 'pdf' ? 'Download Reference PDF' : 'View Reference Image'}
                </a>
              )}
            </div>
          )}

          </div>

        {/* Middle: Community Solver Stats Grid */}
        <div className="sheet-hero-stats">
          <div className="sheet-stats-container">
            {/* Box 1: Enrolled */}
            <div 
              onClick={() => setShowEnrolledModal(true)}
              className="sheet-stat-box clickable"
            >
              <Users size={15} style={{ color: 'var(--neon-cyan)' }} />
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700, letterSpacing: '0.5px' }}>ENROLLED</div>
                <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>{totalEnrolled} Students</div>
              </div>
            </div>

            {/* Box 2: Solver Enrolled */}
            <div className="sheet-stat-box">
              <CheckCircle2 size={15} style={{ color: '#10b981' }} />
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700, letterSpacing: '0.5px' }}>SOLVER ENROLLED</div>
                <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>{totalStudentsSolving} Students</div>
              </div>
            </div>

            {/* Box 3: Avg Questions Solved */}
            <div className="sheet-stat-box">
              <BarChart2 size={15} style={{ color: 'var(--neon-purple)' }} />
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700, letterSpacing: '0.5px' }}>AVG QUESTIONS</div>
                <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>{avgQuestionsSolved} / {totalProblems}</div>
              </div>
            </div>

            {/* Box 4: View All Solvers */}
            <div 
              onClick={() => setShowSolversModal(true)}
              className="sheet-stat-box clickable"
            >
              <Trophy size={15} style={{ color: '#fbbf24' }} />
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700, letterSpacing: '0.5px' }}>VIEW ALL SOLVER</div>
                <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  Leaderboard ({solversLeaderboard.length})
                  {solversLeaderboard.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', marginLeft: '4px' }}>
                      {solversLeaderboard.slice(0, 3).map((solver, idx) => (
                        <div
                          key={solver.id}
                          style={{
                            width: '16px',
                            height: '16px',
                            borderRadius: '50%',
                            border: '1px solid #18181b',
                            marginLeft: idx > 0 ? '-4px' : '0',
                            overflow: 'hidden',
                            background: '#1e293b',
                            position: 'relative',
                          }}
                          title={`#${idx + 1} ${solver.name}`}
                        >
                          <img
                            src={solver.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(solver.name)}&background=06b6d4&color=fff`}
                            alt={solver.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Box 5: Reviews & Feedback */}
            <div
              onClick={handleOpenReviewsModal}
              className="sheet-stat-box clickable"
              title="View or Write Sheet Reviews"
            >
              <Star size={15} style={{ color: '#f59e0b' }} />
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700, letterSpacing: '0.5px' }}>REVIEWS</div>
                <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>
                  {reviewsData?.stats?.averageRating ? `${reviewsData.stats.averageRating} / 5` : 'New'} ({reviewsData?.stats?.totalReviews || 0})
                </div>
              </div>
            </div>
          </div>
        </div>

        {hasAccess && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '10px', flex: '1 1 260px', minWidth: 0 }}>
            {analytics ? (
               <div style={{ width: '100%', padding: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', borderRadius: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                     <div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>TGT TODAY</div>
                        <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--neon-cyan)' }}>{analytics.targetToday} Problems</div>
                     </div>
                     {avgTimeSolveStr && (
                        <div>
                           <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>AVG. SOLVE TIME</div>
                           <div style={{ fontSize: '15px', fontWeight: 800, color: '#34d399' }}>{avgTimeSolveStr} / prob</div>
                        </div>
                     )}
                     <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>EXP. FINISH</div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-main)' }}>{analytics.expectedFinishDate}</div>
                     </div>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontStyle: 'italic', marginBottom: '12px', borderLeft: '2px solid var(--neon-purple)', paddingLeft: '8px' }}>
                     "{analytics.quote}"
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 'bold', marginBottom: '6px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>PROGRESS {progressPct}%</span>
                    <span style={{ color: isCompleted ? '#22c55e' : 'var(--neon-cyan)' }}>
                      {solvedProblems}/{totalProblems}
                    </span>
                  </div>
                  <div style={{ position: 'relative', width: '100%', height: '8px', background: 'rgba(255,255,255,0.05)', borderRadius: '4px', overflow: 'visible', marginTop: '6px' }}>
                    <div 
                      style={{ 
                        width: `${progressPct}%`, 
                        height: '100%', 
                        background: isCompleted ? 'linear-gradient(90deg, #22c55e, #4ade80)' : 'linear-gradient(90deg, var(--neon-cyan), var(--neon-purple))',
                        borderRadius: '4px',
                        transition: 'width 0.4s ease'
                      }} 
                    />
                    <ProgressBarMascot percent={progressPct} />
                  </div>
               </div>
            ) : (
               <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                 <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 'bold' }}>
                   <span style={{ color: 'var(--text-secondary)' }}>TOTAL PROGRESS</span>
                   <span style={{ color: isCompleted ? '#22c55e' : 'var(--neon-cyan)' }}>
                     {progressPct}% ({solvedProblems}/{totalProblems})
                   </span>
                 </div>
                 <div style={{ position: 'relative', width: '100%', height: '8px', background: 'rgba(255,255,255,0.05)', borderRadius: '4px', overflow: 'visible', marginTop: '4px' }}>
                   <div 
                     style={{ 
                       width: `${progressPct}%`, 
                       height: '100%', 
                       background: isCompleted ? 'linear-gradient(90deg, #22c55e, #4ade80)' : 'linear-gradient(90deg, var(--neon-cyan), var(--neon-purple))',
                       borderRadius: '4px',
                       transition: 'width 0.4s ease'
                     }} 
                   />
                   <ProgressBarMascot percent={progressPct} />
                 </div>
               </div>
            )}

            {isCompleted && (
              <button
                type="button"
                onClick={handleClaimCertificate}
                disabled={claimingCert}
                style={{
                  background: 'linear-gradient(135deg, #fbbf24, #d97706)',
                  border: 'none',
                  color: '#000',
                  padding: '6px 14px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: claimingCert ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 0 12px rgba(251, 191, 36, 0.3)',
                  transition: 'all 0.2s ease',
                  marginTop: '8px'
                }}
              >
                <Award size={14} /> {claimingCert ? 'Generating...' : '🏆 View Certificate'}
              </button>
            )}

            {certError && (
              <span style={{ fontSize: '11px', color: '#f87171', fontWeight: 600 }}>
                {certError}
              </span>
            )}
          </div>
        )}
      </div>
      )}

      {/* Enrollment Gate — shown when student doesn't have access */}
      {!hasAccess && (
        <div
          className="sheet-enrollment-gate"
          style={{
            background: 'rgba(20,20,25,0.6)',
            border: '1px solid var(--glass-border)',
            borderRadius: 'var(--radius-lg)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: '16px',
          }}
        >
          {enrollmentAccess === 'restricted' ? (
            <>
              <div style={{
                width: '56px', height: '56px', borderRadius: '50%',
                background: 'rgba(250,204,21,0.1)', border: '2px solid rgba(250,204,21,0.3)',
                display: 'grid', placeItems: 'center', color: '#facc15',
              }}>
                <KeyRound size={28} />
              </div>
              <div>
                <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 700, margin: '0 0 6px 0' }}>Enrollment Required</h3>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', margin: 0, maxWidth: '400px' }}>
                  This coding sheet requires a passcode to access. Enter the code provided by your instructor to enroll.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', width: '100%', maxWidth: '320px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={passcodeInput}
                  onChange={(e) => { setPasscodeInput(e.target.value); setEnrollError(''); }}
                  placeholder="Enter passcode..."
                  style={{
                    flex: '1 1 160px',
                    minWidth: 0,
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--glass-border)',
                    color: 'var(--text-main)',
                    fontSize: 'var(--text-sm)',
                    outline: 'none',
                    fontFamily: 'monospace',
                    letterSpacing: '1px',
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && passcodeInput.trim()) handleEnroll(); }}
                />
                <button
                  type="button"
                  onClick={handleEnroll}
                  disabled={enrolling || !passcodeInput.trim()}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    padding: '10px 20px', borderRadius: 'var(--radius-sm)',
                    background: 'var(--primary)',
                    border: 'none', color: 'var(--primary-foreground, #ffffff)', fontSize: '13px', fontWeight: 700,
                    cursor: enrolling ? 'wait' : 'pointer', opacity: enrolling || !passcodeInput.trim() ? 0.5 : 1,
                    transition: 'opacity 0.2s ease',
                  }}
                >
                  {enrolling ? 'Enrolling...' : 'Enroll'}
                </button>
              </div>
              {enrollError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#f87171', fontWeight: 600 }}>
                  <AlertCircle size={14} /> {enrollError}
                </div>
              )}
            </>
          ) : (
            /* Private sheet — no way to self-enroll */
            <>
              <div style={{
                width: '56px', height: '56px', borderRadius: '50%',
                background: 'rgba(248,113,113,0.1)', border: '2px solid rgba(248,113,113,0.3)',
                display: 'grid', placeItems: 'center', color: '#f87171',
              }}>
                <Lock size={28} />
              </div>
              <div>
                <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 700, margin: '0 0 6px 0' }}>Enrollment Restricted</h3>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', margin: 0, maxWidth: '400px' }}>
                  You don&apos;t currently have permission to enroll in this coding sheet. Contact your instructor for access.
                </p>
              </div>
            </>
          )}
        </div>
      )}

      {/* Problems Checklist — only shown when user has access */}
      {hasAccess && (() => {
        const localFilteredProblems = serverPaginated
          ? []
          : problems.filter((p) => {
              if (selectedLevelFilter !== 'ALL' && getProblemLevelNumber(p) !== selectedLevelFilter) {
                return false;
              }
              if (selectedTopicFilter !== 'ALL') {
                const topicMatch = (p.tags || []).some((t) =>
                  t.toLowerCase().includes(selectedTopicFilter.toLowerCase())
                );
                if (!topicMatch) return false;
              }
              if (difficultyFilter !== 'ALL' && String(p.difficulty || '').toUpperCase() !== difficultyFilter) {
                return false;
              }
              if (debouncedProblemSearch.trim()) {
                const q = debouncedProblemSearch.trim().toLowerCase();
                if (!p.title.toLowerCase().includes(q) && !String(p.external_problem_id || '').toLowerCase().includes(q)) {
                  return false;
                }
              }
              if (statusFilter !== 'all') {
                const solved = (effectiveSolvedMap[p.id]?.isSolved) ?? solvedProblemIds.includes(p.id);
                if (statusFilter === 'solved' && !solved) return false;
                if (statusFilter === 'unsolved' && solved) return false;
              }
              return true;
            });

        const totalFilteredCount = serverPaginated
          ? (serverPageData?.total_count ?? totalProblems)
          : localFilteredProblems.length;
        const totalProblemPages = Math.max(1, Math.ceil(totalFilteredCount / PROBLEMS_PER_PAGE));
        const safePage = Math.min(currentProblemPage, totalProblemPages);
        const startProblemIdx = (safePage - 1) * PROBLEMS_PER_PAGE;
        const pagedProblems: Problem[] = serverPaginated
          ? ((serverPageData?.items || []) as Problem[])
          : localFilteredProblems.slice(startProblemIdx, startProblemIdx + PROBLEMS_PER_PAGE);
        const hasNextPage = serverPaginated
          ? Boolean(serverPageData?.has_next_page)
          : safePage < totalProblemPages;

        const goToPage = (nextPage: number) => {
          const clamped = Math.max(1, Math.min(nextPage, totalProblemPages));
          setCurrentProblemPage(clamped);
          if (problemsSectionRef.current) {
            const top = problemsSectionRef.current.getBoundingClientRect().top;
            if (top < 0) {
              problemsSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          }
        };

        return (
          <section ref={problemsSectionRef} className="arena-problems-section" style={{ marginTop: '8px' }}>
            {roadmapLevels.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '14px', padding: '12px 14px', borderRadius: '10px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)' }}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLevelFilter('ALL');
                    setSelectedTopicFilter('ALL');
                    setCurrentProblemPage(1);
                  }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: selectedLevelFilter === 'ALL' ? '1px solid var(--primary)' : '1px solid var(--border)',
                    background: selectedLevelFilter === 'ALL' ? 'var(--subtle-green)' : 'var(--secondary)',
                    color: selectedLevelFilter === 'ALL' ? 'var(--primary)' : 'var(--muted-foreground)',
                  }}
                >
                  All Active ({totalProblems})
                </button>
                {roadmapLevels.map((lvl) => {
                  const lvlCount = serverPaginated
                    ? lvl.target_problem_count
                    : problems.filter((p) => getProblemLevelNumber(p) === lvl.level_number).length || lvl.target_problem_count;
                  const lvlSolved = serverPaginated
                    ? (initialLevelSolvedCounts?.[lvl.level_number] || 0)
                    : problems
                        .filter((p) => getProblemLevelNumber(p) === lvl.level_number)
                        .filter((p) => (effectiveSolvedMap[p.id]?.isSolved) ?? solvedProblemIds.includes(p.id)).length;
                  const isActive = selectedLevelFilter === lvl.level_number;
                  return (
                    <button
                      key={lvl.level_number}
                      type="button"
                      disabled={!lvl.is_unlocked}
                      onClick={() => {
                        if (!lvl.is_unlocked) return;
                        setSelectedLevelFilter(lvl.level_number);
                        setActiveRoadmapLevelNum(lvl.level_number);
                        setSelectedTopicFilter('ALL');
                        setCurrentProblemPage(1);
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 12px',
                        borderRadius: '8px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: lvl.is_unlocked ? 'pointer' : 'not-allowed',
                        opacity: lvl.is_unlocked ? 1 : 0.5,
                        border: isActive ? '1px solid var(--primary)' : '1px solid var(--border)',
                        background: isActive ? 'var(--subtle-green)' : 'var(--secondary)',
                        color: isActive ? 'var(--primary)' : 'var(--muted-foreground)',
                      }}
                      title={lvl.subtitle || lvl.title}
                    >
                      {!lvl.is_unlocked && <Lock size={11} />}
                      <span>L{lvl.level_number}: {lvl.title}</span>
                      <span style={{ fontSize: '10.5px', opacity: 0.8 }}>
                        {lvl.is_unlocked ? `(${lvlSolved}/${lvlCount})` : '(Soon)'}
                      </span>
                    </button>
                  );
                })}
                {selectedTopicFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTopicFilter('ALL');
                      setCurrentProblemPage(1);
                    }}
                    style={{
                      marginLeft: 'auto',
                      padding: '5px 10px',
                      borderRadius: '8px',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: '1px solid var(--primary)',
                      background: 'var(--subtle-green)',
                      color: 'var(--primary)',
                    }}
                  >
                    Topic: {selectedTopicFilter} ×
                  </button>
                )}
              </div>
            )}

            {/* Server-side debounced search & filter bar */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                <input
                  type="text"
                  value={problemSearch}
                  onChange={(e) => setProblemSearch(e.target.value)}
                  placeholder="Search problems by title or ID (e.g. L3-001)..."
                  aria-label="Search problems"
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: problemSearch ? '0 30px 0 32px' : '0 12px 0 32px',
                    borderRadius: '8px',
                    background: 'var(--secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--foreground)',
                    fontSize: '12.5px',
                    outline: 'none',
                  }}
                />
                {problemSearch && (
                  <button
                    type="button"
                    onClick={() => setProblemSearch('')}
                    aria-label="Clear search"
                    style={{
                      position: 'absolute',
                      right: '8px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <select
                value={difficultyFilter}
                onChange={(e) => {
                  setDifficultyFilter(e.target.value as 'ALL' | 'EASY' | 'MEDIUM' | 'HARD');
                  setCurrentProblemPage(1);
                }}
                aria-label="Filter by difficulty"
                style={{
                  height: '36px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--foreground)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <option value="ALL">All Difficulties</option>
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | 'solved' | 'unsolved');
                  setCurrentProblemPage(1);
                }}
                aria-label="Filter by completion status"
                style={{
                  height: '36px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--foreground)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <option value="all">All Status</option>
                <option value="solved">Solved</option>
                <option value="unsolved">Unsolved</option>
              </select>
            </div>

            <h3 className="split-sect-title" style={{ fontSize: 'var(--text-md)', fontWeight: 800, marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>
                Problems List ({totalFilteredCount})
                {isFetchingPage && !isLoadingPage && (
                  <span style={{ marginLeft: '8px', fontSize: '11px', color: 'var(--primary)', fontWeight: 600 }}>
                    Updating…
                  </span>
                )}
              </span>
              {totalProblemPages > 1 && (
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>
                  Page {safePage} of {totalProblemPages}
                </span>
              )}
            </h3>

            {pageFetchError && (
              <div style={{ padding: '12px 14px', marginBottom: '12px', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12.5px', color: '#f87171' }}>Could not load problems: {pageFetchError}</span>
                <button
                  type="button"
                  onClick={refetchProblemsPage}
                  style={{ padding: '5px 12px', borderRadius: '6px', background: 'var(--primary)', color: 'var(--primary-foreground)', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Retry
                </button>
              </div>
            )}

            <div className="practice-rows-list" style={{ opacity: isFetchingPage && !isLoadingPage ? 0.7 : 1, transition: 'opacity 150ms ease' }}>
              {isLoadingPage && pagedProblems.length === 0 ? (
                Array.from({ length: 6 }).map((_, sIdx) => (
                  <div
                    key={`skel-${sIdx}`}
                    className="problem-row-item"
                    style={{ minHeight: '72px', background: 'rgba(255,255,255,0.025)', border: '1px solid var(--border)', borderRadius: '10px', opacity: 0.7 }}
                  />
                ))
              ) : pagedProblems.length === 0 ? (
                <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--text-muted)', borderRadius: '10px', border: '1px solid var(--border)', background: 'rgba(255,255,255,0.02)' }}>
                  No problems match your current filters.
                </div>
              ) : null}
              {pagedProblems.map((problem) => {
                const overallIndex = problem.order_index >= 0 ? problem.order_index + 1 : 1;
                const status = effectiveSolvedMap[problem.id];
                const isSolved = status ? status.isSolved : solvedProblemIds.includes(problem.id);
                const sources = status?.sources || (isSolved ? ['ARENA'] : []);

                return (
                  <div 
                    key={problem.id}
                    className="practice-row-item"
                    style={{ 
                      textDecoration: 'none', 
                      cursor: 'default',
                      border: isSolved ? '1px solid var(--primary)' : '1px solid var(--border)',
                      background: isSolved ? 'var(--subtle-green)' : 'var(--card)',
                    }}
                  >
                    <div className="row-item-left">
                      {/* Solved Status Indicator */}
                      <div className="solve-status-box" style={{ cursor: 'pointer' }}>
                        {isSolved ? (
                          <CheckCircle2 size={18} className="text-neon-cyan" />
                        ) : (
                          <Circle size={18} className="text-muted" />
                        )}
                      </div>

                      <div className="row-problem-meta" style={{ marginLeft: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className="row-problem-title" style={{ fontWeight: 700, fontSize: '13px' }}>
                            {/^\d+\.\s/.test(problem.title || '') ? problem.title : `${overallIndex}. ${problem.title}`}
                          </span>

                          {/* Solved Platform Badges */}
                          {isSolved && (
                            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                              {sources.includes('LEETCODE') && (
                                <span style={{ fontSize: '9px', fontWeight: 700, color: '#f97316', background: 'rgba(249, 115, 22, 0.12)', border: '1px solid rgba(249, 115, 22, 0.3)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  <Check size={10} /> Solved on LeetCode
                                </span>
                              )}
                              {sources.includes('CODEFORCES') && (
                                <span style={{ fontSize: '9px', fontWeight: 700, color: 'var(--primary)', background: 'var(--subtle-green)', border: '1px solid var(--border)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  <Check size={10} /> Solved on Codeforces
                                </span>
                              )}
                              {sources.includes('ARENA') && (
                                <span style={{ fontSize: '9px', fontWeight: 700, color: '#10b981', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  <Check size={10} /> Solved in Arena
                                </span>
                              )}
                              {sources.length === 0 && (
                                <span style={{ fontSize: '9px', fontWeight: 700, color: '#10b981', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  <Check size={10} /> Solved
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="row-tags-group" style={{ flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                          <span className="source-label" style={{ fontSize: '9px', padding: '1px 6px' }}>
                            {problem.source_type}
                          </span>
                          {problem.tags?.slice(0, 3).map((tag: string) => (
                            <span key={tag} className="tag-pill" style={{ fontSize: '9px' }}>#{tag}</span>
                          ))}
                          <PlatformLinkIcons links={getProblemExternalLinks(problem)} size="sm" />
                        </div>
                      </div>
                    </div>

                    <div className="row-item-right" style={{ gap: '10px' }}>
                      <span suppressHydrationWarning className={`difficulty-badge-styled difficulty-${problem.difficulty}`} style={{ fontSize: '9px' }}>
                        {problem.difficulty}
                      </span>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {/* View Last Solution Button for Solved Problems */}
                        {isSolved && (
                          <button
                            type="button"
                            onClick={() => handleViewLastSolution(problem)}
                            className="oj-icon-btn"
                            title="View Last Submitted Solution"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '4px 8px',
                              background: 'var(--subtle-green)',
                              border: '1px solid var(--border)',
                              borderRadius: '6px',
                              color: 'var(--primary)',
                              fontSize: '10px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <Eye size={12} /> Last Sol
                          </button>
                        )}

                        {/* Ask YT Button */}
                        <a
                          href={`https://www.youtube.com/results?search_query=${encodeURIComponent(problem.title || problem.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="oj-icon-btn"
                          title="Ask YT - Search on YouTube"
                          style={{ display: 'grid', placeItems: 'center', width: '32px', height: '32px', background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '6px', color: '#ef4444', cursor: 'pointer', textDecoration: 'none' }}
                        >
                          <Search size={13} />
                        </a>

                        {/* Video Solution button if present */}
                        {problem.youtube_url && (
                          <button
                            type="button"
                            onClick={() => handleWatchVideo(problem)}
                            className="oj-icon-btn"
                            title="Watch Video Solution"
                            style={{ display: 'grid', placeItems: 'center', width: '32px', height: '32px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px', color: '#ef4444', cursor: 'pointer' }}
                          >
                            <Video size={13} />
                          </button>
                        )}

                        {/* Text Solution button if present (lazy-loaded on click) */}
                        {(problem.has_text_solution ?? Boolean(problem.text_solution)) && (
                          <button
                            type="button"
                            onClick={() => handleReadSolution(problem)}
                            className="oj-icon-btn"
                            title="Read Text Solution"
                            style={{ display: 'grid', placeItems: 'center', width: '32px', height: '32px', background: 'var(--secondary)', border: '1px solid var(--border)', borderRadius: '6px', color: 'var(--foreground)', cursor: 'pointer' }}
                          >
                            <FileText size={13} />
                          </button>
                        )}

                        {/* Instructor Edit Solution button */}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleEditSolution(problem)}
                            className="oj-icon-btn"
                            title="Manage Solution & Video"
                            style={{ display: 'grid', placeItems: 'center', width: '32px', height: '32px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer' }}
                          >
                            <Pencil size={12} />
                          </button>
                        )}

                        {/* Fallback single official link only if no external_links array */}
                        {getProblemExternalLinks(problem).length === 0 && problem.external_url && (
                          <a
                            href={problem.external_url}
                            target="_blank"
                            rel="noreferrer"
                            className="oj-icon-btn"
                            title="View Official Statement"
                            style={{ display: 'grid', placeItems: 'center', width: '32px', height: '32px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', borderRadius: '6px', color: 'var(--text-muted)' }}
                          >
                            <ExternalLink size={13} />
                          </a>
                        )}

                        {/* Reattempt / Solve Button */}
                        {isSolved ? (
                          <Link
                            href={`/code-arena/problems/${problem.id}?sheet=${sheet.id}&reattempt=true`}
                            style={{ 
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: '4px', 
                              padding: '6px 12px', 
                              borderRadius: '6px', 
                              fontSize: '11px', 
                              fontWeight: 'bold',
                              height: '32px',
                              background: 'rgba(255, 255, 255, 0.05)',
                              border: '1px solid var(--glass-border)',
                              color: 'var(--text-main)',
                              textDecoration: 'none',
                            }}
                            title="Solve clean starter code again"
                          >
                            <RotateCcw size={12} /> Reattempt
                          </Link>
                        ) : (
                          <Link
                            href={`/code-arena/problems/${problem.id}?sheet=${sheet.id}`}
                            className="btn-battle-action action-live"
                            style={{ 
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: '6px', 
                              padding: '6px 14px', 
                              borderRadius: '6px', 
                              fontSize: '11px', 
                              fontWeight: 'bold',
                              height: '32px',
                              textDecoration: 'none'
                            }}
                          >
                            <Play size={12} fill="currentColor" /> Solve in Arena
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 10-Problems Per Page Pagination Bar */}
            {totalProblemPages > 1 && (() => {
              const getVisiblePageNumbers = (current: number, total: number) => {
                if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
                if (current <= 3) return [1, 2, 3, 4, '...', total];
                if (current >= total - 2) return [1, '...', total - 3, total - 2, total - 1, total];
                return [1, '...', current - 1, current, current + 1, '...', total];
              };

              const pageNumbers = getVisiblePageNumbers(safePage, totalProblemPages);

              return (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginTop: '16px', padding: '12px 16px', background: 'rgba(20, 20, 25, 0.4)', borderRadius: '12px', border: '1px solid var(--glass-border)', maxWidth: '100%' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                    Showing <strong style={{ color: 'var(--text-main)' }}>{totalFilteredCount === 0 ? 0 : startProblemIdx + 1}–{Math.min(startProblemIdx + pagedProblems.length, totalFilteredCount)}</strong> of <strong style={{ color: 'var(--neon-cyan)' }}>{totalFilteredCount}</strong> problems
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', maxWidth: '100%', overflowX: 'auto' }}>
                    <button
                      type="button"
                      onClick={() => goToPage(safePage - 1)}
                      disabled={safePage === 1}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '6px 12px',
                        borderRadius: '8px',
                        background: safePage === 1 ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.06)',
                        border: '1px solid var(--glass-border)',
                        color: safePage === 1 ? 'var(--text-muted)' : 'var(--text-main)',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: safePage === 1 ? 'not-allowed' : 'pointer',
                        opacity: safePage === 1 ? 0.5 : 1,
                      }}
                    >
                      <ChevronLeft size={14} /> Previous
                    </button>

                    {pageNumbers.map((pageNum, idx) => {
                      if (pageNum === '...') {
                        return (
                          <span key={`dots-${idx}`} style={{ padding: '0 4px', color: 'var(--text-muted)', fontSize: '12px', fontWeight: 700 }}>
                            ...
                          </span>
                        );
                      }

                      const pNum = pageNum as number;
                      return (
                        <button
                          key={pNum}
                          type="button"
                          onClick={() => goToPage(pNum)}
                          onMouseEnter={() => {
                            if (serverPaginated && pNum !== safePage) {
                              prefetchProblemsPage({ ...queryParams, page: pNum, cursor: null });
                            }
                          }}
                          style={{
                            minWidth: '32px',
                            height: '32px',
                            padding: '0 6px',
                            borderRadius: '8px',
                            background: safePage === pNum ? 'var(--primary)' : 'var(--secondary)',
                            border: safePage === pNum ? 'none' : '1px solid var(--border)',
                            color: safePage === pNum ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {pNum}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => goToPage(safePage + 1)}
                      onMouseEnter={() => {
                        if (serverPaginated && hasNextPage) {
                          prefetchProblemsPage({ ...queryParams, page: safePage + 1, cursor: null });
                        }
                      }}
                      disabled={!hasNextPage}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '6px 12px',
                        borderRadius: '8px',
                        background: !hasNextPage ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.06)',
                        border: '1px solid var(--glass-border)',
                        color: !hasNextPage ? 'var(--text-muted)' : 'var(--text-main)',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: !hasNextPage ? 'not-allowed' : 'pointer',
                        opacity: !hasNextPage ? 0.5 : 1,
                      }}
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              );
            })()}
          </section>
        );
      })()}

      {/* Sheet Reviews Popup Modal */}
      <Modal
        isOpen={showReviewsModal}
        onClose={() => setShowReviewsModal(false)}
        title="Sheet Ratings & Feedback"
        size="lg"
      >
        <SheetReviewsSection
          sheetId={sheet.id}
          currentUserId={currentUser?.id}
          isStaff={Boolean(isInstructor)}
          reviews={reviewsData?.reviews || []}
          userReview={reviewsData?.userReview || null}
          stats={reviewsData?.stats || { averageRating: 0, totalReviews: 0, breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } }}
          inModal={true}
        />
      </Modal>

      {isEditing && (
        <CreateSheetWizard 
          initialSheet={sheet}
          onClose={() => setIsEditing(false)}
          onSuccess={() => {
            setIsEditing(false);
            router.refresh();
          }}
        />
      )}

      {/* Video Modal */}
      <Modal
        isOpen={activeVideoProblem !== null}
        onClose={() => setActiveVideoProblem(null)}
        title={activeVideoProblem?.id === 'sheet-overview-video' ? `Video Explanation: ${activeVideoProblem.title}` : `Video Solution: ${activeVideoProblem?.title}`}
        size="lg"
      >
        {activeVideoProblem?.youtube_url && getYoutubeEmbedUrl(activeVideoProblem.youtube_url) ? (
          <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, overflow: 'hidden', borderRadius: '8px', border: '1px solid var(--glass-border)', background: '#000' }}>
            <iframe
              src={getYoutubeEmbedUrl(activeVideoProblem.youtube_url)}
              title="Video Solution"
              frameBorder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
            />
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '16px' }}>
              This video cannot be embedded. Click the link below to watch:
            </p>
            <a
              href={activeVideoProblem?.youtube_url || '#'}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 20px',
                background: '#ef4444',
                color: 'white',
                borderRadius: '6px',
                textDecoration: 'none',
                fontWeight: 'bold',
              }}
            >
              <ExternalLink size={16} /> Open Video Solution
            </a>
          </div>
        )}
      </Modal>

      {/* Read Solution Modal */}
      <Modal
        isOpen={activeSolutionProblem !== null}
        onClose={() => setActiveSolutionProblem(null)}
        title={`Text Solution: ${activeSolutionProblem?.title}`}
        size="lg"
      >
        <div style={{ maxHeight: 'calc(80vh - 120px)', overflowY: 'auto', paddingRight: '8px' }}>
          {loadingSolution ? (
            <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '24px 0' }}>
              Loading solution…
            </p>
          ) : activeSolutionProblem?.text_solution ? (
            <MarkdownRenderer content={activeSolutionProblem.text_solution} />
          ) : (
            <p style={{ color: 'var(--text-muted)', fontStyle: 'italic', textAlign: 'center', padding: '20px 0' }}>
              No text solution available.
            </p>
          )}
        </div>
      </Modal>

      {/* Edit Problem, Solution & Video Modal */}
      <Modal
        isOpen={editProblem !== null}
        onClose={() => setEditProblem(null)}
        title={`Edit Problem & Solution: ${editProblem?.title}`}
        size="lg"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', textTransform: 'uppercase' }}>
                Problem Title
              </label>
              <input
                type="text"
                value={editProblemTitle}
                onChange={(e) => setEditProblemTitle(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: 'var(--text-sm)',
                  outline: 'none',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', textTransform: 'uppercase' }}>
                Difficulty
              </label>
              <select
                value={editProblemDifficulty}
                onChange={(e) => setEditProblemDifficulty(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: 'var(--text-sm)',
                  outline: 'none',
                }}
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', textTransform: 'uppercase' }}>
              YouTube Video URL
            </label>
            <input
              type="text"
              placeholder="e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ"
              value={editYoutubeUrl}
              onChange={(e) => setEditYoutubeUrl(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-card)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-main)',
                fontSize: 'var(--text-sm)',
                outline: 'none',
              }}
            />
            <span style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
              Supports standard YouTube video URLs and share links.
            </span>
          </div>

          <SolutionEditor
            value={editSolutionText}
            onChange={setEditSolutionText}
            onSave={handleSaveProblemSolution}
            saving={savingSolution}
            onCancel={() => setEditProblem(null)}
            title="Text Solution (Markdown Supported)"
          />
        </div>
      </Modal>

      {/* View All Solvers & Top Performers Modal */}
      <Modal
        isOpen={showSolversModal}
        onClose={() => setShowSolversModal(false)}
        title="🏆 Sheet Leaderboard & Top Performers"
        size="lg"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '72vh', overflowY: 'auto', paddingRight: '4px' }}>
          {/* Summary Stats */}
          <div className="summary-stats-grid" style={{ gap: '12px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)', padding: '12px', borderRadius: '8px', textAlign: 'center' }}>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>TOTAL SOLVERS</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--neon-cyan)' }}>{solversLeaderboard.length} Students</div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>TOTAL PROBLEMS</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#facc15' }}>{totalProblems} Questions</div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>AVG QUESTIONS SOLVED</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--neon-purple)' }}>{avgQuestionsSolved}</div>
            </div>
          </div>

          {/* Search bar */}
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Search solver by name..."
              value={solverSearch}
              onChange={(e) => setSolverSearch(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px 10px 36px',
                borderRadius: '8px',
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-main)',
                fontSize: '13px',
                outline: 'none',
              }}
            />
          </div>

          <SheetLeaderboardList
            entries={filteredSolvers}
            fullEntriesForRank={solversLeaderboard}
            totalItemsCount={totalProblems}
            emptyMessage={`No solvers found matching "${solverSearch}".`}
            itemLabel="students"
            unitLabel="Solved"
            showProgressBar={true}
          />
        </div>
      </Modal>

      {/* Enrolled Students Modal */}
      <Modal
        isOpen={showEnrolledModal}
        onClose={() => setShowEnrolledModal(false)}
        title="👥 Enrolled Students List"
        size="lg"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '72vh', overflowY: 'auto', paddingRight: '4px' }}>
          {/* Summary Banner */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)', padding: '12px', borderRadius: '8px', textAlign: 'center' }}>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>TOTAL ENROLLED</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--neon-cyan)' }}>{enrolledStudents.length} Students</div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>ENROLLMENT ACCESS</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--neon-purple)', textTransform: 'capitalize' }}>{enrollmentAccess}</div>
            </div>
          </div>

          {/* Search bar */}
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Search student by name or email..."
              value={enrolledSearch}
              onChange={(e) => setEnrolledSearch(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px 10px 36px',
                borderRadius: '8px',
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-main)',
                fontSize: '13px',
                outline: 'none',
              }}
            />
          </div>

          {/* Students list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {filteredEnrolled.map((student) => {
              const solverInfo = solversLeaderboard.find(s => s.id === student.id);
              const solvedCount = solverInfo ? solverInfo.solvedCount : 0;

              return (
                <div
                  key={student.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '8px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(255, 255, 255, 0.02)',
                    border: '1px solid var(--glass-border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 180px', minWidth: 0 }}>
                    <img
                      src={student.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(student.name)}&background=a855f7&color=fff`}
                      alt={student.name}
                      style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>
                        {student.name}
                      </div>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                        {student.email || 'Enrolled Learner'}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 800, color: solvedCount > 0 ? 'var(--neon-cyan)' : 'var(--text-muted)' }}>
                      {solvedCount} / {totalProblems} Solved
                    </span>
                    {student.enrolled_at && (
                      <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
                        Enrolled {new Date(student.enrolled_at).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredEnrolled.length === 0 && (
              <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '13px' }}>
                No enrolled students found matching "{enrolledSearch}".
              </div>
            )}
          </div>
        </div>
      </Modal>
      {/* View Last Solution Modal */}
      <Modal
        isOpen={activeLastSubmissionProblem !== null}
        onClose={() => setActiveLastSubmissionProblem(null)}
        title={`📜 Last Accepted Solution: ${activeLastSubmissionProblem?.title}`}
        size="lg"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '75vh', overflowY: 'auto' }}>
          {loadingLastSubmission ? (
            <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
              Loading solution details...
            </div>
          ) : lastSubmissionData?.code ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255,255,255,0.03)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--glass-border)', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center', fontSize: '12px' }}>
                  <span style={{ fontWeight: 800, color: 'var(--neon-cyan)', textTransform: 'uppercase' }}>
                    {lastSubmissionData.language || 'Code'}
                  </span>
                  {lastSubmissionData.runtime !== undefined && (
                    <span style={{ color: 'var(--text-muted)' }}>
                      ⚡ Runtime: <strong style={{ color: '#4ade80' }}>{lastSubmissionData.runtime} ms</strong>
                    </span>
                  )}
                  {lastSubmissionData.memory !== undefined && (
                    <span style={{ color: 'var(--text-muted)' }}>
                      💾 Memory: <strong style={{ color: '#3b82f6' }}>{(lastSubmissionData.memory / (1024 * 1024)).toFixed(2)} MB</strong>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (lastSubmissionData?.code) {
                      navigator.clipboard.writeText(lastSubmissionData.code);
                      setCopiedSubmissionCode(true);
                      setTimeout(() => setCopiedSubmissionCode(false), 2000);
                    }
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 10px',
                    borderRadius: '6px',
                    background: copiedSubmissionCode ? 'rgba(34, 197, 94, 0.15)' : 'rgba(255, 255, 255, 0.05)',
                    border: copiedSubmissionCode ? '1px solid rgba(34, 197, 94, 0.4)' : '1px solid var(--glass-border)',
                    color: copiedSubmissionCode ? '#4ade80' : 'var(--text-main)',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {copiedSubmissionCode ? <Check size={12} /> : <Copy size={12} />}
                  {copiedSubmissionCode ? 'Copied!' : 'Copy Code'}
                </button>
              </div>

              <div style={{ background: '#0d1117', border: '1px solid var(--glass-border)', borderRadius: '8px', padding: '14px', overflowX: 'auto' }}>
                <pre style={{ margin: 0, fontFamily: 'Fira Code, monospace', fontSize: '13px', lineHeight: '1.5', color: '#e6edf3' }}>
                  <code>{lastSubmissionData.code}</code>
                </pre>
              </div>
            </>
          ) : lastSubmissionData?.externalInfo ? (
            <div style={{ textAlign: 'center', padding: '30px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
              <div style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
                This problem was solved on <strong style={{ color: 'var(--text-main)' }}>{lastSubmissionData.externalInfo.platform || 'External Platform'}</strong>.
              </div>
              {lastSubmissionData.externalInfo.externalUrl && (
                <a
                  href={lastSubmissionData.externalInfo.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 16px',
                    borderRadius: '6px',
                    background: 'linear-gradient(135deg, var(--neon-cyan), var(--neon-purple))',
                    color: 'white',
                    fontWeight: 700,
                    fontSize: '12px',
                    textDecoration: 'none',
                  }}
                >
                  <ExternalLink size={14} /> View Problem & Submission on {lastSubmissionData.externalInfo.platform || 'Official Site'}
                </a>
              )}
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
              No accepted submission code found for this problem.
            </div>
          )}
        </div>
      </Modal>

      {/* Level Theory Modules Modal (when sheet has roadmapLevels) */}
      {activeRoadmapLevel && (
        <Modal
          isOpen={showRoadmapTheoryModal}
          onClose={() => setShowRoadmapTheoryModal(false)}
          title={`Level ${activeRoadmapLevel.level_number}: ${activeRoadmapLevel.title} — Concept Theory (${activeRoadmapLevel.theory_modules?.length || 0} Modules)`}
          size="lg"
        >
          <div style={{ maxHeight: '75vh', overflowY: 'auto', paddingRight: '4px' }}>
            {unlockedRoadmapLevels.length > 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                {unlockedRoadmapLevels.map((lvl) => (
                  <button
                    key={lvl.level_number}
                    type="button"
                    onClick={() => setActiveRoadmapLevelNum(lvl.level_number)}
                    className={lvl.level_number === activeRoadmapLevel.level_number ? 'rm-btn-primary' : 'rm-btn-outline'}
                    style={{ padding: '5px 12px', fontSize: '12px' }}
                  >
                    Level {lvl.level_number}: {lvl.title} ({lvl.theory_modules?.length || 0})
                  </button>
                ))}
              </div>
            )}
            <RoadmapTheoryModulesView
              level={activeRoadmapLevel}
              modules={activeRoadmapLevel.theory_modules || []}
              onFilterByTopic={(topicName) => {
                setSelectedLevelFilter(activeRoadmapLevel.level_number);
                setSelectedTopicFilter(topicName);
                setCurrentProblemPage(1);
                setShowRoadmapTheoryModal(false);
              }}
            />
          </div>
        </Modal>
      )}

      {/* Level Revision & Self-Test Cheat Sheet Modal (when sheet has roadmapLevels) */}
      {activeRoadmapLevel && (() => {
        const byCode: Record<string, RoadmapProblem> = {};
        const progByCode: Record<string, RoadmapProblemProgress> = {};
        (sheet.problems || []).forEach((p, idx) => {
          const code = p.external_problem_id || `L1-${String(idx + 1).padStart(3, '0')}`;
          const probLvlNum = getProblemLevelNumber(p) || activeRoadmapLevel.level_number;
          const isSolved = (solvedStatusMap[p.id]?.isSolved) ?? solvedProblemIds.includes(p.id);
          byCode[code] = {
            id: p.id,
            problem_code: code,
            order_index: idx + 1,
            level_number: probLvlNum,
            topic: p.tags?.[0] || 'DSA',
            title: p.title,
            difficulty: (p.difficulty?.toUpperCase() as any) || 'EASY',
            company_tags: p.tags?.slice(1) || [],
            problem_statement: '',
            description: '',
            constraints: [],
            test_cases: [],
            theory: '',
            brute_force: { approach: '', time: '', space: '', code_cpp: '' },
            optimized: { approach: '', time: '', space: '', code_cpp: '' },
            explanation: '',
            edge_cases: [],
          };
          progByCode[code] = {
            problem_code: code,
            level_number: probLvlNum,
            is_solved: isSolved,
            is_revised: false,
            is_bookmarked: false,
            attempts: 0,
            xp_awarded: 0,
          };
        });
        const nextLevelMeta = roadmapLevels.find(
          (l) => l.level_number === activeRoadmapLevel.level_number + 1
        );

        return (
          <Modal
            isOpen={showRoadmapRevisionModal}
            onClose={() => setShowRoadmapRevisionModal(false)}
            title={`Level ${activeRoadmapLevel.level_number}: ${activeRoadmapLevel.title} — Revision & Self-Test Playbook`}
            size="lg"
          >
            <div style={{ maxHeight: '75vh', overflowY: 'auto', paddingRight: '4px' }}>
              {unlockedRoadmapLevels.length > 1 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                  {unlockedRoadmapLevels.map((lvl) => (
                    <button
                      key={lvl.level_number}
                      type="button"
                      onClick={() => setActiveRoadmapLevelNum(lvl.level_number)}
                      className={lvl.level_number === activeRoadmapLevel.level_number ? 'rm-btn-primary' : 'rm-btn-outline'}
                      style={{ padding: '5px 12px', fontSize: '12px' }}
                    >
                      Level {lvl.level_number}: {lvl.title} Revision
                    </button>
                  ))}
                </div>
              )}
              <RoadmapRevisionView
                level={activeRoadmapLevel}
                problemsByCode={byCode}
                progressMap={progByCode}
                nextLevelTargetCount={nextLevelMeta?.target_problem_count}
                onSelectProblem={(code) => {
                  const target = byCode[code];
                  setShowRoadmapRevisionModal(false);
                  if (target?.id) {
                    router.push(`/code-arena/problems/${target.id}?sheet=${sheet.id}`);
                  }
                }}
              />
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
