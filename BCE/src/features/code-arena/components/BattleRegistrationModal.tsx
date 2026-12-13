'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Alert from '@/components/ui/Alert';
import { Users, User, Trophy, Clock, X, AlertCircle, ShieldCheck } from 'lucide-react';
import { resolveBattleParticipationMode } from '@/features/code-arena/lib/battleConfig';

interface BattleRegistrationModalProps {
  battle: any;
  user: any;
  onClose: () => void;
  onSuccess: (battle: any) => void;
}

export default function BattleRegistrationModal({
  battle,
  onClose,
  onSuccess,
}: BattleRegistrationModalProps) {
  const participation = resolveBattleParticipationMode(battle);
  const isTeamBattle = participation.isTeamBattle;
  const [mode, setMode] = useState<'INDIVIDUAL' | 'TEAM'>(isTeamBattle ? 'TEAM' : 'INDIVIDUAL');
  const [teamName, setTeamName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(isTeamBattle ? 'TEAM' : 'INDIVIDUAL');
    if (!isTeamBattle) {
      setTeamName('');
    }
    setError(null);
  }, [battle?.id, isTeamBattle]);

  const handleRegister = async () => {
    if (!isTeamBattle && mode === 'TEAM') {
      setMode('INDIVIDUAL');
      setTeamName('');
      setError('Team registration is disabled for single-player battles.');
      return;
    }
    if (mode === 'TEAM' && isTeamBattle && !teamName.trim()) {
      setError('Please enter a team name to register.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/coding/battles/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          joinCode: battle.join_code || battle.id,
          mode: isTeamBattle ? mode : 'INDIVIDUAL',
          teamName: isTeamBattle && mode === 'TEAM' ? teamName.trim() : null,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Registration failed.');
      }

      onSuccess(json.data || battle);
    } catch (err: any) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const modalContent = (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'var(--bg-overlay)',
        zIndex: 2000000,
        display: 'grid',
        placeItems: 'center',
        padding: '16px',
        backdropFilter: 'blur(6px)',
      }}
    >
      <Card
        style={{
          maxWidth: '500px',
          width: '100%',
          borderRadius: 'var(--radius-xl)',
          background: 'var(--bg-modal)',
          border: '1px solid var(--border)',
          padding: '24px',
          position: 'relative',
          boxShadow: 'var(--shadow-elevated)',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close registration modal"
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            background: 'var(--secondary)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--muted-foreground)',
            cursor: 'pointer',
            width: '32px',
            height: '32px',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <X size={16} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--subtle-green)',
              border: '1px solid var(--subtle-green-border)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--primary)',
              flexShrink: 0,
            }}
          >
            <Trophy size={20} />
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: 'var(--foreground)' }}>
              Battle Registration
            </h3>
            <span style={{ fontSize: '12px', color: 'var(--muted-foreground)' }}>
              Register before entering the arena
            </span>
          </div>
        </div>

        {/* Battle Summary Card */}
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--secondary)',
            border: '1px solid var(--border)',
            marginBottom: '20px',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--foreground)', marginBottom: '6px' }}>
            {battle.title}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '12px', color: 'var(--muted-foreground)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Clock size={13} /> {battle.duration_minutes} mins
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Users size={13} /> Limit: {battle.max_participants || 25} Max
            </span>
            <span style={{ color: 'var(--foreground)', fontFamily: 'var(--font-code)', fontWeight: 700 }}>
              Code: {battle.join_code}
            </span>
          </div>
        </div>

        {error && (
          <div style={{ marginBottom: '16px' }}>
            <Alert variant="destructive" icon={<AlertCircle size={16} />}>
              {error}
            </Alert>
          </div>
        )}

        {/* Mode Selector */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '8px', color: 'var(--muted-foreground)' }}>
            CHOOSE REGISTRATION MODE
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
            <button
              type="button"
              onClick={() => setMode('INDIVIDUAL')}
              style={{
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                border: mode === 'INDIVIDUAL' ? '2px solid var(--primary)' : '1px solid var(--border)',
                background: mode === 'INDIVIDUAL' ? 'var(--subtle-green)' : 'var(--card)',
                color: mode === 'INDIVIDUAL' ? 'var(--foreground)' : 'var(--muted-foreground)',
                cursor: 'pointer',
                textAlign: 'center',
                transition: 'border-color 0.2s ease, background-color 0.2s ease',
              }}
            >
              <User size={20} style={{ margin: '0 auto 6px auto', color: mode === 'INDIVIDUAL' ? 'var(--primary)' : 'inherit' }} />
              <div style={{ fontSize: '13px', fontWeight: 700 }}>Individual (Solo)</div>
              <div style={{ fontSize: '11px', color: 'var(--muted-foreground)' }}>Compete alone</div>
            </button>

            <button
              type="button"
              disabled={!isTeamBattle || loading}
              aria-disabled={!isTeamBattle}
              onClick={() => {
                if (!isTeamBattle) return;
                setMode('TEAM');
              }}
              style={{
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                border: mode === 'TEAM' && isTeamBattle ? '2px solid var(--primary)' : '1px solid var(--border)',
                background: !isTeamBattle
                  ? 'var(--secondary)'
                  : mode === 'TEAM'
                  ? 'var(--subtle-green)'
                  : 'var(--card)',
                color: !isTeamBattle
                  ? 'var(--muted-foreground)'
                  : mode === 'TEAM'
                  ? 'var(--foreground)'
                  : 'var(--muted-foreground)',
                opacity: !isTeamBattle ? 0.5 : 1,
                cursor: !isTeamBattle ? 'not-allowed' : 'pointer',
                textAlign: 'center',
                transition: 'border-color 0.2s ease, background-color 0.2s ease',
              }}
            >
              <Users size={20} style={{ margin: '0 auto 6px auto', color: mode === 'TEAM' && isTeamBattle ? 'var(--primary)' : 'inherit' }} />
              <div style={{ fontSize: '13px', fontWeight: 700 }}>Team Mode</div>
              <div style={{ fontSize: '11px', color: 'var(--muted-foreground)' }}>
                {isTeamBattle
                  ? `${participation.minTeamSize}–${participation.maxTeamSize} members`
                  : 'Disabled (Solo battle)'}
              </div>
            </button>
          </div>
          {!isTeamBattle && (
            <p style={{ margin: '8px 0 0', fontSize: '11.5px', color: 'var(--muted-foreground)' }}>
              Team registration is disabled for this single-player battle.
            </p>
          )}
        </div>

        {isTeamBattle && mode === 'TEAM' && (
          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px', color: 'var(--foreground)' }}>
              TEAM NAME <span style={{ color: 'var(--destructive)' }}>*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Byte Builders"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              style={{
                width: '100%',
                minWidth: 0,
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--input)',
                border: '1px solid var(--border)',
                color: 'var(--foreground)',
                fontSize: '14px',
                outline: 'none',
              }}
            />
          </div>
        )}

        {/* Action Button */}
        <Button
          type="button"
          variant="primary"
          size="md"
          fullWidth
          onClick={handleRegister}
          isLoading={loading}
          icon={<ShieldCheck size={16} />}
        >
          Register &amp; Enter Battle
        </Button>
      </Card>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : null;
}
