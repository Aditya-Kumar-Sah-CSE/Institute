'use client';

import React, { useEffect, useState } from 'react';
import './XPBar.css';
import { getXPProgress, getXPForNextLevel } from '@/lib/utils';

interface XPBarProps {
  xp?: number;
  showLabel?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export default function XPBar({ xp = 0, showLabel = true, size = 'md', className = '' }: XPBarProps) {
  const safeXP = typeof xp === 'number' && !isNaN(xp) ? Math.max(0, xp) : 0;
  const targetProgress = Math.max(0, Math.min(100, getXPProgress(safeXP)));
  const { current, next, label } = getXPForNextLevel(safeXP);
  const isMaxLevel = next >= 9999999;
  const nextLevelLabel = isMaxLevel ? 'MAX' : getXPForNextLevel(next).label;
  const remainingXP = Math.max(0, next - safeXP);

  const [displayProgress, setDisplayProgress] = useState(0);
  const [isActive, setIsActive] = useState(false);
  const [pulseSeq, setPulseSeq] = useState(0);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      setDisplayProgress(targetProgress);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [targetProgress]);

  const handleInteractivePulse = () => {
    setIsActive(true);
    setPulseSeq((prev) => prev + 1);
  };

  const roundedPercent = Math.round(targetProgress * 10) / 10;

  return (
    <div
      className={`xp-bar-container xp-bar-${size} ${isActive ? 'xp-bar-active' : ''} ${className}`}
      onMouseEnter={() => setIsActive(true)}
      onMouseLeave={() => setIsActive(false)}
    >
      {showLabel && (
        <div className="xp-bar-labels">
          <div className="xp-bar-level-group">
            <span className="xp-bar-level-pill">
              <span className="xp-bar-bolt" aria-hidden="true">⚡</span>
              {label}
            </span>
            <span className="xp-bar-percent-chip">{roundedPercent}%</span>
          </div>
          <span suppressHydrationWarning className="xp-bar-numbers">
            <strong className="xp-bar-current-num">{safeXP.toLocaleString('en-US')}</strong>
            {' / '}
            {isMaxLevel ? 'MAX' : next.toLocaleString('en-US')} XP
          </span>
        </div>
      )}

      <div
        className={`xp-bar-track ${showLabel ? 'xp-bar-track-interactive' : ''}`}
        onClick={showLabel ? handleInteractivePulse : undefined}
        role={showLabel ? 'progressbar' : undefined}
        aria-valuenow={showLabel ? Math.round(targetProgress) : undefined}
        aria-valuemin={showLabel ? 0 : undefined}
        aria-valuemax={showLabel ? 100 : undefined}
        title={
          showLabel
            ? isMaxLevel
              ? `${label} (${safeXP.toLocaleString('en-US')} XP)`
              : `${roundedPercent}% to ${nextLevelLabel} (${remainingXP.toLocaleString('en-US')} XP left)`
            : undefined
        }
      >
        {/* Interactive floating callout pill above the active tip */}
        {showLabel && (
          <div
            className="xp-bar-tooltip"
            style={{ left: `${Math.min(82, Math.max(18, displayProgress))}%` }}
          >
            {isMaxLevel
              ? `Max Level • ${safeXP.toLocaleString('en-US')} XP`
              : `${roundedPercent}% • ${remainingXP.toLocaleString('en-US')} XP to ${nextLevelLabel}`}
          </div>
        )}

        {/* Milestone checkpoint ticks (25%, 50%, 75%) */}
        {size !== 'sm' && (
          <div className="xp-bar-milestones" aria-hidden="true">
            <span className={`xp-milestone ${displayProgress >= 25 ? 'reached' : ''}`} style={{ left: '25%' }} />
            <span className={`xp-milestone ${displayProgress >= 50 ? 'reached' : ''}`} style={{ left: '50%' }} />
            <span className={`xp-milestone ${displayProgress >= 75 ? 'reached' : ''}`} style={{ left: '75%' }} />
          </div>
        )}

        <div
          className="xp-bar-fill"
          style={{ width: `${displayProgress}%` }}
        >
          <div className="xp-bar-glow" />
          <div className="xp-bar-shimmer" />
          {pulseSeq > 0 && <div key={pulseSeq} className="xp-bar-surge" />}
          {displayProgress > 1 && <span className="xp-bar-tip" aria-hidden="true" />}
        </div>
      </div>

      {showLabel && (
        <div className="xp-bar-footer">
          <span suppressHydrationWarning className="xp-bar-tier-range">
            {isMaxLevel
              ? `Summit Tier (${current.toLocaleString('en-US')}+ XP)`
              : `${label} → ${nextLevelLabel}`}
          </span>
          {!isMaxLevel && (
            <span suppressHydrationWarning className="xp-bar-remaining">
              {remainingXP.toLocaleString('en-US')} XP to next level
            </span>
          )}
        </div>
      )}
    </div>
  );
}
