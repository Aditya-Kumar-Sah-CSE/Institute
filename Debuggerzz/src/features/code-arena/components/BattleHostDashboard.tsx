'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import BattleTimer from './BattleTimer';
import { useBattleHostRealtime } from '../hooks/useBattleRealtime';
import { resolveRealtimeFallbackPollMs } from '../lib/battleRealtime';
import { createLatestRequestGuard } from '../lib/battleStateMachine';
import {
  formatExactElapsedMs,
  formatExactTimestamp,
  LeaderboardPaginationBar,
  LeaderboardPodium,
  type SteppedPodiumEntry,
} from '@/components/shared/LeaderboardPodium';
import LeaderboardCelebration from '@/components/shared/LeaderboardCelebration';
import BattleWinnerAnnouncement from '@/components/shared/BattleWinnerAnnouncement';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart2,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Crown,
  Flame,
  Loader2,
  RefreshCw,
  Shield,
  StopCircle,
  Trophy,
  Users,
} from 'lucide-react';

interface HostDashboardRow {
  rank: number | null;
  student_id: string;
  name: string;
  avatar_url?: string | null;
  score: number;
  solved_count: number;
  attempts_count: number;
  penalty_minutes: number;
  pending_count: number;
  last_activity_at: string | null;
  finished_at: string | null;
  elapsed_ms: number | null;
  is_active: boolean;
  is_creator?: boolean;
  exclusion_reason?: 'HOST' | 'FLAGGED' | 'DISQUALIFIED' | null;
  is_flagged: boolean;
  is_disqualified?: boolean;
  anti_cheat_status?: 'CLEAN' | 'WARNING' | 'FLAGGED' | 'DISQUALIFIED';
  total_violations?: number;
  flag_threshold?: number;
  suspicious_paste_count: number;
  tab_switch_count: number;
  focus_loss_count: number;
  devtools_count: number;
  suspicious_log: string[];
}

interface HostProblemStat {
  problem_id: string;
  title?: string | null;
  difficulty?: string | null;
  points: number;
  total_attempts: number;
  accepted_submissions: number;
  unique_solvers: number;
  pending_submissions: number;
  acceptance_rate: number;
  solve_rate: number;
}

interface BattleHostDashboardProps {
  battle: any;
  onBattleUpdated: (nextBattle: any) => void;
  canEnterParticipantArena?: boolean;
  onEnterParticipantArena?: () => void;
  onViewFinalLeaderboard?: () => void;
}

export default function BattleHostDashboard({
  battle: initialBattle,
  onBattleUpdated,
  canEnterParticipantArena = false,
  onEnterParticipantArena,
  onViewFinalLeaderboard,
}: BattleHostDashboardProps) {
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [copiedCode, setCopiedCode] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeMsg, setFinalizeMsg] = useState<string | null>(null);
  const [expandedViolatorId, setExpandedViolatorId] = useState<string | null>(null);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [moderatingStudentId, setModeratingStudentId] = useState<string | null>(null);
  const [hostCelebrateTick, setHostCelebrateTick] = useState(0);
  const celebratedHostCompletionRef = useRef(false);
  const dashboardSeqGuardRef = useRef(createLatestRequestGuard());

  const battle = data?.battle || initialBattle;

  const fetchDashboard = useCallback(
    async (targetPage = page) => {
      const seq = dashboardSeqGuardRef.current.nextSeq();
      try {
        const res = await fetch(
          `/api/coding/battles/${initialBattle.id}/host-dashboard?page=${targetPage}&pageSize=20`,
          { cache: 'no-store' }
        );
        const json = await res.json();
        if (!dashboardSeqGuardRef.current.isCurrent(seq)) return;
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message || 'Unable to load host dashboard');
        }
        setData(json);
        setError(null);
        if (json.battle) {
          onBattleUpdated({ ...initialBattle, ...json.battle });
        }
      } catch (err: any) {
        if (!dashboardSeqGuardRef.current.isCurrent(seq)) return;
        setError(err?.message || 'Failed to load host dashboard');
      } finally {
        if (dashboardSeqGuardRef.current.isCurrent(seq)) {
          setLoading(false);
        }
      }
    },
    [initialBattle, onBattleUpdated, page]
  );

  const handleModerateParticipant = async (studentId: string, action: 'disqualify' | 'clear_flag') => {
    if (moderatingStudentId) return;
    setModeratingStudentId(studentId);
    try {
      const res = await fetch(`/api/coding/battles/${initialBattle.id}/disqualify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, action }),
      });
      if (res.ok) {
        await fetchDashboard(page);
      }
    } finally {
      setModeratingStudentId(null);
    }
  };

  const realtimeStatus = useBattleHostRealtime({
    battleId: initialBattle?.id,
    battleStatus: battle?.status,
    onRefresh: () => {
      void fetchDashboard(page);
    },
  });
  const fallbackPollMs = resolveRealtimeFallbackPollMs(realtimeStatus, 'host');

  useEffect(() => {
    void fetchDashboard(page);
    if (battle?.status === 'COMPLETED' || battle?.status === 'CANCELLED') {
      return;
    }
    const timer = setInterval(() => {
      void fetchDashboard(page);
    }, fallbackPollMs);
    return () => clearInterval(timer);
  }, [fetchDashboard, page, battle?.status, fallbackPollMs]);

  const handleFinalizeBattle = async (forceTimeout = false) => {
    setFinalizing(true);
    setFinalizeMsg(null);
    try {
      const res = await fetch(`/api/coding/battles/${initialBattle.id}/finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceTimeout }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Finalization request failed');
      }
      if (json.outcome === 'WAITING_FOR_SUBMISSIONS') {
        setFinalizeMsg(
          `Queued submissions still judging (${json.pendingCount}). Contest is in FINALIZING state and will complete automatically.`
        );
      } else {
        setFinalizeMsg('Battle finalized! Official final leaderboard and certificates are now unlocked.');
        setShowEndConfirm(false);
      }
      await fetchDashboard(page);
    } catch (err: any) {
      setFinalizeMsg(err?.message || 'Could not finalize battle');
    } finally {
      setFinalizing(false);
    }
  };

  const handleCopyCode = () => {
    if (!battle?.join_code) return;
    navigator.clipboard?.writeText(battle.join_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const metrics = data?.metrics || {
    total_registered_participants: 0,
    active_participants_count: 0,
    total_problems: 0,
    total_submissions: 0,
    total_accepted_submissions: 0,
    pending_submissions_count: 0,
    total_problems_solved: 0,
    students_with_at_least_one_solve: 0,
  };

  const rows: HostDashboardRow[] = data?.leaderboard || [];
  const excludedRows: HostDashboardRow[] = data?.excluded_participants || [];
  const topThreeRaw: HostDashboardRow[] = data?.top_three || [];
  const problemStats: HostProblemStat[] = data?.problem_stats || [];
  const pendingList: any[] = data?.pending_submissions || [];
  const leadingStudent = data?.leading_student || null;
  const pagination = data?.pagination || { page: 1, pageSize: 20, total: rows.length, totalPages: 1 };
  const scoringMode = battle?.scoring_mode || 'POINTS';
  const antiCheat = battle?.anti_cheat_config || {};
  const isCompleted = battle?.status === 'COMPLETED';

  const completedPodiumEntries: SteppedPodiumEntry[] = topThreeRaw.slice(0, 3).map((row, idx) => {
    const rankNum = Number(row.rank || idx + 1);
    const elapsedStr = formatExactElapsedMs(row.elapsed_ms);
    const clockStr = formatExactTimestamp(row.finished_at);
    return {
      id: row.student_id,
      rank: rankNum,
      name: row.name || 'Learner',
      avatar_url: row.avatar_url || null,
      primaryMetric: `${row.score ?? 0} pts`,
      secondaryMetric: `${row.solved_count ?? 0} solved`,
      exactTimeLabel: row.finished_at ? elapsedStr || clockStr || null : null,
      exactTimeTooltip: row.finished_at
        ? `Final submission: ${new Date(row.finished_at).toLocaleString()}`
        : `${row.solved_count ?? 0} solved`,
    };
  });

  useEffect(() => {
    if (!isCompleted) {
      celebratedHostCompletionRef.current = false;
      return;
    }
    if (!celebratedHostCompletionRef.current) {
      celebratedHostCompletionRef.current = true;
      setHostCelebrateTick((t) => t + 1);
    }
  }, [isCompleted]);

  const statusBadgeColor =
    battle?.status === 'LIVE'
      ? { bg: 'var(--subtle-green)', border: 'var(--subtle-green-border)', text: 'var(--primary)' }
      : battle?.status === 'FINALIZING'
        ? { bg: 'var(--warning-subtle)', border: 'var(--warning-border)', text: 'var(--warning-foreground)' }
        : battle?.status === 'COMPLETED'
          ? { bg: 'var(--secondary)', border: 'var(--border)', text: 'var(--foreground)' }
          : battle?.status === 'CANCELLED'
            ? { bg: 'var(--destructive-subtle)', border: 'var(--destructive-border)', text: 'var(--destructive)' }
            : { bg: 'var(--warning-subtle)', border: 'var(--warning-border)', text: 'var(--warning-foreground)' };

  return (
    <div
      style={{
        maxWidth: '1280px',
        margin: '0 auto',
        padding: '16px 14px 40px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Host Header */}
      <Card
        style={{
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          border: '1px solid var(--border)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Link href="/code-arena" style={{ textDecoration: 'none' }}>
                <Button size="sm" variant="secondary">
                  <ArrowLeft size={14} /> Arena Hub
                </Button>
              </Link>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--subtle-green)',
                  border: '1px solid var(--subtle-green-border)',
                  color: 'var(--primary)',
                }}
              >
                <Shield size={12} /> HOST MODE DASHBOARD
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: statusBadgeColor.bg,
                  border: `1px solid ${statusBadgeColor.border}`,
                  color: statusBadgeColor.text,
                }}
              >
                ● {battle?.status || 'LIVE'}
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--muted-foreground)',
                }}
              >
                Scoring: {scoringMode === 'ICPC' ? `ICPC (+${battle?.icpc_penalty_minutes ?? 20}m/WA)` : 'Points + Time'}
              </span>
              {battle?.status !== 'COMPLETED' && battle?.status !== 'CANCELLED' && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: realtimeStatus === 'live' ? 'var(--subtle-green)' : 'var(--secondary)',
                    border: `1px solid ${realtimeStatus === 'live' ? 'var(--subtle-green-border)' : 'var(--border)'}`,
                    color: realtimeStatus === 'live' ? 'var(--primary)' : 'var(--muted-foreground)',
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: realtimeStatus === 'live' ? 'var(--primary)' : 'var(--muted-foreground)',
                    }}
                  />
                  {realtimeStatus === 'live'
                    ? 'Realtime Live'
                    : realtimeStatus === 'connecting'
                      ? 'Connecting Sync'
                      : 'Polling Sync'}
                </span>
              )}
            </div>

            <h1 style={{ fontSize: 'clamp(18px, 3vw, 24px)', fontWeight: 700, margin: 0, color: 'var(--foreground)' }}>
              {battle?.title}
            </h1>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--muted-foreground)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Clock size={13} />
                Start: {battle?.start_time ? new Date(battle.start_time).toLocaleString() : '—'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Clock size={13} />
                End: {battle?.end_time ? new Date(battle.end_time).toLocaleString() : '—'}
              </span>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <span>Join Code:</span>
                <strong style={{ color: 'var(--foreground)', fontFamily: 'var(--font-code)' }}>{battle?.join_code}</strong>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', display: 'inline-flex' }}
                  title="Copy battle join code"
                >
                  {copiedCode ? <Check size={13} style={{ color: 'var(--primary)' }} /> : <Copy size={13} />}
                </button>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {battle?.status === 'LIVE' && battle?.end_time && (
              <BattleTimer
                endTime={battle.end_time}
                serverNow={data?.server_now || null}
                onTimerExpired={() => {
                  void handleFinalizeBattle(false);
                }}
              />
            )}

            <Button size="sm" variant="secondary" onClick={() => void fetchDashboard(page)}>
              <RefreshCw size={14} /> Refresh
            </Button>

            {battle?.status === 'COMPLETED' && onViewFinalLeaderboard && (
              <Button size="sm" variant="primary" onClick={onViewFinalLeaderboard}>
                <Trophy size={14} /> Final Leaderboard
              </Button>
            )}

            {canEnterParticipantArena && onEnterParticipantArena && (
              <Button size="sm" variant="secondary" onClick={onEnterParticipantArena}>
                <Code2 size={14} /> Participant Workspace
              </Button>
            )}

            {(battle?.status === 'LIVE' || battle?.status === 'FINALIZING') && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => setShowEndConfirm(true)}
                isLoading={finalizing}
              >
                <StopCircle size={14} /> End &amp; Finalize Battle
              </Button>
            )}
          </div>
        </div>

        {/* Configured Anti-Cheat summary bar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            paddingTop: '10px',
            borderTop: '1px solid var(--border)',
            fontSize: '12px',
            color: 'var(--muted-foreground)',
          }}
        >
          <span style={{ fontWeight: 700, color: 'var(--primary)' }}>Anti-Cheat Policy:</span>
          <span>Copy/Paste Block: <strong style={{ color: 'var(--foreground)' }}>{antiCheat.block_external_paste !== false ? 'ON' : 'OFF'}</strong></span>
          <span>•</span>
          <span>Tab/Focus Monitor: <strong style={{ color: 'var(--foreground)' }}>{antiCheat.track_tab_switches !== false ? `ON (Threshold ${antiCheat.tab_switch_threshold || 3})` : 'OFF'}</strong></span>
          <span>•</span>
          <span>AI Locked: <strong style={{ color: 'var(--foreground)' }}>{antiCheat.disable_ai_assistant !== false ? 'YES' : 'NO'}</strong></span>
          <span>•</span>
          <span>Fullscreen: <strong style={{ color: 'var(--foreground)' }}>{antiCheat.fullscreen_required ? 'REQUIRED' : 'OPTIONAL'}</strong></span>
        </div>
      </Card>

      {finalizeMsg && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--subtle-green)',
            border: '1px solid var(--subtle-green-border)',
            color: 'var(--primary)',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          {finalizeMsg}
        </div>
      )}

      {error && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--destructive-subtle)',
            border: '1px solid var(--destructive-border)',
            color: 'var(--destructive)',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          {error}
        </div>
      )}

      {/* Confirmation Modal for Ending Live Battle */}
      {showEndConfirm && (
        <Card
          style={{
            padding: '16px',
            border: '1px solid var(--destructive-border)',
            background: 'var(--destructive-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '13px', color: 'var(--destructive)' }}>
            <strong>End Battle &amp; Publish Official Standings?</strong> This locks all further submissions, finishes pending evaluations, computes final {scoringMode} ranks, and unlocks certificates.
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" onClick={() => setShowEndConfirm(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => void handleFinalizeBattle(battle?.status === 'FINALIZING')}
              isLoading={finalizing}
            >
              {battle?.status === 'FINALIZING' ? 'Force Timeout & Finalize' : 'Confirm End Battle'}
            </Button>
          </div>
        </Card>
      )}

      {/* 12 Contest Metrics Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
          gap: '10px',
        }}
      >
        {[
          { label: 'Registered Participants', value: metrics.total_registered_participants, icon: <Users size={15} />, accent: 'var(--foreground)' },
          { label: 'Active Now (5m)', value: metrics.active_participants_count, icon: <Activity size={15} />, accent: 'var(--primary)' },
          { label: 'Total Problems', value: metrics.total_problems, icon: <Code2 size={15} />, accent: 'var(--foreground)' },
          { label: 'Total Submissions', value: metrics.total_submissions, icon: <BarChart2 size={15} />, accent: 'var(--foreground)' },
          { label: 'Accepted Submissions', value: metrics.total_accepted_submissions, icon: <CheckCircle2 size={15} />, accent: 'var(--primary)' },
          { label: 'Total Solves (Pairs)', value: metrics.total_problems_solved, icon: <Flame size={15} />, accent: 'var(--warning-foreground)' },
          { label: 'Students >= 1 Solve', value: metrics.students_with_at_least_one_solve, icon: <Trophy size={15} />, accent: 'var(--primary)' },
          { label: 'Pending Judging', value: metrics.pending_submissions_count, icon: <Loader2 size={15} />, accent: metrics.pending_submissions_count > 0 ? 'var(--warning-foreground)' : 'var(--muted-foreground)' },
        ].map((kpi) => (
          <Card
            key={kpi.label}
            style={{
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--muted-foreground)', fontWeight: 600 }}>
              <span style={{ color: kpi.accent }}>{kpi.icon}</span>
              <span>{kpi.label}</span>
            </div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: kpi.accent }}>{loading && !data ? '—' : kpi.value}</div>
          </Card>
        ))}
      </div>

      {/* Leading Student & Pending Submissions Highlights */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
          gap: '12px',
        }}
      >
        <Card
          style={{
            padding: '14px 16px',
            border: '1px solid var(--subtle-green-border)',
            background: 'var(--subtle-green)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--card)',
                border: '1px solid var(--subtle-green-border)',
                color: 'var(--primary)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <Crown size={20} />
            </div>
            <div>
              <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase', fontWeight: 700 }}>
                {isCompleted ? 'Official Battle Champion' : 'Current Leading Student'}
              </div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--foreground)' }}>
                {leadingStudent ? leadingStudent.name : 'Waiting for first accepted solution'}
              </div>
            </div>
          </div>
          {leadingStudent && (
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--primary)' }}>{leadingStudent.score} pts</div>
              <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', fontWeight: 600 }}>
                {leadingStudent.solved_count} solved • {leadingStudent.penalty_minutes}m pen
              </div>
            </div>
          )}
        </Card>

        <Card
          style={{
            padding: '14px 16px',
            border: pendingList.length > 0 ? '1px solid var(--warning-border)' : '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--foreground)' }}>
              Pending Evaluations Queue ({metrics.pending_submissions_count})
            </span>
            <span style={{ fontSize: '11px', color: pendingList.length > 0 ? 'var(--warning-foreground)' : 'var(--primary)', fontWeight: 700 }}>
              {pendingList.length > 0 ? 'Judging in progress' : 'All judged'}
            </span>
          </div>
          {pendingList.length === 0 ? (
            <div style={{ fontSize: '12px', color: 'var(--muted-foreground)' }}>
              Zero queued or running submissions waiting on judge workers.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {pendingList.slice(0, 6).map((p) => (
                <span
                  key={p.id}
                  style={{
                    fontSize: '11px',
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--warning-subtle)',
                    border: '1px solid var(--warning-border)',
                    color: 'var(--warning-foreground)',
                    fontFamily: 'var(--font-code)',
                  }}
                >
                  {p.status} • {String(p.student_id).slice(0, 6)}
                </span>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Completed Celebration, Winner Announcement & Podium for Battle Creator */}
      {isCompleted && (
        <Card style={{ padding: '16px', position: 'relative' }}>
          <LeaderboardCelebration triggerKey={hostCelebrateTick} intensity="grand" />
          <BattleWinnerAnnouncement
            battleTitle={battle?.title}
            topThree={completedPodiumEntries}
            onReplayCelebration={() => setHostCelebrateTick((t) => t + 1)}
          />
          {completedPodiumEntries.length > 0 && (
            <LeaderboardPodium entries={completedPodiumEntries} />
          )}
        </Card>
      )}

      {/* Host Competitive Leaderboard (Excludes Battle Host, Flagged & Disqualified Participants) */}
      <Card style={{ padding: '16px', overflowX: 'auto' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          <div>
            <h2 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--foreground)' }}>
              {isCompleted
                ? `Official Final Standings (${pagination.total} ranked)`
                : `Private Host Dynamic Leaderboard (${pagination.total} ranked)`}
            </h2>
            <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: 'var(--muted-foreground)' }}>
              {isCompleted
                ? 'Battle finalized. Host and flagged or disqualified participants are excluded from competitive ranks.'
                : 'Live standings are visible strictly to the Battle Creator & Authorized Admins. Participants unlock results after finalization.'}
            </p>
          </div>
        </div>

        {rows.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px', color: 'var(--muted-foreground)', fontSize: '13px' }}>
            {loading ? 'Loading live standings...' : 'No participants have registered for this battle yet.'}
          </div>
        ) : (
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '640px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--muted-foreground)', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '8px 10px' }}>Rank</th>
                  <th style={{ padding: '8px 10px' }}>Student</th>
                  <th style={{ padding: '8px 10px' }}>Score</th>
                  <th style={{ padding: '8px 10px' }}>Solved</th>
                  <th style={{ padding: '8px 10px' }}>Attempts</th>
                  <th style={{ padding: '8px 10px' }}>Penalty</th>
                  <th style={{ padding: '8px 10px' }}>Last Activity</th>
                  <th style={{ padding: '8px 10px' }}>Integrity</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const totalViolations =
                    row.suspicious_paste_count + row.tab_switch_count + row.focus_loss_count + row.devtools_count;
                  const elapsedLabel = formatExactElapsedMs(row.elapsed_ms);
                  const isExpanded = expandedViolatorId === row.student_id;

                  return (
                    <tr
                      key={row.student_id}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        background: row.is_flagged ? 'var(--destructive-subtle)' : 'transparent',
                      }}
                    >
                      <td style={{ padding: '10px', fontWeight: 700, color: (row.rank ?? 99) <= 3 ? 'var(--primary)' : 'var(--muted-foreground)' }}>
                        #{row.rank}
                      </td>
                      <td style={{ padding: '10px', fontWeight: 600, color: 'var(--foreground)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span>{row.name}</span>
                          {row.is_active && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '2px 6px',
                                borderRadius: 'var(--radius-sm)',
                                background: 'var(--subtle-green)',
                                color: 'var(--primary)',
                                border: '1px solid var(--subtle-green-border)',
                              }}
                            >
                              ACTIVE
                            </span>
                          )}
                          {row.pending_count > 0 && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '2px 6px',
                                borderRadius: 'var(--radius-sm)',
                                background: 'var(--warning-subtle)',
                                color: 'var(--warning-foreground)',
                                border: '1px solid var(--warning-border)',
                              }}
                            >
                              {row.pending_count} PENDING
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '10px', fontWeight: 700, color: 'var(--primary)' }}>{row.score} pts</td>
                      <td style={{ padding: '10px', fontWeight: 600, color: 'var(--foreground)' }}>
                        {row.solved_count} / {metrics.total_problems}
                      </td>
                      <td style={{ padding: '10px', color: 'var(--muted-foreground)' }}>{row.attempts_count}</td>
                      <td style={{ padding: '10px', color: 'var(--muted-foreground)' }}>{row.penalty_minutes}m</td>
                      <td style={{ padding: '10px', fontSize: '11px', color: 'var(--muted-foreground)' }}>
                        {elapsedLabel ? `${elapsedLabel} • ` : ''}
                        {row.last_activity_at ? formatExactTimestamp(row.last_activity_at) : '—'}
                      </td>
                      <td style={{ padding: '10px' }}>
                        {totalViolations > 0 || row.is_flagged || row.is_disqualified ? (
                          <button
                            type="button"
                            onClick={() => setExpandedViolatorId(isExpanded ? null : row.student_id)}
                            style={{
                              background: row.is_disqualified
                                ? 'rgba(185, 28, 28, 0.25)'
                                : row.is_flagged
                                ? 'var(--destructive-subtle)'
                                : 'var(--warning-subtle)',
                              border: `1px solid ${
                                row.is_disqualified || row.is_flagged
                                  ? 'var(--destructive-border)'
                                  : 'var(--warning-border)'
                              }`,
                              color: row.is_disqualified
                                ? '#fecaca'
                                : row.is_flagged
                                ? 'var(--destructive)'
                                : 'var(--warning-foreground)',
                              padding: '3px 8px',
                              borderRadius: 'var(--radius-sm)',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <AlertTriangle size={12} />
                            {row.is_disqualified
                              ? 'DISQUALIFIED'
                              : row.is_flagged
                              ? `FLAGGED (${totalViolations}/${row.flag_threshold || 3})`
                              : `WARNING (${totalViolations}/${row.flag_threshold || 3})`}
                          </button>
                        ) : (
                          <span style={{ fontSize: '11px', color: 'var(--primary)', fontWeight: 600 }}>Clean</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {expandedViolatorId && (() => {
          const target = rows.find((r) => r.student_id === expandedViolatorId);
          if (!target) return null;
          return (
            <div
              style={{
                marginTop: '12px',
                padding: '12px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--destructive-subtle)',
                border: '1px solid var(--destructive-border)',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                <div style={{ fontWeight: 700, color: 'var(--destructive)' }}>
                  Anti-Cheat Telemetry — {target.name} ({target.anti_cheat_status || (target.is_flagged ? 'FLAGGED' : 'WARNING')} • Paste: {target.suspicious_paste_count}, Tab Switch: {target.tab_switch_count}, Focus/FS Exit: {target.focus_loss_count}, DevTools: {target.devtools_count})
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  {!target.is_disqualified && (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={moderatingStudentId === target.student_id}
                      onClick={() => void handleModerateParticipant(target.student_id, 'disqualify')}
                    >
                      Disqualify
                    </Button>
                  )}
                  {(target.is_flagged || target.is_disqualified) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={moderatingStudentId === target.student_id}
                      onClick={() => void handleModerateParticipant(target.student_id, 'clear_flag')}
                    >
                      Clear Flag
                    </Button>
                  )}
                </div>
              </div>
              {target.suspicious_log.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--foreground)', maxHeight: '140px', overflowY: 'auto' }}>
                  {target.suspicious_log.slice(-15).map((entry, idx) => (
                    <li key={idx} style={{ fontFamily: 'var(--font-code)', fontSize: '11px' }}>{entry}</li>
                  ))}
                </ul>
              ) : (
                <div style={{ color: 'var(--muted-foreground)' }}>No detailed timeline events logged.</div>
              )}
            </div>
          );
        })()}

        <LeaderboardPaginationBar
          currentPage={pagination.page}
          totalPages={pagination.totalPages}
          totalItems={pagination.total}
          pageSize={pagination.pageSize}
          itemLabel="participants"
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      </Card>

      {/* Excluded / Flagged / Disqualified & Host Telemetry Table */}
      {excludedRows.length > 0 && (
        <Card style={{ padding: '16px', overflowX: 'auto' }}>
          <div style={{ marginBottom: '12px' }}>
            <h2 style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--foreground)' }}>
              Excluded from Competitive Rankings ({excludedRows.length})
            </h2>
            <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: 'var(--muted-foreground)' }}>
              Battle Creator, flagged participants, and disqualified entries retain submission telemetry here without occupying podium or competitive ranks.
            </p>
          </div>
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '640px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--muted-foreground)', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '8px 10px' }}>Rank</th>
                  <th style={{ padding: '8px 10px' }}>Participant</th>
                  <th style={{ padding: '8px 10px' }}>Status</th>
                  <th style={{ padding: '8px 10px' }}>Score</th>
                  <th style={{ padding: '8px 10px' }}>Solved</th>
                  <th style={{ padding: '8px 10px' }}>Moderation / Logs</th>
                </tr>
              </thead>
              <tbody>
                {excludedRows.map((row) => {
                  const totalViolations =
                    row.suspicious_paste_count + row.tab_switch_count + row.focus_loss_count + row.devtools_count;
                  const isExpanded = expandedViolatorId === row.student_id;

                  return (
                    <tr
                      key={row.student_id}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        background: row.is_creator ? 'transparent' : 'var(--destructive-subtle)',
                      }}
                    >
                      <td style={{ padding: '10px', fontWeight: 700, color: 'var(--muted-foreground)' }}>—</td>
                      <td style={{ padding: '10px', fontWeight: 600, color: 'var(--foreground)' }}>{row.name}</td>
                      <td style={{ padding: '10px' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '3px 8px',
                            borderRadius: 'var(--radius-sm)',
                            background: row.is_creator ? 'var(--secondary)' : 'var(--destructive-subtle)',
                            border: `1px solid ${row.is_creator ? 'var(--border)' : 'var(--destructive-border)'}`,
                            color: row.is_creator ? 'var(--muted-foreground)' : 'var(--destructive)',
                          }}
                        >
                          {row.exclusion_reason || (row.is_disqualified ? 'DISQUALIFIED' : 'FLAGGED')}
                        </span>
                      </td>
                      <td style={{ padding: '10px', fontWeight: 700, color: 'var(--muted-foreground)' }}>
                        {row.score} pts
                      </td>
                      <td style={{ padding: '10px', color: 'var(--muted-foreground)' }}>
                        {row.solved_count} / {metrics.total_problems}
                      </td>
                      <td style={{ padding: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          {!row.is_creator && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setExpandedViolatorId(isExpanded ? null : row.student_id)}
                            >
                              {isExpanded ? 'Hide Logs' : `Inspect (${totalViolations})`}
                            </Button>
                          )}
                          {!row.is_creator && !row.is_disqualified && (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={moderatingStudentId === row.student_id}
                              onClick={() => void handleModerateParticipant(row.student_id, 'disqualify')}
                            >
                              Disqualify
                            </Button>
                          )}
                          {!row.is_creator && (row.is_flagged || row.is_disqualified) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={moderatingStudentId === row.student_id}
                              onClick={() => void handleModerateParticipant(row.student_id, 'clear_flag')}
                            >
                              Clear Flag
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {expandedViolatorId && (() => {
            const target = excludedRows.find((r) => r.student_id === expandedViolatorId);
            if (!target) return null;
            return (
              <div
                style={{
                  marginTop: '12px',
                  padding: '12px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--destructive-subtle)',
                  border: '1px solid var(--destructive-border)',
                  fontSize: '12px',
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--destructive)', marginBottom: '6px' }}>
                  Anti-Cheat Telemetry — {target.name} (Paste: {target.suspicious_paste_count}, Tab Switch: {target.tab_switch_count}, Focus/FS Exit: {target.focus_loss_count}, DevTools: {target.devtools_count})
                </div>
                {target.suspicious_log.length > 0 ? (
                  <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--foreground)', maxHeight: '140px', overflowY: 'auto' }}>
                    {target.suspicious_log.slice(-15).map((entry, idx) => (
                      <li key={idx} style={{ fontFamily: 'var(--font-code)', fontSize: '11px' }}>{entry}</li>
                    ))}
                  </ul>
                ) : (
                  <div style={{ color: 'var(--muted-foreground)' }}>No detailed timeline events logged.</div>
                )}
              </div>
            );
          })()}
        </Card>
      )}

      {/* Per-Problem Performance Statistics */}
      <Card style={{ padding: '16px', overflowX: 'auto' }}>
        <h2 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--foreground)' }}>
          Per-Problem Performance Statistics
        </h2>
        <div style={{ width: '100%', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '520px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--muted-foreground)', fontSize: '11px', textTransform: 'uppercase' }}>
                <th style={{ padding: '8px 10px' }}>Problem</th>
                <th style={{ padding: '8px 10px' }}>Points</th>
                <th style={{ padding: '8px 10px' }}>Solvers</th>
                <th style={{ padding: '8px 10px' }}>Attempts</th>
                <th style={{ padding: '8px 10px' }}>Accepted</th>
                <th style={{ padding: '8px 10px' }}>Acceptance Rate</th>
                <th style={{ padding: '8px 10px' }}>Pending</th>
              </tr>
            </thead>
            <tbody>
              {problemStats.map((ps, idx) => (
                <tr key={ps.problem_id || idx} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--foreground)' }}>
                    #{idx + 1} {ps.title || 'Problem'}
                  </td>
                  <td style={{ padding: '9px 10px', color: 'var(--muted-foreground)', fontWeight: 600 }}>{ps.points} pts</td>
                  <td style={{ padding: '9px 10px', color: 'var(--primary)', fontWeight: 700 }}>
                    {ps.unique_solvers} ({ps.solve_rate}%)
                  </td>
                  <td style={{ padding: '9px 10px', color: 'var(--foreground)' }}>{ps.total_attempts}</td>
                  <td style={{ padding: '9px 10px', color: 'var(--primary)', fontWeight: 600 }}>{ps.accepted_submissions}</td>
                  <td style={{ padding: '9px 10px', fontWeight: 700, color: 'var(--foreground)' }}>{ps.acceptance_rate}%</td>
                  <td style={{ padding: '9px 10px', color: 'var(--muted-foreground)' }}>{ps.pending_submissions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

