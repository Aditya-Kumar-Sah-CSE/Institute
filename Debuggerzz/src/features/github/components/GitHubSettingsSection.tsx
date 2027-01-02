'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { buildSafeGitHubRepoUrl, deriveGitHubOnboardingProgress } from '../onboarding';
import GitHubOnboardingGuideModal from './GitHubOnboardingGuideModal';
import type { SafeRepositoryListItem } from '@/lib/github/service';
import {
  getGitHubOutboxEngine,
  getGitHubOutboxSummary,
  prepareAllUnsyncedForManualRetry,
  type GitHubOutboxSummary,
} from '@/lib/cache/githubOutbox';
import {
  disconnectGitHubConnection,
  fetchGitHubBackfillStatus,
  fetchGitHubConnection,
  fetchGitHubRepositories,
  isBrowserOnline,
  runGitHubBackfillBatch,
  selectGitHubRepository,
  submitOutboxBatch,
  type GitHubBackfillResponse,
  type GitHubConnectionStatusResponse,
} from '../client-service';

const CALLBACK_MESSAGES: Record<string, { type: 'success' | 'warning' | 'error'; text: string }> = {
  'status:connected': {
    type: 'success',
    text: 'GitHub connected. Select a private repository below to enable solution syncing.',
  },
  'status:cancelled': {
    type: 'warning',
    text: 'GitHub authorization was cancelled. Your Debuggerzz workspace was not changed.',
  },
  'status:pending_approval': {
    type: 'warning',
    text: 'Installation request is waiting for organization admin approval.',
  },
  'error:invalid_state': {
    type: 'error',
    text: 'Security check failed for that GitHub callback. Please click Connect GitHub to try again.',
  },
  'error:expired_or_replayed_state': {
    type: 'error',
    text: 'That GitHub authorization link expired or was already used. Please try connecting again.',
  },
  'error:installation_ownership_failed': {
    type: 'error',
    text: 'We could not verify that the GitHub installation belongs to your account.',
  },
  'error:installation_already_linked': {
    type: 'error',
    text: 'This GitHub account or installation is already linked to another Debuggerzz account.',
  },
  'error:rate_limited': {
    type: 'warning',
    text: 'GitHub temporarily rate-limited the request. Please wait a minute and retry.',
  },
  'error:unavailable': {
    type: 'error',
    text: 'GitHub integration is temporarily unavailable right now.',
  },
  'error:callback_failed': {
    type: 'error',
    text: 'GitHub connection could not be completed. Please try again.',
  },
};

const EMPTY_OUTBOX: GitHubOutboxSummary = {
  pendingCount: 0,
  syncingCount: 0,
  failedCount: 0,
  syncedCount: 0,
  unsyncedTotal: 0,
};

function GitHubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.69-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.13 0 1.54-.01 2.78-.01 3.16 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

export default function GitHubSettingsSection({ userId }: { userId: string }) {
  const [online, setOnline] = useState<boolean>(() => isBrowserOnline());
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState<GitHubConnectionStatusResponse | null>(null);
  const [outbox, setOutbox] = useState<GitHubOutboxSummary>(EMPTY_OUTBOX);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const [repos, setRepos] = useState<SafeRepositoryListItem[]>([]);
  const [reposLoaded, setReposLoaded] = useState(false);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [selectingRepoId, setSelectingRepoId] = useState<number | null>(null);

  const [publicWarningRepo, setPublicWarningRepo] = useState<SafeRepositoryListItem | null>(null);
  const [publicAckChecked, setPublicAckChecked] = useState(false);

  const [showDisconnectModal, setShowDisconnectModal] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [syncingOutbox, setSyncingOutbox] = useState(false);
  const [backfillInfo, setBackfillInfo] = useState<GitHubBackfillResponse | null>(null);
  const [backfilling, setBackfilling] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const refreshBackfill = useCallback(async () => {
    if (!isBrowserOnline()) return;
    try {
      setBackfillInfo(await fetchGitHubBackfillStatus());
    } catch {
      setBackfillInfo(null);
    }
  }, []);

  const refreshOutbox = useCallback(async () => {
    try {
      setOutbox(await getGitHubOutboxSummary(userId));
    } catch {
      setOutbox(EMPTY_OUTBOX);
    }
  }, [userId]);

  const loadConnection = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchGitHubConnection();
      setConnection(data);
    } catch (err) {
      setNotice({
        type: isBrowserOnline() ? 'error' : 'warning',
        text: err instanceof Error ? err.message : 'Unable to load GitHub connection status.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    setOnline(isBrowserOnline());
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const st = params.get('github_status');
    const er = params.get('github_error');
    if (st && CALLBACK_MESSAGES[`status:${st}`]) {
      setNotice(CALLBACK_MESSAGES[`status:${st}`]);
    } else if (er && CALLBACK_MESSAGES[`error:${er}`]) {
      setNotice(CALLBACK_MESSAGES[`error:${er}`]);
    }
    loadConnection();
    refreshOutbox();
  }, [loadConnection, refreshOutbox]);

  // Auto-open guide from `?github_guide=1` ONLY for users who haven't connected GitHub yet.
  useEffect(() => {
    if (
      connection !== null &&
      !connection.connected &&
      new URLSearchParams(window.location.search).get('github_guide') === '1'
    ) {
      setGuideOpen(true);
    }
  }, [connection]);

  useEffect(() => {
    if (connection?.connected && connection.activeRepository && online) {
      void refreshBackfill();
    } else {
      setBackfillInfo(null);
    }
  }, [connection?.connected, connection?.activeRepository, online, refreshBackfill]);

  const handleBackfillPastSolved = async () => {
    if (!connection?.connected || !connection.activeRepository || backfilling) return;
    setBackfilling(true);
    setBackfillProgress('Checking past accepted solutions...');
    setNotice(null);
    try {
      let totalPushed = 0;
      let totalEmbargoed = 0;
      let latest: GitHubBackfillResponse | null = null;
      for (let round = 0; round < 40; round += 1) {
        const res = await runGitHubBackfillBatch();
        latest = res;
        setBackfillInfo(res);
        totalPushed += res.syncedInBatch;
        totalEmbargoed = res.embargoed;
        setBackfillProgress(
          res.remaining > 0
            ? `Pushed ${res.alreadySynced} / ${res.totalAcceptedUnique} (${res.remaining} left)...`
            : `Completed ${res.alreadySynced} / ${res.totalAcceptedUnique}`
        );
        if (res.remaining === 0 || res.batchStatus === 'noop' || (res.syncedInBatch === 0 && res.failedInBatch > 0)) {
          break;
        }
      }
      await loadConnection();
      await refreshOutbox();
      if (latest && latest.remaining === 0 && totalPushed === 0) {
        setNotice({
          type: 'success',
          text: `All ${latest.alreadySynced} past solved code solution(s) are already synced on GitHub.`,
        });
      } else if (latest && totalPushed > 0) {
        setNotice({
          type: latest.remaining > 0 || totalEmbargoed > 0 ? 'warning' : 'success',
          text:
            `Pushed ${totalPushed} past accepted solution(s) to GitHub.` +
            (totalEmbargoed > 0 ? ` ${totalEmbargoed} skipped due to active battle embargo.` : '') +
            (latest.remaining > 0 ? ` ${latest.remaining} remaining — click again to continue.` : ''),
        });
      } else {
        setNotice({
          type: 'warning',
          text: 'No past accepted solutions could be pushed right now.',
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to push past solved solutions.',
      });
    } finally {
      setBackfilling(false);
      setBackfillProgress(null);
    }
  };

  // Close open dialogs on Escape for keyboard accessibility.
  useEffect(() => {
    if (!publicWarningRepo && !showDisconnectModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPublicWarningRepo(null);
        setPublicAckChecked(false);
        setShowDisconnectModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [publicWarningRepo, showDisconnectModal]);

  const loadRepositories = useCallback(async () => {
    setLoadingRepos(true);
    setRepoError(null);
    try {
      const data = await fetchGitHubRepositories({ perPage: 50 });
      // Sort private repos first so private remains the clear recommended default.
      const sorted = [...data.repositories].sort((a, b) => Number(b.isPrivate) - Number(a.isPrivate));
      setRepos(sorted);
      setReposLoaded(true);
    } catch (err) {
      setRepoError(err instanceof Error ? err.message : 'Failed to load repositories.');
    } finally {
      setLoadingRepos(false);
    }
  }, []);

  const commitRepoSelection = useCallback(
    async (repo: SafeRepositoryListItem, acknowledgePublic = false) => {
      setSelectingRepoId(repo.id);
      setNotice(null);
      try {
        const updated = await selectGitHubRepository({
          repoId: repo.id,
          isPrivate: repo.isPrivate,
          branch: repo.defaultBranch,
          acknowledgePublic,
        });
        setConnection((prev) => ({
          ...updated,
          syncedSolutionsCount: prev?.syncedSolutionsCount ?? 0,
          pendingSolutionsCount: prev?.pendingSolutionsCount ?? 0,
        }));
        setPublicWarningRepo(null);
        setPublicAckChecked(false);
        setNotice({
          type: 'success',
          text: `Repository ${repo.fullName} (${repo.defaultBranch}) selected for GitHub solution storage.`,
        });
        void refreshBackfill();
      } catch (err) {
        setNotice({
          type: 'error',
          text: err instanceof Error ? err.message : 'Could not select repository.',
        });
      } finally {
        setSelectingRepoId(null);
      }
    },
    []
  );

  const handleSelectRepoClick = (repo: SafeRepositoryListItem) => {
    if (repo.archived) {
      setNotice({ type: 'warning', text: 'Archived repositories are read-only and cannot be selected.' });
      return;
    }
    if (repo.permissions.push === false) {
      setNotice({
        type: 'warning',
        text: 'This repository does not grant write access. Update GitHub App permissions first.',
      });
      return;
    }
    if (!repo.isPrivate) {
      setPublicAckChecked(false);
      setPublicWarningRepo(repo);
      return;
    }
    commitRepoSelection(repo, false);
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setNotice(null);
    try {
      const res = await disconnectGitHubConnection();
      setShowDisconnectModal(false);
      setRepos([]);
      setReposLoaded(false);
      setConnection({
        connected: false,
        githubUsername: '',
        githubAvatarUrl: null,
        syncStatus: 'revoked',
        lastError: null,
        connectedAt: '',
        activeRepository: null,
        syncedSolutionsCount: res.preserved.syncedSolutionsCount,
        pendingSolutionsCount: res.preserved.pendingSolutionsCount,
      });
      await refreshOutbox();
      setNotice({
        type: 'success',
        text:
          outbox.unsyncedTotal > 0
            ? `GitHub disconnected. ${outbox.unsyncedTotal} pending local solution(s) remain safely queued on this device.`
            : 'GitHub disconnected. Previously synced solutions remain intact in your GitHub repository.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not disconnect GitHub.',
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSyncPendingNow = async () => {
    if (!connection?.connected || !connection.activeRepository) return;
    setSyncingOutbox(true);
    setNotice(null);
    try {
      await prepareAllUnsyncedForManualRetry(userId);
      const engine = getGitHubOutboxEngine(userId);
      const result = await engine.syncNow(submitOutboxBatch);
      await refreshOutbox();
      await loadConnection();
      if (!result.ran) {
        setNotice({ type: 'warning', text: 'No pending solutions are ready to sync right now.' });
      } else if (result.response?.batchStatus === 'noop') {
        setNotice({
          type: 'success',
          text: 'All pending solutions already match GitHub. No empty commit was created.',
        });
      } else if (result.response?.batchStatus === 'succeeded') {
        const syncedCount = result.response.results.filter((r) => r.status === 'synced').length;
        setNotice({
          type: 'success',
          text: `Synchronized ${syncedCount} solution(s) with GitHub.`,
        });
      } else {
        const syncedCount = result.response?.results.filter((r) => r.status === 'synced').length ?? 0;
        const failedCount = result.response?.results.filter((r) => r.status === 'failed').length ?? 0;
        const embargoedCount = result.response?.results.filter((r) => r.status === 'embargoed').length ?? 0;
        const details = [
          syncedCount > 0 ? `${syncedCount} synced` : null,
          embargoedCount > 0 ? `${embargoedCount} embargoed by active battle` : null,
          failedCount > 0 ? `${failedCount} failed` : null,
        ].filter(Boolean).join(', ');
        setNotice({
          type: 'warning',
          text: details
            ? `Partial sync (${details}). Unsynced solutions remain safely queued on this device.`
            : 'Some solutions could not be synced yet (for example, live battle embargo or validation error). They remain saved locally.',
        });
      }
    } catch (err) {
      await refreshOutbox();
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sync failed. Pending solutions remain saved on this device.',
      });
    } finally {
      setSyncingOutbox(false);
    }
  };

  const activeRepo = connection?.activeRepository ?? null;
  const activeRepoUrl = buildSafeGitHubRepoUrl(activeRepo?.fullName);
  const onboardingProgress = deriveGitHubOnboardingProgress({
    online,
    connection,
    outbox,
    hasAcceptedSubmission: (backfillInfo?.totalAcceptedUnique ?? 0) > 0,
  });
  const totalPendingWarning = outbox.unsyncedTotal;

  const surfaceStyle: React.CSSProperties = {
    background: 'var(--card, #181B19)',
    border: '1px solid var(--border, #2A302C)',
    borderRadius: '14px',
    padding: '20px',
    color: 'var(--foreground, #F4F6F4)',
  };

  const secondaryBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '8px 14px',
    borderRadius: '8px',
    border: '1px solid var(--border, #2A302C)',
    background: 'var(--secondary, #202422)',
    color: 'var(--foreground, #F4F6F4)',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    textDecoration: 'none',
  };

  const primaryBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '8px 14px',
    borderRadius: '8px',
    border: '1px solid var(--primary)',
    background: 'var(--primary)',
    color: 'var(--primary-foreground)',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    textDecoration: 'none',
  };

  return (
    <section style={{ marginTop: 'var(--space-xl, 24px)' }} aria-labelledby="github-storage-heading">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
        <h2
          id="github-storage-heading"
          style={{ margin: 0, fontSize: 'var(--text-lg, 18px)', fontWeight: 700, color: 'var(--foreground, #F4F6F4)', display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <GitHubIcon size={20} />
          GitHub Solution Storage
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            style={secondaryBtnStyle}
          >
            <BookOpen size={14} aria-hidden="true" />
            Setup Guide
          </button>
          {!online && (
            <span
              role="status"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#f59e0b',
              }}
            >
              <WifiOff size={14} aria-hidden="true" />
              Offline
            </span>
          )}
        </div>
      </div>

      <div style={surfaceStyle}>
        {notice && (
          <div
            role={notice.type === 'error' ? 'alert' : 'status'}
            style={{
              marginBottom: '14px',
              padding: '10px 12px',
              borderRadius: '8px',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              border:
                notice.type === 'success'
                  ? '1px solid rgba(34, 197, 94, 0.35)'
                  : notice.type === 'warning'
                  ? '1px solid rgba(245, 158, 11, 0.35)'
                  : '1px solid rgba(239, 68, 68, 0.35)',
              background:
                notice.type === 'success'
                  ? 'rgba(34, 197, 94, 0.10)'
                  : notice.type === 'warning'
                  ? 'rgba(245, 158, 11, 0.10)'
                  : 'rgba(239, 68, 68, 0.10)',
            }}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 size={16} style={{ color: '#22c55e', flexShrink: 0, marginTop: '1px' }} aria-hidden="true" />
            ) : (
              <AlertTriangle size={16} style={{ color: notice.type === 'warning' ? '#f59e0b' : '#ef4444', flexShrink: 0, marginTop: '1px' }} aria-hidden="true" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {totalPendingWarning > 0 && (
          <div
            role="status"
            style={{
              marginBottom: '14px',
              padding: '10px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              background: 'rgba(245, 158, 11, 0.08)',
              fontSize: '13px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', maxWidth: '640px' }}>
              <AlertTriangle size={16} style={{ color: '#f59e0b', flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
              <span>
                <strong>{totalPendingWarning} unsynced solution(s)</strong> on this browser/device
                {` (${outbox.pendingCount} pending`}
                {outbox.syncingCount > 0 ? `, ${outbox.syncingCount} syncing` : ''}
                {outbox.failedCount > 0 ? `, ${outbox.failedCount} failed` : ''}
                {`) `}
                are not yet saved on GitHub. Local IndexedDB storage does not sync across devices.
              </span>
            </div>
            {connection?.connected && activeRepo && (
              <button
                type="button"
                onClick={handleSyncPendingNow}
                disabled={syncingOutbox || !online}
                style={{ ...secondaryBtnStyle, opacity: syncingOutbox || !online ? 0.6 : 1 }}
              >
                {syncingOutbox ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
                {syncingOutbox ? 'Syncing...' : 'Sync Pending Now'}
              </button>
            )}
          </div>
        )}

        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--muted-foreground, #A3ACA6)' }}>
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Checking GitHub connection status...
          </div>
        ) : !connection?.connected ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted-foreground, #A3ACA6)', lineHeight: 1.55 }}>
              Optional: connect a GitHub repository using the minimum-permission Debuggerzz GitHub App
              (<strong>Contents: Read &amp; Write</strong>, <strong>Metadata: Read</strong>) to store your accepted solutions in your own repository.
              Disconnected students can keep practicing normally.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <a href="/api/github/install?return_to=%2Fsettings%2Fai-agent" style={primaryBtnStyle}>
                <GitHubIcon size={15} />
                Connect GitHub
              </a>
              <a
                href="https://github.com/new?name=debuggerzz-solutions&visibility=private&description=My+Debuggerzz+DSA+Solutions"
                target="_blank"
                rel="noopener noreferrer"
                style={secondaryBtnStyle}
              >
                Create Private Repo
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Connected Account Summary (never shows installation_id or tokens) */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <CheckCircle2 size={18} style={{ color: '#22c55e' }} aria-hidden="true" />
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>
                    Connected as @{connection.githubUsername}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted-foreground, #A3ACA6)' }}>
                    Status: {connection.syncStatus} · {connection.syncedSolutionsCount} synced
                    {connection.pendingSolutionsCount > 0 ? ` · ${connection.pendingSolutionsCount} pending metadata` : ''}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {activeRepo && (
                  <button
                    type="button"
                    onClick={handleBackfillPastSolved}
                    disabled={backfilling || !online || (backfillInfo !== null && backfillInfo.remaining === 0)}
                    style={{
                      ...(backfillInfo && backfillInfo.remaining > 0 ? primaryBtnStyle : secondaryBtnStyle),
                      opacity: backfilling || !online || (backfillInfo !== null && backfillInfo.remaining === 0) ? 0.65 : 1,
                    }}
                  >
                    {backfilling ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <GitBranch size={14} aria-hidden="true" />
                    )}
                    {backfilling
                      ? backfillProgress || 'Syncing past...'
                      : backfillInfo && backfillInfo.remaining > 0
                      ? `Push Past Solved (${backfillInfo.remaining})`
                      : backfillInfo && backfillInfo.totalAcceptedUnique > 0
                      ? `All Solved Synced (${backfillInfo.alreadySynced})`
                      : 'Push Past Solved'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={loadRepositories}
                  disabled={loadingRepos || !online}
                  style={{ ...secondaryBtnStyle, opacity: loadingRepos || !online ? 0.6 : 1 }}
                >
                  {loadingRepos ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
                  {activeRepo ? 'Change Repository' : 'Select Repository'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowDisconnectModal(true)}
                  disabled={disconnecting}
                  style={{
                    ...secondaryBtnStyle,
                    color: '#ef4444',
                    borderColor: 'rgba(239, 68, 68, 0.35)',
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Disconnect
                </button>
              </div>
            </div>

            {/* Active Repository Card */}
            {activeRepo ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  background: 'var(--secondary, #202422)',
                  border: '1px solid var(--border, #2A302C)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '14px', fontWeight: 700 }}>{activeRepo.fullName}</span>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: '999px',
                        background: activeRepo.isPrivate ? 'rgba(34, 197, 94, 0.14)' : 'rgba(245, 158, 11, 0.14)',
                        color: activeRepo.isPrivate ? '#22c55e' : '#f59e0b',
                      }}
                    >
                      {activeRepo.isPrivate ? <Lock size={11} aria-hidden="true" /> : <Globe size={11} aria-hidden="true" />}
                      {activeRepo.isPrivate ? 'Private' : 'Public'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px', color: 'var(--muted-foreground, #A3ACA6)', flexWrap: 'wrap' }}>
                    <span>Owner: {activeRepo.owner}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <GitBranch size={12} aria-hidden="true" />
                      {activeRepo.defaultBranch}
                    </span>
                    {activeRepo.lastSyncAt && <span>Last sync: {new Date(activeRepo.lastSyncAt).toLocaleString()}</span>}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  {activeRepo.publicRepoWarningPending && (
                    <span style={{ fontSize: '12px', color: '#f59e0b', fontWeight: 600 }}>
                      Visibility changed to Public — review privacy
                    </span>
                  )}
                  {activeRepoUrl && (
                    <a
                      href={activeRepoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={secondaryBtnStyle}
                    >
                      View Repository
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ fontSize: '13px', color: 'var(--muted-foreground, #A3ACA6)' }}>
                No repository selected yet. Click <strong>Select Repository</strong> (private repository recommended).
              </div>
            )}

            {/* Repository Selection List */}
            {repoError && (
              <div role="alert" style={{ fontSize: '13px', color: '#ef4444' }}>
                {repoError}
              </div>
            )}

            {reposLoaded && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted-foreground, #A3ACA6)' }}>
                    Authorized Repositories ({repos.length}) — Private repositories are recommended
                  </span>
                  <a
                    href="https://github.com/new?name=debuggerzz-solutions&visibility=private&description=My+Debuggerzz+DSA+Solutions"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontSize: '12px', color: '#22c55e', display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none' }}
                  >
                    Create Private Repo <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </div>

                {repos.length === 0 ? (
                  <div style={{ fontSize: '13px', color: 'var(--muted-foreground, #A3ACA6)', padding: '12px', borderRadius: '8px', background: 'var(--secondary, #202422)' }}>
                    No repositories are granted to the Debuggerzz GitHub App yet. Create a private repository on GitHub, grant access to it, and refresh this list.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto', scrollbarWidth: 'none' }}>
                    {repos.map((repo) => {
                      const isCurrent = activeRepo?.repoId === repo.id;
                      const isBusy = selectingRepoId === repo.id;
                      const disabled = isBusy || repo.archived || repo.permissions.push === false || !online;
                      return (
                        <div
                          key={repo.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            border: isCurrent ? '1px solid #16a34a' : '1px solid var(--border, #2A302C)',
                            background: 'var(--secondary, #202422)',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '13px', fontWeight: 600 }}>{repo.fullName}</span>
                              <span style={{ fontSize: '11px', color: repo.isPrivate ? '#22c55e' : '#f59e0b' }}>
                                {repo.isPrivate ? 'Private (Recommended)' : 'Public'}
                              </span>
                              {repo.archived && <span style={{ fontSize: '11px', color: '#ef4444' }}>Archived</span>}
                            </div>
                            <span style={{ fontSize: '11px', color: 'var(--muted-foreground, #A3ACA6)' }}>
                              Branch: {repo.defaultBranch}
                              {repo.permissions.push === false ? ' · Read-only' : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectRepoClick(repo)}
                            disabled={disabled}
                            style={isCurrent ? { ...primaryBtnStyle, opacity: disabled ? 0.6 : 1 } : { ...secondaryBtnStyle, opacity: disabled ? 0.6 : 1 }}
                          >
                            {isBusy ? 'Saving...' : isCurrent ? 'Selected' : 'Select'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Public Repository Privacy Confirmation Dialog */}
      {publicWarningRepo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="public-repo-warning-title"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1000,
          }}
        >
          <div style={{ ...surfaceStyle, maxWidth: '460px', width: '100%' }}>
            <h3 id="public-repo-warning-title" style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={18} style={{ color: '#f59e0b' }} aria-hidden="true" />
              Public Repository Privacy Warning
            </h3>
            <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--muted-foreground, #A3ACA6)', lineHeight: 1.55 }}>
              <strong>{publicWarningRepo.fullName}</strong> is a <strong>public</strong> repository. Anyone on the internet can view every solution you push here.
              A private repository is recommended for coding practice.
            </p>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '13px', cursor: 'pointer', marginBottom: '16px' }}>
              <input
                type="checkbox"
                checked={publicAckChecked}
                onChange={(e) => setPublicAckChecked(e.target.checked)}
                style={{ marginTop: '3px' }}
              />
              <span>I understand that pushed solutions will be publicly visible on GitHub.</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  setPublicWarningRepo(null);
                  setPublicAckChecked(false);
                }}
                style={secondaryBtnStyle}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!publicAckChecked || selectingRepoId === publicWarningRepo.id}
                onClick={() => commitRepoSelection(publicWarningRepo, true)}
                style={{ ...primaryBtnStyle, opacity: !publicAckChecked ? 0.5 : 1 }}
              >
                {selectingRepoId === publicWarningRepo.id ? 'Saving...' : 'Use Public Repository'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Disconnect Confirmation Dialog */}
      {showDisconnectModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="disconnect-github-title"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1000,
          }}
        >
          <div style={{ ...surfaceStyle, maxWidth: '460px', width: '100%' }}>
            <h3 id="disconnect-github-title" style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 700 }}>
              Disconnect GitHub?
            </h3>
            <p style={{ margin: '0 0 10px 0', fontSize: '13px', color: 'var(--muted-foreground, #A3ACA6)', lineHeight: 1.55 }}>
              Previously synchronized solutions stay untouched in your GitHub repository.
            </p>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'var(--secondary, #202422)',
                border: '1px solid var(--border, #2A302C)',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              <strong>Local pending solutions on this device: {outbox.unsyncedTotal}</strong>
              <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--muted-foreground, #A3ACA6)' }}>
                Pending solutions are stored locally in this browser/device and are not yet safely stored on GitHub.
                Disconnecting will <strong>not</strong> delete them.
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setShowDisconnectModal(false)} style={secondaryBtnStyle}>
                Cancel
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={handleDisconnect}
                style={{
                  ...secondaryBtnStyle,
                  background: '#dc2626',
                  borderColor: '#dc2626',
                  color: '#ffffff',
                }}
              >
                {disconnecting ? 'Disconnecting...' : 'Disconnect GitHub'}
              </button>
            </div>
          </div>
        </div>
      )}
      <GitHubOnboardingGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        progress={onboardingProgress}
        connection={connection}
        online={online}
        insideSettings
        onOpenRepoSelector={loadRepositories}
      />
    </section>
  );
}
