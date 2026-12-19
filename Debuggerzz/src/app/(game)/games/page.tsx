'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Gamepad2, Bot, Users, Trophy, Flame, RefreshCw, Award, ArrowLeft, Zap, Swords, TrendingUp, Clock } from 'lucide-react';
import '@/features/games/components/Games.css';

interface UserStats {
  rps_played: number;
  rps_wins: number;
  rps_losses: number;
  rps_draws: number;
  rps_current_streak: number;
  rps_best_streak: number;
  ttt_played: number;
  ttt_wins: number;
  ttt_losses: number;
  ttt_draws: number;
  ttt_current_streak: number;
  ttt_best_streak: number;
}

export default function GamesLobbyPage() {
  const router = useRouter();
  const [stats, setStats] = useState<UserStats | null>(null);
  const [recentMatches, setRecentMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [launchingKey, setLaunchingKey] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const fetchLobbyData = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/games/stats');
      const data = await res.json();
      if (data.success) {
        setStats(data.stats);
        setRecentMatches(data.recentMatches || []);
      }
    } catch (e) {
      console.error('Failed to load lobby stats', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLobbyData();
  }, []);

  const quickLaunch = async (gameType: 'rock_paper_scissors' | 'tic_tac_toe', mode: 'bot' | 'friend') => {
    const key = `${gameType}:${mode}`;
    if (launchingKey) return;
    try {
      setLaunchingKey(key);
      setLaunchError(null);
      const res = await fetch('/api/games/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameType,
          mode,
          difficulty: 'medium',
          targetWins: 3,
        }),
      });
      const data = await res.json();
      if (data.success && data.gameId) {
        const routePrefix = gameType === 'rock_paper_scissors' ? '/games/rock-paper-scissors' : '/games/tic-tac-toe';
        router.push(`${routePrefix}/${data.gameId}`);
      } else {
        setLaunchError(data.error || 'Failed to create game session');
      }
    } catch (e) {
      console.error('Error creating game:', e);
      setLaunchError('Network error while creating game');
    } finally {
      setLaunchingKey(null);
    }
  };

  const totalWins = stats ? (stats.rps_wins || 0) + (stats.ttt_wins || 0) : 0;
  const totalPlayed = stats ? (stats.rps_played || 0) + (stats.ttt_played || 0) : 0;
  const bestStreak = stats ? Math.max(stats.rps_best_streak || 0, stats.ttt_best_streak || 0) : 0;
  const winRate = totalPlayed > 0 ? Math.round((totalWins / totalPlayed) * 100) : 0;

  return (
    <div className="games-lobby-container">
      <Link href="/dashboard" className="games-back-link">
        <ArrowLeft size={14} /> Back to Dashboard
      </Link>

      {/* ═══════════ COMPACT HERO ═══════════ */}
      <div className="premium-hero">
        <div className="premium-hero-glow" />
        <div className="premium-hero-content">
          <div className="premium-hero-badge">
            <Gamepad2 size={14} />
            <span>DEBUGGERZZ ARCADE</span>
            <div className="badge-pulse" />
          </div>
          <h1 className="premium-hero-title">Multiplayer Games Hub</h1>
          <p className="premium-hero-subtitle">
            Pick a game and play in 1 click — instant AI bot or shareable 1v1 friend match.
          </p>
          <div className="premium-hero-actions">
            <button className="hero-cta-primary" onClick={() => quickLaunch('tic_tac_toe', 'bot')} disabled={Boolean(launchingKey)}>
              <Zap size={16} /> {launchingKey === 'tic_tac_toe:bot' ? 'Starting...' : 'Quick Tic-Tac-Toe'}
            </button>
            <button className="hero-cta-secondary" onClick={() => quickLaunch('rock_paper_scissors', 'bot')} disabled={Boolean(launchingKey)}>
              <Bot size={16} /> {launchingKey === 'rock_paper_scissors:bot' ? 'Starting...' : 'Quick RPS vs Bot'}
            </button>
            <Link href="/code-arena/game" className="hero-cta-secondary">
              🦅 Mascot Sky Breaker
            </Link>
          </div>
          {launchError && (
            <p style={{ marginTop: 12, color: '#f87171', fontSize: 13, fontWeight: 700 }}>{launchError}</p>
          )}
        </div>
      </div>

      {/* ═══════════ STATS GRID ═══════════ */}
      {stats && (
        <div className="premium-stats-grid">
          <div className="premium-stat-card">
            <div className="premium-stat-icon" style={{ background: 'rgba(6,182,212,0.12)', color: '#06b6d4' }}>
              <Trophy size={20} />
            </div>
            <div className="premium-stat-info">
              <span className="premium-stat-label">TOTAL WINS</span>
              <span className="premium-stat-value">{totalWins}</span>
            </div>
            <div className="stat-card-glow stat-glow-cyan" />
          </div>

          <div className="premium-stat-card">
            <div className="premium-stat-icon" style={{ background: 'rgba(249,115,22,0.12)', color: '#f97316' }}>
              <Flame size={20} />
            </div>
            <div className="premium-stat-info">
              <span className="premium-stat-label">BEST STREAK</span>
              <span className="premium-stat-value" style={{ color: '#f97316' }}>{bestStreak}</span>
            </div>
            <div className="stat-card-glow stat-glow-orange" />
          </div>

          <div className="premium-stat-card">
            <div className="premium-stat-icon" style={{ background: 'rgba(168,85,247,0.12)', color: '#a855f7' }}>
              <Award size={20} />
            </div>
            <div className="premium-stat-info">
              <span className="premium-stat-label">GAMES PLAYED</span>
              <span className="premium-stat-value" style={{ color: '#c084fc' }}>{totalPlayed}</span>
            </div>
            <div className="stat-card-glow stat-glow-purple" />
          </div>

          <div className="premium-stat-card">
            <div className="premium-stat-icon" style={{ background: 'rgba(34,197,94,0.12)', color: '#22c55e' }}>
              <TrendingUp size={20} />
            </div>
            <div className="premium-stat-info">
              <span className="premium-stat-label">WIN RATE</span>
              <span className="premium-stat-value" style={{ color: '#22c55e' }}>{winRate}%</span>
            </div>
            <div className="stat-card-glow stat-glow-green" />
          </div>
        </div>
      )}

      {/* ═══════════ GAME CARDS ═══════════ */}
      <div className="premium-section-header">
        <h2 className="premium-section-title"><Swords size={20} /> Choose Your Arena</h2>
      </div>

      <div className="premium-games-grid">
        {/* ── Rock Paper Scissors Card ── */}
        <div className="premium-game-card">
          <div className="pgc-glow pgc-glow-purple" />
          <div className="pgc-header">
            <span className="pgc-badge" style={{ background: 'rgba(168,85,247,0.15)', color: '#c084fc', borderColor: 'rgba(168,85,247,0.3)' }}>
              <Flame size={12} /> BEST OF 3
            </span>
          </div>

          <div className="pgc-preview rps-preview">
            <div className="rps-preview-emoji rps-anim-1">🪨</div>
            <div className="rps-preview-emoji rps-anim-2">📄</div>
            <div className="rps-preview-emoji rps-anim-3">✂️</div>
          </div>

          <h3 className="pgc-title">Rock Paper Scissors</h3>
          <p className="pgc-desc">
            Fast Best-of-3 clash against adaptive AI or a friend via instant link.
          </p>

          {stats && (
            <div className="pgc-stats-row">
              <div className="pgc-stat">
                <span className="pgc-stat-label">Record</span>
                <span className="pgc-stat-value">{stats.rps_wins}W - {stats.rps_losses}L - {stats.rps_draws}D</span>
              </div>
              <div className="pgc-stat pgc-stat-streak">
                <Flame size={12} />
                <span>{stats.rps_current_streak}</span>
              </div>
            </div>
          )}

          <div className="pgc-actions">
            <button
              className="pgc-btn pgc-btn-primary pgc-btn-purple"
              onClick={() => quickLaunch('rock_paper_scissors', 'bot')}
              disabled={Boolean(launchingKey)}
            >
              <Bot size={14} /> {launchingKey === 'rock_paper_scissors:bot' ? 'STARTING...' : 'VS BOT'}
            </button>
            <button
              className="pgc-btn pgc-btn-outline pgc-btn-purple-outline"
              onClick={() => quickLaunch('rock_paper_scissors', 'friend')}
              disabled={Boolean(launchingKey)}
            >
              <Users size={14} /> {launchingKey === 'rock_paper_scissors:friend' ? 'STARTING...' : 'VS FRIEND'}
            </button>
          </div>
        </div>

        {/* ── Tic-Tac-Toe Card ── */}
        <div className="premium-game-card">
          <div className="pgc-glow pgc-glow-cyan" />
          <div className="pgc-header">
            <span className="pgc-badge" style={{ background: 'rgba(6,182,212,0.15)', color: '#06b6d4', borderColor: 'rgba(6,182,212,0.3)' }}>
              <Bot size={12} /> 1V1 NEON GRID
            </span>
          </div>

          <div className="pgc-preview ttt-preview-mini">
            <div className="ttt-mini-grid">
              {[0,1,2,3,4,5,6,7,8].map(i => (
                <div key={i} className={`ttt-mini-cell ttt-mini-cell-${i}`}>
                  {i === 0 && <span className="ttt-mini-x">✕</span>}
                  {i === 4 && <span className="ttt-mini-o">○</span>}
                  {i === 8 && <span className="ttt-mini-x">✕</span>}
                  {i === 2 && <span className="ttt-mini-o">○</span>}
                  {i === 6 && <span className="ttt-mini-x">✕</span>}
                </div>
              ))}
            </div>
          </div>

          <h3 className="pgc-title">Tic-Tac-Toe</h3>
          <p className="pgc-desc">
            Classic 3x3 grid duel against smart AI or a friend with instant live sync.
          </p>

          {stats && (
            <div className="pgc-stats-row">
              <div className="pgc-stat">
                <span className="pgc-stat-label">Record</span>
                <span className="pgc-stat-value">{stats.ttt_wins}W - {stats.ttt_losses}L - {stats.ttt_draws}D</span>
              </div>
              <div className="pgc-stat pgc-stat-streak">
                <Flame size={12} />
                <span>{stats.ttt_current_streak}</span>
              </div>
            </div>
          )}

          <div className="pgc-actions">
            <button
              className="pgc-btn pgc-btn-primary pgc-btn-pink"
              onClick={() => quickLaunch('tic_tac_toe', 'bot')}
              disabled={Boolean(launchingKey)}
            >
              <Bot size={14} /> {launchingKey === 'tic_tac_toe:bot' ? 'STARTING...' : 'VS BOT'}
            </button>
            <button
              className="pgc-btn pgc-btn-outline pgc-btn-cyan-outline"
              onClick={() => quickLaunch('tic_tac_toe', 'friend')}
              disabled={Boolean(launchingKey)}
            >
              <Users size={14} /> {launchingKey === 'tic_tac_toe:friend' ? 'STARTING...' : 'VS FRIEND'}
            </button>
          </div>
        </div>
      </div>

      {/* ═══════════ RECENT MATCHES ═══════════ */}
      <div className="premium-match-feed">
        <div className="match-feed-header">
          <h3 className="premium-section-title">
            <RefreshCw size={18} className="match-feed-icon" /> Recent Matches
          </h3>
          <button onClick={fetchLobbyData} className="match-feed-refresh" disabled={loading}>
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>

        {recentMatches.length === 0 ? (
          <div className="match-feed-empty">
            <Gamepad2 size={28} />
            <p>No matches yet. Click VS BOT or VS FRIEND above to start!</p>
          </div>
        ) : (
          <div className="match-feed-list">
            {recentMatches.map((m) => {
              const isRPS = m.game_type === 'rock_paper_scissors';
              const opponentName = m.mode === 'bot' ? `Bot (${m.difficulty})` : (m.guest?.name || 'Waiting Friend');
              return (
                <div key={m.id} className="match-feed-item">
                  <div className="match-feed-item-left">
                    <div className={`match-feed-avatar ${isRPS ? 'match-avatar-purple' : 'match-avatar-cyan'}`}>
                      {isRPS ? '🪨' : '❌'}
                    </div>
                    <div className="match-feed-item-info">
                      <span className="match-feed-item-title">
                        {isRPS ? 'Rock Paper Scissors' : 'Tic-Tac-Toe'} vs {opponentName}
                      </span>
                      <span className="match-feed-item-meta">
                        <Clock size={10} /> {m.mode.toUpperCase()} • {m.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                  <Link
                    href={isRPS ? `/games/rock-paper-scissors/${m.id}` : `/games/tic-tac-toe/${m.id}`}
                    className="match-feed-item-link"
                  >
                    {m.status === 'playing' || m.status === 'waiting' ? 'Resume →' : 'View →'}
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
