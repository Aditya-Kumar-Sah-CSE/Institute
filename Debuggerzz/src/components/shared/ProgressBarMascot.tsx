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
          <linearGradient id={`pb-c-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#166534" />
            <stop offset="100%" stopColor="#0f3f24" />
          </linearGradient>
          <linearGradient id={`pb-h-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#22c55e" />
            <stop offset="100%" stopColor="#15803d" />
          </linearGradient>
        </defs>
        {/* Ears peeking out below beanie */}
        <path d="M39 40 C34 22, 41 14, 49 20 C52 24, 54 31, 54 36 Z" fill={`url(#pb-b-${uid})`} stroke="#3b332d" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M101 40 C106 22, 99 14, 91 20 C88 24, 86 31, 86 36 Z" fill={`url(#pb-b-${uid})`} stroke="#3b332d" strokeWidth="2.6" strokeLinejoin="round" />
        {/* Body */}
        <path d="M70 28 C44 28, 25 52, 25 84 C25 110, 42 121, 70 121 C98 121, 115 110, 115 84 C115 52, 96 28, 70 28 Z" fill={`url(#pb-b-${uid})`} stroke="#3b332d" strokeWidth="3" />
        {/* Belly */}
        <ellipse cx="70" cy="91" rx="32" ry="26" fill={`url(#pb-y-${uid})`} stroke="#5c4f44" strokeWidth="2" />
        {/* Cool Open Winter Parka Coat */}
        <path d="M27 72 C24 92, 27 110, 42 119 L58 119 L55 71 Z" fill={`url(#pb-c-${uid})`} stroke="#0d2b1a" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M113 72 C116 92, 113 110, 98 119 L82 119 L85 71 Z" fill={`url(#pb-c-${uid})`} stroke="#0d2b1a" strokeWidth="2.5" strokeLinejoin="round" />
        {/* White Fur Coat Lapels */}
        <path d="M55 71 L58 119" stroke="#f5f5f4" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M85 71 L82 119" stroke="#f5f5f4" strokeWidth="4.2" strokeLinecap="round" />
        {/* Cozy Scarf */}
        <path d="M40 69 Q70 79 100 69 L98 76 Q70 86 42 76 Z" fill="#dc2626" stroke="#7f1d1d" strokeWidth="2" strokeLinejoin="round" />
        <path d="M81 74 L86 95 L76 94 L74 75 Z" fill="#dc2626" stroke="#7f1d1d" strokeWidth="1.8" strokeLinejoin="round" />
        {/* Winter Beanie Cap + White Trim + Pom-Pom */}
        <path d="M40 36 C44 13, 96 13, 100 36 Z" fill={`url(#pb-h-${uid})`} stroke="#143321" strokeWidth="2.6" strokeLinejoin="round" />
        <rect x="37" y="32" width="66" height="9.5" rx="4.8" fill="#f8fafc" stroke="#334155" strokeWidth="2.2" />
        <circle cx="70" cy="11" r="6.8" fill="#ffffff" stroke="#334155" strokeWidth="2.2" />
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

