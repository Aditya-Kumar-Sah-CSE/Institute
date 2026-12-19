'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import ProgressBarMascot from './ProgressBarMascot';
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

  const uid = useId().replace(/:/g, '');
  const showMascot = showLabel && size !== 'sm';

  const [displayProgress, setDisplayProgress] = useState(0);
  const [isRunning, setIsRunning] = useState(true);
  const [isActive, setIsActive] = useState(false);
  const [isMascotHovered, setIsMascotHovered] = useState(false);
  const [isCelebrating, setIsCelebrating] = useState(false);
  const [pulseSeq, setPulseSeq] = useState(0);
  const celebrateTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setIsRunning(true);
    const rafId = window.requestAnimationFrame(() => {
      setDisplayProgress(targetProgress);
    });
    const runDoneTimer = window.setTimeout(() => {
      setIsRunning(false);
    }, 1150);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(runDoneTimer);
    };
  }, [targetProgress]);

  useEffect(() => {
    return () => {
      if (celebrateTimerRef.current) {
        window.clearTimeout(celebrateTimerRef.current);
      }
    };
  }, []);

  const handleInteractivePulse = () => {
    setIsActive(true);
    setIsCelebrating(true);
    setPulseSeq((prev) => prev + 1);
    if (celebrateTimerRef.current) {
      window.clearTimeout(celebrateTimerRef.current);
    }
    celebrateTimerRef.current = window.setTimeout(() => {
      setIsCelebrating(false);
    }, 1500);
  };

  const roundedPercent = Math.round(targetProgress * 10) / 10;
  const mascotMood =
    isCelebrating || isMaxLevel
      ? 'celebrating'
      : isRunning
      ? 'running'
      : 'dancing';

  return (
    <div
      className={`xp-bar-container xp-bar-${size} ${showMascot ? 'xp-bar-has-mascot' : ''} ${isActive ? 'xp-bar-active' : ''} ${className}`}
      onMouseEnter={() => setIsActive(true)}
      onMouseLeave={() => {
        setIsActive(false);
        setIsMascotHovered(false);
      }}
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
        {/* Interactive floating callout pill above the mascot */}
        {showLabel && (
          <div className="xp-bar-pos-rail" style={{ transform: `translate3d(${Math.min(82, Math.max(18, displayProgress))}%, 0, 0)` }}>
            <div className={`xp-bar-tooltip ${isMascotHovered ? 'xp-bar-tooltip-mascot' : ''}`}>
              {isMascotHovered
                ? 'Hii! I am Mascot 👋'
                : isMaxLevel
                ? `Max Level • ${safeXP.toLocaleString('en-US')} XP`
                : `${roundedPercent}% • ${remainingXP.toLocaleString('en-US')} XP to ${nextLevelLabel}`}
            </div>
          </div>
        )}

        {/* Running / Dancing / Celebrating 2x Mascot riding the progress tip */}
        {showMascot && (
          <div className="xp-bar-pos-rail" style={{ transform: `translate3d(${Math.min(93, Math.max(7, displayProgress))}%, 0, 0)` }}>
            <div
              className={`xp-bar-mascot xp-mascot-${mascotMood}`}
              onMouseEnter={() => setIsMascotHovered(true)}
            onMouseLeave={() => setIsMascotHovered(false)}
            onTouchStart={() => setIsMascotHovered(true)}
            onClick={(e) => {
              e.stopPropagation();
              setIsMascotHovered(true);
              handleInteractivePulse();
            }}
            role="button"
            tabIndex={0}
            aria-label="Hii! I am Mascot"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsMascotHovered(true);
                handleInteractivePulse();
              }
            }}
          >
            {(mascotMood === 'celebrating' || isActive) && (
              <span className="xp-mascot-confetti-spark">✨</span>
            )}
            <svg viewBox="0 0 140 136" className="xp-mascot-svg">
              <defs>
                <linearGradient id={`xpBody-${uid}`} x1="0%" y1="0%" x2="10%" y2="100%">
                  <stop offset="0%" stopColor="#85796f" />
                  <stop offset="65%" stopColor="#6c6158" />
                  <stop offset="100%" stopColor="#584e47" />
                </linearGradient>
                <linearGradient id={`xpBelly-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#f5ecdc" />
                  <stop offset="100%" stopColor="#e6d6bc" />
                </linearGradient>
                <linearGradient id={`xpLeaf-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#7ecb89" />
                  <stop offset="100%" stopColor="#4c995b" />
                </linearGradient>
              </defs>

              <ellipse cx="70" cy="126" rx="34" ry="5" fill="rgba(0, 0, 0, 0.25)" />
              <ellipse className="xp-mascot-foot-l" cx="47" cy="119" rx="11" ry="6" fill="#efe2cc" stroke="#3b332d" strokeWidth="2.4" />
              <ellipse className="xp-mascot-foot-r" cx="93" cy="119" rx="11" ry="6" fill="#efe2cc" stroke="#3b332d" strokeWidth="2.4" />

              <path d="M39 40 C35 22, 41 14, 48 20 C52 24, 54 31, 54 36 Z" fill={`url(#xpBody-${uid})`} stroke="#3b332d" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M101 40 C105 22, 99 14, 92 20 C88 24, 86 31, 86 36 Z" fill={`url(#xpBody-${uid})`} stroke="#3b332d" strokeWidth="2.5" strokeLinejoin="round" />

              <g className="xp-mascot-leaf">
                <path d="M70 28 C70 28, 66 13, 81 9 C84 22, 75 28, 70 28 Z" fill={`url(#xpLeaf-${uid})`} stroke="#354b38" strokeWidth="2" strokeLinejoin="round" />
                <path d="M70 27 L77 14" stroke="#354b38" strokeWidth="1.4" strokeLinecap="round" />
              </g>

              <g className="xp-mascot-arm-l">
                <path d="M27 72 C15 62, 14 78, 25 88 C29 90, 33 86, 33 82" fill="#6a5f56" stroke="#3b332d" strokeWidth="2.4" strokeLinecap="round" />
              </g>
              <g className="xp-mascot-arm-r">
                <path d="M111 66 C121 54, 129 57, 124 69 C120 76, 114 78, 110 77" fill="#73675e" stroke="#3b332d" strokeWidth="2.4" strokeLinecap="round" />
              </g>

              <path d="M70 28 C44 28, 25 52, 25 84 C25 110, 42 121, 70 121 C98 121, 115 110, 115 84 C115 52, 96 28, 70 28 Z" fill={`url(#xpBody-${uid})`} stroke="#3b332d" strokeWidth="2.6" />
              <ellipse cx="70" cy="91" rx="32" ry="26" fill={`url(#xpBelly-${uid})`} stroke="#5c4f44" strokeWidth="1.6" />

              <g fill="none" stroke="#5b5046" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M52 79 L56 75 L60 79" />
                <path d="M66 77 L70 73 L74 77" />
                <path d="M80 79 L84 75 L88 79" />
                <path d="M59 89 L63 85 L67 89" />
                <path d="M73 89 L77 85 L81 89" />
              </g>

              <g stroke="#3b332d" strokeWidth="1.6" strokeLinecap="round" opacity="0.85">
                <line x1="19" y1="59" x2="36" y2="61" />
                <line x1="17" y1="65" x2="35" y2="65" />
                <line x1="20" y1="71" x2="36" y2="69" />
                <line x1="104" y1="61" x2="121" y2="59" />
                <line x1="105" y1="65" x2="123" y2="65" />
                <line x1="104" y1="69" x2="120" y2="71" />
              </g>

              <ellipse cx="42" cy="64" rx="5.5" ry="3.2" fill="#e09a8b" opacity="0.6" />
              <ellipse cx="98" cy="64" rx="5.5" ry="3.2" fill="#e09a8b" opacity="0.6" />

              <circle cx="52" cy="52" r="8.6" fill="#ffffff" stroke="#3b332d" strokeWidth="2.1" />
              <circle cx="53.5" cy="51.5" r="4.6" fill="#2d241e" />
              <circle cx="51.5" cy="49.8" r="1.6" fill="#ffffff" />

              <circle cx="88" cy="52" r="8.6" fill="#ffffff" stroke="#3b332d" strokeWidth="2.1" />
              <circle cx="89.5" cy="51.5" r="4.6" fill="#2d241e" />
              <circle cx="87.5" cy="49.8" r="1.6" fill="#ffffff" />

              <ellipse cx="70" cy="58.5" rx="3.4" ry="2.1" fill="#3b332d" />
              <path
                d={mascotMood === 'celebrating' ? 'M64 62 Q70 69 76 62' : 'M66.5 63 C68 65, 72 65, 73.5 63'}
                fill="none"
                stroke="#3b332d"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            </div>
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

        <div className="xp-bar-fill-clip">
          <div
            className="xp-bar-fill"
            style={{ transform: `translate3d(-${100 - Math.max(2, displayProgress)}%, 0, 0)` }}
          >
            <div className="xp-bar-glow" />
            <div className="xp-bar-shimmer" />
            {pulseSeq > 0 && <div key={pulseSeq} className="xp-bar-surge" />}
          </div>
        </div>
        {displayProgress > 1 && showMascot && (
          <div className="xp-bar-pos-rail" style={{ transform: `translate3d(${displayProgress}%, 0, 0)` }}>
            <span className="xp-bar-tip" aria-hidden="true" />
          </div>
        )}
        {!showMascot && <ProgressBarMascot percent={displayProgress} size="xs" />}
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
