'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Alert from '@/components/ui/Alert';
import Tabs, { type TabOption } from '@/components/ui/Tabs';
import {
  Swords,
  Plus,
  Code2,
  ArrowRight,
  User,
  Trash2,
  BookOpen,
  BarChart2,
  Clock,
  Users,
  CheckCircle2,
  AlertCircle,
  Shield,
  Edit3,
  KeyRound,
} from 'lucide-react';
import CreateBattleWizard from './CreateBattleWizard';
import BattleRegistrationModal from './BattleRegistrationModal';
import BattleAnalyticsModal from './BattleAnalyticsModal';
import UpcomingContestsAlert from './contests/UpcomingContestsAlert';
import { isExactBattleCreator, resolveBattleStatus } from '../utils/battleUtils';
import { ScheduledBattleCountdown } from './ScheduledBattleCountdown';
import './CodeArena.css';

type BattleFilterTab = 'ALL' | 'LIVE' | 'UPCOMING' | 'COMPLETED' | 'MY_BATTLES';

export default function CodeArenaClientHome({
  user,
  isInstructor,
  initialBattles,
  userJoinedBattleIds = [],
  batches = [],
  profile,
}: {
  user?: any;
  isInstructor: boolean;
  initialBattles: any[];
  userJoinedBattleIds?: string[];
  initialProblems?: any[];
  batches?: any[];
  profile?: any;
  bceSolved?: number;
  externalAccounts?: any[];
}) {
  const router = useRouter();
  const [showWizard, setShowWizard] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinSuccess, setJoinSuccess] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BattleFilterTab>('UPCOMING');

  const [battles, setBattles] = useState<any[]>(initialBattles);
  const [editingBattle, setEditingBattle] = useState<any | null>(null);
  const [joinedBattleIds, setJoinedBattleIds] = useState<string[]>(userJoinedBattleIds);
  const [registrationBattle, setRegistrationBattle] = useState<any | null>(null);
  const [analyticsBattle, setAnalyticsBattle] = useState<any | null>(null);

  const handleDeleteBattle = async (battleId: string) => {
    if (!window.confirm('Are you sure you want to delete this battle? This action cannot be undone.')) {
      return;
    }

    try {
      const res = await fetch(`/api/coding/battles/${battleId}`, {
        method: 'DELETE',
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || json.message || 'Failed to delete battle.');
      }

      setBattles((prev) => prev.filter((b) => b.id !== battleId));
    } catch (err: any) {
      alert(err.message || 'An error occurred while deleting the battle.');
    }
  };

  const handleJoinBattle = async () => {
    const cleanCode = joinCodeInput.trim().toUpperCase();
    if (!cleanCode) {
      setJoinError('Please enter a battle invitation code.');
      return;
    }
    if (cleanCode.length < 4) {
      setJoinError('Invitation code must be at least 4 characters.');
      return;
    }

    setJoining(true);
    setJoinError(null);
    setJoinSuccess(null);

    try {
      const res = await fetch('/api/coding/battles/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ joinCode: cleanCode }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Battle not found or invitation code invalid.');
      }

      setJoinSuccess('Battle verified. Opening battle instructions...');
      const dest =
        json?.data?.status === 'COMPLETED'
          ? `/code-arena/battles/${json.data.id}`
          : `/code-arena/battles/${json.data.id}/instructions`;
      router.push(dest);
    } catch (err: any) {
      setJoinError(err.message || 'Battle not found.');
    } finally {
      setJoining(false);
    }
  };

  const currentUserId = user?.id || profile?.id;
  const liveBattles = battles.filter((b) => resolveBattleStatus(b) === 'LIVE');
  const upcomingBattles = battles.filter((b) => resolveBattleStatus(b) === 'UPCOMING');
  const completedBattles = battles.filter((b) => resolveBattleStatus(b) === 'COMPLETED');
  const myBattles = battles.filter(
    (b) => Boolean(currentUserId && (b.created_by === currentUserId || joinedBattleIds.includes(b.id)))
  );

  const filteredBattles = battles.filter((b) => {
    const resolvedStatus = resolveBattleStatus(b);
    if (activeTab === 'ALL') return true;
    if (activeTab === 'LIVE') return resolvedStatus === 'LIVE';
    if (activeTab === 'UPCOMING') return resolvedStatus === 'UPCOMING';
    if (activeTab === 'COMPLETED') return resolvedStatus === 'COMPLETED';
    if (activeTab === 'MY_BATTLES') {
      return Boolean(currentUserId && (b.created_by === currentUserId || joinedBattleIds.includes(b.id)));
    }
    return true;
  });

  const filterTabs: TabOption<BattleFilterTab>[] = [
    { id: 'ALL', label: 'All Battles', count: battles.length },
    { id: 'LIVE', label: 'Live', count: liveBattles.length },
    { id: 'UPCOMING', label: 'Upcoming', count: upcomingBattles.length },
    { id: 'COMPLETED', label: 'Completed', count: completedBattles.length },
    { id: 'MY_BATTLES', label: 'Your Battles', count: myBattles.length, icon: <Shield size={13} /> },
  ];

  const getStatusBadgeConfig = (status: string) => {
    switch (status) {
      case 'LIVE':
        return { variant: 'success' as const, label: 'Live', dot: true };
      case 'FINALIZING':
        return { variant: 'warning' as const, label: 'Finalizing', dot: true };
      case 'CANCELLED':
        return { variant: 'destructive' as const, label: 'Cancelled', dot: false };
      case 'COMPLETED':
        return { variant: 'neutral' as const, label: 'Completed', dot: false };
      case 'UPCOMING':
      case 'SCHEDULED':
      case 'LOBBY':
      default:
        return { variant: 'warning' as const, label: status === 'LOBBY' ? 'Lobby' : 'Upcoming', dot: false };
    }
  };

  return (
    <div className="code-arena-page-container">
      {/* 1. Arena Heading, Tool Links & Primary Create Battle Action */}
      <header className="arena-hero-header">
        <div className="arena-heading-group">
          <div className="arena-heading-eyebrow">
            <Swords size={15} />
            <span>Competitive Programming Workspace</span>
          </div>
          <h1 className="arena-page-title">Code Arena</h1>
          <p className="arena-page-subtitle">
            Join scheduled coding battles, compete on live problem sets, and review finalized rankings.
          </p>
        </div>

        <div className="arena-header-actions">
          <nav className="arena-subnav" aria-label="Code Arena tools">
            <Link href="/code-arena/compiler" className="arena-subnav-link">
              <Code2 size={14} /> Compiler
            </Link>
            <Link href="/code-arena/sheets" className="arena-subnav-link">
              <BookOpen size={14} /> Coding Sheets
            </Link>
            <Link href="/code-arena/profile" className="arena-subnav-link">
              <User size={14} /> Profile
            </Link>
          </nav>

          {isInstructor && (
            <Button
              type="button"
              variant="primary"
              size="md"
              className="arena-create-battle-cta"
              icon={<Plus size={16} />}
              onClick={() => {
                setEditingBattle(null);
                setShowWizard(true);
              }}
            >
              Create Battle
            </Button>
          )}
        </div>
      </header>

      {/* 2. Responsive Battle Filter Badges */}
      <section className="arena-filters-bar" aria-label="Filter battles">
        <Tabs
          items={filterTabs}
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="Battle status filters"
          className="arena-tabs"
        />
      </section>

      {/* 3. Join a Battle Section */}
      <section className="arena-invitation-container" aria-label="Join a Battle">
        <div className="arena-invitation-card">
          <div className="invitation-left">
            <div className="invitation-badge-icon" aria-hidden="true">
              <KeyRound size={18} />
            </div>
            <div className="invitation-message">
              <h2>Join a Battle</h2>
              <p>Enter the invitation code shared by your host or instructor to register directly.</p>
            </div>
          </div>

          <div className="invitation-input-row">
            <input
              suppressHydrationWarning
              type="text"
              className="invitation-input"
              aria-label="Battle invitation code"
              placeholder="e.g. SL-XXXXX"
              value={joinCodeInput}
              onChange={(e) => {
                setJoinCodeInput(e.target.value.toUpperCase().trim());
                if (joinError) setJoinError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && joinCodeInput.trim()) {
                  handleJoinBattle();
                }
              }}
              disabled={joining}
              maxLength={12}
            />
            <Button
              type="button"
              variant="primary"
              size="md"
              className="invitation-btn"
              onClick={handleJoinBattle}
              isLoading={joining}
              disabled={joining || !joinCodeInput.trim()}
            >
              {joining ? 'Joining...' : 'Join Battle'}
            </Button>
          </div>
        </div>

        {joinError && (
          <Alert variant="destructive" icon={<AlertCircle size={16} />}>
            {joinError}
          </Alert>
        )}
        {joinSuccess && (
          <Alert variant="success" icon={<CheckCircle2 size={16} />}>
            {joinSuccess}
          </Alert>
        )}
      </section>

      {/* 4. Active & Recent Contests */}
      <section id="battles-section" className="arena-battles-section" aria-label="Active and Recent Contests">
        <div className="arena-section-header">
          <div>
            <h2>Active &amp; Recent Contests</h2>
            <p className="arena-section-caption">
              Showing {filteredBattles.length} {filteredBattles.length === 1 ? 'contest' : 'contests'}
              {activeTab !== 'ALL' ? ` in ${activeTab.replace('_', ' ').toLowerCase()}` : ''}
            </p>
          </div>
        </div>

        {/* Highlight Banner for Active Live Contest */}
        {liveBattles.length > 0 && (activeTab === 'ALL' || activeTab === 'LIVE') && (
          <div className="arena-live-spotlight">
            <div className="spotlight-content">
              <div className="spotlight-info">
                <Badge variant="success" dot size="sm">
                  Live Contest Active
                </Badge>
                <h3>{liveBattles[0].title}</h3>
                <div className="spotlight-meta">
                  <span>{liveBattles[0].duration_minutes} mins</span>
                  <span className="meta-dot" aria-hidden="true">•</span>
                  <span>{liveBattles[0].creator_role === 'FACULTY' ? 'Instructor Hosted' : 'Peer Contest'}</span>
                  <span className="meta-dot" aria-hidden="true">•</span>
                  <span className="spotlight-code">Code: {liveBattles[0].join_code}</span>
                </div>
              </div>
              <Link href={`/code-arena/battles/${liveBattles[0].id}`} className="spotlight-action-btn">
                Enter Arena <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        )}

        {filteredBattles.length === 0 ? (
          <div className="arena-empty-card">
            <Swords size={28} className="arena-empty-icon" />
            <h3>No contests found</h3>
            <p>There are no battles matching this filter right now.</p>
            {isInstructor && (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={14} />}
                onClick={() => {
                  setEditingBattle(null);
                  setShowWizard(true);
                }}
              >
                Create Battle
              </Button>
            )}
          </div>
        ) : (
          <div className="arena-battles-grid">
            {filteredBattles.map((b) => {
              const resolvedStatus = resolveBattleStatus(b);
              const isLive = resolvedStatus === 'LIVE';
              const isCompleted = resolvedStatus === 'COMPLETED';
              const isCancelled = resolvedStatus === 'CANCELLED';
              const statusBadge = getStatusBadgeConfig(resolvedStatus);

              const participantCount =
                typeof b.coding_battle_participants?.[0]?.count === 'number'
                  ? b.coding_battle_participants[0].count
                  : Array.isArray(b.coding_battle_participants)
                  ? b.coding_battle_participants.length
                  : 0;
              const problemCount =
                typeof b.coding_battle_problems?.[0]?.count === 'number'
                  ? b.coding_battle_problems[0].count
                  : Array.isArray(b.coding_battle_problems)
                  ? b.coding_battle_problems.length
                  : 0;
              const maxParticipants = b.max_participants || 25;
              const isCreator = isExactBattleCreator(b, currentUserId);
              const isRegistered = joinedBattleIds.includes(b.id) || isCreator;

              const creatorLabel =
                b.organizer_name ||
                (b.creator_role === 'FACULTY' ? 'Instructor Hosted' : 'Club Contest');

              return (
                <article key={b.id} className={`arena-battle-card status-${resolvedStatus.toLowerCase()}`}>
                  <div className="battle-card-top">
                    <div className="battle-card-status-row">
                      <Badge variant={statusBadge.variant} dot={statusBadge.dot} size="sm">
                        {statusBadge.label}
                      </Badge>
                      <span className="join-code-disp" title="Invitation code">
                        {b.join_code}
                      </span>
                    </div>

                    {(isCreator || isInstructor) && (
                      <div className="battle-card-admin-actions">
                        {isCreator && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setEditingBattle(b);
                              setShowWizard(true);
                            }}
                            className="battle-icon-action-btn"
                            title="Edit Battle Details"
                          >
                            <Edit3 size={12} />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setAnalyticsBattle(b);
                          }}
                          className="battle-icon-action-btn"
                          title="View Battle Analytics & Roster"
                        >
                          <BarChart2 size={12} />
                          <span>Analytics</span>
                        </button>
                        {isCreator && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleDeleteBattle(b.id);
                            }}
                            className="battle-icon-action-btn battle-icon-action-danger"
                            aria-label={`Delete ${b.title}`}
                            title="Delete Battle"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="battle-card-body">
                    <h3 className="card-battle-title" title={b.title}>
                      {b.title}
                    </h3>

                    <div className="battle-details-grid">
                      <span className="battle-meta-item">
                        <Clock size={12} aria-hidden="true" />
                        <span>{b.duration_minutes || 30} min</span>
                      </span>
                      <span className="battle-meta-item">
                        <Users size={12} aria-hidden="true" />
                        <span>
                          {participantCount}/{maxParticipants} joined
                        </span>
                      </span>
                      <span className="battle-meta-item">
                        <Code2 size={12} aria-hidden="true" />
                        <span>
                          {problemCount} {problemCount === 1 ? 'problem' : 'problems'}
                        </span>
                      </span>
                      <span className="battle-meta-item">
                        <User size={12} aria-hidden="true" />
                        <span>{creatorLabel}</span>
                      </span>
                    </div>

                    <ScheduledBattleCountdown battle={b} variant="card" />
                  </div>

                  <div className="battle-card-footer">
                    {isCancelled ? (
                      <button type="button" disabled className="btn-battle-action action-cancelled">
                        Contest Cancelled
                      </button>
                    ) : !isRegistered && !isCompleted ? (
                      <button
                        type="button"
                        onClick={() => setRegistrationBattle(b)}
                        className={`btn-battle-action ${isLive ? 'action-live' : 'action-upcoming'}`}
                      >
                        Register &amp; Enter <ArrowRight size={13} />
                      </button>
                    ) : (
                      <Link
                        href={
                          isLive || isCompleted
                            ? `/code-arena/battles/${b.id}`
                            : `/code-arena/battles/${b.id}/instructions`
                        }
                        className={`btn-battle-action ${
                          isLive ? 'action-live' : isCompleted ? 'action-completed' : 'action-upcoming'
                        }`}
                      >
                        {isLive ? 'Enter Battle' : isCompleted ? 'View Results' : 'Instructions & Lobby'}
                        <ArrowRight size={13} />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Upcoming & Live Contests Alert (External Platforms) */}
      <section aria-label="Upcoming and Live Contests Alert">
        <UpcomingContestsAlert />
      </section>

      {/* Modals */}
      {registrationBattle && (
        <BattleRegistrationModal
          battle={registrationBattle}
          user={user}
          onClose={() => setRegistrationBattle(null)}
          onSuccess={(joinedBattle) => {
            setJoinedBattleIds((prev) =>
              prev.includes(joinedBattle.id) ? prev : [...prev, joinedBattle.id]
            );
            setRegistrationBattle(null);
            router.push(
              joinedBattle?.status === 'COMPLETED'
                ? `/code-arena/battles/${joinedBattle.id}`
                : `/code-arena/battles/${joinedBattle.id}/instructions`
            );
          }}
        />
      )}

      {analyticsBattle && (
        <BattleAnalyticsModal
          battle={analyticsBattle}
          currentUser={user}
          isInstructor={isInstructor}
          onClose={() => setAnalyticsBattle(null)}
        />
      )}

      {showWizard && (
        <CreateBattleWizard
          isInstructor={isInstructor}
          batches={batches}
          initialBattle={editingBattle}
          onClose={() => {
            setShowWizard(false);
            setEditingBattle(null);
          }}
          onSuccess={(savedBattle) => {
            if (editingBattle) {
              setBattles((prev) => prev.map((b) => (b.id === savedBattle.id ? { ...b, ...savedBattle } : b)));
            } else {
              setBattles([savedBattle, ...battles]);
            }
            setShowWizard(false);
            setEditingBattle(null);
          }}
        />
      )}
    </div>
  );
}
