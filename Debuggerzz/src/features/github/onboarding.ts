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
  title: string;
  summary: string;
  points: string[];
  note?: string;
}

export const GITHUB_GUIDE_SECTIONS: GitHubGuideSection[] = [
  {
    id: 'why-github',
    stepNumber: 1,
    title: 'Why Connect GitHub?',
    summary:
      'GitHub is the standard platform developers use to store and showcase code. Linking it once turns your daily Debuggerzz practice into a structured coding portfolio.',
    points: [
      'Keep a permanent backup of your accepted DSA and Daily LeetCode solutions inside your own GitHub account.',
      'Build a real commit history as you solve problems consistently across sheets.',
      'Each problem is stored once under problems/{slug}/solution.{ext} and indexed by sheet READMEs (no duplicate code files across overlapping sheets).',
    ],
    note: 'Connecting GitHub is optional. You can keep practicing on Debuggerzz even if you stay disconnected.',
  },
  {
    id: 'authorize-app',
    stepNumber: 2,
    title: 'Authorize the Debuggerzz GitHub App',
    summary:
      'Debuggerzz uses a minimum-permission GitHub App — never your password and never broad admin access to your whole account.',
    points: [
      'Click "Connect GitHub" to open the official GitHub App installation screen.',
      'Requested permissions are strictly minimal: Contents (Read & Write) and Metadata (Read).',
      'Choose "Only select repositories" if you want Debuggerzz to access only one dedicated DSA repo.',
      'After approving, GitHub redirects you safely back to Settings -> GitHub Solution Storage.',
    ],
  },
  {
    id: 'create-private-repo',
    stepNumber: 3,
    title: 'Create a Private Repository',
    summary:
      'A private repository is recommended by default so your solutions stay visible only to you until you choose to share them.',
    points: [
      'Open GitHub using "Create Private Repo" (pre-filled with name "debuggerzz-solutions").',
      'Keep Visibility set to Private, then click "Create repository".',
      'When installing or configuring the Debuggerzz GitHub App, grant access to this repository.',
    ],
    note: 'If you prefer a public repository, Debuggerzz will show a privacy warning and ask for explicit confirmation before selecting it.',
  },
  {
    id: 'select-repo',
    stepNumber: 4,
    title: 'Select Your Repository in Debuggerzz',
    summary:
      'Tell Debuggerzz which authorized repository and default branch should receive your accepted solutions.',
    points: [
      'Go to Settings -> GitHub Solution Storage and click "Select Repository".',
      'Pick your private repository from the list and click "Select".',
      'Already solved problems earlier? Use "Push Past Solved" to backfill your past accepted submissions safely in batched commits.',
    ],
  },
  {
    id: 'auto-sync',
    stepNumber: 5,
    title: 'How Automatic Solution Sync Works',
    summary:
      'Draft edits stay local and fast. GitHub commits happen only after Debuggerzz confirms your submission is ACCEPTED.',
    points: [
      'Normal typing and Ctrl+S save local drafts only — zero noisy WIP commits on GitHub.',
      'When you submit and the server verifies ACCEPTED with a valid submissionId, your exact accepted code is queued for sync.',
      'Rejected, wrong-answer, and compilation-error attempts are never pushed.',
      'Solutions for scheduled or live battles stay embargoed server-side until the battle ends.',
      'Daily LeetCode problems solved inside Debuggerzz automatically appear in sheets/leetcode-daily/README.md.',
    ],
  },
  {
    id: 'status-retry',
    stepNumber: 6,
    title: 'Check Sync Status & Retry Failed Syncs',
    summary:
      'Your browser stores unsynced items in IndexedDB so nothing is lost if your internet drops or GitHub is temporarily busy.',
    points: [
      'Look at the sync badge in the editor: Pending, Syncing, Synced, Offline, or Failed.',
      'A solution is only marked "Synced" after GitHub confirms the commit SHA.',
      'If a sync fails or runs offline, it stays queued locally. Reconnect and click "Retry" in the editor or "Sync Pending Now" in Settings.',
      'Disconnecting GitHub never deletes your previously committed repository files or local pending queue.',
    ],
  },
];

