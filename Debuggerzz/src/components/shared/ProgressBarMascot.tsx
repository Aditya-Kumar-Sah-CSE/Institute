'use client';

import { useId } from 'react';
import './ProgressBarMascot.css';

interface ProgressBarMascotProps {
  /** Progress 0-100 */
  percent: number;
  /** xs = 16px, sm = 24px */
  size?: 'xs' | 'sm';
}

/**
 * Tiny mascot that sits at the leading edge of any progress bar fill.
 * Parent track element MUST have `position: relative; overflow: visible;`.
 */
export default function ProgressBarMascot({ percent, size = 'xs' }: ProgressBarMascotProps) {
  const uid = useId().replace(/:/g, '');
  const px = size === 'xs' ? 16 : 24;
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <span
      className="pb-mascot-rail"
      style={{ ['--pb-inset' as string]: `${px / 2}px` }}
      aria-hidden="true"
    >
      <span
        className="pb-mascot-slider"
        style={{ transform: `translate3d(${clamped}%, 0, 0)` }}
      >
        <span
          className="pb-mascot"
          style={{ width: px, height: px }}
        >
      <svg viewBox="0 0 140 136" width={px} height={px}>
        <defs>
          <linearGradient id={`pb-b-${uid}`} x1="0%" y1="0%" x2="10%" y2="100%">
            <stop offset="0%" stopColor="#85796f" />
            <stop offset="65%" stopColor="#6c6158" />
            <stop offset="100%" stopColor="#584e47" />
          </linearGradient>
          <linearGradient id={`pb-y-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#f5ecdc" />
            <stop offset="100%" stopColor="#e6d6bc" />
          </linearGradient>
          <linearGradient id={`pb-l-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7ecb89" />
            <stop offset="100%" stopColor="#4c995b" />
          </linearGradient>
        </defs>
        {/* Body */}
        <path d="M70 28 C44 28, 25 52, 25 84 C25 110, 42 121, 70 121 C98 121, 115 110, 115 84 C115 52, 96 28, 70 28 Z" fill={`url(#pb-b-${uid})`} stroke="#3b332d" strokeWidth="3" />
        {/* Belly */}
        <ellipse cx="70" cy="91" rx="32" ry="26" fill={`url(#pb-y-${uid})`} stroke="#5c4f44" strokeWidth="2" />
        {/* Leaf */}
        <path d="M70 28 C70 28, 66 13, 81 9 C84 22, 75 28, 70 28 Z" fill={`url(#pb-l-${uid})`} stroke="#354b38" strokeWidth="2.5" />
        {/* Eyes */}
        <circle cx="52" cy="52" r="9" fill="#ffffff" stroke="#3b332d" strokeWidth="2.5" />
        <circle cx="53.5" cy="51.5" r="5" fill="#2d241e" />
        <circle cx="51.5" cy="49.8" r="1.8" fill="#ffffff" />
        <circle cx="88" cy="52" r="9" fill="#ffffff" stroke="#3b332d" strokeWidth="2.5" />
        <circle cx="89.5" cy="51.5" r="5" fill="#2d241e" />
        <circle cx="87.5" cy="49.8" r="1.8" fill="#ffffff" />
        {/* Nose */}
        <ellipse cx="70" cy="58.5" rx="3.4" ry="2.1" fill="#3b332d" />
        {/* Smile */}
        <path d="M66.5 63 C68 65, 72 65, 73.5 63" fill="none" stroke="#3b332d" strokeWidth="2" strokeLinecap="round" />
      </svg>
        </span>
      </span>
    </span>
  );
}

