'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { 
  Trophy, BookOpen, Share2, Search, ExternalLink, Play, Video, 
  FileText, Check, Shield, Globe, Lock, ArrowRight, Code2, ChevronRight, ChevronLeft,
  UserPlus, CheckCircle2, Loader2, Image
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import MarkdownRenderer from '@/components/ui/MarkdownRenderer';
import { createClient } from '@/lib/supabase/client';
import PlatformLinkIcons from '@/features/code-arena/components/PlatformLinkIcons';
import PublicSheetCommunitySections from '@/features/code-arena/components/PublicSheetCommunitySections';
import { getProblemExternalLinks } from '@/features/code-arena/utils/externalLinks';
import type { PublicSheetCommunitySummary } from '@/lib/sheet-cache';
import './PublicSheetViewer.css';

type PublicProblem = {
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
  text_solution?: string | null;
  metadata?: Record<string, any> | null;
};

type PublicSheet = {
  id: string;
  slug: string;
  title: string;
  description: string;
  created_at: string;
  created_by?: string | null;
  enrollment_access?: string;
  attachment_url?: string | null;
  attachment_type?: string | null;
  youtube_url?: string | null;
  creator?: {
    name: string;
    avatar_url?: string | null;
    role?: string;
  } | null;
  problems: PublicProblem[];
};

export default function PublicSheetViewer({
  sheet,
  shareUrl,
  initialCommunity = null,
}: {
  sheet: PublicSheet;
  shareUrl: string;
  initialCommunity?: PublicSheetCommunitySummary | null;
}) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('ALL');
  const [copied, setCopied] = useState(false);
  const [currentUser, setCurrentUser] = useState<any | null>(null);
  const [community, setCommunity] = useState<PublicSheetCommunitySummary | null>(initialCommunity);

  // 10 problems per page pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const PROBLEMS_PER_PAGE = 10;

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedDifficulty]);

  // Enroll state
  const [showEnrollConfirm, setShowEnrollConfirm] = useState(false);
  const [showAutoEnrollPrompt, setShowAutoEnrollPrompt] = useState(false);
  const [authCheckDone, setAuthCheckDone] = useState(false);
  const [delayElapsed, setDelayElapsed] = useState(false);
  const [isStaffOrCurator, setIsStaffOrCurator] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);

  // Modals for YT Video and Text Solution
  const [activeVideoProblem, setActiveVideoProblem] = useState<PublicProblem | null>(null);
  const [activeSolutionProblem, setActiveSolutionProblem] = useState<PublicProblem | null>(null);

  const enrollPromptStorageKey = `pub_enroll_prompt_seen_${sheet.id}`;

  const markEnrollPromptSeen = useCallback(() => {
    try {
      sessionStorage.setItem(enrollPromptStorageKey, '1');
    } catch {
      // Ignore storage access errors (private mode)
    }
  }, [enrollPromptStorageKey]);

  const dismissAutoEnrollPrompt = () => {
    markEnrollPromptSeen();
    setShowAutoEnrollPrompt(false);
    setEnrollError(null);
  };

  useEffect(() => {
    let active = true;
    try {
      const supabase = createClient();
      supabase.auth.getUser().then(async ({ data }) => {
        if (!active) return;
        if (data?.user) {
          setCurrentUser(data.user);
          const [{ data: enrollment }, { data: profile }] = await Promise.all([
            supabase
              .from('coding_sheet_enrollments')
              .select('id')
              .eq('sheet_id', sheet.id)
              .eq('user_id', data.user.id)
              .maybeSingle(),
            supabase
              .from('profiles')
              .select('role')
              .eq('id', data.user.id)
              .maybeSingle(),
          ]);
          if (!active) return;
          if (enrollment) {
            setEnrolled(true);
          }
          const role = String(profile?.role || '').toLowerCase();
          const isCurator = Boolean(sheet.created_by && data.user.id === sheet.created_by);
          const isStaff = ['admin', 'super_admin', 'developer', 'instructor'].includes(role);
          if (isCurator || isStaff) {
            setIsStaffOrCurator(true);
          }
        }
        if (active) setAuthCheckDone(true);
      }).catch(() => {
        if (active) setAuthCheckDone(true);
      });
    } catch {
      if (active) setAuthCheckDone(true);
    }
    return () => {
      active = false;
    };
  }, [sheet.id, sheet.created_by]);

  // 3-second delayed auto-open Enroll Now timer (cancelled on unmount/navigation)
  useEffect(() => {
    setDelayElapsed(false);
    const timer = window.setTimeout(() => {
      setDelayElapsed(true);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [sheet.id]);

  // Show popup once per sheet per session after both 3s delay and auth/enrollment check finish
  useEffect(() => {
    if (!delayElapsed || !authCheckDone || enrolled || isStaffOrCurator) return;
    if (showEnrollConfirm || activeVideoProblem || activeSolutionProblem) return;
    let alreadySeen = false;
    try {
      alreadySeen = sessionStorage.getItem(enrollPromptStorageKey) === '1';
    } catch {
      alreadySeen = false;
    }
    if (alreadySeen) return;
    markEnrollPromptSeen();
    setShowAutoEnrollPrompt(true);
  }, [
    delayElapsed,
    authCheckDone,
    enrolled,
    isStaffOrCurator,
    showEnrollConfirm,
    activeVideoProblem,
    activeSolutionProblem,
    enrollPromptStorageKey,
    markEnrollPromptSeen,
  ]);

  const problems = sheet.problems || [];

  const handleEnrollClick = () => {
    if (!currentUser) {
      // Redirect to login, then come back
      const returnPath = `/share/sheet/${sheet.slug || sheet.id}`;
      router.push(`/login?next=${encodeURIComponent(returnPath)}`);
      return;
    }
    if (enrolled) {
      // Already enrolled, go to arena
      router.push(`/code-arena/sheets/${sheet.id}`);
      return;
    }
    setEnrollError(null);
    setShowEnrollConfirm(true);
  };

  const handleEnrollConfirm = async () => {
    if (enrolling || enrolled) return;
    setEnrolling(true);
    setEnrollError(null);
    try {
      const res = await fetch(`/api/coding/sheets/${sheet.id}/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setEnrolled(true);
        setShowEnrollConfirm(false);
        setShowAutoEnrollPrompt(false);
        markEnrollPromptSeen();
        fetch(`/api/public/sheets/${encodeURIComponent(sheet.slug || sheet.id)}?section=community`, {
          cache: 'no-store',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((payload) => {
            if (payload?.success && payload?.data) {
              setCommunity(payload.data);
            }
          })
          .catch(() => {});
      } else {
        setEnrollError(json.error?.message || 'Failed to enroll. Please try again.');
      }
    } catch (err: any) {
      setEnrollError(err.message || 'Network error. Please try again.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleAutoEnrollAction = () => {
    if (enrolling) return;
    markEnrollPromptSeen();
    if (!currentUser) {
      setShowAutoEnrollPrompt(false);
      const returnPath = `/share/sheet/${sheet.slug || sheet.id}`;
      router.push(`/login?next=${encodeURIComponent(returnPath)}`);
      return;
    }
    if (enrolled) {
      setShowAutoEnrollPrompt(false);
      router.push(`/code-arena/sheets/${sheet.id}`);
      return;
    }
    void handleEnrollConfirm();
  };

  const handleCopyLink = async () => {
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
      // Fallback to clipboard copy
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      prompt('Copy share link:', shareUrl);
    }
  };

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

  const filteredProblems = problems.filter((p) => {
    const matchesSearch =
      p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.tags || []).some((t) => t.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (p.source_type || '').toLowerCase().includes(searchQuery.toLowerCase());

    const matchesDiff =
      selectedDifficulty === 'ALL' ||
      p.difficulty?.toUpperCase() === selectedDifficulty.toUpperCase();

    return matchesSearch && matchesDiff;
  });

  const easyCount = problems.filter((p) => p.difficulty?.toUpperCase() === 'EASY').length;
  const mediumCount = problems.filter((p) => p.difficulty?.toUpperCase() === 'MEDIUM').length;
  const hardCount = problems.filter((p) => p.difficulty?.toUpperCase() === 'HARD').length;

  const getSolveProblemUrl = (problemId: string) => {
    const targetPath = `/code-arena/problems/${problemId}?sheet=${sheet.id}`;
    if (!currentUser) {
      return `/login?next=${encodeURIComponent(targetPath)}`;
    }
    return targetPath;
  };

  const getSolveArenaUrl = () => {
    const targetPath = `/code-arena/sheets/${sheet.id}`;
    if (!currentUser) {
      return `/login?next=${encodeURIComponent(targetPath)}`;
    }
    return targetPath;
  };

  return (
    <div className="pub-sheet-page">
      {/* Top Banner Nav */}
      <nav className="pub-nav">
        <div className="pub-nav-brand">
          <img
            src="/images/debuggerzz-logo.png"
            alt="Debuggerzz"
            width={36}
            height={36}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '9999px',
              background: '#ffffff',
              border: '1.5px solid var(--primary)',
              objectFit: 'cover',
              flexShrink: 0,
              display: 'block',
            }}
          />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '15px', fontWeight: 800, letterSpacing: '-0.3px', color: 'var(--foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Debuggerzz Code Arena
            </div>
            <div style={{ fontSize: '10px', color: 'var(--primary)', fontWeight: 600, letterSpacing: '0.5px', textTransform: 'uppercase' }}>
              Public Practice Sheet
            </div>
          </div>
        </div>

        <div className="pub-nav-actions">
          <button
            type="button"
            className="pub-nav-btn"
            onClick={handleCopyLink}
            style={{
              background: copied ? 'var(--subtle-green)' : 'var(--secondary)',
              border: copied ? '1px solid var(--primary)' : '1px solid var(--border)',
              color: copied ? 'var(--primary)' : 'var(--foreground)',
            }}
          >
            {copied ? <Check size={14} /> : <Share2 size={14} />}
            {copied ? 'Link Copied!' : 'Share Sheet'}
          </button>

          <button
            type="button"
            className="pub-nav-btn"
            onClick={handleEnrollClick}
            style={{
              background: 'var(--primary)',
              color: 'var(--primary-foreground)',
              border: 'none',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {enrolled ? (
              <>
                <CheckCircle2 size={14} /> Open Sheet
              </>
            ) : (
              <>
                <UserPlus size={14} /> Enroll Now
              </>
            )}
          </button>
        </div>
      </nav>

      {/* Main Container */}
      <main className="pub-main">
        {/* Sheet Hero Card */}
        <div className="pub-hero">
          {/* Subtle background glow */}
          <div
            style={{
              position: 'absolute',
              top: '-60px',
              right: '-60px',
              width: '240px',
              height: '240px',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(6, 182, 212, 0.15), transparent 70%)',
              pointerEvents: 'none',
            }}
          />

          <div className="pub-hero-grid">
            <div className="pub-hero-left">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--primary)',
                    background: 'var(--subtle-green)',
                    padding: '3px 10px',
                    borderRadius: '12px',
                    border: '1px solid var(--border)',
                  }}
                >
                  <Code2 size={11} style={{ display: 'inline', marginRight: '4px' }} />
                  Curated Practice Sheet
                </span>

                {sheet.enrollment_access === 'restricted' && (
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#d97706', background: 'rgba(245, 158, 11, 0.12)', padding: '3px 10px', borderRadius: '12px' }}>
                    Passcode Required for Arena
                  </span>
                )}
              </div>

              <h1 className="pub-hero-title">
                {sheet.title}
              </h1>

              <p style={{ fontSize: '14px', color: 'var(--muted-foreground)', margin: '0 0 16px 0', lineHeight: 1.6, maxWidth: '640px' }}>
                {sheet.description || 'Master key algorithm patterns with this curated practice sheet.'}
              </p>

              {/* Reference Material & Video Explanation Section */}
              {(sheet.attachment_url || sheet.youtube_url) && (
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '20px' }}>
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

              {/* Creator Info */}
              {sheet.creator && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: 'var(--primary)',
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 700,
                      fontSize: '13px',
                      color: 'var(--primary-foreground)',
                    }}
                  >
                    {sheet.creator.name ? sheet.creator.name.charAt(0).toUpperCase() : 'I'}
                  </div>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--foreground)' }}>
                      {sheet.creator.name || 'Instructor'}
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--muted-foreground)' }}>Curator</div>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Metrics Badge Box */}
            <div className="pub-metrics">
              <div>
                <div style={{ fontSize: '10px', color: 'var(--muted-foreground)', fontWeight: 700, textTransform: 'uppercase' }}>Total Problems</div>
                <div style={{ fontSize: '22px', fontWeight: 900, color: 'var(--primary)' }}>{problems.length}</div>
              </div>
              <div>
                <div style={{ fontSize: '10px', color: 'var(--muted-foreground)', fontWeight: 700, textTransform: 'uppercase' }}>Difficulty Mix</div>
                <div style={{ fontSize: '12px', fontWeight: 700, marginTop: '4px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ color: '#4ade80' }}>{easyCount}E</span>
                  <span style={{ color: '#facc15' }}>{mediumCount}M</span>
                  <span style={{ color: '#f87171' }}>{hardCount}H</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Enrolled Students & Sheet-Specific Leaderboard */}
        {community && (
          <PublicSheetCommunitySections
            community={community}
            totalProblems={problems.length}
            currentUserId={currentUser?.id || null}
          />
        )}

        {/* Filter and Search Bar */}
        <div className="pub-controls">
          {/* Search box */}
          <div className="pub-search-wrap">
            <Search size={16} style={{ position: 'absolute', left: '14px', color: 'var(--muted-foreground)', pointerEvents: 'none' }} />
            <input
              type="text"
              className="pub-search-input"
              placeholder="Search problems by title or tags..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Difficulty pills */}
          <div className="pub-diff-pills">
            {['ALL', 'EASY', 'MEDIUM', 'HARD'].map((diff) => (
              <button
                key={diff}
                type="button"
                onClick={() => setSelectedDifficulty(diff)}
                style={{
                  padding: '6px 14px',
                  borderRadius: '8px',
                  border: selectedDifficulty === diff ? '1px solid var(--primary)' : '1px solid var(--border)',
                  background: selectedDifficulty === diff ? 'var(--subtle-green)' : 'var(--secondary)',
                  color: selectedDifficulty === diff ? 'var(--primary)' : 'var(--muted-foreground)',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {diff}
              </button>
            ))}
          </div>
        </div>

        {/* Problems List */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {filteredProblems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 24px', background: 'var(--card)', borderRadius: '12px', border: '1px solid var(--border)' }}>
              <BookOpen size={32} style={{ color: 'var(--muted-foreground)', marginBottom: '12px' }} />
              <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--foreground)' }}>No matching problems found</div>
              <div style={{ fontSize: '12px', color: 'var(--muted-foreground)', marginTop: '4px' }}>Try adjusting your search query or filter settings.</div>
            </div>
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(filteredProblems.length / PROBLEMS_PER_PAGE));
            const startIdx = (currentPage - 1) * PROBLEMS_PER_PAGE;
            const pagedFilteredProblems = filteredProblems.slice(startIdx, startIdx + PROBLEMS_PER_PAGE);

            return (
              <>
                {pagedFilteredProblems.map((problem, idx) => {
                  const overallIndex = startIdx + idx + 1;
                  const diffClass = (problem.difficulty || 'EASY').toUpperCase();
                  const diffColor = diffClass === 'EASY' ? '#16a34a' : diffClass === 'MEDIUM' ? '#d97706' : '#dc2626';
                  const extLinks = getProblemExternalLinks(problem);

                  return (
                    <div key={problem.id} className="pub-problem-row">
                      <div className="pub-row-left">
                        <span className="pub-row-index">
                          {overallIndex}.
                        </span>

                        <div className="pub-row-meta">
                          <div className="pub-row-title">
                            {problem.title}
                          </div>

                          <div className="pub-row-tags">
                            {problem.source_type && (
                              <span
                                style={{
                                  fontSize: '9px',
                                  fontWeight: 800,
                                  color: 'var(--primary)',
                                  background: 'var(--subtle-green)',
                                  border: '1px solid var(--border)',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                }}
                              >
                                {problem.source_type}
                              </span>
                            )}

                            {(problem.tags || []).slice(0, 3).map((tag) => (
                              <span key={tag} style={{ fontSize: '10px', color: 'var(--muted-foreground)' }}>
                                #{tag}
                              </span>
                            ))}

                            <PlatformLinkIcons links={extLinks} size="sm" />
                          </div>
                        </div>
                      </div>

                      <div className="pub-row-right">
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            color: diffColor,
                            background: `${diffColor}15`,
                            padding: '3px 8px',
                            borderRadius: '6px',
                            textTransform: 'uppercase',
                            flexShrink: 0,
                          }}
                        >
                          {problem.difficulty}
                        </span>

                        <div className="pub-row-actions">
                          {/* Ask YT Button */}
                          <a
                            href={`https://www.youtube.com/results?search_query=${encodeURIComponent(problem.title || problem.id)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Ask YT - Search on YouTube"
                            aria-label={`Search ${problem.title} on YouTube`}
                            style={{
                              display: 'grid',
                              placeItems: 'center',
                              width: '32px',
                              height: '32px',
                              borderRadius: '6px',
                              background: 'rgba(239, 68, 68, 0.05)',
                              border: '1px solid rgba(239, 68, 68, 0.2)',
                              color: '#ef4444',
                              cursor: 'pointer',
                              textDecoration: 'none',
                              flexShrink: 0,
                            }}
                          >
                            <Search size={14} />
                          </a>

                          {/* Solution Video button if available */}
                          {problem.youtube_url && (
                            <button
                              type="button"
                              onClick={() => setActiveVideoProblem(problem)}
                              title="Watch Video Solution"
                              aria-label={`Watch video solution for ${problem.title}`}
                              style={{
                                display: 'grid',
                                placeItems: 'center',
                                width: '32px',
                                height: '32px',
                                borderRadius: '6px',
                                background: 'rgba(239, 68, 68, 0.1)',
                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                color: '#ef4444',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              <Video size={14} />
                            </button>
                          )}

                          {/* Text Solution button if available */}
                          {problem.text_solution && (
                            <button
                              type="button"
                              onClick={() => setActiveSolutionProblem(problem)}
                              title="Read Text Solution"
                              aria-label={`Read text solution for ${problem.title}`}
                              style={{
                                display: 'grid',
                                placeItems: 'center',
                                width: '32px',
                                height: '32px',
                                borderRadius: '6px',
                                background: 'var(--secondary)',
                                border: '1px solid var(--border)',
                                color: 'var(--foreground)',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              <FileText size={14} />
                            </button>
                          )}

                          {/* Fallback single external link only when no platform links array exists */}
                          {extLinks.length === 0 && problem.external_url && (
                            <a
                              href={problem.external_url}
                              target="_blank"
                              rel="noreferrer"
                              title="Official Statement"
                              aria-label={`Open official statement for ${problem.title}`}
                              style={{
                                display: 'grid',
                                placeItems: 'center',
                                width: '32px',
                                height: '32px',
                                borderRadius: '6px',
                                background: 'var(--secondary)',
                                border: '1px solid var(--border)',
                                color: 'var(--muted-foreground)',
                                flexShrink: 0,
                              }}
                            >
                              <ExternalLink size={14} />
                            </a>
                          )}

                          {/* Action button */}
                          <Link
                            href={getSolveProblemUrl(problem.id)}
                            className="pub-solve-link"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '7px 14px',
                              borderRadius: '6px',
                              background: 'var(--primary)',
                              color: 'var(--primary-foreground)',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              textDecoration: 'none',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <Play size={11} fill="currentColor" /> Solve
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* 10-Problems Per Page Pagination Bar */}
                {totalPages > 1 && (() => {
                  const getVisiblePageNumbers = (current: number, total: number) => {
                    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
                    if (current <= 3) return [1, 2, 3, 4, '...', total];
                    if (current >= total - 2) return [1, '...', total - 3, total - 2, total - 1, total];
                    return [1, '...', current - 1, current, current + 1, '...', total];
                  };

                  const pageNumbers = getVisiblePageNumbers(currentPage, totalPages);

                  return (
                    <div className="pub-pagination">
                      <div style={{ fontSize: '12px', color: 'var(--muted-foreground)', fontWeight: 600 }}>
                        Showing <strong style={{ color: 'var(--foreground)' }}>{startIdx + 1}–{Math.min(startIdx + PROBLEMS_PER_PAGE, filteredProblems.length)}</strong> of <strong style={{ color: 'var(--primary)' }}>{filteredProblems.length}</strong> problems
                      </div>

                      <div className="pub-pagination-btns">
                        <button
                          type="button"
                          onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                          disabled={currentPage === 1}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            background: 'var(--secondary)',
                            border: '1px solid var(--border)',
                            color: currentPage === 1 ? 'var(--muted-foreground)' : 'var(--foreground)',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
                            opacity: currentPage === 1 ? 0.5 : 1,
                          }}
                        >
                          <ChevronLeft size={14} /> Previous
                        </button>

                        {pageNumbers.map((pageNum, idx) => {
                          if (pageNum === '...') {
                            return (
                              <span key={`dots-${idx}`} style={{ padding: '0 4px', color: 'var(--muted-foreground)', fontSize: '12px', fontWeight: 700 }}>
                                ...
                              </span>
                            );
                          }

                          const pNum = pageNum as number;
                          return (
                            <button
                              key={pNum}
                              type="button"
                              onClick={() => setCurrentPage(pNum)}
                              style={{
                                minWidth: '32px',
                                height: '32px',
                                padding: '0 6px',
                                borderRadius: '8px',
                                background: currentPage === pNum ? 'var(--primary)' : 'var(--secondary)',
                                border: currentPage === pNum ? 'none' : '1px solid var(--border)',
                                color: currentPage === pNum ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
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
                          onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                          disabled={currentPage === totalPages}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            background: 'var(--secondary)',
                            border: '1px solid var(--border)',
                            color: currentPage === totalPages ? 'var(--muted-foreground)' : 'var(--foreground)',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: currentPage === totalPages ? 'not-allowed' : 'pointer',
                            opacity: currentPage === totalPages ? 0.5 : 1,
                          }}
                        >
                          Next <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </>
            );
          })()}
        </section>

        {/* Footer Callout */}
        <div className="pub-footer-cta">
          <div>
            <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--foreground)' }}>Want to track your progress & earn badges?</div>
            <div style={{ fontSize: '12px', color: 'var(--muted-foreground)', marginTop: '2px' }}>Sign in to Debuggerzz Code Arena to submit code, earn daily streaks, and get certified!</div>
          </div>
          <Link
            href={`/login?next=${encodeURIComponent(`/share/sheet/${sheet.slug}`)}`}
            style={{
              padding: '10px 20px',
              borderRadius: '8px',
              background: 'var(--primary)',
              color: 'var(--primary-foreground)',
              fontWeight: 800,
              fontSize: '12px',
              textDecoration: 'none',
            }}
          >
            Log In / Sign Up
          </Link>
        </div>
      </main>

      {/* Video Solution Modal */}
      <Modal
        isOpen={activeVideoProblem !== null}
        onClose={() => setActiveVideoProblem(null)}
        title={activeVideoProblem?.id === 'sheet-overview-video' ? `Video Explanation: ${activeVideoProblem.title}` : `Video Solution: ${activeVideoProblem?.title}`}
        size="lg"
      >
        {activeVideoProblem?.youtube_url && getYoutubeEmbedUrl(activeVideoProblem.youtube_url) ? (
          <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, overflow: 'hidden', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.1)', background: '#000' }}>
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
            <p style={{ color: '#94a3b8', marginBottom: '16px' }}>
              This video cannot be embedded directly. Click below to watch:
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

      {/* Text Solution Modal */}
      <Modal
        isOpen={activeSolutionProblem !== null}
        onClose={() => setActiveSolutionProblem(null)}
        title={`Text Solution: ${activeSolutionProblem?.title}`}
        size="lg"
      >
        <div style={{ maxHeight: 'calc(80vh - 120px)', overflowY: 'auto', paddingRight: '8px' }}>
          {activeSolutionProblem?.text_solution ? (
            <MarkdownRenderer content={activeSolutionProblem.text_solution} />
          ) : (
            <p style={{ color: '#64748b', fontStyle: 'italic', textAlign: 'center', padding: '20px 0' }}>
              No text solution available yet.
            </p>
          )}
        </div>
      </Modal>

      {/* 3-Second Auto Enroll Now Popup */}
      <Modal
        isOpen={showAutoEnrollPrompt}
        onClose={dismissAutoEnrollPrompt}
        title="Start Your DSA Journey!"
        size="sm"
        hideScrollbar
        contentClassName="pub-auto-enroll-modal"
      >
        <div className="pub-auto-enroll-body">
          <div className="pub-auto-enroll-sheet-pill">
            <BookOpen size={15} style={{ color: '#22c55e', flexShrink: 0 }} />
            <span style={{ fontWeight: 700, color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {sheet.title}
            </span>
            <span style={{ color: '#a3a3a3', flexShrink: 0 }}>· {problems.length} problems</span>
          </div>

          <p className="pub-auto-enroll-desc">
            Enroll in this sheet to track your progress, solve problems and compete on the leaderboard.
          </p>

          {enrollError && (
            <div className="pub-auto-enroll-error" role="alert">
              {enrollError}
            </div>
          )}

          <div className="pub-auto-enroll-actions">
            <button
              type="button"
              className="pub-auto-enroll-primary"
              onClick={handleAutoEnrollAction}
              disabled={enrolling}
            >
              {enrolling ? (
                <>
                  <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Enrolling...
                </>
              ) : (
                <>
                  <UserPlus size={14} /> Enroll Now
                </>
              )}
            </button>
            <button
              type="button"
              className="pub-auto-enroll-secondary"
              onClick={dismissAutoEnrollPrompt}
              disabled={enrolling}
            >
              Maybe Later
            </button>
          </div>
        </div>
      </Modal>

      {/* Enrollment Confirmation Modal */}
      <Modal
        isOpen={showEnrollConfirm}
        onClose={() => { setShowEnrollConfirm(false); setEnrollError(null); }}
        title="Enroll in this Sheet"
        size="sm"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', padding: '8px 0' }}>
          {/* Sheet info summary */}
          <div
            style={{
              background: 'var(--subtle-green)',
              border: '1px solid var(--border)',
              borderRadius: '12px',
              padding: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                background: 'var(--primary)',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
                color: 'var(--primary-foreground)',
              }}
            >
              <BookOpen size={22} />
            </div>
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--foreground)' }}>
                {sheet.title}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--muted-foreground)', marginTop: '2px' }}>
                {problems.length} problems · {sheet.creator?.name ? `by ${sheet.creator.name}` : 'Curated Sheet'}
              </div>
            </div>
          </div>

          <p style={{ fontSize: '13px', color: 'var(--muted-foreground)', lineHeight: 1.6, margin: 0 }}>
            You&apos;ll be enrolled in this practice sheet. You can track your progress, submit solutions, and earn badges.
          </p>

          {/* Error message */}
          {enrollError && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: '8px',
                padding: '10px 14px',
                fontSize: '12px',
                color: '#f87171',
                fontWeight: 600,
              }}
            >
              {enrollError}
            </div>
          )}

          {/* Action buttons */}
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => { setShowEnrollConfirm(false); setEnrollError(null); }}
              disabled={enrolling}
              style={{
                padding: '10px 20px',
                borderRadius: '8px',
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                color: 'var(--foreground)',
                fontSize: '13px',
                fontWeight: 700,
                cursor: enrolling ? 'not-allowed' : 'pointer',
                opacity: enrolling ? 0.5 : 1,
                transition: 'all 0.15s ease',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleEnrollConfirm}
              disabled={enrolling}
              style={{
                padding: '10px 24px',
                borderRadius: '8px',
                background: 'var(--primary)',
                border: 'none',
                color: 'var(--primary-foreground)',
                fontSize: '13px',
                fontWeight: 700,
                cursor: enrolling ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: 'var(--shadow-sm)',
                opacity: enrolling ? 0.8 : 1,
                transition: 'all 0.15s ease',
              }}
            >
              {enrolling ? (
                <>
                  <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Enrolling...
                </>
              ) : (
                <>
                  <UserPlus size={14} /> Confirm Enrollment
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
