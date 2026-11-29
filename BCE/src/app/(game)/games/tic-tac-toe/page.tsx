'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Bot,
  Users,
  ArrowLeft,
  Play,
  Trophy,
  Flame,
  Zap,
  ShieldCheck,
  Sparkles,
  Award,
} from 'lucide-react';
import '@/features/games/components/Games.css';

interface TTTStats {
  ttt_played: number;
  ttt_wins: number;
  ttt_losses: number;
  ttt_draws: number;
  ttt_current_streak: number;
  ttt_best_streak: number;
}

const DEMO_SEQUENCE: Array<{ board: Array<string | null>; winLine: number[] | null; note: string }> = [
  { board: ['X', null, null, null, null, null, null, null, null], winLine: null, note: 'Opening corner control by Player X' },
  { board: ['X', null, null, null, 'O', null, null, null, null], winLine: null, note: 'Bot counters center square' },
  { board: ['X', null, 'X', null, 'O', null, null, null, null], winLine: null, note: 'Dual fork setup at top row' },
  { board: ['X', 'O', 'X', null, 'O', null, null, null, null], winLine: null, note: 'Top row blocked — diagonal open' },
  { board: ['X', 'O', 'X', null, 'O', null, 'X', null, null], winLine: null, note: 'Double-threat trap activated!' },
  { board: ['X', 'O', 'X', 'X', 'O', null, 'X', null, 'O'], winLine: [0, 3, 6], note: '⚡ Column Victory Locked!' },
];

export default function TTTSetupPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'bot' | 'friend'>('friend');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('hard');
  const [creating, setCreating] = useState(false);
  const [stats, setStats] = useState<TTTStats | null>(null);
  const [demoStep, setDemoStep] = useState(0);

  useEffect(() => {
    // Non-blocking background career stats load
    fetch('/api/games/stats')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.stats) {
          setStats(data.stats);
        }
      })
      .catch(() => {});

    const timer = setInterval(() => {
      setDemoStep((prev) => (prev + 1) % DEMO_SEQUENCE.length);
    }, 1100);
    return () => clearInterval(timer);
  }, []);

  const handleLaunch = async (overrideMode?: 'bot' | 'friend') => {
    const chosenMode = overrideMode || mode;
    try {
      setCreating(true);
      const res = await fetch('/api/games/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameType: 'tic_tac_toe',
          mode: chosenMode,
          difficulty,
        }),
      });
      const data = await res.json();
      if (data.success && data.gameId) {
        router.push(`/games/tic-tac-toe/${data.gameId}`);
      } else {
        alert(data.error || 'Failed to create game');
      }
    } catch (e) {
      console.error(e);
      alert('Error creating game');
    } finally {
      setCreating(false);
    }
  };

  const demo = DEMO_SEQUENCE[demoStep];
  const played = stats?.ttt_played || 0;
  const wins = stats?.ttt_wins || 0;
  const winRate = played > 0 ? Math.round((wins / played) * 100) : 0;

  return (
    <div className="games-lobby-container">
      {/* Top Navigation Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
        <Link
          href="/games"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#94a3b8', fontSize: '12px', fontWeight: 700, textDecoration: 'none' }}
        >
          <ArrowLeft size={14} /> Back to Games Hub
        </Link>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '10px', fontWeight: 800, color: '#34d399', background: 'rgba(16, 185, 129, 0.14)', border: '1px solid rgba(16, 185, 129, 0.35)', padding: '4px 10px', borderRadius: '9999px' }}>
            <Zap size={11} /> LOW-LATENCY REALTIME
          </span>
          <span style={{ fontSize: '10px', fontWeight: 800, color: '#22d3ee', background: 'rgba(6, 182, 212, 0.14)', border: '1px solid rgba(6, 182, 212, 0.3)', padding: '4px 10px', borderRadius: '9999px' }}>
            ❌ ⭕ 3x3 ARENA
          </span>
        </div>
      </div>

      {/* Main Multi-Column Premium Gaming Landing Layout */}
      <div className="ttt-landing-grid">
        {/* LEFT HERO PANEL: Animated Preview + Career Stats */}
        <div className="ttt-glass-panel">
          <div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'rgba(236, 72, 153, 0.12)', border: '1px solid rgba(236, 72, 153, 0.3)', color: '#f472b6', fontSize: '10px', fontWeight: 800, letterSpacing: '1px', padding: '4px 10px', borderRadius: '9999px', textTransform: 'uppercase' }}>
              <Sparkles size={11} /> NEON DUEL ARENA
            </span>
            <h1 style={{ fontSize: 'clamp(26px, 4vw, 38px)', fontWeight: 950, background: 'linear-gradient(to right, #00f0ff, #c084fc, #ec4899)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', margin: '8px 0 6px 0', lineHeight: 1.1 }}>
              Tic-Tac-Toe Multiplayer
            </h1>
            <p style={{ fontSize: '13px', color: '#94a3b8', margin: 0, lineHeight: 1.5 }}>
              Battle friends over instant WebSocket relays (&lt;30ms optimistic moves) or test your openings against our unbeatable Minimax AI engine.
            </p>
          </div>

          {/* Animated Live 3x3 Tactical Preview Board */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <div className="ttt-preview-board">
              {demo.board.map((cell, idx) => {
                const isWin = demo.winLine?.includes(idx);
                return (
                  <div
                    key={idx}
                    onClick={() => setDemoStep((prev) => (prev + 1) % DEMO_SEQUENCE.length)}
                    className={`ttt-preview-cell ${cell === 'X' ? 'ttt-cell-x' : cell === 'O' ? 'ttt-cell-o' : ''} ${isWin ? 'is-win' : ''}`}
                    title="Click to step preview"
                  >
                    {cell}
                  </div>
                );
              })}
            </div>
            <span style={{ fontSize: '11px', color: demo.winLine ? '#facc15' : '#22d3ee', fontWeight: 700, textAlign: 'center' }}>
              {demo.note}
            </span>
          </div>

          {/* Player TTT Career Stats Strip */}
          <div className="ttt-stats-strip">
            <div className="ttt-stat-chip">
              <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
                <Trophy size={11} color="#facc15" /> WINS
              </div>
              <div style={{ fontSize: '18px', fontWeight: 950, color: '#ffffff', marginTop: 2 }}>{wins}</div>
            </div>
            <div className="ttt-stat-chip">
              <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
                <Flame size={11} color="#f97316" /> STREAK
              </div>
              <div style={{ fontSize: '18px', fontWeight: 950, color: '#fb923c', marginTop: 2 }}>{stats?.ttt_best_streak || 0}</div>
            </div>
            <div className="ttt-stat-chip">
              <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
                <Award size={11} color="#c084fc" /> PLAYED
              </div>
              <div style={{ fontSize: '18px', fontWeight: 950, color: '#e2e8f0', marginTop: 2 }}>{played}</div>
            </div>
            <div className="ttt-stat-chip">
              <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
                <ShieldCheck size={11} color="#34d399" /> WIN %
              </div>
              <div style={{ fontSize: '18px', fontWeight: 950, color: '#34d399', marginTop: 2 }}>{winRate}%</div>
            </div>
          </div>
        </div>

        {/* RIGHT ARENA CONFIGURATOR & INSTANT LAUNCH */}
        <div className="ttt-glass-panel" style={{ borderColor: 'rgba(236, 72, 153, 0.28)' }}>
          <div>
            <span style={{ fontSize: '10px', fontWeight: 800, color: '#22d3ee', letterSpacing: '1px' }}>MATCH CONFIGURATOR</span>
            <h2 style={{ fontSize: '21px', fontWeight: 950, color: '#fff', margin: '3px 0 4px 0' }}>Choose Arena Mode</h2>
            <p style={{ fontSize: '12px', color: '#94a3b8', margin: 0 }}>
              1-click room creation with shareable friend invite link or instant AI duel.
            </p>
          </div>

          {/* Mode Cards */}
          <div className="ttt-mode-grid">
            <button
              onClick={() => setMode('friend')}
              style={{
                padding: '16px 14px',
                borderRadius: 16,
                border: mode === 'friend' ? '2px solid #06b6d4' : '1px solid rgba(255,255,255,0.1)',
                background: mode === 'friend' ? 'rgba(6,182,212,0.14)' : 'rgba(255,255,255,0.02)',
                color: '#f8fafc',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Users size={20} color="#06b6d4" />
                <span style={{ fontSize: '9px', fontWeight: 800, color: '#22d3ee', background: 'rgba(6,182,212,0.18)', padding: '2px 7px', borderRadius: 9999 }}>1v1 LIVE</span>
              </div>
              <div style={{ fontSize: '14px', fontWeight: 900 }}>Invite Friend</div>
              <div style={{ fontSize: '11px', color: '#94a3b8', lineHeight: 1.35 }}>
                Realtime WebSocket duel with instant share link.
              </div>
            </button>

            <button
              onClick={() => setMode('bot')}
              style={{
                padding: '16px 14px',
                borderRadius: 16,
                border: mode === 'bot' ? '2px solid #ec4899' : '1px solid rgba(255,255,255,0.1)',
                background: mode === 'bot' ? 'rgba(236,72,153,0.14)' : 'rgba(255,255,255,0.02)',
                color: '#f8fafc',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Bot size={20} color="#ec4899" />
                <span style={{ fontSize: '9px', fontWeight: 800, color: '#f472b6', background: 'rgba(236,72,153,0.18)', padding: '2px 7px', borderRadius: 9999 }}>AI ENGINE</span>
              </div>
              <div style={{ fontSize: '14px', fontWeight: 900 }}>Solo vs Bot</div>
              <div style={{ fontSize: '11px', color: '#94a3b8', lineHeight: 1.35 }}>
                Instant single-player challenge with smart tiers.
              </div>
            </button>
          </div>

          {/* Bot Difficulty Skill Cards */}
          {mode === 'bot' ? (
            <div>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#94a3b8', letterSpacing: '0.8px', display: 'block', marginBottom: 8 }}>
                AI ENGINE TIER
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[
                  { id: 'easy', label: 'Casual Bot', desc: 'Adaptive fun moves • Best for warmup', bars: 1, accent: '#34d399' },
                  { id: 'medium', label: 'Tactician AI', desc: 'Blocks threats & plays winning forks', bars: 2, accent: '#fbbf24' },
                  { id: 'hard', label: 'Unbeatable Minimax', desc: 'Full depth tree search • Zero mistakes', bars: 3, accent: '#ec4899' },
                ].map((tier) => {
                  const selected = difficulty === tier.id;
                  return (
                    <button
                      key={tier.id}
                      onClick={() => setDifficulty(tier.id as 'easy' | 'medium' | 'hard')}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 14px',
                        borderRadius: 12,
                        border: selected ? `1.5px solid ${tier.accent}` : '1px solid rgba(255,255,255,0.08)',
                        background: selected ? `${tier.accent}18` : 'rgba(255,255,255,0.02)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 900, color: selected ? '#fff' : '#cbd5e1' }}>{tier.label}</div>
                        <div style={{ fontSize: '10px', color: '#94a3b8' }}>{tier.desc}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 3 }}>
                        {[1, 2, 3].map((b) => (
                          <span
                            key={b}
                            style={{
                              width: 7,
                              height: 16,
                              borderRadius: 3,
                              background: b <= tier.bars ? tier.accent : 'rgba(255,255,255,0.1)',
                            }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ background: 'rgba(6, 182, 212, 0.08)', border: '1px solid rgba(6, 182, 212, 0.25)', borderRadius: 16, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: '12px', fontWeight: 900, color: '#22d3ee' }}>⚡ Fast Multiplayer Sync Flow</div>
              <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: 1.5 }}>
                1. Click Launch to generate a unique encrypted match room.<br />
                2. Share or Copy your 1-tap invite link to WhatsApp / Discord.<br />
                3. Optimistic WebSocket broadcast renders moves instantly for both players!
              </div>
            </div>
          )}

          {/* Launch CTAs */}
          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              onClick={() => handleLaunch()}
              disabled={creating}
              style={{
                width: '100%',
                padding: '15px 18px',
                borderRadius: 14,
                background: 'linear-gradient(135deg, #06b6d4, #a855f7, #ec4899)',
                border: 'none',
                color: '#fff',
                fontSize: '14px',
                fontWeight: 950,
                letterSpacing: '0.5px',
                cursor: creating ? 'not-allowed' : 'pointer',
                boxShadow: '0 8px 28px rgba(6, 182, 212, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <Play size={16} fill="#fff" /> {creating ? 'CREATING ARENA...' : mode === 'friend' ? 'CREATE 1v1 FRIEND ROOM' : 'LAUNCH VS AI MATCH'}
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                onClick={() => handleLaunch('bot')}
                disabled={creating}
                style={{ padding: '10px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.04)', color: '#e2e8f0', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
              >
                <Bot size={13} color="#ec4899" /> Instant Bot
              </button>
              <button
                onClick={() => handleLaunch('friend')}
                disabled={creating}
                style={{ padding: '10px', borderRadius: 10, border: '1px solid rgba(6,182,212,0.3)', background: 'rgba(6,182,212,0.1)', color: '#22d3ee', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
              >
                <Users size={13} /> Quick Friend Link
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
