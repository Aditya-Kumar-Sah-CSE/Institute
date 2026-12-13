import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Shield,
  ShieldCheck,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import { getCodeArenaActor, getOptionalAdminClient, isExplicitBattleHostOrAdmin } from '@/features/code-arena/server';
import { hydrateBattleBranding } from '@/features/code-arena/lib/battleBranding';
import { hydrateBattleConfig, resolveBattleParticipationMode } from '@/features/code-arena/lib/battleConfig';
import './BattleInstructions.css';

export default async function BattleInstructionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) redirect('/login');

  const adminClient = await getOptionalAdminClient();
  const readClient = adminClient || supabase;

  const [{ data: battle }, { data: myParticipant }] = await Promise.all([
    readClient
      .from('coding_battles')
      .select('id, title, description, status, start_time, end_time, duration_minutes, created_by, team_mode, min_team_size, max_team_size, organizer_name, host_mode, scoring_mode, icpc_penalty_minutes, anti_cheat_config, coding_battle_problems(count)')
      .eq('id', id)
      .maybeSingle(),
    readClient
      .from('coding_battle_participants')
      .select('student_id, team_id, participation_role')
      .eq('battle_id', id)
      .eq('student_id', user.id)
      .maybeSingle(),
  ]);

  if (!battle) {
    return (
      <div className="battle-instructions-page">
        <Card variant="glass" style={{ textAlign: 'center', padding: 'var(--space-2xl)' }}>
          <h2 style={{ margin: '0 0 8px' }}>Battle Not Found</h2>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '16px' }}>
            This battle does not exist or may have been removed.
          </p>
          <Link href="/code-arena">
            <Button variant="primary">
              <ArrowLeft size={16} /> Back to Code Arena
            </Button>
          </Link>
        </Card>
      </div>
    );
  }

  const isHost = await isExplicitBattleHostOrAdmin({
    client: readClient,
    battle,
    userId: user.id,
  });

  const hydratedBattle = hydrateBattleConfig(hydrateBattleBranding(battle));
  const participation = resolveBattleParticipationMode(hydratedBattle);
  const problemCount = Number(battle.coding_battle_problems?.[0]?.count || 0);
  const isCompleted = battle.status === 'COMPLETED' || battle.status === 'CANCELLED';
  const isLive = battle.status === 'LIVE' || battle.status === 'FINALIZING';
  const antiCheat = hydratedBattle.anti_cheat_config;
  const ctaHref = `/code-arena/battles/${battle.id}`;
  const ctaLabel = isCompleted
    ? 'View Battle Results'
    : isLive
    ? 'Enter Live Battle Arena'
    : 'Proceed to Waiting Room';

  return (
    <div className="battle-instructions-page">
      <Card variant="glass" padding="lg" className="battle-instructions-card">
        <div className="battle-instructions-header-row">
          <Badge variant={isLive ? 'success' : isCompleted ? 'neutral' : 'warning'} dot={!isCompleted}>
            {isLive
              ? 'Live Battle'
              : isCompleted
              ? battle.status === 'CANCELLED'
                ? 'Cancelled'
                : 'Completed'
              : 'Battle Instructions'}
          </Badge>
          <Badge variant={participation.isTeamBattle ? 'primary' : 'neutral'}>
            {participation.isTeamBattle ? (
              <>
                <Users size={12} /> Team Mode ({participation.minTeamSize}–{participation.maxTeamSize})
              </>
            ) : (
              <>
                <User size={12} /> Solo Battle Only
              </>
            )}
          </Badge>
        </div>

        <h1 className="battle-instructions-title">{hydratedBattle.title || 'Coding Battle'}</h1>
        {hydratedBattle.description && (
          <p className="battle-instructions-description">{hydratedBattle.description}</p>
        )}

        <div className="battle-instructions-metadata">
          <span>
            <Clock size={15} /> {battle.duration_minutes || 30} minutes
          </span>
          <span>
            <Trophy size={15} /> {problemCount} {problemCount === 1 ? 'problem' : 'problems'}
          </span>
          <span>
            <Shield size={15} />{' '}
            {hydratedBattle.scoring_mode === 'ICPC' ? 'ICPC Scoring' : 'Standard Points'}
          </span>
          <span>
            {participation.isTeamBattle
              ? `Teams (${participation.minTeamSize}–${participation.maxTeamSize} members)`
              : 'Individual Participation (Teams Disabled)'}
          </span>
        </div>

        <h2 style={{ margin: '0 0 12px', fontSize: 'var(--text-lg)' }}>
          Contest Rules &amp; Expectations
        </h2>
        <ol className="battle-instructions-rules">
          <li>
            <strong>Waiting Room Sync:</strong>{' '}
            {isLive
              ? 'This battle is currently live. Proceed directly to enter the problem arena.'
              : isHost
              ? 'Enter the battle lobby to review joined participants and start the contest when ready.'
              : 'Continue to the waiting room. Once the battle creator starts the match, your arena opens automatically.'}
          </li>
          <li>
            <strong>Participation Mode:</strong>{' '}
            {participation.isTeamBattle
              ? `Team collaboration is enabled with ${participation.minTeamSize} to ${participation.maxTeamSize} members per team. Join or form your squad inside the waiting lobby before start.`
              : 'This is a single-player battle. Team creation and team joining are disabled.'}
          </li>
          <li>
            <strong>AI Assistance Lock:</strong>{' '}
            {antiCheat.disable_ai_assistant
              ? 'Debuggerzz AI is automatically disabled on both client and server while you compete in this live battle.'
              : 'Follow your instructor guidelines regarding external references and coding assistance.'}
          </li>
          <li>
            <strong>Integrity Monitoring:</strong>{' '}
            {antiCheat.anti_cheat_enabled
              ? `Tab switches, window blur${antiCheat.fullscreen_required ? ', fullscreen exits' : ''}, and suspicious activity are tracked server-side (warning threshold: ${antiCheat.tab_switch_threshold} violations).`
              : 'Standard submission validation applies for all attempts.'}
          </li>
          <li>
            <strong>Final Standings:</strong> Live peer standings stay locked during active play and are revealed once the battle finishes finalizing.
          </li>
        </ol>

        {!isCompleted && !isLive && (
          <div className="battle-instructions-status-note">
            <ShieldCheck size={17} style={{ color: 'var(--primary)', flexShrink: 0 }} />
            <span>
              {isHost
                ? 'Host access verified. Continue to manage the battle lobby and start when ready.'
                : myParticipant
                ? 'Registered as participant. Continue to enter the waiting room for the battle creator to start.'
                : 'Continue to confirm your battle entry in the lobby.'}
            </span>
          </div>
        )}

        <div className="battle-instructions-actions">
          <Link href={ctaHref}>
            <Button variant="primary">
              {ctaLabel} <ArrowRight size={16} />
            </Button>
          </Link>
          <Link href="/code-arena">
            <Button variant="secondary">
              <ArrowLeft size={16} /> Back to Code Arena
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}

