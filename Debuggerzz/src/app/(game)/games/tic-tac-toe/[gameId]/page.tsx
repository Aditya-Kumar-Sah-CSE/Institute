'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { Copy, Share2, ArrowLeft, RefreshCw, Trophy, AlertTriangle, Users, CheckCircle2, Zap } from 'lucide-react';
import '@/features/games/components/Games.css';

export default function TTTGameRoomPage() {
  const params = useParams();
  const gameId = params.gameId as string;

  const [session, setSession] = useState<any>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittingMove, setSubmittingMove] = useState(false);
  const [joining, setJoining] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const supabase = useMemo(() => createClient(), []);
  const channelRef = useRef<any>(null);

  const mergeSessionPatch = useCallback((patch: any) => {
    setSession((prev: any) => {
      if (!prev) return patch;
      return {
        ...prev,
        ...patch,
        host: patch.host || prev.host,
        guest: patch.guest || prev.guest,
      };
    });
  }, []);

  const fetchSession = useCallback(async () => {
    try {
      const res = await fetch(`/api/games/session/${gameId}`, { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        mergeSessionPatch(data.session);
        setErrorMsg(null);
      } else {
        setErrorMsg(data.error || 'Game session not found');
      }
    } catch (e) {
      console.error(e);
      setErrorMsg('Failed to load game session');
    } finally {
      setLoading(false);
    }
  }, [gameId, mergeSessionPatch]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) setCurrentUserId(data.user.id);
    });

    fetchSession();

    // Fast low-latency WebSocket broadcast + scoped DB row fallback
    const channel = supabase
      .channel(`game_room_${gameId}`, {
        config: {
          broadcast: { self: false, ack: false },
        },
      })
      .on('broadcast', { event: 'optimistic_move' }, ({ payload }) => {
        if (payload?.board) {
          setSession((prev: any) =>
            prev
              ? {
                  ...prev,
                  current_turn: payload.nextTurn ?? prev.current_turn,
                  state: { ...prev.state, board: payload.board },
                }
              : prev
          );
        }
      })
      .on('broadcast', { event: 'state_update' }, ({ payload }) => {
        if (payload?.session) {
          mergeSessionPatch(payload.session);
        } else {
          fetchSession();
        }
      })
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'game_sessions', filter: `id=eq.${gameId}` },
        ({ new: updatedRow }) => {
          if (updatedRow) {
            mergeSessionPatch(updatedRow);
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
      }
    };
  }, [gameId, supabase, fetchSession, mergeSessionPatch]);

  const broadcastUpdate = (updatedSession: any) => {
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'state_update',
        payload: { session: updatedSession },
      });
    }
  };

  const handleReady = async () => {
    try {
      const res = await fetch('/api/games/ready', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId, readyState: true })
      });
      const data = await res.json();
      if (data.success) {
        mergeSessionPatch(data.session);
        broadcastUpdate(data.session);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleCellClick = async (position: number) => {
    if (submittingMove || !session || session.status !== 'playing') return;
    const prevSnapshot = session;
    const currentBoard: Array<string | null> = [...(session.state?.board || Array(9).fill(null))];
    if (currentBoard[position] !== null) return;

    const isHostPlayer = session.host_id === currentUserId;
    const isBotMatch = session.mode === 'bot';
    if (!isBotMatch && session.current_turn !== currentUserId) return;

    // 1. Optimistic UI + instant WebSocket relay (~15-30ms) before DB roundtrip
    const playerSym = isHostPlayer ? (session.host_symbol || 'X') : (session.guest_symbol || 'O');
    currentBoard[position] = playerSym;
    const optimisticNextTurn = isBotMatch ? currentUserId : (isHostPlayer ? session.guest_id : session.host_id);

    setSession((prev: any) =>
      prev
        ? {
            ...prev,
            current_turn: optimisticNextTurn,
            state: { ...prev.state, board: currentBoard },
          }
        : prev
    );

    if (!isBotMatch && channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'optimistic_move',
        payload: { board: currentBoard, nextTurn: optimisticNextTurn },
      });
    }

    // 2. Persist authoritative move to Postgres & reconcile
    try {
      setSubmittingMove(true);
      const res = await fetch('/api/games/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId, position })
      });
      const data = await res.json();
      if (data.success) {
        mergeSessionPatch(data.session);
        broadcastUpdate(data.session);
      } else {
        setSession(prevSnapshot);
        alert(data.error || 'Invalid move');
      }
    } catch (e) {
      console.error(e);
      setSession(prevSnapshot);
    } finally {
      setSubmittingMove(false);
    }
  };

  const handleRematch = async () => {
    try {
      const res = await fetch('/api/games/rematch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId })
      });
      const data = await res.json();
      if (data.success) {
        mergeSessionPatch(data.session);
        broadcastUpdate(data.session);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleForfeit = async () => {
    if (!confirm('Are you sure you want to forfeit this match?')) return;
    try {
      const res = await fetch('/api/games/forfeit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId })
      });
      const data = await res.json();
      if (data.success) {
        mergeSessionPatch(data.session);
        broadcastUpdate(data.session);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const shareInviteLink = async () => {
    const inviteUrl = `${window.location.origin}/games/tic-tac-toe/invite/${gameId}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Tic-Tac-Toe 1v1 Duel',
          text: 'Join my live Tic-Tac-Toe Neon Arena match on Debuggerzz!',
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    navigator.clipboard.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  if (loading) {
    return (
      <div className="games-lobby-container" style={{ textAlign: 'center', padding: 60 }}>
        <RefreshCw size={32} className="spin" color="#06b6d4" style={{ margin: '0 auto 16px auto' }} />
        <p style={{ fontSize: '14px', color: '#94a3b8' }}>Loading Tic-Tac-Toe Arena...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="games-lobby-container" style={{ textAlign: 'center', padding: 60 }}>
        <AlertTriangle size={36} color="#ef4444" style={{ margin: '0 auto 16px auto' }} />
        <h3 style={{ fontSize: '20px', color: '#fff', marginBottom: 8 }}>Game Room Not Found</h3>
        <p style={{ fontSize: '13px', color: '#94a3b8', marginBottom: 16 }}>
          {errorMsg || 'This game session does not exist or has expired.'}
        </p>
        <Link href="/games" style={{ color: '#06b6d4', fontSize: '13px', fontWeight: 700, display: 'inline-block' }}>
          ← Back to Games
        </Link>
      </div>
    );
  }

  const isHost = session.host_id === currentUserId;
  const isGuest = session.guest_id === currentUserId;
  const isBot = session.mode === 'bot';
  const state = session.state || {};

  const hostName = session.host?.name || 'Host';
  const guestName = isBot ? `Bot (${session.difficulty})` : (session.guest?.name || 'Waiting Guest');

  const mySymbol = isHost ? (session.host_symbol || 'X') : (session.guest_symbol || 'O');
  const isMyTurn = isBot ? true : session.current_turn === currentUserId;
  const isMatchComplete = session.status === 'completed' || session.status === 'forfeited';

  const board: Array<string | null> = state.board || Array(9).fill(null);
  const winningLine: number[] | null = state.winningLine || null;

  // Winning Line SVG coordinates mapping
  const getLineCoordinates = (line: number[]) => {
    const coords: Record<string, { x1: string; y1: string; x2: string; y2: string }> = {
      '0,1,2': { x1: '5%', y1: '16.6%', x2: '95%', y2: '16.6%' },
      '3,4,5': { x1: '5%', y1: '50%', x2: '95%', y2: '50%' },
      '6,7,8': { x1: '5%', y1: '83.3%', x2: '95%', y2: '83.3%' },
      '0,3,6': { x1: '16.6%', y1: '5%', x2: '16.6%', y2: '95%' },
      '1,4,7': { x1: '50%', y1: '5%', x2: '50%', y2: '95%' },
      '2,5,8': { x1: '83.3%', y1: '5%', x2: '83.3%', y2: '95%' },
      '0,4,8': { x1: '5%', y1: '5%', x2: '95%', y2: '95%' },
      '2,4,6': { x1: '95%', y1: '5%', x2: '5%', y2: '95%' }
    };
    return coords[line.join(',')] || { x1: '0', y1: '0', x2: '0', y2: '0' };
  };

  return (
    <div className="games-lobby-container" style={{ maxWidth: 650 }}>
      <h1 className="sr-only">Tic-Tac-Toe Match</h1>
      {/* Top Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <Link href="/games" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#94a3b8', fontSize: '12px', fontWeight: 700, textDecoration: 'none' }}>
          <ArrowLeft size={14} /> Exit Arena
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '10px', background: 'rgba(16, 185, 129, 0.14)', border: '1px solid rgba(16, 185, 129, 0.3)', color: '#6ee7b7', padding: '4px 8px', borderRadius: 20, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Zap size={10} /> FAST SYNC
          </span>
          <span style={{ fontSize: '11px', background: 'rgba(6,182,212,0.15)', border: '1px solid rgba(6,182,212,0.3)', color: '#67e8f9', padding: '4px 10px', borderRadius: 20, fontWeight: 800 }}>
            TIC-TAC-TOE • {session.mode.toUpperCase()}
          </span>
        </div>
      </div>

      {/* WAITING ROOM OVERLAY */}
      {session.status === 'waiting' && !isBot && (
        <div style={{ background: 'rgba(15, 23, 42, 0.8)', border: '1px dashed rgba(6, 182, 212, 0.4)', borderRadius: 24, padding: 32, textAlign: 'center', marginBottom: 24 }}>
          <Users size={36} color="#06b6d4" style={{ margin: '0 auto 12px auto' }} />
          {!isHost && !session.guest_id ? (
            <>
              <h3 style={{ fontSize: '20px', fontWeight: 900, color: '#fff', margin: '0 0 6px 0' }}>{hostName} invited you!</h3>
              <p style={{ fontSize: '12px', color: '#94a3b8', margin: '0 0 20px 0' }}>Click below to join and start playing immediately</p>
              <button
                onClick={async () => {
                  try {
                    setJoining(true);
                    const res = await fetch('/api/games/join', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ gameId }),
                    });
                    const data = await res.json();
                    if (data.success && data.session) {
                      mergeSessionPatch(data.session);
                      broadcastUpdate(data.session);
                    }
                  } finally {
                    setJoining(false);
                  }
                }}
                disabled={joining}
                style={{ background: 'linear-gradient(135deg, #10b981, #059669)', border: 'none', color: '#fff', padding: '12px 28px', borderRadius: 12, fontWeight: 900, fontSize: '14px', cursor: 'pointer' }}
              >
                {joining ? 'Joining...' : 'Join & Play Now'}
              </button>
            </>
          ) : (
            <>
              <h3 style={{ fontSize: '20px', fontWeight: 900, color: '#fff', margin: '0 0 6px 0' }}>Waiting for Opponent...</h3>
              <p style={{ fontSize: '12px', color: '#94a3b8', margin: '0 0 20px 0' }}>Share this invite link — match starts as soon as they join</p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxWidth: 440, margin: '0 auto' }}>
                <input
                  type="text"
                  readOnly
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}/games/tic-tac-toe/invite/${gameId}`}
                  style={{ flex: '1 1 180px', minWidth: 0, padding: '10px 14px', borderRadius: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', color: '#06b6d4', fontSize: '11px' }}
                />
                <button
                  onClick={shareInviteLink}
                  style={{ background: 'linear-gradient(135deg, #06b6d4, #ec4899)', border: 'none', color: '#fff', padding: '10px 16px', borderRadius: 10, fontWeight: 800, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                >
                  {copiedLink ? <CheckCircle2 size={14} /> : typeof navigator !== 'undefined' && 'share' in navigator ? <Share2 size={14} /> : <Copy size={14} />}
                  {copiedLink ? 'COPIED!' : 'SHARE / COPY'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* READY ROOM STATE */}
      {session.status === 'ready' && !isBot && (
        <div style={{ background: 'rgba(15, 23, 42, 0.8)', border: '1px solid rgba(6, 182, 212, 0.3)', borderRadius: 24, padding: 24, textAlign: 'center', marginBottom: 24 }}>
          <h3 style={{ fontSize: '18px', fontWeight: 900, color: '#fff', marginBottom: 12 }}>Players Joined!</h3>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 24, marginBottom: 20 }}>
            <div>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#fff' }}>{hostName} (X)</span>
              <span style={{ fontSize: '10px', display: 'block', color: session.host_ready ? '#10b981' : '#f59e0b' }}>
                {session.host_ready ? 'READY' : 'NOT READY'}
              </span>
            </div>
            <div>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#fff' }}>{guestName} (O)</span>
              <span style={{ fontSize: '10px', display: 'block', color: session.guest_ready ? '#10b981' : '#f59e0b' }}>
                {session.guest_ready ? 'READY' : 'NOT READY'}
              </span>
            </div>
          </div>
          <button
            onClick={handleReady}
            style={{ background: 'linear-gradient(135deg, #10b981, #059669)', border: 'none', color: '#fff', padding: '10px 24px', borderRadius: 10, fontWeight: 900, fontSize: '13px', cursor: 'pointer' }}
          >
            I AM READY!
          </button>
        </div>
      )}

      {/* PLAYERS & TURN STATUS BAR */}
      {(session.status === 'playing' || isMatchComplete) && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(15, 23, 42, 0.7)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 20, padding: '14px 20px', marginBottom: 20 }}>
            <div style={{ opacity: (!isMatchComplete && session.current_turn === session.host_id) ? 1 : 0.78 }}>
              <span style={{ fontSize: '12px', fontWeight: 900, color: '#67e8f9' }}>{hostName} (X)</span>
              {session.current_turn === session.host_id && !isMatchComplete && (
                <span style={{ fontSize: '9px', background: 'rgba(6,182,212,0.2)', color: '#67e8f9', padding: '2px 6px', borderRadius: 6, marginLeft: 6, fontWeight: 800 }}>TURN</span>
              )}
            </div>

            <span style={{ fontSize: '12px', fontWeight: 800, color: '#94a3b8' }}>VS</span>

            <div style={{ opacity: (!isMatchComplete && session.current_turn === session.guest_id) ? 1 : 0.78 }}>
              <span style={{ fontSize: '12px', fontWeight: 900, color: '#f472b6' }}>{guestName} (O)</span>
              {session.current_turn === session.guest_id && !isMatchComplete && (
                <span style={{ fontSize: '9px', background: 'rgba(236,72,153,0.2)', color: '#f9a8d4', padding: '2px 6px', borderRadius: 6, marginLeft: 6, fontWeight: 800 }}>TURN</span>
              )}
            </div>
          </div>

          {/* FIXED BOARD STAGE WITH Z-INDEX RESULT OVERLAY */}
          <div className="game-board-stage">
            <div className="ttt-board-container">
              {/* SVG Strike Line Overlay */}
              {winningLine && (
                <svg className="ttt-winning-line" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <line
                    {...getLineCoordinates(winningLine)}
                    stroke="#facc15"
                    strokeWidth="6"
                    strokeLinecap="round"
                    style={{ filter: 'drop-shadow(0 0 10px #facc15)' }}
                  />
                </svg>
              )}

              {board.map((cell, idx) => (
                <button
                  key={idx}
                  disabled={cell !== null || !isMyTurn || submittingMove || isMatchComplete}
                  onClick={() => handleCellClick(idx)}
                  aria-label={`Row ${Math.floor(idx / 3) + 1}, Column ${(idx % 3) + 1}: ${cell ? cell : 'Empty'}`}
                  className={`ttt-cell ${cell === 'X' ? 'ttt-cell-x' : cell === 'O' ? 'ttt-cell-o' : ''}`}
                >
                  {cell}
                </button>
              ))}
            </div>

            {isMatchComplete && (() => {
              const didWin = session.winner_id === currentUserId;
              const didLose = Boolean(session.winner_id && !didWin);
              const bannerClass = didWin
                ? 'game-result-banner game-result-banner--win'
                : didLose
                ? 'game-result-banner game-result-banner--loss'
                : 'game-result-banner game-result-banner--draw';
              const confettiPieces = [
                { tx: '-110px', ty: '-55px', rot: '-140deg', bg: '#22c55e', delay: '0s' },
                { tx: '-75px', ty: '-72px', rot: '120deg', bg: '#facc15', delay: '0.04s' },
                { tx: '-35px', ty: '-68px', rot: '-90deg', bg: '#06b6d4', delay: '0.02s' },
                { tx: '38px', ty: '-70px', rot: '160deg', bg: '#ec4899', delay: '0.05s' },
                { tx: '80px', ty: '-62px', rot: '-180deg', bg: '#22c55e', delay: '0.03s' },
                { tx: '115px', ty: '-48px', rot: '140deg', bg: '#facc15', delay: '0.06s' },
                { tx: '-95px', ty: '36px', rot: '95deg', bg: '#a855f7', delay: '0.04s' },
                { tx: '95px', ty: '38px', rot: '-110deg', bg: '#06b6d4', delay: '0.05s' },
              ];
              return (
                <div className="game-result-overlay" role="dialog" aria-label="Match result">
                  <div className={bannerClass}>
                    {didWin && (
                      <div className="game-celebration-burst" aria-hidden="true">
                        {confettiPieces.map((p, i) => (
                          <span
                            key={i}
                            className="game-confetti-piece"
                            style={{
                              background: p.bg,
                              animationDelay: p.delay,
                              ['--tx' as any]: p.tx,
                              ['--ty' as any]: p.ty,
                              ['--rot' as any]: p.rot,
                            }}
                          />
                        ))}
                      </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 6 }}>
                      <Trophy size={26} color={didWin ? '#facc15' : didLose ? '#ef4444' : '#f59e0b'} />
                      <h2 style={{ fontSize: '20px', fontWeight: 950, color: didWin ? '#22c55e' : didLose ? '#f87171' : '#fbbf24', margin: 0 }}>
                        {didWin ? '🎉 YOU WIN!' : didLose ? 'YOU LOST!' : '🤝 MATCH DRAW!'}
                      </h2>
                    </div>
                    <p style={{ fontSize: '12px', color: '#cbd5e1', margin: '0 0 14px 0' }}>
                      {didWin ? 'Awesome victory! Ready for another round?' : didLose ? 'Opponent took this round — run it back!' : 'Evenly matched! Play a tie-breaker?'}
                    </p>
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                      <button
                        onClick={handleRematch}
                        style={{ background: 'linear-gradient(135deg, #06b6d4, #ec4899)', border: 'none', color: '#fff', padding: '10px 18px', borderRadius: 10, fontWeight: 900, fontSize: '13px', cursor: 'pointer' }}
                      >
                        REMATCH
                      </button>
                      <Link
                        href="/games"
                        style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.16)', color: '#fff', padding: '10px 18px', borderRadius: 10, fontWeight: 700, fontSize: '13px', display: 'inline-block', textDecoration: 'none' }}
                      >
                        Back to Lobby
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Forfeit option */}
          {session.status === 'playing' && (
            <div style={{ textAlign: 'center', marginTop: 16 }}>
              <button onClick={handleForfeit} style={{ fontSize: '11px', color: '#f87171', background: 'none', border: 'none', cursor: 'pointer' }}>
                Forfeit Match
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
