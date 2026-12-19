import { randomBytes } from 'node:crypto';

export type BattleCertificateTier = 'NONE' | 'PARTICIPATION' | 'WINNER';
export type BattleAchievementTier = 'RANK_1' | 'RANK_2' | 'RANK_3' | 'WINNER' | 'PARTICIPANT';

export interface CertificateEligibilityResult {
  eligible: boolean;
  reasonCode:
    | 'ELIGIBLE'
    | 'BATTLE_NOT_FOUND'
    | 'BATTLE_NOT_COMPLETED'
    | 'BATTLE_FINALIZING'
    | 'NOT_PARTICIPANT'
    | 'CREATOR_NOT_ELIGIBLE'
    | 'DISQUALIFIED_ANTI_CHEAT'
    | 'NO_SOLVED_PROBLEMS';
  message: string;
  tier: BattleCertificateTier;
  achievementTier: BattleAchievementTier;
  isWinner: boolean;
}

/**
 * Classifies certificate type strictly from verified contest rank:
 * Rank #1..#3 receive distinct WINNER tier honors; all other eligible qualifiers receive PARTICIPATION.
 */
export function classifyBattleCertificateTier(rank: number | null | undefined): {
  tier: Exclude<BattleCertificateTier, 'NONE'>;
  achievementTier: BattleAchievementTier;
  isWinner: boolean;
} {
  if (rank === 1) {
    return { tier: 'WINNER', achievementTier: 'RANK_1', isWinner: true };
  }
  if (rank === 2) {
    return { tier: 'WINNER', achievementTier: 'RANK_2', isWinner: true };
  }
  if (rank === 3) {
    return { tier: 'WINNER', achievementTier: 'RANK_3', isWinner: true };
  }
  return { tier: 'PARTICIPATION', achievementTier: 'PARTICIPANT', isWinner: false };
}

/**
 * Cryptographically strong, non-predictable verification code (48 bits random hex).
 */
export function generateSecureCertificateCode(prefix = 'DBZ-BTL'): string {
  const token = randomBytes(6).toString('hex').toUpperCase();
  return `${prefix}-${token}`;
}

/**
 * Authoritative server-side eligibility check for issuing or downloading a battle certificate.
 * Enforces:
 * 1) Battle officially COMPLETED and finalized
 * 2) User has a valid participant record
 * 3) Creator cannot automatically claim a participant certificate unless explicitly registered as participant & qualified
 * 4) Anti-cheat flagged / disqualified entries are denied
 * 5) Zero-solve / non-competing registrants cannot claim completion certificates
 */
export function evaluateBattleCertificateEligibility(args: {
  battle: {
    id?: string;
    status?: string | null;
    created_by?: string | null;
    host_mode?: string | null;
    finalized_at?: string | null;
  } | null | undefined;
  battleFinalized: boolean;
  hasPendingSubmissions?: boolean;
  participant: {
    student_id?: string | null;
    joined_at?: string | null;
    is_flagged?: boolean | null;
    participation_role?: string | null;
  } | null | undefined;
  userId: string;
  rank: number | null | undefined;
  solvedCount: number;
}): CertificateEligibilityResult {
  const { battle, battleFinalized, hasPendingSubmissions, participant, userId, rank, solvedCount } = args;

  if (!battle) {
    return {
      eligible: false,
      reasonCode: 'BATTLE_NOT_FOUND',
      message: 'Battle not found.',
      tier: 'NONE',
      achievementTier: 'PARTICIPANT',
      isWinner: false,
    };
  }

  if (battle.status === 'FINALIZING' || hasPendingSubmissions) {
    return {
      eligible: false,
      reasonCode: 'BATTLE_FINALIZING',
      message: 'Results and certificates unlock once all contest submissions finish judging.',
      tier: 'NONE',
      achievementTier: 'PARTICIPANT',
      isWinner: false,
    };
  }

  if (battle.status !== 'COMPLETED' || !battleFinalized) {
    return {
      eligible: false,
      reasonCode: 'BATTLE_NOT_COMPLETED',
      message: 'Certificates are locked until the battle has officially ended and results are finalized.',
      tier: 'NONE',
      achievementTier: 'PARTICIPANT',
      isWinner: false,
    };
  }

  if (!participant) {
    return {
      eligible: false,
      reasonCode: 'NOT_PARTICIPANT',
      message: 'You did not join this battle as a participant and cannot claim a certificate.',
      tier: 'NONE',
      achievementTier: 'PARTICIPANT',
      isWinner: false,
    };
  }

  const isCreator = Boolean(battle.created_by && battle.created_by === userId);
  const explicitParticipantCreator =
    participant.participation_role === 'CREATOR_PARTICIPANT' || battle.host_mode === 'PARTICIPANT';

  if (isCreator && !explicitParticipantCreator) {
    return {
      eligible: false,
      reasonCode: 'CREATOR_NOT_ELIGIBLE',
      message: 'Battle creators do not receive participant certificates unless they separately competed as an eligible participant.',
      tier: 'NONE',
      achievementTier: 'PARTICIPANT',
      isWinner: false,
    };
  }

  if (participant.is_flagged) {
    return {
      eligible: false,
      reasonCode: 'DISQUALIFIED_ANTI_CHEAT',
      message: 'Certificate eligibility revoked due to recorded anti-cheat violations.',
      tier: 'NONE',
      achievementTier: 'PARTICIPANT',
      isWinner: false,
    };
  }

  if (!Number.isFinite(solvedCount) || solvedCount <= 0) {
    return {
      eligible: false,
      reasonCode: 'NO_SOLVED_PROBLEMS',
      message: 'Solve at least 1 problem during the contest to qualify for an official battle certificate.',
      tier: 'NONE',
      achievementTier: 'PARTICIPANT',
      isWinner: false,
    };
  }

  const classification = classifyBattleCertificateTier(rank);
  return {
    eligible: true,
    reasonCode: 'ELIGIBLE',
    message: classification.isWinner
      ? 'Qualified for Winner Certificate.'
      : 'Qualified for Official Participation Certificate.',
    tier: classification.tier,
    achievementTier: classification.achievementTier,
    isWinner: classification.isWinner,
  };
}

