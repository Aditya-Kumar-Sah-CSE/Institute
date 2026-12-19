'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Gamepad2, Bot, Users, Trophy, Flame, Play, Plus, RefreshCw, Award, ArrowLeft, Zap, Crown, Target, Swords, Star, TrendingUp, Clock } from 'lucide-react';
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

  // Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedGameType, setSelectedGameType] = useState<'rock_paper_scissors' | 'tic_tac_toe'>('rock_paper_scissors');
  const [selectedMode, setSelectedMode] = useState<'bot' | 'friend'>('bot');
  const [selectedDifficulty, setSelectedDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [selectedTargetWins, setSelectedTargetWins] = useState<number>(3);
  const [creating, setCreating] = useState(false);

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

  const handleCreateGame = async () => {
    try {
      setCreating(true);
      const res = await fetch('/api/games/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameType: selectedGameType,
          mode: selectedMode,
          difficulty: selectedDifficulty,
          targetWins: selectedTargetWins
        })
      });
      const data = await res.json();
      if (data.success && data.gameId) {
        const routePrefix = selectedGameType === 'rock_paper_scissors' ? '/games/rock-paper-scissors' : '/games/tic-tac-toe';
        router.push(`${routePrefix}/${data.gameId}`);
      } else {
        alert(data.error || 'Failed to create game session');
      }
    } catch (e) {
      console.error('Error creating game:', e);
      alert('Network error while creating game');
    } finally {
      setCreating(false);
    }
  };

  const openCreateFor = (type: 'rock_paper_scissors' | 'tic_tac_toe', mode: 'bot' | 'friend') => {
    setSelectedGameType(type);
    setSelectedMode(mode);
    setShowCreateModal(true);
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

      {/* ═══════════ PREMIUM HERO ═══════════ */}
      <div className="premium-hero">
        <div className="premium-hero-particles" aria-hidden="true">
          <div className="particle particle-1" />
          <div className="particle particle-2" />
          <div className="particle particle-3" />
          <div className="particle particle-4" />
          <div className="particle particle-5" />
          <div className="particle particle-6" />
        </div>
        <div className="premium-hero-glow" />
        <div className="premium-hero-content">
          <div className="premium-hero-badge">
            <Gamepad2 size={14} />
            <span>DEBUGGERZZ ARCADE</span>
            <div className="badge-pulse" />
          </div>
          <h1 className="premium-hero-title">Multiplayer Games Hub</h1>
          <p className="premium-hero-subtitle">
            Challenge strategic AI bots or play real-time multiplayer matches with friends.
          </p>
          <div className="premium-hero-actions">
            <button className="hero-cta-primary" onClick={() => openCreateFor('tic_tac_toe', 'friend')}>
              <Zap size={16} /> Quick 1v1 Match
            </button>
            <button className="hero-cta-secondary" onClick={() => setShowCreateModal(true)}>
              <Plus size={16} /> Custom Game
            </button>
            <Link href="/code-arena/game" className="hero-cta-secondary">
              🦅 Mascot Sky Breaker
            </Link>
          </div>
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
              <Flame size={12} /> BATTLE ROYALE
            </span>
          </div>

          {/* Animated Preview - RPS */}
          <div className="pgc-preview rps-preview">
            <div className="rps-preview-emoji rps-anim-1">🪨</div>
            <div className="rps-preview-emoji rps-anim-2">📄</div>
            <div className="rps-preview-emoji rps-anim-3">✂️</div>
          </div>

          <h3 className="pgc-title">Rock Paper Scissors</h3>
          <p className="pgc-desc">
            Classic strategy clash. Play single or multi-round matches with adaptive pattern-tracking AI or real-time friends.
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
            <button className="pgc-btn pgc-btn-primary pgc-btn-purple" onClick={() => openCreateFor('rock_paper_scissors', 'bot')}>
              <Bot size={14} /> VS BOT
            </button>
            <button className="pgc-btn pgc-btn-outline pgc-btn-purple-outline" onClick={() => openCreateFor('rock_paper_scissors', 'friend')}>
              <Users size={14} /> VS FRIEND
            </button>
          </div>
        </div>

        {/* ── Tic-Tac-Toe Card ── */}
        <div className="premium-game-card">
          <div className="pgc-glow pgc-glow-cyan" />
          <div className="pgc-header">
            <span className="pgc-badge" style={{ background: 'rgba(6,182,212,0.15)', color: '#06b6d4', borderColor: 'rgba(6,182,212,0.3)' }}>
              <Bot size={12} /> MINIMAX ENGINE
            </span>
          </div>

          {/* Animated Preview - TTT Grid */}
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
            3x3 Neon Grid. Test your mind against our unbeatable Minimax AI or send an instant invite link to duel a friend.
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
            <button className="pgc-btn pgc-btn-primary pgc-btn-pink" onClick={() => openCreateFor('tic_tac_toe', 'bot')}>
              <Bot size={14} /> VS BOT
            </button>
            <button className="pgc-btn pgc-btn-outline pgc-btn-cyan-outline" onClick={() => openCreateFor('tic_tac_toe', 'friend')}>
              <Users size={14} /> VS FRIEND
            </button>
            <Link href="/games/tic-tac-toe" className="pgc-btn pgc-btn-outline pgc-btn-cyan-outline" style={{ flexBasis: '100%' }}>
              ✨ Open Tic-Tac-Toe Arena Landing →
            </Link>
          </div>
        </div>
      </div>

      {/* ═══════════ LEADERBOARD TEASER ═══════════ */}
      <div className="premium-leaderboard-teaser">
        <div className="leaderboard-teaser-header">
          <h3 className="premium-section-title"><Crown size={20} /> Leaderboard</h3>
        </div>
        <div className="leaderboard-teaser-content">
          <div className="leaderboard-row leaderboard-row-gold">
            <span className="leaderboard-rank">🥇</span>
            <div className="leaderboard-avatar leaderboard-avatar-gold">
              <Star size={14} />
            </div>
            <div className="leaderboard-info">
              <span className="leaderboard-name">Top Player</span>
              <span className="leaderboard-detail">{totalWins > 0 ? `${totalWins} Victories` : 'Start playing!'}</span>
            </div>
            <span className="leaderboard-score">{totalWins > 0 ? totalWins : '—'}</span>
          </div>
          <div className="leaderboard-row leaderboard-row-silver">
            <span className="leaderboard-rank">🥈</span>
            <div className="leaderboard-avatar leaderboard-avatar-silver">
              <Target size={14} />
            </div>
            <div className="leaderboard-info">
              <span className="leaderboard-name">Challenger</span>
              <span className="leaderboard-detail">Invite friends to compete</span>
            </div>
            <span className="leaderboard-score">—</span>
          </div>
          <div className="leaderboard-row leaderboard-row-bronze">
            <span className="leaderboard-rank">🥉</span>
            <div className="leaderboard-avatar leaderboard-avatar-bronze">
              <Zap size={14} />
            </div>
            <div className="leaderboard-info">
              <span className="leaderboard-name">Rising Star</span>
              <span className="leaderboard-detail">More players coming soon</span>
            </div>
            <span className="leaderboard-score">—</span>
          </div>
        </div>
      </div>

      {/* ═══════════ LIVE MATCH FEED ═══════════ */}
      <div className="premium-match-feed">
        <div className="match-feed-header">
          <h3 className="premium-section-title">
            <RefreshCw size={18} className="match-feed-icon" /> Recent Matches
          </h3>
          <button onClick={fetchLobbyData} className="match-feed-refresh">
            Refresh
          </button>
        </div>

        {recentMatches.length === 0 ? (
          <div className="match-feed-empty">
            <Gamepad2 size={28} />
            <p>No matches yet. Jump into a game to start your record!</p>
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
                    View →
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ═══════════ CREATE GAME MODAL ═══════════ */}
      {showCreateModal && (
        <div className="game-modal-overlay" onClick={(e) => e.target === e.currentTarget && setShowCreateModal(false)}>
          <div className="game-modal-content premium-modal">
            <div className="premium-modal-header">
              <div className="premium-modal-icon">
                <Play size={20} />
              </div>
              <h3 className="premium-modal-title">Create Game Session</h3>
            </div>

            {/* Game Type Selector */}
            <div className="premium-modal-section">
              <label className="premium-modal-label">GAME TYPE</label>
              <div className="premium-modal-btn-row">
                <button
                  onClick={() => setSelectedGameType('rock_paper_scissors')}
                  className={`premium-modal-option ${selectedGameType === 'rock_paper_scissors' ? 'pmo-active pmo-cyan' : ''}`}
                >
                  🪨 Rock Paper Scissors
                </button>
                <button
                  onClick={() => setSelectedGameType('tic_tac_toe')}
                  className={`premium-modal-option ${selectedGameType === 'tic_tac_toe' ? 'pmo-active pmo-pink' : ''}`}
                >
                  ❌ Tic-Tac-Toe
                </button>
              </div>
            </div>

            {/* Mode Selector */}
            <div className="premium-modal-section">
              <label className="premium-modal-label">MODE</label>
              <div className="premium-modal-btn-row">
                <button
                  onClick={() => setSelectedMode('bot')}
                  className={`premium-modal-option ${selectedMode === 'bot' ? 'pmo-active pmo-purple' : ''}`}
                >
                  <Bot size={14} /> VS Bot
                </button>
                <button
                  onClick={() => setSelectedMode('friend')}
                  className={`premium-modal-option ${selectedMode === 'friend' ? 'pmo-active pmo-purple' : ''}`}
                >
                  <Users size={14} /> VS Friend
                </button>
              </div>
            </div>

            {/* Difficulty Selector (Bot Mode) */}
            {selectedMode === 'bot' && (
              <div className="premium-modal-section">
                <label className="premium-modal-label">BOT DIFFICULTY</label>
                <div className="premium-modal-btn-row premium-modal-btn-row-3">
                  {(['easy', 'medium', 'hard'] as const).map(diff => (
                    <button
                      key={diff}
                      onClick={() => setSelectedDifficulty(diff)}
                      className={`premium-modal-option ${selectedDifficulty === diff ? 'pmo-active pmo-sky' : ''}`}
                    >
                      {diff.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Target Wins Selector (RPS) */}
            {selectedGameType === 'rock_paper_scissors' && (
              <div className="premium-modal-section">
                <label className="premium-modal-label">MATCH LENGTH</label>
                <div className="premium-modal-btn-row premium-modal-btn-row-3">
                  {[1, 3, 5].map(wins => (
                    <button
                      key={wins}
                      onClick={() => setSelectedTargetWins(wins)}
                      className={`premium-modal-option ${selectedTargetWins === wins ? 'pmo-active pmo-amber' : ''}`}
                    >
                      Best of {wins}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="premium-modal-actions">
              <button
                onClick={handleCreateGame}
                disabled={creating}
                className="premium-modal-launch"
              >
                <Zap size={16} /> {creating ? 'Creating...' : 'LAUNCH GAME'}
              </button>
              <button
                onClick={() => setShowCreateModal(false)}
                className="premium-modal-cancel"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
