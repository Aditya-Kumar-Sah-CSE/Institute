'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import BattleTimer from './BattleTimer';
import {
  formatExactElapsedMs,
  formatExactTimestamp,
  LeaderboardPaginationBar,
} from '@/components/shared/LeaderboardPodium';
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
  rank: number;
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
  is_flagged: boolean;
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
}

export default function BattleHostDashboard({
  battle: initialBattle,
  onBattleUpdated,
  canEnterParticipantArena = false,
  onEnterParticipantArena,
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

  const battle = data?.battle || initialBattle;

  const fetchDashboard = useCallback(
    async (targetPage = page) => {
      try {
        const res = await fetch(
          `/api/coding/battles/${initialBattle.id}/host-dashboard?page=${targetPage}&pageSize=20`,
          { cache: 'no-store' }
        );
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message || 'Unable to load host dashboard');
        }
        setData(json);
        setError(null);
        if (json.battle) {
          onBattleUpdated({ ...initialBattle, ...json.battle });
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to load host dashboard');
      } finally {
        setLoading(false);
      }
    },
    [initialBattle, onBattleUpdated, page]
  );

  useEffect(() => {
    void fetchDashboard(page);
    if (battle?.status === 'COMPLETED' || battle?.status === 'CANCELLED') {
      return;
    }
    const timer = setInterval(() => {
      void fetchDashboard(page);
    }, 4500);
    return () => clearInterval(timer);
  }, [fetchDashboard, page, battle?.status]);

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
  const problemStats: HostProblemStat[] = data?.problem_stats || [];
  const pendingList: any[] = data?.pending_submissions || [];
  const leadingStudent = data?.leading_student || null;
  const pagination = data?.pagination || { page: 1, pageSize: 20, total: rows.length, totalPages: 1 };
  const scoringMode = battle?.scoring_mode || 'POINTS';
  const antiCheat = battle?.anti_cheat_config || {};

  const statusBadgeColor =
    battle?.status === 'LIVE'
      ? { bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.45)', text: '#34d399' }
      : battle?.status === 'FINALIZING'
        ? { bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.45)', text: '#fbbf24' }
        : battle?.status === 'COMPLETED'
          ? { bg: 'rgba(56, 189, 248, 0.14)', border: 'rgba(56, 189, 248, 0.45)', text: '#38bdf8' }
          : { bg: 'rgba(168, 85, 247, 0.14)', border: 'rgba(168, 85, 247, 0.45)', text: '#c084fc' };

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
        variant="glass"
        style={{
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          border: '1px solid rgba(56, 189, 248, 0.28)',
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
                  fontWeight: 800,
                  padding: '4px 10px',
                  borderRadius: '999px',
                  background: 'rgba(251, 191, 36, 0.14)',
                  border: '1px solid rgba(251, 191, 36, 0.4)',
                  color: '#fbbf24',
                }}
              >
                <Shield size={12} /> HOST MODE DASHBOARD
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '4px 10px',
                  borderRadius: '999px',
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
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '999px',
                  background: 'rgba(255,255,255,0.05)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-secondary)',
                }}
              >
                Scoring: {scoringMode === 'ICPC' ? `ICPC (+${battle?.icpc_penalty_minutes ?? 20}m/WA)` : 'Points + Time'}
              </span>
            </div>

            <h1 style={{ fontSize: 'clamp(18px, 3vw, 24px)', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
              {battle?.title}
            </h1>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--text-muted)' }}>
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
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  padding: '3px 8px',
                  borderRadius: '6px',
                }}
              >
                <span>Join Code:</span>
                <strong style={{ color: 'var(--neon-cyan)', fontFamily: 'monospace' }}>{battle?.join_code}</strong>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex' }}
                  title="Copy battle join code"
                >
                  {copiedCode ? <Check size={13} style={{ color: '#34d399' }} /> : <Copy size={13} />}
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
            paddingTop: '8px',
            borderTop: '1px solid rgba(255,255,255,0.06)',
            fontSize: '11px',
            color: 'var(--text-secondary)',
          }}
        >
          <span style={{ fontWeight: 700, color: '#38bdf8' }}>Anti-Cheat Policy:</span>
          <span>Copy/Paste Block: <strong>{antiCheat.block_external_paste !== false ? 'ON' : 'OFF'}</strong></span>
          <span>•</span>
          <span>Tab/Focus Monitor: <strong>{antiCheat.track_tab_switches !== false ? `ON (Threshold ${antiCheat.tab_switch_threshold || 3})` : 'OFF'}</strong></span>
          <span>•</span>
          <span>AI Locked: <strong>{antiCheat.disable_ai_assistant !== false ? 'YES' : 'NO'}</strong></span>
          <span>•</span>
          <span>Fullscreen: <strong>{antiCheat.fullscreen_required ? 'REQUIRED' : 'OPTIONAL'}</strong></span>
        </div>
      </Card>

      {finalizeMsg && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'rgba(56, 189, 248, 0.1)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            color: '#e0f2fe',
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
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#fca5a5',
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
          variant="glass"
          style={{
            padding: '16px',
            border: '1px solid rgba(248, 113, 113, 0.5)',
            background: 'rgba(127, 29, 29, 0.25)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '13px', color: '#fecaca' }}>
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
          { label: 'Registered Participants', value: metrics.total_registered_participants, icon: <Users size={15} />, accent: '#38bdf8' },
          { label: 'Active Now (5m)', value: metrics.active_participants_count, icon: <Activity size={15} />, accent: '#34d399' },
          { label: 'Total Problems', value: metrics.total_problems, icon: <Code2 size={15} />, accent: '#a855f7' },
          { label: 'Total Submissions', value: metrics.total_submissions, icon: <BarChart2 size={15} />, accent: '#facc15' },
          { label: 'Accepted Submissions', value: metrics.total_accepted_submissions, icon: <CheckCircle2 size={15} />, accent: '#10b981' },
          { label: 'Total Solves (Pairs)', value: metrics.total_problems_solved, icon: <Flame size={15} />, accent: '#fb923c' },
          { label: 'Students >= 1 Solve', value: metrics.students_with_at_least_one_solve, icon: <Trophy size={15} />, accent: '#fbbf24' },
          { label: 'Pending Judging', value: metrics.pending_submissions_count, icon: <Loader2 size={15} />, accent: '#60a5fa' },
        ].map((kpi) => (
          <Card
            key={kpi.label}
            variant="glass"
            style={{
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
              <span style={{ color: kpi.accent }}>{kpi.icon}</span>
              <span>{kpi.label}</span>
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: kpi.accent }}>{loading && !data ? '—' : kpi.value}</div>
          </Card>
        ))}
      </div>

      {/* Leading Student & Pending Submissions Highlights */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '12px',
        }}
      >
        <Card
          variant="glass"
          style={{
            padding: '14px 16px',
            border: '1px solid rgba(251, 191, 36, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'rgba(251, 191, 36, 0.15)',
                color: '#fbbf24',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <Crown size={20} />
            </div>
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                Current Leading Student
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#fff' }}>
                {leadingStudent ? leadingStudent.name : 'Waiting for first accepted solution'}
              </div>
            </div>
          </div>
          {leadingStudent && (
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#fbbf24' }}>{leadingStudent.score} pts</div>
              <div style={{ fontSize: '11px', color: '#34d399', fontWeight: 700 }}>
                {leadingStudent.solved_count} solved • {leadingStudent.penalty_minutes}m pen
              </div>
            </div>
          )}
        </Card>

        <Card
          variant="glass"
          style={{
            padding: '14px 16px',
            border: pendingList.length > 0 ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--glass-border)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-main)' }}>
              Pending Evaluations Queue ({metrics.pending_submissions_count})
            </span>
            <span style={{ fontSize: '11px', color: pendingList.length > 0 ? '#38bdf8' : '#34d399', fontWeight: 700 }}>
              {pendingList.length > 0 ? 'Judging in progress' : 'All judged'}
            </span>
          </div>
          {pendingList.length === 0 ? (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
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
                    borderRadius: '6px',
                    background: 'rgba(56, 189, 248, 0.14)',
                    color: '#7dd3fc',
                    fontFamily: 'monospace',
                  }}
                >
                  {p.status} • {String(p.student_id).slice(0, 6)}
                </span>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Host-Only Private Dynamic Leaderboard */}
      <Card variant="glass" style={{ padding: '16px', overflowX: 'auto' }}>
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
            <h2 style={{ fontSize: '16px', fontWeight: 800, margin: 0 }}>
              🔒 Private Host Dynamic Leaderboard ({pagination.total} participants)
            </h2>
            <p style={{ margin: '2px 0 0 0', fontSize: '11px', color: 'var(--text-muted)' }}>
              Live standings are visible strictly to the Battle Creator &amp; Authorized Admins. Participants unlock results after finalization.
            </p>
          </div>
        </div>

        {rows.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '13px' }}>
            {loading ? 'Loading live standings...' : 'No participants have registered for this battle yet.'}
          </div>
        ) : (
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '640px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--glass-border)', textAlign: 'left', color: 'var(--text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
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
                        borderBottom: '1px solid rgba(255,255,255,0.06)',
                        background: row.is_flagged ? 'rgba(239, 68, 68, 0.06)' : 'transparent',
                      }}
                    >
                      <td style={{ padding: '10px', fontWeight: 800, color: row.rank <= 3 ? '#fbbf24' : 'var(--text-muted)' }}>
                        #{row.rank}
                      </td>
                      <td style={{ padding: '10px', fontWeight: 700 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span>{row.name}</span>
                          {row.is_active && (
                            <span
                              style={{
                                fontSize: '9px',
                                fontWeight: 800,
                                padding: '2px 6px',
                                borderRadius: '999px',
                                background: 'rgba(16, 185, 129, 0.16)',
                                color: '#34d399',
                                border: '1px solid rgba(16, 185, 129, 0.35)',
                              }}
                            >
                              ACTIVE
                            </span>
                          )}
                          {row.pending_count > 0 && (
                            <span
                              style={{
                                fontSize: '9px',
                                fontWeight: 800,
                                padding: '2px 6px',
                                borderRadius: '999px',
                                background: 'rgba(56, 189, 248, 0.16)',
                                color: '#38bdf8',
                              }}
                            >
                              {row.pending_count} PENDING
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '10px', fontWeight: 800, color: 'var(--neon-cyan)' }}>{row.score} pts</td>
                      <td style={{ padding: '10px', fontWeight: 700, color: '#34d399' }}>
                        {row.solved_count} / {metrics.total_problems}
                      </td>
                      <td style={{ padding: '10px', color: 'var(--text-secondary)' }}>{row.attempts_count}</td>
                      <td style={{ padding: '10px', color: 'var(--text-secondary)' }}>{row.penalty_minutes}m</td>
                      <td style={{ padding: '10px', fontSize: '11px', color: 'var(--text-muted)' }}>
                        {elapsedLabel ? `${elapsedLabel} • ` : ''}
                        {row.last_activity_at ? formatExactTimestamp(row.last_activity_at) : '—'}
                      </td>
                      <td style={{ padding: '10px' }}>
                        {totalViolations > 0 || row.is_flagged ? (
                          <button
                            type="button"
                            onClick={() => setExpandedViolatorId(isExpanded ? null : row.student_id)}
                            style={{
                              background: row.is_flagged ? 'rgba(239,68,68,0.18)' : 'rgba(245,158,11,0.15)',
                              border: `1px solid ${row.is_flagged ? 'rgba(239,68,68,0.45)' : 'rgba(245,158,11,0.4)'}`,
                              color: row.is_flagged ? '#fca5a5' : '#fde68a',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <AlertTriangle size={12} />
                            {row.is_flagged ? 'FLAGGED' : `${totalViolations} Warn`}
                          </button>
                        ) : (
                          <span style={{ fontSize: '11px', color: '#34d399', fontWeight: 600 }}>Clean</span>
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
                borderRadius: '10px',
                background: 'rgba(15, 23, 42, 0.8)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                fontSize: '12px',
              }}
            >
              <div style={{ fontWeight: 700, color: '#fca5a5', marginBottom: '6px' }}>
                Anti-Cheat Telemetry — {target.name} (Paste: {target.suspicious_paste_count}, Tab Switch: {target.tab_switch_count}, Focus/FS Exit: {target.focus_loss_count}, DevTools: {target.devtools_count})
              </div>
              {target.suspicious_log.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', maxHeight: '140px', overflowY: 'auto' }}>
                  {target.suspicious_log.slice(-10).map((entry, idx) => (
                    <li key={idx} style={{ fontFamily: 'monospace', fontSize: '11px' }}>{entry}</li>
                  ))}
                </ul>
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>No detailed timeline events logged.</div>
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

      {/* Per-Problem Performance Statistics */}
      <Card variant="glass" style={{ padding: '16px', overflowX: 'auto' }}>
        <h2 style={{ fontSize: '15px', fontWeight: 800, margin: '0 0 12px 0' }}>
          📊 Per-Problem Performance Statistics
        </h2>
        <div style={{ width: '100%', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '520px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--glass-border)', textAlign: 'left', color: 'var(--text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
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
                <tr key={ps.problem_id || idx} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '9px 10px', fontWeight: 700 }}>
                    #{idx + 1} {ps.title || 'Problem'}
                  </td>
                  <td style={{ padding: '9px 10px', color: 'var(--neon-gold)', fontWeight: 700 }}>{ps.points} pts</td>
                  <td style={{ padding: '9px 10px', color: '#34d399', fontWeight: 700 }}>
                    {ps.unique_solvers} ({ps.solve_rate}%)
                  </td>
                  <td style={{ padding: '9px 10px' }}>{ps.total_attempts}</td>
                  <td style={{ padding: '9px 10px', color: '#38bdf8' }}>{ps.accepted_submissions}</td>
                  <td style={{ padding: '9px 10px', fontWeight: 700 }}>{ps.acceptance_rate}%</td>
                  <td style={{ padding: '9px 10px', color: 'var(--text-muted)' }}>{ps.pending_submissions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

