'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  X,
} from 'lucide-react';
import {
  GITHUB_CREATE_PRIVATE_REPO_URL,
  GITHUB_GUIDE_SECTIONS,
  GITHUB_INSTALL_HREF,
  GITHUB_SETTINGS_HREF,
  type GitHubOnboardingProgress,
} from '../onboarding';
import type { GitHubConnectionStatusResponse } from '../client-service';
import './GitHubOnboarding.css';

export interface GitHubOnboardingGuideModalProps {
  open: boolean;
  onClose: () => void;
  progress: GitHubOnboardingProgress;
  connection: GitHubConnectionStatusResponse | null;
  online: boolean;
  insideSettings?: boolean;
  onOpenRepoSelector?: () => void;
}

export default function GitHubOnboardingGuideModal({
  open,
  onClose,
  progress,
  connection,
  online,
  insideSettings = false,
  onOpenRepoSelector,
}: GitHubOnboardingGuideModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  // Jump straight to the student's current unfinished step when opened.
  useEffect(() => {
    if (!open) return;
    if (progress.stage === 'disconnected') setActiveIndex(1);
    else if (progress.stage === 'needs_repo') setActiveIndex(3);
    else if (progress.stage === 'needs_solve') setActiveIndex(4);
    else if (progress.stage === 'needs_sync') setActiveIndex(5);
    else setActiveIndex(0);
  }, [open, progress.stage]);

  // Lock background scroll & close on Escape while modal is open.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const section = GITHUB_GUIDE_SECTIONS[activeIndex] ?? GITHUB_GUIDE_SECTIONS[0];
  const isFirst = activeIndex === 0;
  const isLast = activeIndex === GITHUB_GUIDE_SECTIONS.length - 1;
  const connected = Boolean(connection?.connected);
  const activeRepo = connection?.activeRepository ?? null;

  const renderStepAction = () => {
    if (section.id === 'authorize-app') {
      if (connected) {
        return (
          <span className="gh-onboard-badge is-success">
            <CheckCircle2 size={12} aria-hidden="true" />
            Connected as @{connection?.githubUsername}
          </span>
        );
      }
      return (
        <a
          href={GITHUB_INSTALL_HREF}
          className="gh-onboard-btn-primary"
          aria-disabled={!online}
          style={!online ? { opacity: 0.6, pointerEvents: 'none' } : undefined}
        >
          <GitBranch size={14} aria-hidden="true" />
          Connect GitHub
        </a>
      );
    }

    if (section.id === 'create-private-repo') {
      return (
        <a
          href={GITHUB_CREATE_PRIVATE_REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="gh-onboard-btn-primary"
        >
          Create Private Repo <ExternalLink size={13} aria-hidden="true" />
        </a>
      );
    }

    if (section.id === 'select-repo') {
      if (insideSettings && connected && onOpenRepoSelector) {
        return (
          <button
            type="button"
            className="gh-onboard-btn-primary"
            onClick={() => {
              onClose();
              onOpenRepoSelector();
            }}
            disabled={!online}
            style={!online ? { opacity: 0.6 } : undefined}
          >
            {activeRepo ? 'Change Repository' : 'Select Repository'}
          </button>
        );
      }
      return (
        <Link href={`${GITHUB_SETTINGS_HREF}#github-storage-heading`} className="gh-onboard-btn-primary" onClick={onClose}>
          Open Repository Settings <ArrowRight size={13} aria-hidden="true" />
        </Link>
      );
    }

    if (section.id === 'auto-sync') {
      return (
        <>
          <Link href="/code-arena/sheets" className="gh-onboard-btn-primary" onClick={onClose}>
            Browse Coding Sheets <ArrowRight size={13} aria-hidden="true" />
          </Link>
          {progress.repoUrl && (
            <a
              href={progress.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="gh-onboard-btn-secondary"
            >
              View Repository <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </>
      );
    }

    if (section.id === 'status-retry') {
      return insideSettings ? (
        <button type="button" className="gh-onboard-btn-secondary" onClick={onClose}>
          Back to Sync Panel
        </button>
      ) : (
        <Link href={`${GITHUB_SETTINGS_HREF}#github-storage-heading`} className="gh-onboard-btn-secondary" onClick={onClose}>
          Manage Sync &amp; Retry <ArrowRight size={13} aria-hidden="true" />
        </Link>
      );
    }

    return null;
  };

  return (
    <div
      className="gh-guide-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gh-guide-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="gh-guide-dialog">
        <div className="gh-guide-header">
          <div>
            <h2 id="gh-guide-modal-title" className="gh-guide-title">
              GitHub Solution Storage Setup Guide
            </h2>
            <p className="gh-guide-subtitle">
              {progress.completedCount}/4 steps completed · Minimum-permission GitHub App integration
            </p>
          </div>
          <button
            type="button"
            className="gh-onboard-dismiss"
            aria-label="Close setup guide"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="gh-guide-body">
          {/* Live 4-step progress strip */}
          <ol className="gh-onboard-steps" aria-label="GitHub setup progress">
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

          {/* 6-section interactive step tabs */}
          <div className="gh-guide-tabs" role="tablist" aria-label="Guide topics">
            {GITHUB_GUIDE_SECTIONS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                className={`gh-guide-tab${idx === activeIndex ? ' is-active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              >
                {item.stepNumber}. {item.title.split(' ').slice(0, 2).join(' ')}
              </button>
            ))}
          </div>

          <div className="gh-guide-panel" role="tabpanel">
            <h3 className="gh-guide-panel-title">
              Step {section.stepNumber}: {section.title}
            </h3>
            <p className="gh-guide-panel-summary">{section.summary}</p>
            <ul className="gh-guide-points">
              {section.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            {section.note && <div className="gh-guide-note">{section.note}</div>}
            <div className="gh-guide-cta-row">{renderStepAction()}</div>
          </div>
        </div>

        <div className="gh-guide-footer">
          <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
            Topic {activeIndex + 1} of {GITHUB_GUIDE_SECTIONS.length}
          </span>
          <div className="gh-guide-nav">
            <button
              type="button"
              className="gh-onboard-btn-secondary"
              onClick={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
              disabled={isFirst}
              style={isFirst ? { opacity: 0.5, cursor: 'default' } : undefined}
            >
              <ArrowLeft size={13} aria-hidden="true" /> Previous
            </button>
            {isLast ? (
              <button type="button" className="gh-onboard-btn-primary" onClick={onClose}>
                Done
              </button>
            ) : (
              <button
                type="button"
                className="gh-onboard-btn-primary"
                onClick={() => setActiveIndex((prev) => Math.min(GITHUB_GUIDE_SECTIONS.length - 1, prev + 1))}
              >
                Next <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

