'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Bot, Users, ArrowLeft } from 'lucide-react';
import '@/features/games/components/Games.css';

export default function RPSSetupPage() {
  const router = useRouter();
  const [creatingMode, setCreatingMode] = useState<'bot' | 'friend' | null>(null);

  const handleLaunch = async (mode: 'bot' | 'friend') => {
    if (creatingMode) return;
    try {
      setCreatingMode(mode);
      const res = await fetch('/api/games/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameType: 'rock_paper_scissors',
          mode,
          difficulty: 'medium',
          targetWins: 3,
        }),
      });
      const data = await res.json();
      if (data.success && data.gameId) {
        router.push(`/games/rock-paper-scissors/${data.gameId}`);
      } else {
        alert(data.error || 'Failed to create game');
      }
    } catch (e) {
      console.error(e);
      alert('Error creating game');
    } finally {
      setCreatingMode(null);
    }
  };

  return (
    <div className="games-lobby-container" style={{ maxWidth: 520 }}>
      <Link href="/games" className="games-back-link">
        <ArrowLeft size={14} /> Back to Games Lobby
      </Link>

      <div className="premium-game-card" style={{ textAlign: 'center', padding: 32 }}>
        <span style={{ fontSize: 38, display: 'block', marginBottom: 10 }}>🪨 📄 ✂️</span>
        <h2 className="pgc-title" style={{ marginBottom: 6 }}>Rock Paper Scissors</h2>
        <p className="pgc-desc" style={{ marginBottom: 24 }}>
          Best of 3 • Pick a mode to jump straight in
        </p>

        <div className="pgc-actions">
          <button
            className="pgc-btn pgc-btn-primary pgc-btn-purple"
            onClick={() => handleLaunch('bot')}
            disabled={Boolean(creatingMode)}
          >
            <Bot size={15} /> {creatingMode === 'bot' ? 'STARTING...' : 'PLAY VS BOT'}
          </button>
          <button
            className="pgc-btn pgc-btn-outline pgc-btn-purple-outline"
            onClick={() => handleLaunch('friend')}
            disabled={Boolean(creatingMode)}
          >
            <Users size={15} /> {creatingMode === 'friend' ? 'STARTING...' : 'INVITE FRIEND'}
          </button>
        </div>
      </div>
    </div>
  );
}
