'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import LeaveBattleConfirmModal from './LeaveBattleConfirmModal';
import {
  Swords,
  Users,
  Clock,
  Code2,
  Copy,
  Share2,
  Play,
  Check,
  ShieldAlert,
  Plus,
  LogOut,
  UserPlus,
} from 'lucide-react';
import { EarlyStartConfirmModal, ScheduledBattleCountdown } from './ScheduledBattleCountdown';
import { isScheduledBattleInFuture } from '../utils/battleUtils';
import { resolveBattleParticipationMode } from '../lib/battleConfig';

interface BattleLobbyProps {
  battle: any;
  problemsCount: number;
  participants: any[];
  currentUser: any;
  isHost: boolean;
  onBattleStarted: (updatedBattle: any) => void;
  onParticipantJoined?: (participant: any) => void;
  onBattleLeft?: () => void;
}

export default function BattleLobby({
  battle,
  problemsCount,
  participants,
  currentUser,
  isHost,
  onBattleStarted,
  onParticipantJoined,
  onBattleLeft,
}: BattleLobbyProps) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [showEarlyConfirm, setShowEarlyConfirm] = useState(false);
  const [joiningParticipant, setJoiningParticipant] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const leaveInFlightRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  const [teams, setTeams] = useState<any[]>([]);
  const [soloParticipants, setSoloParticipants] = useState<any[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [teamError, setTeamError] = useState<string | null>(null);

  const participation = resolveBattleParticipationMode(battle);
  const isTeamBattle = participation.isTeamBattle;

  const fetchTeams = async () => {
    if (!isTeamBattle) return;
    setLoadingTeams(true);
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/teams`);
      const data = await res.json();
      if (data.success) {
        setTeams(data.teams || []);
        setSoloParticipants(data.soloParticipants || []);
      }
    } catch (err: any) {
      console.error('Error fetching teams:', err);
    } finally {
      setLoadingTeams(false);
    }
  };

  useEffect(() => {
    fetchTeams();
  }, [battle.id, isTeamBattle, participants]);

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeamError(null);
    if (!newTeamName.trim()) return;
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', name: newTeamName.trim() }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to create team');
      }
      setNewTeamName('');
      await fetchTeams();
    } catch (err: any) {
      setTeamError(err.message);
    }
  };

  const handleJoinTeam = async (teamId: string) => {
    setTeamError(null);
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'join', teamId }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to join team');
      }
      await fetchTeams();
    } catch (err: any) {
      setTeamError(err.message);
    }
  };

  const handleLeaveTeam = async () => {
    setTeamError(null);
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'leave' }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to leave team');
      }
      await fetchTeams();
    } catch (err: any) {
      setTeamError(err.message);
    }
  };

  const myTeam = teams.find((t) => t.members.some((m: any) => m.student_id === currentUser?.id));

  const joinCode = battle.join_code || 'BCE-ROOM';
  const participantCount = participants.length;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(joinCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      console.error('Failed to copy code');
    }
  };

  const handleShare = async () => {
    const shareText = `🔥 BCE Coding Battle\n\nBattle: ${battle.title}\nJoin Code: ${joinCode}\nDuration: ${battle.duration_minutes} minutes\nProblems: ${problemsCount}`;
    
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `BCE Coding Battle — ${battle.title}`,
          text: shareText,
          url: typeof window !== 'undefined' ? window.location.href : '',
        });
        setShared(true);
        setTimeout(() => setShared(false), 2000);
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(shareText);
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    } catch {
      console.error('Failed to share');
    }
  };

  const hasJoined = participants.some(
    (p) => (p.student_id || p.profiles?.id) === currentUser?.id
  );

  const executeStartBattle = async (forceEarly = false) => {
    setStarting(true);
    setStartError(null);

    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceEarly }),
      });

      const data = await res.json();
      if (res.status === 409 && data.error?.code === 'EARLY_START_CONFIRM_REQUIRED') {
        setShowEarlyConfirm(true);
        return;
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Failed to start battle');
      }

      setShowEarlyConfirm(false);
      onBattleStarted(data.battle);
    } catch (err: any) {
      setStartError(err.message || 'Error starting battle');
    } finally {
      setStarting(false);
    }
  };

  const handleStartBattleClick = () => {
    if (isScheduledBattleInFuture(battle)) {
      setShowEarlyConfirm(true);
      return;
    }
    void executeStartBattle(false);
  };

  const handleJoinAsParticipant = async () => {
    setJoiningParticipant(true);
    setStartError(null);
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/participants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asParticipant: isHost }),
      });
      const data = await res.json();
      if (!res.ok && !data.alreadyJoined) {
        throw new Error(data.error || 'Could not join battle');
      }
      const joinedRow = data?.data || {
        battle_id: battle.id,
        student_id: currentUser?.id,
        score: 0,
        participation_role: isHost ? 'CREATOR_PARTICIPANT' : 'PARTICIPANT',
      };
      if (onParticipantJoined) {
        onParticipantJoined(joinedRow);
      } else {
        router.refresh();
      }
    } catch (err: any) {
      setStartError(err.message || 'Could not join battle');
    } finally {
      setJoiningParticipant(false);
    }
  };

  const handleConfirmLeaveLobby = async () => {
    if (leaveInFlightRef.current || isLeaving) return;
    leaveInFlightRef.current = true;
    setIsLeaving(true);
    setLeaveError(null);
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/leave`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error?.message || 'Unable to leave battle right now.');
      }
      if (onBattleLeft) {
        onBattleLeft();
      } else {
        router.replace('/code-arena');
      }
    } catch (err: any) {
      setLeaveError(err?.message || 'Network error while leaving battle.');
      setIsLeaving(false);
      leaveInFlightRef.current = false;
    }
  };

  return (
    <div
      style={{
        maxWidth: '720px',
        width: '100%',
        padding: '0 12px',
        margin: 'var(--space-xl) auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-lg)',
        boxSizing: 'border-box',
      }}
    >
      <Card
        style={{
          background: 'var(--bg-elevated)',
          border: '1px solid var(--glass-border)',
          borderRadius: 'var(--radius-xl)',
          padding: 'clamp(16px, 4vw, 32px)',
          boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 'var(--space-lg)',
        }}
      >
        <div
          style={{
            width: '60px',
            height: '60px',
            borderRadius: 'var(--radius-lg)',
            background: 'var(--subtle-green)',
            color: 'var(--primary)',
            display: 'grid',
            placeItems: 'center',
            border: '1px solid var(--subtle-green-border)',
          }}
        >
          <Swords size={28} />
        </div>

        <div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--subtle-green)',
              border: '1px solid var(--subtle-green-border)',
              color: 'var(--primary)',
              fontSize: 'var(--text-xs)',
              fontWeight: 700,
              marginBottom: 'var(--space-xs)',
            }}
          >
            <Swords size={14} /> LOBBY WAITING ROOM
          </div>
          <h1 style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, margin: '4px 0', color: 'var(--foreground)' }}>
            {battle.title}
          </h1>
          <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', margin: 0 }}>
            {battle.description || 'Get ready! The host will start the battle soon.'}
          </p>
        </div>

        {/* Scheduled Countdown Timer */}
        <ScheduledBattleCountdown
          battle={battle}
          variant="lobby"
          onReachedStart={() => {
            void fetch(`/api/coding/battles/${battle.id}?light=1`)
              .then((r) => r.json())
              .then((j) => {
                if (j?.success && j?.data?.status === 'LIVE') {
                  onBattleStarted({ ...battle, ...j.data });
                }
              })
              .catch(() => {});
          }}
        />

        {/* Battle Spec Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 'var(--space-md)',
            width: '100%',
            marginTop: 'var(--space-sm)',
          }}
        >
          <div
            style={{
              background: 'var(--secondary)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: 'var(--space-md)',
            }}
          >
            <Code2 size={18} style={{ color: 'var(--primary)', marginBottom: '4px' }} />
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)' }}>Problems</div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--foreground)' }}>{problemsCount}</div>
          </div>

          <div
            style={{
              background: 'var(--secondary)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: 'var(--space-md)',
            }}
          >
            <Clock size={18} style={{ color: 'var(--primary)', marginBottom: '4px' }} />
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)' }}>Duration</div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--foreground)' }}>{battle.duration_minutes} Mins</div>
          </div>

          <div
            style={{
              background: 'var(--secondary)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: 'var(--space-md)',
            }}
          >
            <Users size={18} style={{ color: 'var(--primary)', marginBottom: '4px' }} />
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)' }}>Participants</div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--foreground)' }}>
              {participantCount} / {battle.max_participants || 25}
            </div>
          </div>
        </div>

        {/* Join Code Box */}
        <div
          style={{
            width: '100%',
            background: 'var(--subtle-green)',
            border: '1px dashed var(--subtle-green-border)',
            borderRadius: 'var(--radius-lg)',
            padding: 'var(--space-md) var(--space-lg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--space-md)',
          }}
        >
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)', textAlign: 'left' }}>
              Battle Code
            </div>
            <div style={{ fontSize: 'var(--text-xl)', fontWeight: 700, fontFamily: 'var(--font-code)', letterSpacing: '2px', color: 'var(--primary)' }}>
              {joinCode}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <Button size="sm" variant="ghost" onClick={handleCopyCode}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'Copied' : 'Copy Code'}
            </Button>
            <Button size="sm" variant="ghost" onClick={handleShare}>
              {shared ? <Check size={16} /> : <Share2 size={16} />}
              {shared ? 'Copied Link' : 'Share'}
            </Button>
          </div>
        </div>

        {/* Team Mode Play Panel */}
        {isTeamBattle && (
          <div style={{ width: '100%', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-main)', borderBottom: '1px solid var(--glass-border)', paddingBottom: '6px' }}>
              👥 Team Roster &amp; Ranks (Min: {participation.minTeamSize}, Max: {participation.maxTeamSize} members)
            </div>

            {teamError && (
              <div style={{ fontSize: 'var(--text-xs)', color: '#f87171', padding: '6px 10px', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '6px' }}>
                {teamError}
              </div>
            )}

            {!myTeam ? (
              <form onSubmit={handleCreateTeam} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="Enter custom team name..."
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  style={{
                    flex: 1,
                    minWidth: '160px',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--input)',
                    border: '1px solid var(--border)',
                    color: 'var(--foreground)',
                    fontSize: 'var(--text-xs)',
                    outline: 'none',
                  }}
                />
                <Button size="sm" type="submit" style={{ whiteSpace: 'nowrap' }}>
                  <Plus size={14} /> Create Team
                </Button>
              </form>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', background: 'var(--subtle-green)', border: '1px solid var(--subtle-green-border)', borderRadius: 'var(--radius-md)', padding: '8px 12px' }}>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground)' }}>
                  You are in team: <strong style={{ color: 'var(--primary)' }}>{myTeam.name}</strong> ({myTeam.members.length} member(s))
                </div>
                <Button variant="secondary" size="sm" onClick={handleLeaveTeam}>
                  <LogOut size={12} /> Leave Team
                </Button>
              </div>
            )}

            {/* List teams */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
              {teams.length === 0 ? (
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)', fontStyle: 'italic', padding: '8px' }}>
                  No teams created yet. Create a team above or join via a teammate.
                </div>
              ) : (
                teams.map((t) => {
                  const isMyTeam = t.id === myTeam?.id;
                  const isFull = t.members.length >= participation.maxTeamSize;
                  const isUnderSize = t.members.length < participation.minTeamSize;
                  return (
                    <div key={t.id} style={{ background: 'var(--secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--foreground)' }}>
                          {t.name} {isMyTeam && <span style={{ color: 'var(--primary)', fontSize: '11px' }}>(Your Team)</span>}
                        </span>
                        {!myTeam && !isFull && (
                          <Button variant="secondary" size="sm" onClick={() => handleJoinTeam(t.id)}>
                            Join
                          </Button>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {t.members.map((m: any) => (
                          <div key={m.student_id} style={{ fontSize: '11px', display: 'inline-flex', padding: '2px 8px', background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--foreground)', borderRadius: 'var(--radius-sm)' }}>
                            {m.profiles?.full_name || 'Member'}
                          </div>
                        ))}
                      </div>
                      {isUnderSize && (
                        <div style={{ color: 'var(--destructive)', fontSize: '10px', marginTop: '6px' }}>
                          Needs at least {participation.minTeamSize} members to compete (current: {t.members.length}).
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Solo / Unassigned Roster List */}
        <div style={{ width: '100%', textAlign: 'left', marginTop: isTeamBattle ? '12px' : '0px' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--muted-foreground)', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
            <span>{isTeamBattle ? 'Solo / Unassigned Members' : 'Joined Roster'} ({isTeamBattle ? soloParticipants.length : participantCount})</span>
            <span>Limit: {battle.max_participants || 25} Max</span>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px',
              maxHeight: '120px',
              overflowY: 'auto',
              padding: '10px',
              background: 'var(--secondary)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            {(isTeamBattle ? soloParticipants : participants).map((p, idx) => (
              <div
                key={p.student_id || idx}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 10px',
                  background: p.student_id === currentUser?.id ? 'var(--subtle-green)' : 'var(--card)',
                  border: p.student_id === currentUser?.id ? '1px solid var(--subtle-green-border)' : '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: 'var(--text-xs)',
                  color: 'var(--foreground)',
                  fontWeight: p.student_id === currentUser?.id ? 700 : 500,
                }}
              >
                <span>{p.student?.full_name || p.profiles?.full_name || `Participant ${idx + 1}`}</span>
                {p.student_id === currentUser?.id && <span style={{ color: 'var(--primary)' }}>(You)</span>}
              </div>
            ))}
            {(isTeamBattle ? soloParticipants.length : participants.length) === 0 && (
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)', fontStyle: 'italic' }}>
                No participants joined yet.
              </div>
            )}
          </div>
        </div>

        {/* Start Error Alert */}
        {startError && (
          <div
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--destructive-subtle)',
              border: '1px solid var(--destructive-border)',
              color: 'var(--destructive)',
              fontSize: 'var(--text-xs)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <ShieldAlert size={16} /> {startError}
          </div>
        )}

        {/* Action Controls */}
        <div style={{ width: '100%', marginTop: 'var(--space-md)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {isHost ? (
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={handleStartBattleClick}
              disabled={starting}
            >
              <Play size={18} /> {starting ? 'Starting Battle…' : isScheduledBattleInFuture(battle) ? 'Start Battle Early' : 'Start Battle'}
            </Button>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {!hasJoined && (
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  onClick={handleJoinAsParticipant}
                  isLoading={joiningParticipant}
                >
                  <UserPlus size={18} /> Join Battle as Participant
                </Button>
              )}
              <div
                style={{
                  padding: 'var(--space-md)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--muted-foreground)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                }}
              >
                {hasJoined
                  ? 'Registered as participant. Waiting for the battle creator to start...'
                  : 'Waiting for the battle creator to start...'}
              </div>
              {hasJoined && (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={isLeaving}
                  onClick={() => {
                    setLeaveError(null);
                    setShowLeaveConfirm(true);
                  }}
                  data-testid="lobby-leave-battle-btn"
                >
                  <LogOut size={14} /> Leave Battle
                </Button>
              )}
            </div>
          )}
        </div>
      </Card>

      <LeaveBattleConfirmModal
        isOpen={showLeaveConfirm}
        battleStatus={battle.status}
        isLeaving={isLeaving}
        error={leaveError}
        onCancel={() => {
          setShowLeaveConfirm(false);
          setLeaveError(null);
        }}
        onConfirm={() => {
          void handleConfirmLeaveLobby();
        }}
      />

      {showEarlyConfirm && (
        <EarlyStartConfirmModal
          battle={battle}
          isLoading={starting}
          onCancel={() => setShowEarlyConfirm(false)}
          onConfirm={() => {
            void executeStartBattle(true);
          }}
        />
      )}
    </div>
  );
}
