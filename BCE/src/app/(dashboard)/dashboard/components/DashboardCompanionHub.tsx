'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  BarChart3,
  BellRing,
  Code2,
  Sparkles,
  Swords,
  Terminal,
  Trophy,
  User,
} from 'lucide-react';

interface DashboardCompanionHubProps {
  activePollsCount: number;
  noticesCount: number;
}

type HoveredItem =
  | 'polls'
  | 'notices'
  | 'leaderboard'
  | 'battle'
  | 'compiler'
  | 'profile'
  | 'coding-profile'
  | null;

const QUICK_LINKS: {
  id: Exclude<HoveredItem, 'polls' | 'notices' | null>;
  label: string;
  href: string;
  tone: 'gold' | 'violet' | 'sky' | 'rose' | 'teal';
  Icon: React.ElementType;
}[] = [
  { id: 'leaderboard', label: 'Leaderboard', href: '/leaderboard', tone: 'gold', Icon: Trophy },
  { id: 'battle', label: 'Join Battle', href: '/code-arena', tone: 'violet', Icon: Swords },
  { id: 'compiler', label: 'Compiler', href: '/code-arena/compiler', tone: 'sky', Icon: Terminal },
  { id: 'profile', label: 'Profile', href: '/profile', tone: 'rose', Icon: User },
  { id: 'coding-profile', label: 'Coding Profile', href: '/code-arena/profile', tone: 'teal', Icon: Code2 },
];

export default function DashboardCompanionHub({
  activePollsCount,
  noticesCount,
}: DashboardCompanionHubProps) {
  const mascotRef = useRef<SVGSVGElement | null>(null);
  const leftPupilRef = useRef<SVGGElement | null>(null);
  const rightPupilRef = useRef<SVGGElement | null>(null);
  const headTiltRef = useRef<SVGGElement | null>(null);
  const targetOffsetRef = useRef({ x: 0, y: 0 });
  const currentOffsetRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);

  const [isHovered, setIsHovered] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [hoveredTile, setHoveredTile] = useState<HoveredItem>(null);

  // Periodic natural blink
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let blinkTimeout: number | undefined;
    const interval = window.setInterval(() => {
      setIsBlinking(true);
      blinkTimeout = window.setTimeout(() => setIsBlinking(false), 145);
    }, 4200);

    return () => {
      window.clearInterval(interval);
      if (blinkTimeout) window.clearTimeout(blinkTimeout);
    };
  }, []);

  // Smooth zero-rerender eye tracking via requestAnimationFrame
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const applyTransforms = (x: number, y: number) => {
      const eyeTransform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
      if (leftPupilRef.current) leftPupilRef.current.style.transform = eyeTransform;
      if (rightPupilRef.current) rightPupilRef.current.style.transform = eyeTransform;
      if (headTiltRef.current) {
        headTiltRef.current.style.transform = `translate(${(x * 0.25).toFixed(2)}px, ${(y * 0.18).toFixed(2)}px)`;
      }
    };

    const tick = () => {
      const cur = currentOffsetRef.current;
      const tgt = targetOffsetRef.current;
      const dx = tgt.x - cur.x;
      const dy = tgt.y - cur.y;

      if (Math.abs(dx) > 0.02 || Math.abs(dy) > 0.02) {
        cur.x += dx * 0.18;
        cur.y += dy * 0.18;
        applyTransforms(cur.x, cur.y);
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        cur.x = tgt.x;
        cur.y = tgt.y;
        applyTransforms(cur.x, cur.y);
        rafRef.current = null;
      }
    };

    const startTick = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (e: PointerEvent | MouseEvent) => {
      const svg = mascotRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      // Face center sits roughly at 50% width, 42% height
      const faceX = rect.left + rect.width * 0.5;
      const faceY = rect.top + rect.height * 0.42;

      const deltaX = e.clientX - faceX;
      const deltaY = e.clientY - faceY;
      const dist = Math.hypot(deltaX, deltaY);
      const maxOffset = 4.1;
      const scale = dist > 0 ? Math.min(1, dist / 160) : 0;
      const nx = dist > 0 ? (deltaX / dist) * maxOffset * scale : 0;
      const ny = dist > 0 ? (deltaY / dist) * maxOffset * scale : 0;

      targetOffsetRef.current = { x: nx, y: ny };
      startTick();
    };

    const handlePointerLeave = () => {
      targetOffsetRef.current = { x: 0, y: 0 };
      startTick();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const totalUpdates = activePollsCount + noticesCount;
  const moodLine =
    hoveredTile === 'polls'
      ? 'Jump into active polls!'
      : hoveredTile === 'notices'
      ? 'Check latest notices!'
      : hoveredTile === 'leaderboard'
      ? 'Check your rank 🏆'
      : hoveredTile === 'battle'
      ? 'Ready to duel? ⚔️'
      : hoveredTile === 'compiler'
      ? 'Open Cloud IDE 💻'
      : hoveredTile === 'profile'
      ? 'View your profile ✨'
      : hoveredTile === 'coding-profile'
      ? 'Inspect coding stats ⚡'
      : isHovered
      ? 'Hii! Ready to learn? ✨'
      : totalUpdates > 0
      ? `${totalUpdates} live update${totalUpdates === 1 ? '' : 's'} waiting`
      : 'All caught up ✨';

  return (
    <section className="companion-hub-wrapper" aria-label="Activity Updates & Mascot">
      <div className="companion-floating-stage">
        {/* Left: Compact 4rem x 2rem Floating Active Polls Pill */}
        <Link
          href="/polls"
          className="companion-mini-pill companion-mini-pill--polls"
          title="View all active global & course polls"
          aria-label={`Active Polls: ${activePollsCount}. Click to view all polls.`}
          onMouseEnter={() => setHoveredTile('polls')}
          onMouseLeave={() => setHoveredTile(null)}
        >
          {activePollsCount > 0 && <span className="companion-live-dot" aria-hidden="true" />}
          <BarChart3 size={13} />
          <span className="companion-mini-label">Polls</span>
          <span className="companion-mini-count">{activePollsCount}</span>
          <ArrowUpRight size={12} className="companion-mini-arrow" />
        </Link>

        {/* Center: Lightweight 2D Cozy Forest Spirit Mascot with Mouse Eye Tracking */}
        <div
          className={`companion-mascot-stage ${isHovered ? 'is-hovered' : ''}`}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          <div className="companion-speech-pill">
            <Sparkles size={11} />
            <span>{moodLine}</span>
          </div>

          <svg
            ref={mascotRef}
            viewBox="0 0 140 136"
            className="companion-mascot-svg"
            role="img"
            aria-label="Cozy study companion watching your cursor"
          >
            <defs>
              <linearGradient id="spiritBodyGrad" x1="0%" y1="0%" x2="10%" y2="100%">
                <stop offset="0%" stopColor="#85796f" />
                <stop offset="65%" stopColor="#6c6158" />
                <stop offset="100%" stopColor="#584e47" />
              </linearGradient>
              <linearGradient id="spiritBellyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#f5ecdc" />
                <stop offset="100%" stopColor="#e6d6bc" />
              </linearGradient>
              <linearGradient id="spiritLeafGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7ecb89" />
                <stop offset="100%" stopColor="#4c995b" />
              </linearGradient>
            </defs>

            {/* Ambient ground shadow */}
            <ellipse cx="70" cy="126" rx="38" ry="6" fill="rgba(0, 0, 0, 0.28)" />

            {/* Sparkles */}
            <path
              d="M116 98 L118 103 L123 105 L118 107 L116 112 L114 107 L109 105 L114 103 Z"
              fill="#fde68a"
              stroke="#5c4d3c"
              strokeWidth="1"
              className="companion-sparkle"
            />
            <circle cx="24" cy="36" r="2.2" fill="#a5f3fc" className="companion-sparkle-dot" />

            {/* Feet */}
            <ellipse cx="47" cy="119" rx="11" ry="6" fill="#efe2cc" stroke="#3b332d" strokeWidth="2.4" />
            <ellipse cx="93" cy="119" rx="11" ry="6" fill="#efe2cc" stroke="#3b332d" strokeWidth="2.4" />

            {/* Left Ear & Right Ear */}
            <path
              d="M39 40 C35 22, 41 14, 48 20 C52 24, 54 31, 54 36 Z"
              fill="url(#spiritBodyGrad)"
              stroke="#3b332d"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d="M101 40 C105 22, 99 14, 92 20 C88 24, 86 31, 86 36 Z"
              fill="url(#spiritBodyGrad)"
              stroke="#3b332d"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />

            {/* Leaf perched on head */}
            <g className="companion-leaf-group">
              <path
                d="M70 28 C70 28, 66 13, 81 9 C84 22, 75 28, 70 28 Z"
                fill="url(#spiritLeafGrad)"
                stroke="#354b38"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M70 27 L77 14" stroke="#354b38" strokeWidth="1.4" strokeLinecap="round" />
            </g>

            {/* Left Arm (resting) */}
            <path
              d="M27 72 C17 78, 17 92, 27 92 C31 92, 33 88, 33 83"
              fill="#6a5f56"
              stroke="#3b332d"
              strokeWidth="2.4"
              strokeLinecap="round"
            />

            {/* Right Arm (waving) */}
            <g className="companion-wave-arm">
              <path
                d="M111 66 C121 56, 128 58, 124 69 C120 76, 114 78, 110 77"
                fill="#73675e"
                stroke="#3b332d"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </g>

            {/* Chubby Spirit Body */}
            <path
              d="M70 28 C44 28, 25 52, 25 84 C25 110, 42 121, 70 121 C98 121, 115 110, 115 84 C115 52, 96 28, 70 28 Z"
              fill="url(#spiritBodyGrad)"
              stroke="#3b332d"
              strokeWidth="2.6"
            />

            {/* Subtle top highlight */}
            <path
              d="M46 37 C56 32, 82 32, 93 38"
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="3"
              strokeLinecap="round"
            />

            {/* Warm Cream Belly */}
            <ellipse
              cx="70"
              cy="91"
              rx="32"
              ry="26"
              fill="url(#spiritBellyGrad)"
              stroke="#5c4f44"
              strokeWidth="1.6"
            />

            {/* Belly Chevrons */}
            <g fill="none" stroke="#5b5046" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M52 79 L56 75 L60 79" />
              <path d="M66 77 L70 73 L74 77" />
              <path d="M80 79 L84 75 L88 79" />
              <path d="M59 89 L63 85 L67 89" />
              <path d="M73 89 L77 85 L81 89" />
            </g>

            {/* Face Group (subtle parallax + mouse-tracking eyes) */}
            <g ref={headTiltRef}>
              {/* Whiskers */}
              <g stroke="#3b332d" strokeWidth="1.6" strokeLinecap="round" opacity="0.85">
                <line x1="19" y1="59" x2="36" y2="61" />
                <line x1="17" y1="65" x2="35" y2="65" />
                <line x1="20" y1="71" x2="36" y2="69" />
                <line x1="104" y1="61" x2="121" y2="59" />
                <line x1="105" y1="65" x2="123" y2="65" />
                <line x1="104" y1="69" x2="120" y2="71" />
              </g>

              {/* Rosy Cheeks */}
              <ellipse cx="42" cy="64" rx="5.5" ry="3.2" fill="#e09a8b" opacity="0.6" />
              <ellipse cx="98" cy="64" rx="5.5" ry="3.2" fill="#e09a8b" opacity="0.6" />

              {/* Left Eye */}
              <g
                style={{
                  transformOrigin: '52px 52px',
                  transform: isBlinking ? 'scaleY(0.1)' : 'scaleY(1)',
                  transition: 'transform 90ms ease',
                }}
              >
                <circle cx="52" cy="52" r="8.6" fill="#ffffff" stroke="#3b332d" strokeWidth="2.1" />
                <g ref={leftPupilRef}>
                  <circle cx="52" cy="52" r="4.6" fill="#2d241e" />
                  <circle cx="50.5" cy="50.3" r="1.6" fill="#ffffff" />
                </g>
              </g>

              {/* Right Eye */}
              <g
                style={{
                  transformOrigin: '88px 52px',
                  transform: isBlinking ? 'scaleY(0.1)' : 'scaleY(1)',
                  transition: 'transform 90ms ease',
                }}
              >
                <circle cx="88" cy="52" r="8.6" fill="#ffffff" stroke="#3b332d" strokeWidth="2.1" />
                <g ref={rightPupilRef}>
                  <circle cx="88" cy="52" r="4.6" fill="#2d241e" />
                  <circle cx="86.5" cy="50.3" r="1.6" fill="#ffffff" />
                </g>
              </g>

              {/* Nose & Cute Mouth */}
              <ellipse cx="70" cy="58.5" rx="3.4" ry="2.1" fill="#3b332d" />
              <path
                d="M66.5 63 C68 64.5, 72 64.5, 73.5 63"
                fill="none"
                stroke="#3b332d"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </g>
          </svg>
        </div>

        {/* Right: Compact 4rem x 2rem Floating Notices Pill */}
        <Link
          href="/notices"
          className="companion-mini-pill companion-mini-pill--notices"
          title="View all global & course notices"
          aria-label={`Notices: ${noticesCount}. Click to view all notices.`}
          onMouseEnter={() => setHoveredTile('notices')}
          onMouseLeave={() => setHoveredTile(null)}
        >
          <BellRing size={13} />
          <span className="companion-mini-label">Notice</span>
          <span className="companion-mini-count">{noticesCount}</span>
          <ArrowUpRight size={12} className="companion-mini-arrow" />
        </Link>
      </div>

      {/* Bottom: Matching Floating Quick-Nav Pills */}
      <div className="companion-quick-links" role="navigation" aria-label="Quick Dashboard Shortcuts">
        {QUICK_LINKS.map(({ id, label, href, tone, Icon }, index) => (
          <Link
            key={id}
            href={href}
            className={`companion-mini-pill companion-mini-pill--${tone}`}
            style={{ animationDelay: `${0.25 * (index + 1)}s` }}
            onMouseEnter={() => setHoveredTile(id)}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <Icon size={13} />
            <span className="companion-mini-label">{label}</span>
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>
        ))}
      </div>
    </section>
  );
}

