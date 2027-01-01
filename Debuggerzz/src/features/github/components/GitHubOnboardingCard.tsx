'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  GitBranch,
  WifiOff,
} from 'lucide-react';
import { getGitHubOutboxSummary, type GitHubOutboxSummary } from '@/lib/cache/githubOutbox';
import {
  fetchGitHubConnection,
  isBrowserOnline,
  type GitHubConnectionStatusResponse,
} from '../client-service';
import { deriveGitHubOnboardingProgress } from '../onboarding';
import GitHubOnboardingGuideModal from './GitHubOnboardingGuideModal';
import './GitHubOnboarding.css';

const EMPTY_OUTBOX: GitHubOutboxSummary = {
  pendingCount: 0,
  syncingCount: 0,
  failedCount: 0,
  syncedCount: 0,
  unsyncedTotal: 0,
};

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

  // Never flash before first client check, and NEVER show onboarding card/popup to users who already connected GitHub.
  if (!loaded || connection?.connected) return null;

  const title = 'Connect GitHub & Build Your Portfolio';
  const description = 'Auto-save accepted DSA & Daily LeetCode solutions to GitHub.';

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
    return <span className="gh-onboard-badge">{progress.completedCount}/4</span>;
  };

  return (
    <>
      <section className="gh-onboard-card" aria-label="GitHub onboarding">
        <div className="gh-onboard-top">
          <div className="gh-onboard-heading-group">
            <span className="gh-onboard-icon" aria-hidden="true">
              <GitBranch size={18} />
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
            <button
              type="button"
              className="gh-onboard-btn-primary"
              onClick={() => setGuideOpen(true)}
            >
              Start Setup <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </div>

        {(progress.statusKind === 'failed' || progress.statusKind === 'pending') && (
          <div className={`gh-onboard-note${progress.statusKind === 'failed' ? ' is-error' : ''}`} role="status">
            <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>
              {progress.statusKind === 'failed'
                ? `${outbox.failedCount} failed — queued locally. Retry in Settings.`
                : `${Math.max(outbox.unsyncedTotal, connection?.pendingSolutionsCount ?? 0)} pending locally.`}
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

