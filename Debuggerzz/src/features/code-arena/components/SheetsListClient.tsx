'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { 
  Trophy, ArrowLeft, BookOpen, Plus, Search, 
  ChevronRight, Trash2, CheckCircle2, Award, X,
  Globe, Shield, Lock, Share2, Check, UserPlus, Loader2, Star, Database, Layers, Calculator, Pencil
} from 'lucide-react';
import CreateSheetWizard from './CreateSheetWizard';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { getBatchSheetRatingStats } from '../actions/sheet-reviews';
import { useLivePageContext } from '@/features/analytics/context/LivePageContext';
import './CodeArena.css';
import ProgressBarMascot from '@/components/shared/ProgressBarMascot';
import {
  SHEET_LEVELS,
  SHEET_LEVEL_ORDER,
  getSheetLevel,
  sortSheetsByLevel,
  type SheetLevelNumber,
} from '../lib/sheetLevels';

type CodingSheet = {
  id: string;
  slug?: string;
  title: string;
  description: string;
  created_by: string;
  created_at: string;
  enrollment_access?: string;
  sheet_type?: string;
  metadata?: any;
  coding_sheet_problems: { problem_id: string }[];
};

export default function SheetsListClient({
  initialSheets,
  isInstructor,
  currentUserId,
  solvedProblemIds,
  enrolledSheetIds: initialEnrolledIds,
  sqlSolvedCountBySheet = {},
}: {
  initialSheets: CodingSheet[];
  isInstructor: boolean;
  currentUserId?: string;
  solvedProblemIds: string[];
  enrolledSheetIds: string[];
  sqlSolvedCountBySheet?: Record<string, number>;
}) {
  const [sheets, setSheets] = useState<CodingSheet[]>(() => sortSheetsByLevel(initialSheets));
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLevel, setSelectedLevel] = useState<'ALL' | SheetLevelNumber>('ALL');
  const [showWizard, setShowWizard] = useState(false);
  const [copiedSheetId, setCopiedSheetId] = useState<string | null>(null);
  // Sheet ratings & Live Context state
  const [sheetRatings, setSheetRatings] = useState<Record<string, { averageRating: number; totalReviews: number }>>({});
  const { setLiveContext } = useLivePageContext();

  useEffect(() => {
    const ids = initialSheets.map(s => s.id);
    if (ids.length > 0) {
      getBatchSheetRatingStats(ids).then(stats => {
        if (stats) setSheetRatings(stats);
      });
    }

    const visibleSheets = initialSheets.map(s => {
      const problemsList = s.coding_sheet_problems || [];
      const isSpecial = s.sheet_type === 'SQL' || s.sheet_type === 'ROADMAP' || s.sheet_type === 'APTITUDE' || s.sheet_type === 'TCS_PREP';
      const totalProblems = isSpecial
        ? (s.metadata?.total_count || (s.sheet_type === 'TCS_PREP' ? 1427 : s.sheet_type === 'APTITUDE' ? 1139 : s.sheet_type === 'SQL' ? 530 : 90))
        : problemsList.length;
      const solvedProblems = isSpecial
        ? (sqlSolvedCountBySheet[s.id] || 0)
        : problemsList.filter(p => solvedProblemIds.includes(p.problem_id)).length;
      const progressPct = totalProblems > 0 ? Math.round((solvedProblems / totalProblems) * 100) : 0;
      return {
        id: s.id,
        slug: s.slug,
        title: s.title,
        description: s.description,
        totalProblems,
        solvedProblems,
        progress: progressPct,
        requiresPasscode: s.enrollment_access === 'restricted'
      };
    });

    setLiveContext({
      route: '/code-arena/sheets',
      pageType: 'dsa_sheets',
      pageTitle: 'DSA Practice Sheets',
      loadState: 'ready',
      visibleEntities: {
        sheets: visibleSheets
      },
      availableActions: ['open_sheet', 'search_sheet', 'filter_sheets']
    });
  }, [initialSheets, solvedProblemIds, setLiveContext]);

  // Enrollment state
  const [enrolledIds, setEnrolledIds] = useState<string[]>(initialEnrolledIds);
  const [enrollSheet, setEnrollSheet] = useState<CodingSheet | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');

  const handleShareSheet = async (sheet: CodingSheet, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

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
      setCopiedSheetId(sheet.id);
      setTimeout(() => setCopiedSheetId(null), 2500);
    } catch {
      prompt('Copy public share link:', shareUrl);
    }
  };

  const handleDeleteSheet = async (sheetId: string) => {
    if (!window.confirm('Are you sure you want to delete this coding sheet?')) return;

    try {
      const res = await fetch(`/api/coding/sheets/${sheetId}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Failed to delete sheet.');
      }
      setSheets(prev => prev.filter(s => s.id !== sheetId));
    } catch (err: any) {
      alert(err.message || 'An error occurred while deleting.');
    }
  };

  const handleEnrollClick = (sheet: CodingSheet) => {
    setEnrollError(null);
    setPasscodeInput('');
    setEnrollSheet(sheet);
  };

  const handleEnrollConfirm = async () => {
    if (!enrollSheet) return;
    setEnrolling(true);
    setEnrollError(null);
    try {
      const body: any = {};
      if (enrollSheet.enrollment_access === 'restricted') {
        body.passcode = passcodeInput.trim();
      }

      const res = await fetch(`/api/coding/sheets/${enrollSheet.id}/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setEnrolledIds(prev => [...prev, enrollSheet.id]);
        setEnrollSheet(null);
        setPasscodeInput('');
      } else {
        setEnrollError(json.error?.message || 'Failed to enroll. Please try again.');
      }
    } catch (err: any) {
      setEnrollError(err.message || 'Network error. Please try again.');
    } finally {
      setEnrolling(false);
    }
  };

  const sortedSheets = sortSheetsByLevel(sheets);
  const filteredSheets = sortedSheets.filter(s => {
    const matchesSearch =
      s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (s.description || '').toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (selectedLevel === 'ALL') return true;
    return getSheetLevel(s) === selectedLevel;
  });

  const levelCounts: Record<SheetLevelNumber, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const s of sortedSheets) {
    levelCounts[getSheetLevel(s)] += 1;
  }

  const groupedSections = SHEET_LEVEL_ORDER
    .filter((lvl) => selectedLevel === 'ALL' || selectedLevel === lvl)
    .map((lvl) => ({
      meta: SHEET_LEVELS[lvl],
      items: filteredSheets.filter((s) => getSheetLevel(s) === lvl),
    }))
    .filter((sec) => sec.items.length > 0);

  const renderSheetCard = (sheet: CodingSheet) => {
    const problemsList = sheet.coding_sheet_problems || [];
    const isSpecialSheet = sheet.sheet_type === 'SQL' || sheet.sheet_type === 'ROADMAP' || sheet.sheet_type === 'APTITUDE' || sheet.sheet_type === 'TCS_PREP';
    const totalProblems = isSpecialSheet
      ? (sheet.metadata?.total_count || (sheet.sheet_type === 'TCS_PREP' ? 1427 : sheet.sheet_type === 'APTITUDE' ? 1139 : sheet.sheet_type === 'SQL' ? 530 : 90))
      : problemsList.length;
    const solvedProblems = isSpecialSheet
      ? (sqlSolvedCountBySheet[sheet.id] || 0)
      : problemsList.filter(p => solvedProblemIds.includes(p.problem_id)).length;
    const progressPct = totalProblems > 0 ? Math.round((solvedProblems / totalProblems) * 100) : 0;
    const isCompleted = progressPct === 100 && totalProblems > 0;
    const isEnrolled = enrolledIds.includes(sheet.id);
    const canManage = isInstructor || Boolean(currentUserId && sheet.created_by === currentUserId);
    const showEnroll = !canManage && !isEnrolled;
    const levelMeta = SHEET_LEVELS[getSheetLevel(sheet)];

    return (
      <div
        key={sheet.id}
        className="sheet-card-item"
        style={{
          border: isCompleted ? '1px solid rgba(34, 197, 94, 0.4)' : '1px solid var(--glass-border)',
          boxShadow: isCompleted ? '0 0 15px rgba(34, 197, 94, 0.1)' : 'none',
        }}
      >
        {/* Completion Ribbon badge */}
        {isCompleted && (
          <div style={{ position: 'absolute', top: '12px', right: '12px', color: '#22c55e', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10px', fontWeight: 'bold', background: 'rgba(34, 197, 94, 0.1)', padding: '2px 8px', borderRadius: '10px' }}>
            <Award size={12} /> SHEET DONE
          </div>
        )}

        {/* Access type badge */}
        {!isCompleted && sheet.enrollment_access && sheet.enrollment_access !== 'public' && (
          <div style={{
            position: 'absolute', top: '12px', right: '12px',
            display: 'flex', alignItems: 'center', gap: '4px',
            fontSize: '10px', fontWeight: 'bold',
            padding: '2px 8px', borderRadius: '10px',
            color: sheet.enrollment_access === 'restricted' ? '#facc15' : '#f87171',
            background: sheet.enrollment_access === 'restricted' ? 'rgba(250,204,21,0.08)' : 'rgba(248,113,113,0.08)',
          }}>
            {sheet.enrollment_access === 'restricted' ? <Shield size={11} /> : <Lock size={11} />}
            {sheet.enrollment_access === 'restricted' ? 'PASSCODE' : 'PRIVATE'}
          </div>
        )}

        <div>
          <h3 style={{ fontSize: 'var(--text-md)', fontWeight: 800, margin: '0 0 8px 0', paddingRight: isCompleted || (sheet.enrollment_access && sheet.enrollment_access !== 'public') ? '90px' : '0' }}>{sheet.title}</h3>
          <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: '0 0 16px 0', lineClamp: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {sheet.description || 'Practice curated coding questions.'}
          </p>

          {/* Progress tracker bar — only show when enrolled */}
          {isEnrolled && totalProblems > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontWeight: 'bold' }}>
                <span style={{ color: 'var(--text-secondary)' }}>PROGRESS</span>
                <span style={{ color: isCompleted ? 'var(--primary)' : 'var(--accent-primary)' }}>{progressPct}% ({solvedProblems}/{totalProblems})</span>
              </div>
              <div style={{ position: 'relative', width: '100%', height: '6px', background: 'var(--secondary)', borderRadius: '3px', overflow: 'visible', marginTop: '4px' }}>
                <div 
                  style={{ 
                    width: `${progressPct}%`, 
                    height: '100%', 
                    background: isCompleted ? 'var(--primary)' : 'var(--accent-primary)',
                    borderRadius: '3px',
                    transition: 'width 0.4s ease'
                  }} 
                />
                <ProgressBarMascot percent={progressPct} />
              </div>
            </div>
          )}

          {/* Metadata Row: Level, Problem count & Rating badge */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  fontSize: '10px',
                  fontWeight: 800,
                  color: levelMeta.color,
                  background: levelMeta.bg,
                  border: `1px solid ${levelMeta.border}`,
                  padding: '2px 7px',
                  borderRadius: '8px',
                  whiteSpace: 'nowrap',
                }}
              >
                {levelMeta.shortLabel} · {levelMeta.label}
              </span>
              {sheet.sheet_type === 'SQL' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', fontWeight: 800, color: 'var(--primary)', background: 'var(--subtle-green)', border: '1px solid var(--border)', padding: '2px 7px', borderRadius: '8px' }}>
                  <Database size={11} /> SQL + MCQ
                </span>
              )}
              {sheet.sheet_type === 'APTITUDE' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', fontWeight: 800, color: 'var(--primary)', background: 'var(--subtle-green)', border: '1px solid var(--border)', padding: '2px 7px', borderRadius: '8px' }}>
                  <Calculator size={11} /> Aptitude • 29 Chapters
                </span>
              )}
              {sheet.sheet_type === 'TCS_PREP' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', fontWeight: 800, color: '#d97706', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.28)', padding: '2px 7px', borderRadius: '8px' }}>
                  <Trophy size={11} /> TCS Prep · 13 Mocks
                </span>
              )}
              {sheet.sheet_type === 'ROADMAP' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', fontWeight: 800, color: 'var(--primary)', background: 'var(--subtle-green)', border: '1px solid var(--border)', padding: '2px 7px', borderRadius: '8px' }}>
                  <Layers size={11} /> Levels 1–5 Roadmap
                </span>
              )}
              {totalProblems > 0 && (
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--primary)', background: 'var(--subtle-green)', border: '1px solid var(--border)', padding: '2px 8px', borderRadius: '8px' }}>
                  {sheet.sheet_type === 'ROADMAP'
                    ? `${totalProblems} / ${sheet.metadata?.planned_total_count || 520} problems`
                    : `${totalProblems} ${sheet.sheet_type === 'SQL' || sheet.sheet_type === 'APTITUDE' || sheet.sheet_type === 'TCS_PREP' ? 'questions' : 'problems'}`}
                </span>
              )}
            </div>

            {/* Rating Badge */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '3px', background: 'rgba(245, 158, 11, 0.08)', padding: '2px 8px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.2)' }}>
              <Star size={11} style={{ color: '#f59e0b', fill: '#f59e0b' }} />
              <span style={{ fontSize: '11px', fontWeight: 800, color: '#fbbf24' }}>
                {sheetRatings[sheet.id]?.totalReviews > 0 ? sheetRatings[sheet.id].averageRating.toFixed(1) : 'New'}
              </span>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                ({sheetRatings[sheet.id]?.totalReviews || 0})
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {showEnroll ? (
            <button
              type="button"
              onClick={() => handleEnrollClick(sheet)}
              className="btn btn-sm"
              style={{
                flex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                height: '36px',
                background: 'var(--primary)',
                color: 'var(--primary-foreground)',
                border: 'none',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <UserPlus size={14} /> Enroll
            </button>
          ) : (
            <Link
              href={`/code-arena/sheets/${sheet.id}`}
              className="btn btn-secondary btn-sm"
              style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', height: '36px' }}
            >
              View Sheet <ChevronRight size={14} />
            </Link>
          )}

          <button
            type="button"
            onClick={(e) => handleShareSheet(sheet, e)}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '6px',
              background: copiedSheetId === sheet.id ? 'rgba(34, 197, 94, 0.15)' : 'rgba(255, 255, 255, 0.05)',
              border: copiedSheetId === sheet.id ? '1px solid rgba(34, 197, 94, 0.4)' : '1px solid rgba(255, 255, 255, 0.08)',
              color: copiedSheetId === sheet.id ? '#4ade80' : '#94a3b8',
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
              transition: 'all 0.2s',
            }}
            title={copiedSheetId === sheet.id ? 'Link Copied!' : 'Share Public Link'}
          >
            {copiedSheetId === sheet.id ? <Check size={15} /> : <Share2 size={15} />}
          </button>

          {canManage && (
            <Link
              href={`/code-arena/sheets/${sheet.id}?edit=1`}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '6px',
                background: 'var(--subtle-green)',
                border: '1px solid var(--border)',
                color: 'var(--primary)',
                display: 'grid',
                placeItems: 'center',
                textDecoration: 'none',
              }}
              title="Edit Sheet Name, Details & Questions"
            >
              <Pencil size={15} />
            </Link>
          )}

          {canManage && (
            <button
              onClick={() => handleDeleteSheet(sheet.id)}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '6px',
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                color: 'rgba(239, 68, 68, 0.8)',
                cursor: 'pointer',
                display: 'grid',
                placeItems: 'center',
                transition: 'all 0.2s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(239, 68, 68, 0.18)';
                e.currentTarget.style.borderColor = '#ef4444';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(239, 68, 68, 0.08)';
                e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.2)';
              }}
              title="Delete Sheet"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="code-arena-page" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)', paddingBottom: '5.5rem' }}>
      
      {/* Header Bar */}
      <header className="code-arena-header-compact" style={{ marginTop: '4px' }}>
        <div className="code-arena-header-left">
          <Link
            href="/code-arena"
            className="oj-icon-btn"
            title="Back to Code Arena"
            style={{ display: 'inline-flex', alignItems: 'center', color: 'inherit', textDecoration: 'none', marginRight: '6px' }}
          >
            <ArrowLeft size={16} />
          </Link>
          <div className="code-arena-logo-box">
            <BookOpen size={18} />
          </div>
          <h1 className="code-arena-header-title">
            Coding Practice Sheets
            <span className="code-arena-badge-sub">Code Arena</span>
          </h1>
        </div>

        <div className="code-arena-header-actions">
          {isInstructor && (
            <Button size="sm" onClick={() => setShowWizard(true)}>
              <Plus size={14} /> New Sheet
            </Button>
          )}
        </div>
      </header>

      {/* Search Input bar */}
      <div className="hub-search-bar" style={{ marginTop: '4px' }}>
        <div className="hub-search-input-wrapper">
          <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            className="hub-search-input"
            placeholder="Search coding sheets by name, topics, description..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button type="button" className="oj-icon-btn" onClick={() => setSearchQuery('')}>
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Level 1-4 Filter Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
        <button
          type="button"
          onClick={() => setSelectedLevel('ALL')}
          style={{
            padding: '6px 12px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
            border: selectedLevel === 'ALL' ? '1px solid var(--primary)' : '1px solid var(--border)',
            background: selectedLevel === 'ALL' ? 'var(--subtle-green)' : 'var(--secondary)',
            color: selectedLevel === 'ALL' ? 'var(--primary)' : 'var(--muted-foreground)',
            whiteSpace: 'nowrap',
          }}
        >
          All Levels ({sortedSheets.length})
        </button>
        {SHEET_LEVEL_ORDER.map((lvl) => {
          const meta = SHEET_LEVELS[lvl];
          const active = selectedLevel === lvl;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => setSelectedLevel(lvl)}
              style={{
                padding: '6px 12px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                border: active ? `1px solid ${meta.border}` : '1px solid var(--border)',
                background: active ? meta.bg : 'var(--secondary)',
                color: active ? meta.color : 'var(--muted-foreground)',
                whiteSpace: 'nowrap',
              }}
            >
              {meta.shortLabel} · {meta.label} ({levelCounts[lvl]})
            </button>
          );
        })}
      </div>

      {/* Grouped Sheets by Level 1 → 4 */}
      {filteredSheets.length === 0 ? (
        <Card variant="glass" style={{ textAlign: 'center', padding: '3rem 2rem' }}>
          <BookOpen size={36} className="text-muted" style={{ marginBottom: '12px' }} />
          <h3 style={{ margin: 0 }}>No coding sheets found</h3>
          <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', maxWidth: '320px', margin: '6px auto 16px auto' }}>
            Get started by creating your first curated practice coding sheet.
          </p>
          {isInstructor && (
            <Button size="sm" onClick={() => setShowWizard(true)}>
              + Create Practice Sheet
            </Button>
          )}
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xl)' }}>
          {groupedSections.map(({ meta, items }) => (
            <section key={meta.level} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  paddingBottom: '8px',
                  borderBottom: `1px solid ${meta.border}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      fontSize: '11px',
                      fontWeight: 800,
                      letterSpacing: '0.4px',
                      textTransform: 'uppercase',
                      color: meta.color,
                      background: meta.bg,
                      border: `1px solid ${meta.border}`,
                      padding: '3px 10px',
                      borderRadius: '999px',
                    }}
                  >
                    Level {meta.level} · {meta.label}
                  </span>
                  <span className="text-secondary" style={{ fontSize: '12px' }}>
                    {meta.description}
                  </span>
                </div>
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-muted)' }}>
                  {items.length} {items.length === 1 ? 'sheet' : 'sheets'}
                </span>
              </div>
              <div className="sheets-grid">
                {items.map((sheet) => renderSheetCard(sheet))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Enrollment Confirmation Modal */}
      <Modal
        isOpen={enrollSheet !== null}
        onClose={() => { setEnrollSheet(null); setEnrollError(null); setPasscodeInput(''); }}
        title="Enroll in this Sheet"
        size="sm"
      >
        {enrollSheet && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', padding: '8px 0' }}>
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
                  color: 'var(--primary-foreground)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <BookOpen size={22} />
              </div>
              <div>
                <div style={{ fontSize: '15px', fontWeight: 800 }}>
                  {enrollSheet.title}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary, #94a3b8)', marginTop: '2px' }}>
                  {enrollSheet.sheet_type === 'SQL'
                    ? `${enrollSheet.metadata?.total_count || 530} questions`
                    : enrollSheet.sheet_type === 'APTITUDE'
                    ? `${enrollSheet.metadata?.total_count || 1139} questions`
                    : enrollSheet.sheet_type === 'TCS_PREP'
                    ? `${enrollSheet.metadata?.total_count || 1427} MCQs · 23 C++ · 13 Mocks`
                    : enrollSheet.sheet_type === 'ROADMAP'
                    ? `${enrollSheet.metadata?.total_count || 90} active / ${enrollSheet.metadata?.planned_total_count || 520} roadmap problems`
                    : `${(enrollSheet.coding_sheet_problems || []).length} problems`}
                </div>
              </div>
            </div>

            <p style={{ fontSize: '13px', color: 'var(--muted-foreground)', lineHeight: 1.6, margin: 0 }}>
              {enrollSheet.enrollment_access === 'restricted'
                ? "This coding sheet is restricted. You must enter the passcode provided by your instructor to enroll."
                : "You'll be enrolled in this practice sheet. You can track your progress, submit solutions, and earn badges."}
            </p>

            {enrollSheet.enrollment_access === 'restricted' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  ENTER PASSCODE
                </label>
                <input
                  type="text"
                  placeholder="Enter passcode..."
                  value={passcodeInput}
                  onChange={(e) => { setPasscodeInput(e.target.value); setEnrollError(null); }}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--glass-border)',
                    color: 'var(--text-main)',
                    fontSize: 'var(--text-sm)',
                    outline: 'none',
                    fontFamily: 'monospace',
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && passcodeInput.trim() && !enrolling) {
                      handleEnrollConfirm();
                    }
                  }}
                />
              </div>
            )}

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

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => { setEnrollSheet(null); setEnrollError(null); setPasscodeInput(''); }}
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
                disabled={enrolling || (enrollSheet.enrollment_access === 'restricted' && !passcodeInput.trim())}
                style={{
                  padding: '10px 24px',
                  borderRadius: '8px',
                  background: 'var(--primary)',
                  border: 'none',
                  color: 'var(--primary-foreground)',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: (enrolling || (enrollSheet.enrollment_access === 'restricted' && !passcodeInput.trim())) ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  opacity: (enrolling || (enrollSheet.enrollment_access === 'restricted' && !passcodeInput.trim())) ? 0.5 : 1,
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
        )}
      </Modal>

      {/* Sheets wizard setup modal */}
      {showWizard && (
        <CreateSheetWizard
          onClose={() => setShowWizard(false)}
          onSuccess={(newSheet) => {
            setSheets(prev => [newSheet, ...prev]);
            setShowWizard(false);
          }}
        />
      )}
    </div>
  );
}
