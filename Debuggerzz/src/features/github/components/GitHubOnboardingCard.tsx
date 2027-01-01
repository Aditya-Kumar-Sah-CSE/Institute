'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  WifiOff,
  X,
} from 'lucide-react';
import { getGitHubOutboxSummary, type GitHubOutboxSummary } from '@/lib/cache/githubOutbox';
import {
  fetchGitHubConnection,
  isBrowserOnline,
  type GitHubConnectionStatusResponse,
} from '../client-service';
import { GITHUB_SETTINGS_HREF, deriveGitHubOnboardingProgress } from '../onboarding';
import GitHubOnboardingGuideModal from './GitHubOnboardingGuideModal';
import './GitHubOnboarding.css';

const EMPTY_OUTBOX: GitHubOutboxSummary = {
  pendingCount: 0,
  syncingCount: 0,
  failedCount: 0,
  syncedCount: 0,
  unsyncedTotal: 0,
};

function getDismissKey(userId: string) {
  return `dbz_gh_onboard_complete_dismissed_${userId}`;
}

export default function GitHubOnboardingCard({
  userId,
  hasAcceptedSubmission = false,
}: {
  userId: string;
  hasAcceptedSubmission?: boolean;
}) {
  const [online, setOnline] = useState<boolean>(true);
  const [loaded, setLoaded] = useState(false);
  const [connection, setConnection] = useState<GitHubConnectionStatusResponse | null>(null);
  const [outbox, setOutbox] = useState<GitHubOutboxSummary>(EMPTY_OUTBOX);
  const [guideOpen, setGuideOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const refreshState = useCallback(async () => {
    const isOnline = isBrowserOnline();
    setOnline(isOnline);

    const [connResult, outboxResult] = await Promise.allSettled([
      isOnline ? fetchGitHubConnection() : Promise.resolve(null),
      getGitHubOutboxSummary(userId),
    ]);

    if (connResult.status === 'fulfilled' && connResult.value) {
      setConnection(connResult.value);
    }
    if (outboxResult.status === 'fulfilled') {
      setOutbox(outboxResult.value);
    }
    setLoaded(true);
  }, [userId]);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(getDismissKey(userId)) === '1');
    } catch {
      setDismissed(false);
    }
    void refreshState();

    const onOnline = () => {
      setOnline(true);
      void refreshState();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshState, userId]);

  const progress = useMemo(
    () =>
      deriveGitHubOnboardingProgress({
        online,
        connection,
        outbox,
        hasAcceptedSubmission,
      }),
    [online, connection, outbox, hasAcceptedSubmission]
  );

  // Never flash a wrong "disconnected" banner before first client check resolves.
  if (!loaded) return null;

  // Allow students to hide the completed banner after they've synced; Settings can always reopen the guide.
  if (progress.allComplete && dismissed && progress.statusKind === 'completed') {
    return null;
  }

  const handleDismissCompleted = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(getDismissKey(userId), '1');
    } catch {
      // Ignore storage errors
    }
  };

  const title = progress.allComplete
    ? 'GitHub Portfolio Connected & Synced!'
    : 'Connect GitHub & Build Your Coding Portfolio';

  const description = progress.allComplete
    ? `Your accepted solutions are syncing to ${connection?.activeRepository?.fullName || 'your GitHub repository'} (${connection?.syncedSolutionsCount ?? 0} synced). Reopen the guide anytime from Settings.`
    : 'Solve daily coding problems on Debuggerzz and automatically save your accepted solutions to your GitHub repository.';

  const renderStatusBadge = () => {
    if (progress.statusKind === 'failed') {
      return (
        <span className="gh-onboard-badge is-error">
          <AlertTriangle size={11} aria-hidden="true" />
          {outbox.failedCount} Failed Sync
        </span>
      );
    }
    if (progress.statusKind === 'offline') {
      return (
        <span className="gh-onboard-badge is-warning">
          <WifiOff size={11} aria-hidden="true" />
          Offline
        </span>
      );
    }
    if (progress.statusKind === 'pending') {
      const pendingTotal = Math.max(outbox.unsyncedTotal, connection?.pendingSolutionsCount ?? 0);
      return (
        <span className="gh-onboard-badge is-warning">
          {pendingTotal} Pending Sync
        </span>
      );
    }
    if (progress.allComplete) {
      return (
        <span className="gh-onboard-badge is-success">
          <CheckCircle2 size={11} aria-hidden="true" />
          4/4 Complete
        </span>
      );
    }
    return <span className="gh-onboard-badge">{progress.completedCount}/4 Steps</span>;
  };

  return (
    <>
      <section
        className={`gh-onboard-card${progress.allComplete ? ' is-complete' : ''}`}
        aria-label="GitHub onboarding"
      >
        <div className="gh-onboard-top">
          <div className="gh-onboard-heading-group">
            <span className="gh-onboard-icon" aria-hidden="true">
              {progress.allComplete ? <CheckCircle2 size={20} /> : <GitBranch size={20} />}
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="gh-onboard-title-row">
                <h2 className="gh-onboard-title">{title}</h2>
                {renderStatusBadge()}
              </div>
              <p className="gh-onboard-desc">{description}</p>
            </div>
          </div>

          <div className="gh-onboard-actions">
            {progress.allComplete && progress.repoUrl && (
              <a
                href={progress.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="gh-onboard-btn-primary"
              >
                View Repository <ExternalLink size={13} aria-hidden="true" />
              </a>
            )}
            {progress.allComplete ? (
              <button
                type="button"
                className="gh-onboard-btn-secondary"
                onClick={() => setGuideOpen(true)}
              >
                <BookOpen size={13} aria-hidden="true" />
                Guide
              </button>
            ) : (
              <button
                type="button"
                className="gh-onboard-btn-primary"
                onClick={() => setGuideOpen(true)}
              >
                Start Setup <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
            {progress.stage === 'needs_solve' && (
              <Link href="/code-arena/sheets" className="gh-onboard-btn-secondary">
                Solve Problem
              </Link>
            )}
            {(progress.statusKind === 'failed' || progress.statusKind === 'pending' || progress.stage === 'needs_repo') && (
              <Link href={`${GITHUB_SETTINGS_HREF}#github-storage-heading`} className="gh-onboard-btn-secondary">
                {progress.stage === 'needs_repo' ? 'Select Repo' : 'Open Sync Panel'}
              </Link>
            )}
            {progress.allComplete && progress.statusKind === 'completed' && (
              <button
                type="button"
                className="gh-onboard-dismiss"
                aria-label="Dismiss completed onboarding card"
                onClick={handleDismissCompleted}
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {(progress.statusKind === 'failed' || progress.statusKind === 'pending') && (
          <div className={`gh-onboard-note${progress.statusKind === 'failed' ? ' is-error' : ''}`} role="status">
            <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>
              {progress.statusKind === 'failed'
                ? `${outbox.failedCount} solution(s) failed to sync and remain safely queued on this device. Open Settings to retry.`
                : `You have ${Math.max(outbox.unsyncedTotal, connection?.pendingSolutionsCount ?? 0)} solution(s) waiting to sync to GitHub. Local drafts stay safe until confirmed.`}
            </span>
          </div>
        )}

        <ol className="gh-onboard-steps" aria-label="GitHub onboarding progress">
          {progress.steps.map((step, idx) => (
            <li
              key={step.key}
              className={`gh-onboard-step${step.status === 'done' ? ' is-done' : step.status === 'current' ? ' is-current' : ''}`}
            >
              <span className="gh-onboard-step-dot" aria-hidden="true">
                {step.status === 'done' ? <Check size={12} strokeWidth={3} /> : idx + 1}
              </span>
              <span className="gh-onboard-step-label" title={step.label}>
                {step.label}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <GitHubOnboardingGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        progress={progress}
        connection={connection}
        online={online}
      />
    </>
  );
}

