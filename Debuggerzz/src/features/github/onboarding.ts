import type { GitHubOutboxSummary } from '../../lib/cache/githubOutbox';
import type { GitHubConnectionStatusResponse } from './client-service';

export const GITHUB_SETTINGS_HREF = '/settings/ai-agent';
export const GITHUB_SETUP_GUIDE_HREF = '/settings/ai-agent?github_guide=1';
export const GITHUB_INSTALL_HREF = '/api/github/install?return_to=%2Fsettings%2Fai-agent';
export const GITHUB_CREATE_PRIVATE_REPO_URL =
  'https://github.com/new?name=debuggerzz-solutions&visibility=private&description=My+Debuggerzz+DSA+Solutions';

const SAFE_FULL_NAME_RE =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;

export function buildSafeGitHubRepoUrl(fullName: string | null | undefined): string | null {
  if (typeof fullName !== 'string') return null;
  const trimmed = fullName.trim();
  if (!trimmed || trimmed.includes('..') || !SAFE_FULL_NAME_RE.test(trimmed)) return null;
  return `https://github.com/${trimmed}`;
}

export type OnboardingStepKey = 'connect' | 'select_repo' | 'first_solve' | 'sync';
export type OnboardingStepStatus = 'done' | 'current' | 'pending';
export type OnboardingStage = 'disconnected' | 'needs_repo' | 'needs_solve' | 'needs_sync' | 'completed';
export type OnboardingStatusKind =
  | 'disconnected'
  | 'offline'
  | 'pending'
  | 'failed'
  | 'completed'
  | 'in_progress';

export interface OnboardingStepState {
  key: OnboardingStepKey;
  label: string;
  status: OnboardingStepStatus;
}

export interface GitHubOnboardingProgress {
  stage: OnboardingStage;
  statusKind: OnboardingStatusKind;
  completedCount: number;
  allComplete: boolean;
  repoUrl: string | null;
  steps: OnboardingStepState[];
}

export function deriveGitHubOnboardingProgress(input: {
  online: boolean;
  connection: Pick<
    GitHubConnectionStatusResponse,
    'connected' | 'activeRepository' | 'syncedSolutionsCount' | 'pendingSolutionsCount'
  > | null;
  outbox: Pick<GitHubOutboxSummary, 'pendingCount' | 'syncingCount' | 'failedCount' | 'syncedCount' | 'unsyncedTotal'> | null;
  hasAcceptedSubmission?: boolean;
}): GitHubOnboardingProgress {
  const { online, connection, outbox, hasAcceptedSubmission = false } = input;
  const connected = Boolean(connection?.connected);
  const repoSelected = connected && Boolean(connection?.activeRepository);
  const syncedCount = Math.max(0, Number(connection?.syncedSolutionsCount ?? 0));
  const pendingMetaCount = Math.max(0, Number(connection?.pendingSolutionsCount ?? 0));
  const outboxUnsynced = Math.max(0, Number(outbox?.unsyncedTotal ?? 0));
  const outboxFailed = Math.max(0, Number(outbox?.failedCount ?? 0));
  const outboxSynced = Math.max(0, Number(outbox?.syncedCount ?? 0));

  const solvedAny =
    repoSelected && (hasAcceptedSubmission || syncedCount > 0 || outboxUnsynced > 0 || outboxSynced > 0);
  const syncDone = repoSelected && syncedCount > 0;

  let stage: OnboardingStage = 'disconnected';
  if (!connected) stage = 'disconnected';
  else if (!repoSelected) stage = 'needs_repo';
  else if (!solvedAny) stage = 'needs_solve';
  else if (!syncDone) stage = 'needs_sync';
  else stage = 'completed';

  const flags = [connected, repoSelected, solvedAny, syncDone];
  const labels: Array<{ key: OnboardingStepKey; label: string }> = [
    { key: 'connect', label: 'Connect GitHub' },
    { key: 'select_repo', label: 'Select Repository' },
    { key: 'first_solve', label: 'Solve Your First Problem' },
    { key: 'sync', label: 'Sync Your Solutions' },
  ];

  let markedCurrent = false;
  const steps: OnboardingStepState[] = labels.map((item, idx) => {
    if (flags[idx]) {
      return { key: item.key, label: item.label, status: 'done' };
    }
    if (!markedCurrent) {
      markedCurrent = true;
      return { key: item.key, label: item.label, status: 'current' };
    }
    return { key: item.key, label: item.label, status: 'pending' };
  });

  const completedCount = flags.filter(Boolean).length;
  const allComplete = completedCount === 4;

  let statusKind: OnboardingStatusKind = 'in_progress';
  if (outboxFailed > 0) statusKind = 'failed';
  else if (!online) statusKind = 'offline';
  else if (outboxUnsynced > 0 || pendingMetaCount > 0) statusKind = 'pending';
  else if (allComplete) statusKind = 'completed';
  else if (!connected) statusKind = 'disconnected';

  return {
    stage,
    statusKind,
    completedCount,
    allComplete,
    repoUrl: repoSelected ? buildSafeGitHubRepoUrl(connection?.activeRepository?.fullName) : null,
    steps,
  };
}

export interface GitHubGuideSection {
  id: string;
  stepNumber: number;
  tabLabel: string;
  title: string;
  summary: string;
  points: string[];
  note?: string;
}

export const GITHUB_GUIDE_SECTIONS: GitHubGuideSection[] = [
  {
    id: 'why-github',
    stepNumber: 1,
    tabLabel: 'Why',
    title: 'Why Connect?',
    summary: 'Build your coding portfolio automatically.',
    points: [
      'Auto backup in your repo',
      'Real daily commit history',
      'One file per problem (no dupes)',
    ],
    note: 'Optional — practice works without GitHub.',
  },
  {
    id: 'authorize-app',
    stepNumber: 2,
    tabLabel: 'Connect',
    title: 'Connect Bot',
    summary: 'Minimum permissions only.',
    points: [
      'Click Connect GitHub',
      'Contents: Read & Write',
      'Metadata: Read only',
      'Select only 1 repo (recommended)',
    ],
  },
  {
    id: 'create-private-repo',
    stepNumber: 3,
    tabLabel: 'Repo',
    title: 'Private Repo',
    summary: 'Create your DSA repo.',
    points: [
      'Click Create Private Repo',
      'Keep Visibility: Private',
      'Grant repo access to the App',
    ],
    note: 'Public repos show a warning first.',
  },
  {
    id: 'select-repo',
    stepNumber: 4,
    tabLabel: 'Select',
    title: 'Select Repo',
    summary: 'Link it in Debuggerzz.',
    points: [
      'Settings → Select Repository',
      'Choose repo & click Select',
      'Old solves? Push Past Solved',
    ],
  },
  {
    id: 'auto-sync',
    stepNumber: 5,
    tabLabel: 'Sync',
    title: 'Auto-Sync',
    summary: 'Only verified solves push.',
    points: [
      'Drafts & Ctrl+S stay local',
      'ACCEPTED + submissionId only',
      'Wrong / CE never pushed',
      'Live Battle embargo active',
      'POTD → sheets/leetcode-daily/',
    ],
  },
  {
    id: 'status-retry',
    stepNumber: 6,
    tabLabel: 'Retry',
    title: 'Status & Retry',
    summary: 'Safe offline queue.',
    points: [
      'Pending · Syncing · Synced · Failed',
      'Synced = commit SHA confirmed',
      'Offline queue saved in IndexedDB',
      'Retry in editor or Settings',
    ],
  },
];

