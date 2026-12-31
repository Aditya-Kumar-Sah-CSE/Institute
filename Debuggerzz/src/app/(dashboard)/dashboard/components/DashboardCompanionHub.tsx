'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Award,
  BarChart3,
  Bell,
  BellRing,
  Code2,
  Flame,
  Sparkles,
  Swords,
  Terminal,
  Trophy,
  User,
} from 'lucide-react';

function toShortLabel(label: string) {
  return label.length > 6 ? `${label.slice(0, 6).trimEnd()}...` : label;
}

function PillLabel({ label }: { label: string }) {
  return (
    <>
      <span className="companion-mini-label">{label}</span>
      <span className="companion-mini-label-short">{toShortLabel(label)}</span>
    </>
  );
}

interface CompanionBadgeItem {
  id: string;
  name: string;
  icon: string;
  description?: string | null;
}

interface DashboardCompanionHubProps {
  activePollsCount: number;
  noticesCount: number;
  leaderboardRank: number;
  activeBattlesCount: number;
  streakDays: number;
  totalActiveDays: number;
  earnedBadges: CompanionBadgeItem[];
  totalBadgesCount: number;
}

type HoveredItem =
  | 'polls'
  | 'notices'
  | 'leaderboard'
  | 'battle'
  | 'compiler'
  | 'profile'
  | 'coding-profile'
  | 'streak'
  | 'badges'
  | null;

export default function DashboardCompanionHub({
  activePollsCount,
  noticesCount,
  leaderboardRank,
  activeBattlesCount,
  streakDays,
  totalActiveDays,
  earnedBadges,
  totalBadgesCount,
}: DashboardCompanionHubProps) {
  const mascotRef = useRef<SVGSVGElement | null>(null);
  const leftPupilRef = useRef<SVGGElement | null>(null);
  const rightPupilRef = useRef<SVGGElement | null>(null);
  const headTiltRef = useRef<SVGGElement | null>(null);
  const targetOffsetRef = useRef({ x: 0, y: 0 });
  const currentOffsetRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);
  const lastPointerMoveRef = useRef<number>(0);

  const [isHovered, setIsHovered] = useState(false);
  const [isTapped, setIsTapped] = useState(false);
  const [tapMessageIndex, setTapMessageIndex] = useState<number | null>(null);
  const [hoveredTile, setHoveredTile] = useState<HoveredItem>(null);
  const tapTimerRef = useRef<number | null>(null);
  const mascotRectRef = useRef<DOMRect | null>(null);

  // Smooth zero-rerender eye tracking (mouse + touch tap + gentle idle glance on mobile)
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

    const invalidateRect = () => {
      mascotRectRef.current = null;
    };

    const lookAtPoint = (clientX: number, clientY: number) => {
      const svg = mascotRef.current;
      if (!svg) return;
      const rect = mascotRectRef.current ?? (mascotRectRef.current = svg.getBoundingClientRect());
      const faceX = rect.left + rect.width * 0.5;
      const faceY = rect.top + rect.height * 0.42;

      const deltaX = clientX - faceX;
      const deltaY = clientY - faceY;
      const dist = Math.hypot(deltaX, deltaY);
      const maxOffset = 4.1;
      const scale = dist > 0 ? Math.min(1, dist / 160) : 0;
      const nx = dist > 0 ? (deltaX / dist) * maxOffset * scale : 0;
      const ny = dist > 0 ? (deltaY / dist) * maxOffset * scale : 0;

      lastPointerMoveRef.current = Date.now();
      targetOffsetRef.current = { x: nx, y: ny };
      startTick();
    };

    const handlePointerMove = (e: PointerEvent | MouseEvent) => {
      lookAtPoint(e.clientX, e.clientY);
    };

    const handlePointerDown = (e: PointerEvent) => {
      invalidateRect();
      lookAtPoint(e.clientX, e.clientY);
    };

    const handlePointerLeave = () => {
      targetOffsetRef.current = { x: 0, y: 0 };
      startTick();
    };

    // Subtle curious idle eye glances for touch/mobile devices when cursor isn't moving
    const glancePoints = [
      { x: -2.8, y: -0.8 },
      { x: 0, y: 0 },
      { x: 2.8, y: -0.6 },
      { x: 0, y: 1.6 },
      { x: -2.2, y: 1.2 },
      { x: 0, y: 0 },
    ];
    let glanceIdx = 0;
    const idleInterval = window.setInterval(() => {
      if (document.hidden || Date.now() - lastPointerMoveRef.current < 2600) return;
      targetOffsetRef.current = glancePoints[glanceIdx % glancePoints.length];
      glanceIdx += 1;
      startTick();
    }, 2400);

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('resize', invalidateRect, { passive: true });
    window.addEventListener('scroll', invalidateRect, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', invalidateRect);
      window.removeEventListener('scroll', invalidateRect);
      document.removeEventListener('mouseleave', handlePointerLeave);
      window.clearInterval(idleInterval);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  const tapCheers = [
    streakDays > 0 ? `${streakDays}d streak! Keep going 🔥` : 'Start your streak today! 🔥',
    `Rank #${leaderboardRank} on Leaderboard 🏆`,
    activeBattlesCount > 0 ? `${activeBattlesCount} live battle waiting ⚔️` : 'Challenge friends in Battles ⚔️',
    `${earnedBadges.length}/${totalBadgesCount} badges unlocked 🏅`,
    'Tap any pill around me! ✨',
  ];

  const handleMascotTap = () => {
    setIsTapped(false);
    window.requestAnimationFrame(() => setIsTapped(true));
    setTapMessageIndex((prev) => (prev === null ? 0 : (prev + 1) % tapCheers.length));
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      setIsTapped(false);
      setTapMessageIndex(null);
    }, 2400);
  };

  const totalUpdates = activePollsCount + noticesCount;
  const moodLine =
    tapMessageIndex !== null
      ? tapCheers[tapMessageIndex]
      : hoveredTile === 'polls'
      ? 'Jump into active polls!'
      : hoveredTile === 'notices'
      ? 'Check latest notices!'
      : hoveredTile === 'leaderboard'
      ? `You are Rank #${leaderboardRank} 🏆`
      : hoveredTile === 'battle'
      ? activeBattlesCount > 0
        ? `${activeBattlesCount} active battle${activeBattlesCount === 1 ? '' : 's'} live! ⚔️`
        : 'Create or join a battle! ⚔️'
      : hoveredTile === 'compiler'
      ? 'Open Cloud IDE 💻'
      : hoveredTile === 'profile'
      ? 'View your profile ✨'
      : hoveredTile === 'coding-profile'
      ? 'Inspect coding stats ⚡'
      : hoveredTile === 'streak'
      ? `${streakDays} continuous day${streakDays === 1 ? '' : 's'} 🔥`
      : hoveredTile === 'badges'
      ? `${earnedBadges.length}/${totalBadgesCount} badges unlocked 🏅`
      : isHovered
      ? 'Hii! I am Mascot 👋'
      : totalUpdates > 0
      ? `${totalUpdates} live update${totalUpdates === 1 ? '' : 's'} waiting`
      : streakDays > 0
      ? `${streakDays}d continuous streak 🔥`
      : 'Tap me or explore ✨';

  const visibleOrbitBadges = earnedBadges;
  // Repeat earned badges inside each half so even 1-4 earned badges form a continuous cyclic marquee with no blank gap
  const badgeRepeatCount = visibleOrbitBadges.length > 0 ? Math.max(1, Math.ceil(8 / visibleOrbitBadges.length)) : 0;
  const marqueeHalfBadges =
    badgeRepeatCount > 0
      ? Array.from({ length: badgeRepeatCount }, () => visibleOrbitBadges).flat()
      : [];
  const marqueeDurationSec = Math.max(10, marqueeHalfBadges.length * 2.1);

  return (
    <section className="companion-hub-wrapper" aria-label="Activity Hub, Mascot, Streak & Badges">
      <div className="companion-spread-grid">
        {/* TOP ROW: Dedicated Speech Pill (Desktop: text, Mobile: Bell icon + count) */}
        <div className="companion-speech-row">
          <div
            className="companion-speech-pill"
            title={moodLine}
            aria-label={moodLine}
          >
            <Sparkles size={11} className="companion-speech-sparkle" />
            <span className="companion-speech-text">{moodLine}</span>
            <Bell size={14} className="companion-speech-bell" />
            {(activePollsCount + noticesCount + activeBattlesCount) > 0 && (
              <span className="companion-speech-count">
                {activePollsCount + noticesCount + activeBattlesCount}
              </span>
            )}
          </div>
        </div>
        {/* LEFT FLOATING WING */}
        <div className="companion-wing companion-wing--left">
          <Link
            href="/polls"
            className="companion-mini-pill companion-mini-pill--polls companion-float-pos-1"
            title="View all active global & course polls"
            onMouseEnter={() => setHoveredTile('polls')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            {activePollsCount > 0 && <span className="companion-live-dot" aria-hidden="true" />}
            <BarChart3 size={13} />
            <PillLabel label="Polls" />
            <span className="companion-mini-count">{activePollsCount}</span>
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>

          <Link
            href="/leaderboard"
            className="companion-mini-pill companion-mini-pill--gold companion-float-pos-2"
            title={`Your Leaderboard Rank: #${leaderboardRank}`}
            onMouseEnter={() => setHoveredTile('leaderboard')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <Trophy size={13} />
            <PillLabel label="Leaderboard" />
            <span className="companion-mini-count">#{leaderboardRank}</span>
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>

          <Link
            href="/code-arena"
            className="companion-mini-pill companion-mini-pill--violet companion-float-pos-3"
            title="Join active coding battles"
            onMouseEnter={() => setHoveredTile('battle')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            {activeBattlesCount > 0 && <span className="companion-live-dot companion-live-dot--violet" aria-hidden="true" />}
            <Swords size={13} />
            <PillLabel label="Join Battle" />
            <span className="companion-mini-count">{activeBattlesCount}</span>
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>

          <Link
            href="/code-arena/compiler"
            className="companion-mini-pill companion-mini-pill--sky companion-float-pos-4"
            title="Open Cloud Compiler"
            onMouseEnter={() => setHoveredTile('compiler')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <Terminal size={13} />
            <PillLabel label="Compiler" />
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>
        </div>

        {/* CENTER 2X MASCOT + CONTINUOUS STREAK + BADGES AROUND CHARACTER */}
        <div className="companion-center-arena">
          <div
            role="button"
            tabIndex={0}
            aria-label="Tap study companion for reaction"
            className={`companion-mascot-stage ${isHovered ? 'is-hovered' : ''} ${isTapped ? 'is-tapped' : ''}`}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onClick={handleMascotTap}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleMascotTap();
              }
            }}
          >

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
                <linearGradient id="spiritCoatGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#166534" />
                  <stop offset="55%" stopColor="#14532d" />
                  <stop offset="100%" stopColor="#0f3920" />
                </linearGradient>
                <linearGradient id="spiritBeanieGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#22c55e" />
                  <stop offset="100%" stopColor="#15803d" />
                </linearGradient>
                <linearGradient id="spiritScarfGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#b91c1c" />
                  <stop offset="50%" stopColor="#dc2626" />
                  <stop offset="100%" stopColor="#991b1b" />
                </linearGradient>
              </defs>

              <ellipse cx="70" cy="126" rx="38" ry="6" fill="rgba(0, 0, 0, 0.28)" />

              <path
                d="M116 98 L118 103 L123 105 L118 107 L116 112 L114 107 L109 105 L114 103 Z"
                fill="#fde68a"
                stroke="#5c4d3c"
                strokeWidth="1"
                className="companion-sparkle"
              />
              <circle cx="24" cy="36" r="2.2" fill="#f8fafc" className="companion-sparkle-dot" />

              <ellipse cx="47" cy="119" rx="11" ry="6" fill="#efe2cc" stroke="#3b332d" strokeWidth="2.4" />
              <ellipse cx="93" cy="119" rx="11" ry="6" fill="#efe2cc" stroke="#3b332d" strokeWidth="2.4" />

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

              <path
                d="M27 72 C17 78, 17 92, 27 92 C31 92, 33 88, 33 83"
                fill="url(#spiritCoatGrad)"
                stroke="#0d2b1a"
                strokeWidth="2.4"
                strokeLinecap="round"
              />

              <g className="companion-wave-arm">
                <path
                  d="M111 66 C121 56, 128 58, 124 69 C120 76, 114 78, 110 77"
                  fill="url(#spiritCoatGrad)"
                  stroke="#0d2b1a"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                {/* Fluffy sleeve cuff */}
                <path d="M112 67 Q117 65 119 72" fill="none" stroke="#f5f5f4" strokeWidth="2.6" strokeLinecap="round" />
              </g>

              <path
                d="M70 28 C44 28, 25 52, 25 84 C25 110, 42 121, 70 121 C98 121, 115 110, 115 84 C115 52, 96 28, 70 28 Z"
                fill="url(#spiritBodyGrad)"
                stroke="#3b332d"
                strokeWidth="2.6"
              />

              <path
                d="M46 37 C56 32, 82 32, 93 38"
                fill="none"
                stroke="rgba(255,255,255,0.16)"
                strokeWidth="3"
                strokeLinecap="round"
              />

              <ellipse
                cx="70"
                cy="91"
                rx="32"
                ry="26"
                fill="url(#spiritBellyGrad)"
                stroke="#5c4f44"
                strokeWidth="1.6"
              />

              <g fill="none" stroke="#5b5046" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M52 84 L56 80 L60 84" />
                <path d="M66 82 L70 78 L74 82" />
                <path d="M80 84 L84 80 L88 84" />
                <path d="M59 95 L63 91 L67 95" />
                <path d="M73 95 L77 91 L81 95" />
              </g>

              {/* Cool Open Winter Parka Coat (leaves center belly chevron visible) */}
              <g>
                <path
                  d="M27 72 C22 93, 27 111, 43 119 L56 119 C53 103, 52 86, 55 72 Z"
                  fill="url(#spiritCoatGrad)"
                  stroke="#0d2b1a"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />
                <path
                  d="M113 72 C118 93, 113 111, 97 119 L84 119 C87 103, 88 86, 85 72 Z"
                  fill="url(#spiritCoatGrad)"
                  stroke="#0d2b1a"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />
                {/* Shearling white fur trim along front lapels + bottom hem */}
                <path d="M55 73 C52 88, 53 103, 56 118" fill="none" stroke="#f5f5f4" strokeWidth="4.2" strokeLinecap="round" />
                <path d="M85 73 C88 88, 87 103, 84 118" fill="none" stroke="#f5f5f4" strokeWidth="4.2" strokeLinecap="round" />
                <path d="M35 113 Q45 119 56 118" fill="none" stroke="#f5f5f4" strokeWidth="3.2" strokeLinecap="round" />
                <path d="M84 118 Q95 119 105 113" fill="none" stroke="#f5f5f4" strokeWidth="3.2" strokeLinecap="round" />
                {/* Cozy wooden/gold toggle buttons */}
                <circle cx="48" cy="87" r="2.2" fill="#f59e0b" stroke="#78350f" strokeWidth="1" />
                <circle cx="49" cy="100" r="2.2" fill="#f59e0b" stroke="#78350f" strokeWidth="1" />
                <circle cx="92" cy="87" r="2.2" fill="#f59e0b" stroke="#78350f" strokeWidth="1" />
                <circle cx="91" cy="100" r="2.2" fill="#f59e0b" stroke="#78350f" strokeWidth="1" />
                {/* Left sleeve fur cuff */}
                <path d="M23 82 Q28 84 31 89" fill="none" stroke="#f5f5f4" strokeWidth="2.6" strokeLinecap="round" />
              </g>

              {/* Cozy Crimson Winter Scarf */}
              <g>
                <path
                  d="M37 68 Q70 79 103 68 L100 76 Q70 86 40 76 Z"
                  fill="url(#spiritScarfGrad)"
                  stroke="#7f1d1d"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path
                  d="M82 74 L89 96 L79 97 L75 76 Z"
                  fill="url(#spiritScarfGrad)"
                  stroke="#7f1d1d"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
                {/* Scarf fringe stripes */}
                <line x1="79" y1="90" x2="87" y2="89" stroke="#fef2f2" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="80" y1="94" x2="88" y2="93" stroke="#fef2f2" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="80" y1="97" x2="80.5" y2="101" stroke="#fef2f2" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="84" y1="97" x2="84.8" y2="101" stroke="#fef2f2" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="88" y1="96" x2="89" y2="100" stroke="#fef2f2" strokeWidth="1.4" strokeLinecap="round" />
              </g>

              {/* Cozy Winter Beanie Cap + Knit Ribs + White Cuff + Pom-Pom */}
              <g>
                <path
                  d="M40 36 C44 13, 96 13, 100 36 Z"
                  fill="url(#spiritBeanieGrad)"
                  stroke="#143321"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
                <path d="M53 33 Q55 21 62 17" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M70 33 L70 15" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M87 33 Q85 21 78 17" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.6" strokeLinecap="round" />
                <rect x="37" y="32" width="66" height="9.5" rx="4.8" fill="#f8fafc" stroke="#334155" strokeWidth="2.1" />
                <line x1="48" y1="33" x2="48" y2="40.5" stroke="#cbd5e1" strokeWidth="1.3" />
                <line x1="59" y1="33" x2="59" y2="40.5" stroke="#cbd5e1" strokeWidth="1.3" />
                <line x1="70" y1="33" x2="70" y2="40.5" stroke="#cbd5e1" strokeWidth="1.3" />
                <line x1="81" y1="33" x2="81" y2="40.5" stroke="#cbd5e1" strokeWidth="1.3" />
                <line x1="92" y1="33" x2="92" y2="40.5" stroke="#cbd5e1" strokeWidth="1.3" />
                <circle cx="70" cy="11" r="6.8" fill="#ffffff" stroke="#334155" strokeWidth="2.1" />
                <g className="companion-leaf-group">
                  <path
                    d="M77 20 C79 14, 88 11, 91 17 C87 22, 80 22, 77 20 Z"
                    fill="url(#spiritLeafGrad)"
                    stroke="#354b38"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                </g>
              </g>

              <g ref={headTiltRef}>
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

                <g
                  className="companion-mascot-eye"
                  style={{
                    transformOrigin: '52px 52px',
                  }}
                >
                  <circle cx="52" cy="52" r="8.6" fill="#ffffff" stroke="#3b332d" strokeWidth="2.1" />
                  <g ref={leftPupilRef}>
                    <circle cx="52" cy="52" r="4.6" fill="#2d241e" />
                    <circle cx="50.5" cy="50.3" r="1.6" fill="#ffffff" />
                  </g>
                </g>

                <g
                  className="companion-mascot-eye"
                  style={{
                    transformOrigin: '88px 52px',
                  }}
                >
                  <circle cx="88" cy="52" r="8.6" fill="#ffffff" stroke="#3b332d" strokeWidth="2.1" />
                  <g ref={rightPupilRef}>
                    <circle cx="88" cy="52" r="4.6" fill="#2d241e" />
                    <circle cx="86.5" cy="50.3" r="1.6" fill="#ffffff" />
                  </g>
                </g>

                <ellipse cx="70" cy="58.5" rx="3.4" ry="2.1" fill="#3b332d" />
                <path
                  d={isTapped ? 'M65 62 Q70 68 75 62' : 'M66.5 63 C68 64.5, 72 64.5, 73.5 63'}
                  fill="none"
                  stroke="#3b332d"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </g>
            </svg>
          </div>
        </div>

        {/* Badges + Continuous Streak Bar Orbiting Around Character */}
        <div className="companion-character-badges">
          <Link
            href="/leaderboard"
            className="companion-badge-chip companion-badge-chip--streak"
            title={`${streakDays} continuous day streak · ${totalActiveDays} total active days`}
            onMouseEnter={() => setHoveredTile('streak')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <Flame size={13} />
            <span>
              {streakDays}d<span className="companion-chip-word"> Streak</span>
            </span>
          </Link>

          {/* Badge marquee — all earned badges in cyclic scroll */}
          {marqueeHalfBadges.length > 0 && (
            <div className="companion-badge-marquee-wrap">
              <div
                className="companion-badge-marquee-track"
                style={{ animationDuration: `${marqueeDurationSec}s` }}
              >
                {marqueeHalfBadges.map((b, idx) => (
                  <Link
                    key={`${b.id}-${idx}`}
                    href="/leaderboard"
                    className="companion-badge-orb"
                    title={`${b.name}${b.description ? ` — ${b.description}` : ''}`}
                    onMouseEnter={() => setHoveredTile('badges')}
                    onMouseLeave={() => setHoveredTile(null)}
                  >
                    {b.icon.startsWith('http') ? (
                      <img src={b.icon} alt={b.name} width={18} height={18} loading="lazy" decoding="async" style={{ objectFit: 'contain' }} />
                    ) : (
                      <span>{b.icon}</span>
                    )}
                  </Link>
                ))}
                {/* Duplicate half for seamless cyclic loop */}
                {marqueeHalfBadges.map((b, idx) => (
                  <Link
                    key={`dup-${b.id}-${idx}`}
                    href="/leaderboard"
                    className="companion-badge-orb"
                    title={`${b.name}${b.description ? ` — ${b.description}` : ''}`}
                    aria-hidden="true"
                    tabIndex={-1}
                    onMouseEnter={() => setHoveredTile('badges')}
                    onMouseLeave={() => setHoveredTile(null)}
                  >
                    {b.icon.startsWith('http') ? (
                      <img src={b.icon} alt={b.name} width={18} height={18} loading="lazy" decoding="async" style={{ objectFit: 'contain' }} />
                    ) : (
                      <span>{b.icon}</span>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          )}

          <Link
            href="/leaderboard"
            className="companion-badge-chip companion-badge-chip--badges"
            title="View all your earned & locked badges on Leaderboard"
            onMouseEnter={() => setHoveredTile('badges')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <Award size={13} />
            <span>
              {earnedBadges.length}/{totalBadgesCount}
              <span className="companion-chip-word"> Badges</span>
            </span>
          </Link>
        </div>

        {/* RIGHT FLOATING WING */}
        <div className="companion-wing companion-wing--right">
          <Link
            href="/profile"
            className="companion-mini-pill companion-mini-pill--profile companion-float-pos-1"
            title="View your student profile"
            onMouseEnter={() => setHoveredTile('profile')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <User size={13} />
            <PillLabel label="Profile" />
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>

          <Link
            href="/notices"
            className="companion-mini-pill companion-mini-pill--notices companion-float-pos-2"
            title="View all global & course notices"
            onMouseEnter={() => setHoveredTile('notices')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            {noticesCount > 0 && <span className="companion-live-dot" aria-hidden="true" />}
            <BellRing size={13} />
            <PillLabel label="Notice" />
            <span className="companion-mini-count">{noticesCount}</span>
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>

          <Link
            href="/code-arena/profile"
            className="companion-mini-pill companion-mini-pill--teal companion-float-pos-3"
            title="Open synced coding profile"
            onMouseEnter={() => setHoveredTile('coding-profile')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <Code2 size={13} />
            <PillLabel label="Coding Profile" />
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>

          <Link
            href="/leaderboard"
            className="companion-mini-pill companion-mini-pill--flame companion-float-pos-4"
            title={`${streakDays} continuous day streak · ${totalActiveDays} total active days`}
            onMouseEnter={() => setHoveredTile('streak')}
            onMouseLeave={() => setHoveredTile(null)}
          >
            <Flame size={13} />
            <PillLabel label="Day Streak" />
            <span className="companion-mini-count">{streakDays}</span>
            <ArrowUpRight size={12} className="companion-mini-arrow" />
          </Link>
        </div>
      </div>
    </section>
  );
}
