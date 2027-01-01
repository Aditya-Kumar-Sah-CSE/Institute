'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Snowflake, Volume2, VolumeX, RotateCcw, X, Plus, Sparkles } from 'lucide-react';
import {
  DEFAULT_WINTER_PREFS,
  FIXED_PHYSICS_DT,
  MAX_AUTO_SNOWMEN,
  MAX_SNOWBALL_RADIUS,
  MAX_TOTAL_SNOWMEN,
  MIN_SNOWBALL_RADIUS,
  SNOWMAN_CARROT_COLOR,
  SNOWMAN_LIFETIME_MS,
  SNOW_SEGMENTS_PER_BUTTON,
  SNOW_SEGMENTS_PER_CARD,
  calcMergedRadius,
  detectDropStackPair,
  detectSnowmanStack,
  isSnowmanExpired,
  loadWinterPrefs,
  pickRandomSnowmanPalette,
  playWinterSound,
  resolveCircleCollisionImpulse,
  saveWinterPrefs,
  shouldBurstSnowball,
  shouldMergeSnowballs,
  wipeSnowSegments,
  type PhysicsBall,
  type WinterPreferences,
  type WorldSnowman,
} from './winterPrefs';
import './WinterWonderland.css';

interface SnowFlake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vxDrift: number;
  phase: number;
  alpha: number;
}

interface PuffParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  color: string;
}

interface ShockRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
}

type SurfaceKind = 'card' | 'button';

interface SnowSurface {
  key: string;
  kind: SurfaceKind;
  el: Element;
  left: number;
  top: number;
  width: number;
  radius: number;
  maxBankPx: number;
  segments: number[];
}

interface CachedElMeta {
  key: string;
  radius: number;
}

const MOBILE_BREAKPOINT_QUERY = '(max-width: 767px)';
const MOBILE_FLAKE_COUNT = 18;
const DESKTOP_FLAKE_COUNT = 54;
const RECT_SYNC_INTERVAL_MS = 450;
const MAX_CARD_SURFACES = 10;
const MAX_BUTTON_SURFACES = 16;
const MAX_SNOWBALLS = 10;
const MAX_PUFFS = 180;
const MAX_RINGS = 16;
const MAX_SUBSTEPS = 4;
const GRAVITY = 960;
const CARD_RESTITUTION = 0.3;
const AIR_DRAG_PER_STEP = 0.992;
const SURFACE_FRICTION_PER_STEP = 0.92;
const TWO_BALL_REST_GRACE_SEC = 0.35;
const SCROLL_KILL_THRESHOLD_PX = 14;
const AUTO_SPAWN_MIN_MS = 12_000;
const AUTO_SPAWN_MAX_MS = 20_000;

/** Real card surfaces across Dashboard, Leaderboard, Share Sheets, Sheet Problems, Auth & Landing */
const CARD_SELECTOR = [
  '.dashboard-content .card',
  '.dashboard-stats-grid > *',
  '.lb-row-card',
  '.lb-podium-card',
  '.pub-hero',
  '.pub-controls',
  '.pub-problem-row',
  '.hub-hero',
  '.hub-problem-card',
  '.problem-card',
  '.progress-card',
  '.account-card',
  '.code-arena-join-card',
  '.battle-instructions-card',
  '.oj-input-card',
  '.auth-card',
  '.feature-card',
  '.core-feature-card',
  '.preview-course-card',
  '.preview-dsa-card',
  '.event-showcase-card',
  '.club-mentor-card',
  '.club-cohort-card',
  '.gallery-card',
  '.why-huge-card',
].join(', ');

/** Buttons & CTA links where delicate snowfall frosting collects along the top edge */
const BUTTON_SELECTOR = 'button, a[class*="btn"], a[class*="cta"], .btn, [role="button"]';

const EXCLUDED_ANCESTORS = [
  '.sidebar-wrapper',
  '.sidebar',
  '.sidebar-nav',
  '.navbar-wrapper',
  '.dashboard-navbar',
  '.mobile-bottom-nav',
  'aside',
  'nav',
  'header',
  '[role="navigation"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="tablist"]',
  '.dropdown-menu',
  '.notification-dropdown',
  '.winter-dock',
  '.winter-snowball',
  '.modal-backdrop',
  '.monaco-editor',
  '.xterm',
  '.code-monaco-wrapper',
  '.code-workspace-panel',
  '[data-no-snow]',
].join(', ');

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** Draw one crisp 2-ball or 3-ball World Snowman with random cloth palette & ALWAYS red carrot nose. */
function drawCanvasSnowman(
  ctx: CanvasRenderingContext2D,
  sm: WorldSnowman,
  nowMs: number,
  timeSec: number,
  reducedMotion: boolean
) {
  const sway = reducedMotion ? 0 : Math.sin(timeSec * 1.45 + sm.swayPhase) * 0.032;
  const age = Math.min(1, (nowMs - sm.bornAt) / 340);
  const remainingMs = SNOWMAN_LIFETIME_MS - (nowMs - sm.bornAt);
  // Subtle gentle shiver right before bursting at 1 minute!
  const preBurstShake =
    !reducedMotion && remainingMs < 2400 && remainingMs > 0
      ? Math.sin(timeSec * 38) * 1.3 * (1 - remainingMs / 2400)
      : 0;
  const popScale = age < 1 ? 0.55 + Math.sin(age * Math.PI * 0.65) * 0.5 : 1;

  const baseY = sm.y;
  const rB = sm.rBase;
  const rH = sm.rHead;
  const isThree = sm.balls === 3 && Boolean(sm.rMid);
  const rM = isThree ? sm.rMid! : 0;

  const cyB = baseY - rB + 2;
  const cyM = isThree ? cyB - rB * 0.84 - rM * 0.72 : 0;
  const cyH = isThree ? cyM - rM * 0.82 - rH * 0.74 : cyB - rB * 0.82 - rH * 0.72;
  const pal = sm.palette;

  ctx.save();
  ctx.translate(sm.x + preBurstShake, baseY);
  ctx.scale(popScale, popScale);
  ctx.rotate(sway);
  ctx.translate(-sm.x, -baseY);

  // Soft snow shadow beneath base
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.ellipse(sm.x, baseY + 1, rB * 0.92, Math.max(3, rB * 0.22), 0, 0, Math.PI * 2);
  ctx.fill();

  const drawBall = (cx: number, cy: number, r: number) => {
    const grad = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.32, r * 0.1, cx, cy, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.62, '#f1f5f4');
    grad.addColorStop(1, '#c4cec9');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  };

  // Stick arms
  const armY = isThree ? cyM : cyB - rB * 0.16;
  const armR = isThree ? rM : rB * 0.82;
  ctx.strokeStyle = '#785334';
  ctx.lineWidth = Math.max(1.5, armR * 0.15);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sm.x - armR * 0.85, armY);
  ctx.lineTo(sm.x - armR * 1.92, armY - armR * 0.56);
  ctx.moveTo(sm.x - armR * 1.52, armY - armR * 0.32);
  ctx.lineTo(sm.x - armR * 1.82, armY - armR * 0.82);
  ctx.moveTo(sm.x + armR * 0.85, armY);
  ctx.lineTo(sm.x + armR * 1.92, armY - armR * 0.56);
  ctx.moveTo(sm.x + armR * 1.52, armY - armR * 0.32);
  ctx.lineTo(sm.x + armR * 1.82, armY - armR * 0.82);
  ctx.stroke();

  // Base ball + buttons
  drawBall(sm.x, cyB, rB);
  ctx.fillStyle = pal.button;
  ctx.beginPath();
  ctx.arc(sm.x, cyB - rB * 0.24, Math.max(1.2, rB * 0.095), 0, Math.PI * 2);
  ctx.arc(sm.x, cyB + rB * 0.2, Math.max(1.2, rB * 0.095), 0, Math.PI * 2);
  if (!isThree) {
    ctx.arc(sm.x, cyB + rB * 0.56, Math.max(1.1, rB * 0.085), 0, Math.PI * 2);
  }
  ctx.fill();

  // Optional middle ball
  if (isThree) {
    drawBall(sm.x, cyM, rM);
    ctx.fillStyle = pal.button;
    ctx.beginPath();
    ctx.arc(sm.x, cyM - rM * 0.18, Math.max(1.1, rM * 0.1), 0, Math.PI * 2);
    ctx.arc(sm.x, cyM + rM * 0.28, Math.max(1.1, rM * 0.1), 0, Math.PI * 2);
    ctx.fill();
  }

  // Randomized scarf + tail
  ctx.strokeStyle = pal.scarf;
  ctx.lineWidth = Math.max(3, rH * 0.42);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sm.x - rH * 0.92, cyH + rH * 0.76);
  ctx.quadraticCurveTo(sm.x, cyH + rH * 1.16, sm.x + rH * 0.92, cyH + rH * 0.76);
  ctx.stroke();
  ctx.strokeStyle = pal.scarfDark;
  ctx.lineWidth = Math.max(2.5, rH * 0.34);
  ctx.beginPath();
  ctx.moveTo(sm.x + rH * 0.54, cyH + rH * 0.9);
  ctx.lineTo(sm.x + rH * 0.72, cyH + rH * 1.9);
  ctx.stroke();

  // Head
  drawBall(sm.x, cyH, rH);

  // Eyes
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.arc(sm.x - rH * 0.34, cyH - rH * 0.18, Math.max(1.1, rH * 0.13), 0, Math.PI * 2);
  ctx.arc(sm.x + rH * 0.34, cyH - rH * 0.18, Math.max(1.1, rH * 0.13), 0, Math.PI * 2);
  ctx.fill();

  // ALWAYS RED Carrot Nose
  ctx.fillStyle = SNOWMAN_CARROT_COLOR;
  ctx.beginPath();
  ctx.moveTo(sm.x, cyH - rH * 0.05);
  ctx.lineTo(sm.x + rH * 0.88, cyH + rH * 0.12);
  ctx.lineTo(sm.x, cyH + rH * 0.24);
  ctx.closePath();
  ctx.fill();

  // Smile
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = Math.max(1, rH * 0.11);
  ctx.beginPath();
  ctx.arc(sm.x, cyH + rH * 0.22, rH * 0.38, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();

  // Randomized winter beanie + white cuff trim + pom-pom
  ctx.fillStyle = pal.cap;
  ctx.beginPath();
  ctx.moveTo(sm.x - rH * 0.95, cyH - rH * 0.55);
  ctx.quadraticCurveTo(sm.x, cyH - rH * 1.68, sm.x + rH * 0.95, cyH - rH * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = pal.capDark;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = pal.trim;
  ctx.fillRect(sm.x - rH * 1.0, cyH - rH * 0.72, rH * 2.0, Math.max(2.6, rH * 0.32));
  ctx.beginPath();
  ctx.arc(sm.x, cyH - rH * 1.32, Math.max(2, rH * 0.24), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Zero-allocation smooth heightmap snowbank drawn across card OR button upper borders. */
function drawSnowbank(ctx: CanvasRenderingContext2D, s: SnowSurface) {
  const segs = s.segments;
  const len = segs.length;
  let maxDepth = 0;
  for (let i = 0; i < len; i++) {
    if (segs[i] > maxDepth) maxDepth = segs[i];
  }
  if (maxDepth <= 0.03) return;

  const isButton = s.kind === 'button';
  const inset = Math.min(isButton ? 8 : 10, s.radius * 0.45);
  const startX = s.left + inset;
  const bankW = s.width - inset * 2;
  if (bankW < 22) return;

  const baseLine = s.top + (isButton ? 0.5 : 1);
  const stepX = bankW / len;
  const maxPx = s.maxBankPx;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(startX, baseLine);
  for (let i = 0; i < len; i++) {
    const px = startX + (i + 0.5) * stepX;
    const py = baseLine - segs[i] * maxPx;
    if (i === 0) {
      ctx.quadraticCurveTo(startX, py, px, py);
    } else {
      const prevPx = startX + (i - 0.5) * stepX;
      const prevPy = baseLine - segs[i - 1] * maxPx;
      ctx.quadraticCurveTo(prevPx, prevPy, (prevPx + px) * 0.5, (prevPy + py) * 0.5);
    }
  }
  const endX = startX + bankW;
  ctx.quadraticCurveTo(endX, baseLine - segs[len - 1] * maxPx, endX, baseLine);
  ctx.quadraticCurveTo(startX + bankW * 0.5, baseLine + (isButton ? 2.2 : 3.2), startX, baseLine);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, baseLine - maxPx, 0, baseLine + 3);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.7, '#eef2f1');
  grad.addColorStop(1, '#cfd7d4');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

export default function WinterWonderland() {
  const pathname = usePathname();
  const [prefs, setPrefs] = useState<WinterPreferences>(DEFAULT_WINTER_PREFS);
  const [prefsReady, setPrefsReady] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isMobile, setIsMobile] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [ballIds, setBallIds] = useState<Array<{ id: string; radius: number; isDragging: boolean }>>([]);
  const [snowmanCount, setSnowmanCount] = useState(0);
  const [completionToast, setCompletionToast] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prefsRef = useRef<WinterPreferences>(prefs);
  const reducedMotionRef = useRef(false);
  const isMobileRef = useRef(true);
  const lastRectSyncAtRef = useRef(0);
  const flakesRef = useRef<SnowFlake[]>([]);
  const puffsRef = useRef<PuffParticle[]>([]);
  const ringsRef = useRef<ShockRing[]>([]);
  const surfacesRef = useRef<SnowSurface[]>([]);
  const elMetaMapRef = useRef<WeakMap<Element, CachedElMeta>>(new WeakMap());
  const segmentCacheRef = useRef<Map<string, number[]>>(new Map());
  const ballsRef = useRef<PhysicsBall[]>([]);
  const ballElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const snowmenRef = useRef<WorldSnowman[]>([]);
  const sweptAccumRef = useRef(0);
  const lastWipeSoundAtRef = useRef(0);
  const idCounterRef = useRef(0);
  const keyCounterRef = useRef(0);
  const nextAutoSpawnAtRef = useRef(0);
  const scrollPosMapRef = useRef<WeakMap<EventTarget, number>>(new WeakMap());
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    offsetX: number;
    offsetY: number;
    lastX: number;
    lastY: number;
    lastT: number;
    vx: number;
    vy: number;
  } | null>(null);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    isMobileRef.current = isMobile;
  }, [isMobile]);

  useEffect(() => {
    setPrefs(loadWinterPrefs());
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqMobile = window.matchMedia(MOBILE_BREAKPOINT_QUERY);
    setReducedMotion(mqMotion.matches);
    setIsMobile(mqMobile.matches);
    isMobileRef.current = mqMobile.matches;
    setPrefsReady(true);

    const onMotion = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    const onMobile = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      isMobileRef.current = e.matches;
      if (e.matches) setPanelOpen(false);
    };
    mqMotion.addEventListener?.('change', onMotion);
    mqMobile.addEventListener?.('change', onMobile);
    return () => {
      mqMotion.removeEventListener?.('change', onMotion);
      mqMobile.removeEventListener?.('change', onMobile);
    };
  }, []);

  useEffect(() => {
    if (!completionToast) return;
    const t = window.setTimeout(() => setCompletionToast(false), 4500);
    return () => window.clearTimeout(t);
  }, [completionToast]);

  const updatePrefs = useCallback((patch: Partial<WinterPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveWinterPrefs(next);
      return next;
    });
  }, []);

  const syncBallIds = useCallback(() => {
    setBallIds(
      ballsRef.current.map((b) => ({
        id: b.id,
        radius: Math.round(b.radius),
        isDragging: Boolean(b.isDragging),
      }))
    );
  }, []);

  const spawnPuff = useCallback(
    (x: number, y: number, count = 12, accentColor?: string, speedScale = 1) => {
      const arr = puffsRef.current;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
        const spd = (0.85 + Math.random() * 2.4) * speedScale;
        arr.push({
          x,
          y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 1.0 * speedScale,
          r: 1.8 + Math.random() * 2.6,
          life: 0,
          maxLife: 22 + Math.random() * 20,
          color: accentColor && i % 3 === 0 ? accentColor : '#ffffff',
        });
      }
      if (arr.length > MAX_PUFFS) arr.splice(0, arr.length - MAX_PUFFS);
    },
    []
  );

  const spawnRing = useCallback((x: number, y: number, startR: number, maxR: number, color: string) => {
    const rings = ringsRef.current;
    rings.push({ x, y, r: startR, maxR, life: 0, maxLife: 24, color });
    if (rings.length > MAX_RINGS) rings.shift();
  }, []);

  const burstSnowman = useCallback(
    (sm: WorldSnowman, withSound = false) => {
      const burstY = Math.max(40, Math.min(window.innerHeight - 40, sm.y - sm.rBase * 1.45));
      spawnPuff(sm.x, burstY, 22, sm.palette.scarf, 1.3);
      spawnRing(sm.x, burstY, sm.rBase * 0.65, sm.rBase * 2.9, sm.palette.scarf);
      if (withSound) playWinterSound('burst', prefsRef.current.soundEnabled);
    },
    [spawnPuff, spawnRing]
  );

  /** Immediately burst/clear all snowmen and loose floating balls (called on scroll or route change). */
  const killSnowmenAndFloatingBalls = useCallback(
    (includeDragging = false) => {
      if (snowmenRef.current.length > 0) {
        for (let i = 0; i < snowmenRef.current.length; i++) {
          burstSnowman(snowmenRef.current[i], false);
        }
        snowmenRef.current = [];
        setSnowmanCount(0);
        setCompletionToast(false);
      }

      const beforeLen = ballsRef.current.length;
      if (includeDragging) {
        dragRef.current = null;
        ballsRef.current = [];
      } else {
        ballsRef.current = ballsRef.current.filter((b) => b.isDragging);
      }
      if (ballsRef.current.length !== beforeLen) {
        syncBallIds();
      }
    },
    [burstSnowman, syncBallIds]
  );

  const getCachedElMeta = useCallback((el: Element): CachedElMeta => {
    const cached = elMetaMapRef.current.get(el);
    if (cached) return cached;
    keyCounterRef.current += 1;
    const cs = window.getComputedStyle(el);
    const radius = Math.min(20, Math.max(4, Number.parseFloat(cs.borderTopLeftRadius) || 10));
    const meta: CachedElMeta = { key: `s-${keyCounterRef.current}`, radius };
    elMetaMapRef.current.set(el, meta);
    return meta;
  }, []);

  /** Build a snowman anchored cleanly to a real card or button surface */
  const buildSnowmanOnSurface = useCallback(
    (
      surf: SnowSurface,
      offsetXRatio: number,
      radii: number[],
      isSample: boolean
    ): WorldSnowman => {
      const clampedRatio = Math.max(0.08, Math.min(0.92, offsetXRatio));
      const sorted = [...radii].sort((a, b) => b - a);
      const isThree = sorted.length >= 3;
      idCounterRef.current += 1;
      return {
        id: `${isSample ? 'sm-auto' : 'sm'}-${idCounterRef.current}`,
        cardKey: surf.key,
        offsetXRatio: clampedRatio,
        x: surf.left + surf.width * clampedRatio,
        y: surf.top,
        balls: isThree ? 3 : 2,
        rBase: sorted[0],
        rMid: isThree ? sorted[1] * 0.94 : undefined,
        rHead: isThree ? sorted[2] * 0.88 : sorted[1] * 0.9,
        palette: pickRandomSnowmanPalette(),
        swayPhase: Math.random() * Math.PI * 2,
        isSample,
        bornAt: Date.now(),
      };
    },
    []
  );

  /** Spawn one random-position snowman on an unoccupied visible card (or wide button) */
  const spawnRandomAutoSnowman = useCallback(
    (preferredKind?: 2 | 3): boolean => {
      if (!prefsRef.current.accumulationEnabled) return false;
      if (snowmenRef.current.length >= MAX_TOTAL_SNOWMEN) return false;

      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const occupied = new Set(snowmenRef.current.map((m) => m.cardKey));

      const eligible: SnowSurface[] = [];
      const fallback: SnowSurface[] = [];
      for (let i = 0; i < surfacesRef.current.length; i++) {
        const s = surfacesRef.current[i];
        if (
          !s.el.isConnected ||
          s.top < 96 ||
          s.top > vh - 86 ||
          s.left < -16 ||
          s.left + s.width > vw + 16 ||
          s.width < (s.kind === 'card' ? 180 : 120)
        ) {
          continue;
        }
        if (s.kind === 'card') {
          if (!occupied.has(s.key)) eligible.push(s);
          else fallback.push(s);
        } else if (!occupied.has(s.key) && s.width >= 130) {
          fallback.push(s);
        }
      }

      const pool = eligible.length > 0 ? eligible : fallback;
      if (pool.length === 0) return false;

      const chosen = pool[Math.floor(Math.random() * pool.length)];
      const ratio = chosen.kind === 'button' ? randomBetween(0.22, 0.78) : randomBetween(0.14, 0.86);
      const isThree = preferredKind ? preferredKind === 3 : Math.random() >= 0.45;
      const baseScale = chosen.kind === 'button' ? randomBetween(10.5, 13.5) : randomBetween(13.5, 18.5);
      const radii = isThree
        ? [baseScale, baseScale * randomBetween(0.72, 0.79), baseScale * randomBetween(0.54, 0.62)]
        : [baseScale, baseScale * randomBetween(0.68, 0.76)];

      const sm = buildSnowmanOnSurface(chosen, ratio, radii, true);
      snowmenRef.current = [...snowmenRef.current, sm];
      setSnowmanCount(snowmenRef.current.length);
      spawnPuff(sm.x, sm.y - sm.rBase, 14, sm.palette.scarf, 0.9);
      return true;
    },
    [buildSnowmanOnSurface, spawnPuff]
  );

  const createSampleSnowmen = useCallback(() => {
    const autoCount = snowmenRef.current.filter((m) => m.isSample).length;
    const needed = Math.max(0, MAX_AUTO_SNOWMEN - autoCount);
    for (let i = 0; i < needed; i++) {
      spawnRandomAutoSnowman(i === 0 ? 3 : 2);
    }
    nextAutoSpawnAtRef.current = Date.now() + randomBetween(AUTO_SPAWN_MIN_MS, AUTO_SPAWN_MAX_MS);
  }, [spawnRandomAutoSnowman]);

  const spawnBall = useCallback(
    (x: number, y: number, radius?: number, vx = 0, vy = -90) => {
      const r = radius ?? randomBetween(MIN_SNOWBALL_RADIUS + 2, 18);
      if (ballsRef.current.length >= MAX_SNOWBALLS) {
        ballsRef.current.shift();
      }
      idCounterRef.current += 1;
      ballsRef.current.push({
        id: `wb-${idCounterRef.current}`,
        x: Math.max(r + 8, Math.min(window.innerWidth - r - 8, x)),
        y: Math.max(r + 56, y),
        vx,
        vy,
        omega: vx / Math.max(8, r),
        radius: r,
        rotation: 0,
        restTimer: 0,
        onSurface: false,
      });
      syncBallIds();
    },
    [syncBallIds]
  );

  const burstBall = useCallback(
    (ball: PhysicsBall) => {
      playWinterSound('burst', prefsRef.current.soundEnabled);
      spawnPuff(ball.x, ball.y, 24, '#22c55e', 1.4);
      spawnRing(ball.x, ball.y, ball.radius * 0.6, ball.radius * 2.8, '#22c55e');
      ballsRef.current = ballsRef.current.filter((b) => b.id !== ball.id);
      const shards = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < shards; i++) {
        if (ballsRef.current.length >= MAX_SNOWBALLS) break;
        const spread = (i - (shards - 1) / 2) * randomBetween(90, 150);
        idCounterRef.current += 1;
        const sr = randomBetween(11, 15.5);
        ballsRef.current.push({
          id: `wb-${idCounterRef.current}`,
          x: Math.max(sr + 8, Math.min(window.innerWidth - sr - 8, ball.x + spread * 0.08)),
          y: Math.max(sr + 64, ball.y - 6),
          vx: spread,
          vy: -randomBetween(180, 270),
          omega: spread / sr,
          radius: sr,
          rotation: Math.random() * 180,
          restTimer: 0,
          onSurface: false,
        });
      }
      syncBallIds();
    },
    [spawnPuff, spawnRing, syncBallIds]
  );

  /** Locate best real card or button directly under a ball/stack so snowmen stay strictly anchored. */
  const findAnchorSurface = useCallback((x: number, bottomY: number, maxDistY = 48): SnowSurface | null => {
    const h = window.innerHeight;
    let best: { surf: SnowSurface; dy: number } | null = null;
    for (let i = 0; i < surfacesRef.current.length; i++) {
      const s = surfacesRef.current[i];
      if (
        !s.el.isConnected ||
        s.top < 54 ||
        s.top > h - 20 ||
        x < s.left - 12 ||
        x > s.left + s.width + 12 ||
        s.width < (s.kind === 'button' ? 54 : 100)
      ) {
        continue;
      }
      const dy = Math.abs(bottomY - s.top);
      if (dy <= maxDistY && (!best || dy < best.dy)) {
        best = { surf: s, dy };
      }
    }
    return best ? best.surf : null;
  }, []);

  /** Measure visible cards AND buttons cleanly with cached style metadata. */
  const measureSurfaces = useCallback(
    (allowAutoSample = false) => {
      if (isMobileRef.current || !prefsRef.current.accumulationEnabled) {
        surfacesRef.current = [];
        return;
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const seen = new Set<Element>();
      const next: SnowSurface[] = [];

      const addSurface = (el: Element, kind: SurfaceKind) => {
        const minW = kind === 'card' ? 120 : 54;
        const minH = kind === 'card' ? 42 : 24;
        const maxH = kind === 'card' ? vh : 74;
        const r = el.getBoundingClientRect();
        if (
          r.width < minW ||
          r.height < minH ||
          r.height > maxH ||
          r.bottom < 0 ||
          r.top > vh ||
          r.right < 0 ||
          r.left > vw ||
          r.top < 58 ||
          r.top > vh - 26
        ) {
          return false;
        }
        const meta = getCachedElMeta(el);
        const segCount = kind === 'card' ? SNOW_SEGMENTS_PER_CARD : SNOW_SEGMENTS_PER_BUTTON;
        let segments = segmentCacheRef.current.get(meta.key);
        if (!segments || segments.length !== segCount) {
          const baseMin = kind === 'card' ? 0.14 : 0.18;
          const baseMid = kind === 'card' ? 0.24 : 0.3;
          segments = Array.from({ length: segCount }, (_, idx) =>
            Math.max(baseMin, baseMid + Math.sin(idx * 0.72) * 0.08 + Math.random() * 0.08)
          );
          segmentCacheRef.current.set(meta.key, segments);
        }
        next.push({
          key: meta.key,
          kind,
          el,
          left: r.left,
          top: r.top,
          width: r.width,
          radius: meta.radius,
          maxBankPx: kind === 'card' ? 12 : 6,
          segments,
        });
        return true;
      };

      // 1. Track visible cards first (up to MAX_CARD_SURFACES)
      let cardCount = 0;
      const cards = document.querySelectorAll(CARD_SELECTOR);
      for (let i = 0; i < cards.length && cardCount < MAX_CARD_SURFACES; i++) {
        const el = cards[i];
        if (seen.has(el) || el.closest(EXCLUDED_ANCESTORS)) continue;
        if (addSurface(el, 'card')) {
          seen.add(el);
          cardCount++;
        }
      }

      // 2. Track visible buttons & CTAs (up to MAX_BUTTON_SURFACES)
      let btnCount = 0;
      const btns = document.querySelectorAll(BUTTON_SELECTOR);
      for (let i = 0; i < btns.length && btnCount < MAX_BUTTON_SURFACES; i++) {
        const el = btns[i];
        if (seen.has(el) || el.closest(EXCLUDED_ANCESTORS)) continue;
        if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden')) {
          continue;
        }
        if (addSurface(el, 'button')) {
          seen.add(el);
          btnCount++;
        }
      }

      surfacesRef.current = next;
      lastRectSyncAtRef.current = performance.now();

      if (allowAutoSample && next.length > 0 && snowmenRef.current.length === 0) {
        createSampleSnowmen();
      }
    },
    [createSampleSnowmen, getCachedElMeta]
  );

  // Route change -> immediately kill all snowmen + clear balls + re-measure + seed fresh auto snowmen (desktop only)
  useEffect(() => {
    if (!prefsReady || isMobile) {
      if (isMobile) {
        killSnowmenAndFloatingBalls(true);
        surfacesRef.current = [];
        segmentCacheRef.current.clear();
      }
      return;
    }
    killSnowmenAndFloatingBalls(true);
    segmentCacheRef.current.clear();
    nextAutoSpawnAtRef.current = Date.now() + randomBetween(AUTO_SPAWN_MIN_MS, AUTO_SPAWN_MAX_MS);
    const t = window.setTimeout(() => measureSurfaces(true), 240);
    return () => window.clearTimeout(t);
  }, [pathname, prefsReady, isMobile, prefs.accumulationEnabled, killSnowmenAndFloatingBalls, measureSurfaces]);

  // Scroll & resize -> kill snowmen & floating balls immediately! Re-measure surfaces smoothly after settle (desktop only).
  useEffect(() => {
    if (!prefsReady || isMobile) return;
    let remeasureTimer = 0;

    const onScroll = (e: Event) => {
      const target = e.target;
      const curTop =
        target === document || target === window || !target
          ? window.scrollY
          : (target as Element).scrollTop ?? 0;
      const keyTarget: EventTarget = target ?? window;
      const prevTop = scrollPosMapRef.current.get(keyTarget);
      scrollPosMapRef.current.set(keyTarget, curTop);

      if (prevTop === undefined) {
        if (curTop >= SCROLL_KILL_THRESHOLD_PX) killSnowmenAndFloatingBalls(false);
      } else if (Math.abs(curTop - prevTop) >= SCROLL_KILL_THRESHOLD_PX) {
        killSnowmenAndFloatingBalls(false);
      }

      window.clearTimeout(remeasureTimer);
      remeasureTimer = window.setTimeout(() => {
        measureSurfaces(false);
        nextAutoSpawnAtRef.current = Date.now() + randomBetween(4_000, 7_500);
      }, 170);
    };

    const onResize = () => {
      killSnowmenAndFloatingBalls(false);
      window.clearTimeout(remeasureTimer);
      remeasureTimer = window.setTimeout(() => measureSurfaces(false), 150);
    };

    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.clearTimeout(remeasureTimer);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [prefsReady, isMobile, killSnowmenAndFloatingBalls, measureSurfaces]);

  // Hover gently brushes snow ONLY (no snowball created!).
  // Press + drag on snow (mouse button held or touch/pen drag) wipes snow & rolls a snowball! (desktop only)
  useEffect(() => {
    if (!prefsReady || isMobile || !prefs.accumulationEnabled) return;
    const onPointerMove = (e: PointerEvent) => {
      if (dragRef.current) return;
      const isDraggingSnow =
        e.pointerType === 'touch' || e.pointerType === 'pen' || (e.buttons & 1) === 1;
      const px = e.clientX;
      const py = e.clientY;
      const surfaces = surfacesRef.current;
      for (let i = 0; i < surfaces.length; i++) {
        const s = surfaces[i];
        if (px < s.left || px > s.left + s.width) continue;
        if (Math.abs(py - s.top) > (s.kind === 'button' ? 14 : 18)) continue;
        const xRatio = (px - s.left) / Math.max(1, s.width);
        const wiped = wipeSnowSegments(
          s.segments,
          xRatio,
          s.kind === 'button' ? 0.16 : 0.1,
          isDraggingSnow ? (s.kind === 'button' ? 0.5 : 0.44) : 0.28
        );
        if (wiped > 0.04) {
          spawnPuff(px, s.top, isDraggingSnow ? 5 : 3, undefined, isDraggingSnow ? 0.72 : 0.55);
          const nowMs = Date.now();
          if (nowMs - lastWipeSoundAtRef.current > 190) {
            lastWipeSoundAtRef.current = nowMs;
            playWinterSound('wipe', prefsRef.current.soundEnabled);
          }
          // Only create a snowball when explicitly dragging across snow (never on pure hover!)
          if (isDraggingSnow) {
            sweptAccumRef.current += wiped;
            if (sweptAccumRef.current >= 0.65) {
              sweptAccumRef.current = 0;
              const r = randomBetween(11, 17);
              spawnBall(px, s.top - r - 2, r, (Math.random() - 0.5) * 65, -75);
            }
          }
        }
        break;
      }
    };
    const onPointerReset = () => {
      sweptAccumRef.current = 0;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerReset, { passive: true });
    window.addEventListener('pointercancel', onPointerReset, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerReset);
      window.removeEventListener('pointercancel', onPointerReset);
    };
  }, [prefsReady, isMobile, prefs.accumulationEnabled, spawnBall, spawnPuff]);

  // Dragging & releasing snowballs (desktop only)
  useEffect(() => {
    if (!prefsReady || isMobile) return;
    const onMove = (e: PointerEvent) => {
      const ds = dragRef.current;
      if (!ds || e.pointerId !== ds.pointerId) return;
      const nowT = performance.now();
      const dt = Math.max(0.008, (nowT - ds.lastT) / 1000);
      const nx = e.clientX - ds.offsetX;
      const ny = e.clientY - ds.offsetY;
      ds.vx = (nx - ds.lastX) / dt;
      ds.vy = (ny - ds.lastY) / dt;
      ds.lastX = nx;
      ds.lastY = ny;
      ds.lastT = nowT;

      const ball = ballsRef.current.find((b) => b.id === ds.id);
      if (ball) {
        const dx = nx - ball.x;
        ball.rotation += (dx * 180) / (Math.PI * Math.max(8, ball.radius));
        ball.x = Math.max(ball.radius, Math.min(window.innerWidth - ball.radius, nx));
        ball.y = Math.max(ball.radius + 48, Math.min(window.innerHeight - ball.radius, ny));
        ball.vx = Math.max(-720, Math.min(720, ds.vx * 0.5));
        ball.vy = Math.max(-720, Math.min(720, ds.vy * 0.5));
        ball.omega = ball.vx / Math.max(8, ball.radius);
        ball.restTimer = 0;
      }
    };

    const onUp = (e: PointerEvent) => {
      const ds = dragRef.current;
      if (!ds || e.pointerId !== ds.pointerId) return;
      dragRef.current = null;
      const ball = ballsRef.current.find((b) => b.id === ds.id);
      if (!ball) {
        syncBallIds();
        return;
      }
      ball.isDragging = false;
      ball.restTimer = 0;

      // 1. Upgrade existing 2-ball snowman -> 3-ball snowman when dropped on top!
      const upgradeTarget = snowmenRef.current.find(
        (sm) =>
          sm.balls === 2 &&
          Math.abs(ball.x - sm.x) <= sm.rBase + ball.radius + 22 &&
          ball.y <= sm.y + 8 &&
          ball.y >= sm.y - sm.rBase * 2.5 - sm.rHead * 2.8 - ball.radius - 20
      );
      if (upgradeTarget) {
        const sortedR = [upgradeTarget.rBase, upgradeTarget.rHead, ball.radius].sort((a, b) => b - a);
        upgradeTarget.balls = 3;
        upgradeTarget.rBase = sortedR[0];
        upgradeTarget.rMid = sortedR[1] * 0.94;
        upgradeTarget.rHead = sortedR[2] * 0.88;
        upgradeTarget.bornAt = Date.now(); // Reset 1-minute lifetime!
        upgradeTarget.isSample = false;
        ballsRef.current = ballsRef.current.filter((b) => b.id !== ball.id);
        playWinterSound('complete', prefsRef.current.soundEnabled);
        spawnPuff(upgradeTarget.x, upgradeTarget.y - upgradeTarget.rBase * 2, 22, upgradeTarget.palette.scarf, 1.2);
        spawnRing(upgradeTarget.x, upgradeTarget.y - upgradeTarget.rBase * 1.4, upgradeTarget.rBase, upgradeTarget.rBase * 2.6, upgradeTarget.palette.scarf);
        setCompletionToast(true);
        syncBallIds();
        return;
      }

      // 2. INSTANT 2-ball snowman when dropping one ball on top of another ball!
      const others = ballsRef.current.filter((other) => other.id !== ball.id && !other.isDragging);
      const dropPair = detectDropStackPair(ball, others);
      if (dropPair) {
        const [lower, upper] = dropPair;
        const anchorSurf = findAnchorSurface(lower.x, lower.y + lower.radius, 108);
        if (anchorSurf) {
          const sm = buildSnowmanOnSurface(
            anchorSurf,
            (lower.x - anchorSurf.left) / Math.max(1, anchorSurf.width),
            [lower.radius, upper.radius],
            false
          );
          ballsRef.current = ballsRef.current.filter((b) => b.id !== lower.id && b.id !== upper.id);
          if (snowmenRef.current.length >= MAX_TOTAL_SNOWMEN) {
            const oldest = snowmenRef.current.shift();
            if (oldest) burstSnowman(oldest, false);
          }
          snowmenRef.current = [...snowmenRef.current, sm];
          setSnowmanCount(snowmenRef.current.length);
          setCompletionToast(true);
          playWinterSound('complete', prefsRef.current.soundEnabled);
          spawnPuff(sm.x, sm.y - sm.rBase * 1.6, 22, sm.palette.scarf, 1.15);
          spawnRing(sm.x, sm.y - sm.rBase, sm.rBase * 0.7, sm.rBase * 2.4, sm.palette.scarf);
          syncBallIds();
          return;
        }
      }

      // 3. Direct horizontal overlap merge (bursts past threshold!)
      const overlap = others.find(
        (other) =>
          shouldMergeSnowballs(ball, other) &&
          Math.abs(ball.y - other.y) < (ball.radius + other.radius) * 0.35
      );
      if (overlap) {
        const mergedRadius = calcMergedRadius(ball.radius, overlap.radius);
        const mx = overlap.x;
        const my = overlap.y;
        ballsRef.current = ballsRef.current.filter((b) => b.id !== ball.id && b.id !== overlap.id);
        const mergedBall: PhysicsBall = {
          id: `wb-${++idCounterRef.current}`,
          x: mx,
          y: my,
          vx: ball.vx * 0.2,
          vy: -55,
          omega: ball.omega * 0.2,
          radius: mergedRadius,
          rotation: overlap.rotation,
          restTimer: 0,
        };
        if (shouldBurstSnowball(mergedRadius)) {
          burstBall(mergedBall);
          return;
        }
        ballsRef.current.push(mergedBall);
        playWinterSound('merge', prefsRef.current.soundEnabled);
        spawnPuff(mx, my, 12, undefined);
      }
      syncBallIds();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [prefsReady, isMobile, buildSnowmanOnSurface, burstBall, burstSnowman, findAnchorSurface, spawnPuff, spawnRing, syncBallIds]);

  // Unified Production Canvas Engine:
  // - Mobile (< 768px): ONLY 18 tiny snowfall dots at dpr=1 (zero DOM reads, zero gradients, zero snowmen/buttons)
  // - Desktop: throttled rect sync (450ms instead of 60fps reflow), hidden-tab pause, idle stop when disabled
  useEffect(() => {
    if (!prefsReady) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // ── Ultra-lightweight mobile snowfall path ──
    if (isMobile) {
      let mobileRafId = 0;
      let mobileRunning = true;
      const resizeMobile = () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        canvas.style.width = `${window.innerWidth}px`;
        canvas.style.height = `${window.innerHeight}px`;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (flakesRef.current.length !== MOBILE_FLAKE_COUNT) {
          flakesRef.current = Array.from({ length: MOBILE_FLAKE_COUNT }, () => ({
            x: Math.random() * window.innerWidth,
            y: Math.random() * window.innerHeight,
            r: randomBetween(0.9, 2.0),
            vy: randomBetween(0.35, 0.9),
            vxDrift: randomBetween(0.14, 0.32),
            phase: Math.random() * Math.PI * 2,
            alpha: randomBetween(0.25, 0.65),
          }));
        }
      };
      resizeMobile();
      window.addEventListener('resize', resizeMobile, { passive: true });

      const tickMobile = () => {
        if (!mobileRunning || document.hidden) {
          mobileRafId = 0;
          return;
        }
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        if (prefsRef.current.snowfallEnabled && !reducedMotionRef.current) {
          const flakes = flakesRef.current;
          ctx.fillStyle = '#ffffff';
          for (let i = 0; i < flakes.length; i++) {
            const f = flakes[i];
            f.phase += 0.014;
            f.x += Math.sin(f.phase) * f.vxDrift;
            f.y += f.vy;
            if (f.y > h + 4) {
              f.y = -4;
              f.x = Math.random() * w;
            }
            if (f.x < -6) f.x = w + 4;
            else if (f.x > w + 6) f.x = -4;
            ctx.globalAlpha = f.alpha;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          mobileRafId = window.requestAnimationFrame(tickMobile);
        } else {
          mobileRafId = 0;
        }
      };

      const onVisMobile = () => {
        if (document.hidden) {
          if (mobileRafId) {
            window.cancelAnimationFrame(mobileRafId);
            mobileRafId = 0;
          }
        } else if (mobileRunning && !mobileRafId && prefsRef.current.snowfallEnabled && !reducedMotionRef.current) {
          mobileRafId = window.requestAnimationFrame(tickMobile);
        }
      };
      document.addEventListener('visibilitychange', onVisMobile);
      if (!document.hidden && prefsRef.current.snowfallEnabled && !reducedMotionRef.current) {
        mobileRafId = window.requestAnimationFrame(tickMobile);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }

      return () => {
        mobileRunning = false;
        if (mobileRafId) window.cancelAnimationFrame(mobileRafId);
        window.removeEventListener('resize', resizeMobile);
        document.removeEventListener('visibilitychange', onVisMobile);
      };
    }

    // ── Full desktop engine (optimized) ──
    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (flakesRef.current.length !== DESKTOP_FLAKE_COUNT) {
        flakesRef.current = Array.from({ length: DESKTOP_FLAKE_COUNT }, () => ({
          x: Math.random() * window.innerWidth,
          y: Math.random() * window.innerHeight,
          r: randomBetween(1.1, 3.2),
          vy: randomBetween(0.45, 1.25),
          vxDrift: randomBetween(0.22, 0.55),
          phase: Math.random() * Math.PI * 2,
          alpha: randomBetween(0.28, 0.85),
        }));
      }
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    let rafId = 0;
    let running = true;
    let lastTime = performance.now();
    let accumulator = 0;

    const stepPhysics = (dt: number, w: number, h: number, surfaces: SnowSurface[]) => {
      const balls = ballsRef.current;
      const burstQueue: PhysicsBall[] = [];
      let removedAny = false;

      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        if (b.isDragging) {
          b.restTimer = 0;
          continue;
        }

        const prevY = b.y;
        b.vy += GRAVITY * dt;
        b.vx *= AIR_DRAG_PER_STEP;
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        let onSurface = false;
        for (let sIdx = 0; sIdx < surfaces.length; sIdx++) {
          const s = surfaces[sIdx];
          if (
            s.top >= 58 &&
            s.top <= h - 18 &&
            b.vy >= 0 &&
            b.x >= s.left + 4 &&
            b.x <= s.left + s.width - 4 &&
            prevY + b.radius <= s.top + 12 &&
            b.y + b.radius >= s.top
          ) {
            b.y = s.top - b.radius;
            b.vy = Math.abs(b.vy) > 58 ? -b.vy * CARD_RESTITUTION : 0;
            b.vx *= SURFACE_FRICTION_PER_STEP;
            b.omega = b.vx / Math.max(8, b.radius);
            onSurface = true;

            if (Math.abs(b.vx) > 22 && prefsRef.current.accumulationEnabled) {
              const xRatio = (b.x - s.left) / Math.max(1, s.width);
              const eaten = wipeSnowSegments(
                s.segments,
                xRatio,
                s.kind === 'button' ? 0.12 : 0.06,
                0.08
              );
              if (eaten > 0) {
                b.radius = Math.min(MAX_SNOWBALL_RADIUS + 1, b.radius + eaten * 2.1);
                if (shouldBurstSnowball(b.radius)) burstQueue.push(b);
              }
            }
            break;
          }
        }

        b.onSurface = onSurface;
        b.rotation += (b.omega * dt * 180) / Math.PI;
        if (onSurface && Math.abs(b.vx) < 4) {
          b.vx = 0;
          b.omega = 0;
        }
      }

      for (let i = 0; i < balls.length; i++) {
        for (let j = i + 1; j < balls.length; j++) {
          if (resolveCircleCollisionImpulse(balls[i], balls[j], 0.18, 0.45)) {
            if (balls[i].y < balls[j].y) balls[i].onSurface = true;
            else balls[j].onSurface = true;
          }
        }
      }

      for (let i = balls.length - 1; i >= 0; i--) {
        const b = balls[i];
        if (!b.isDragging) {
          const speed = Math.hypot(b.vx, b.vy);
          if (b.onSurface && speed < 24) {
            b.restTimer = (b.restTimer ?? 0) + dt;
          } else {
            b.restTimer = 0;
          }

          if (b.y - b.radius > h + 70 || b.x + b.radius < -80 || b.x - b.radius > w + 80) {
            balls.splice(i, 1);
            removedAny = true;
          }
        }
      }

      if (burstQueue.length > 0) {
        burstBall(burstQueue[0]);
      } else if (removedAny) {
        syncBallIds();
      }
    };

    const tick = (nowMs: number) => {
      if (!running) return;
      if (document.hidden) {
        rafId = 0;
        return;
      }

      const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastTime) / 1000));
      lastTime = nowMs;
      const wallNow = Date.now();
      const timeSec = nowMs / 1000;
      const w = window.innerWidth;
      const h = window.innerHeight;

      ctx.clearRect(0, 0, w, h);

      const surfaces = prefsRef.current.accumulationEnabled ? surfacesRef.current : [];
      // Throttle getBoundingClientRect() to avoid 60fps forced layout reflow thrashing.
      if (surfaces.length > 0 && nowMs - lastRectSyncAtRef.current >= RECT_SYNC_INTERVAL_MS) {
        lastRectSyncAtRef.current = nowMs;
        for (let i = surfaces.length - 1; i >= 0; i--) {
          const s = surfaces[i];
          if (!s.el.isConnected) {
            surfaces.splice(i, 1);
            continue;
          }
          const r = s.el.getBoundingClientRect();
          s.left = r.left;
          s.top = r.top;
          s.width = r.width;
        }
      }

      // 1. Accumulated snowbanks on BOTH cards & buttons
      if (prefsRef.current.accumulationEnabled) {
        for (let i = 0; i < surfaces.length; i++) {
          const s = surfaces[i];
          if (s.top < 42 || s.top > h + 12) continue;
          drawSnowbank(ctx, s);
        }
      }

      // 2. Falling snowflakes (physically land & grow card + button snowbanks!)
      if (prefsRef.current.snowfallEnabled && !reducedMotionRef.current) {
        const flakes = flakesRef.current;
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          f.phase += 0.016;
          f.x += Math.sin(f.phase) * f.vxDrift;
          f.y += f.vy;

          let landed = false;
          if (prefsRef.current.accumulationEnabled && surfaces.length > 0 && f.r > 1.4) {
            for (let j = 0; j < surfaces.length; j++) {
              const s = surfaces[j];
              if (
                f.y >= s.top - 4 &&
                f.y <= s.top + 4 &&
                f.x >= s.left + 6 &&
                f.x <= s.left + s.width - 6
              ) {
                const segLen = s.segments.length;
                const idx = Math.min(
                  segLen - 1,
                  Math.max(0, Math.floor(((f.x - s.left) / Math.max(1, s.width)) * segLen))
                );
                if (s.segments[idx] < 1) {
                  s.segments[idx] = Math.min(1, s.segments[idx] + (s.kind === 'button' ? 0.075 : 0.05));
                }
                landed = true;
                break;
              }
            }
          }

          if (landed || f.y > h + 6) {
            f.y = -6 - Math.random() * 20;
            f.x = Math.random() * w;
          }
          if (f.x < -8) f.x = w + 6;
          if (f.x > w + 8) f.x = -6;

          ctx.globalAlpha = f.alpha;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // 3. Fixed-timestep physics accumulator
      if (ballsRef.current.length > 0) {
        accumulator += rawDt;
        let steps = 0;
        while (accumulator >= FIXED_PHYSICS_DT && steps < MAX_SUBSTEPS) {
          stepPhysics(FIXED_PHYSICS_DT, w, h, surfaces);
          accumulator -= FIXED_PHYSICS_DT;
          steps++;
        }
        if (steps >= MAX_SUBSTEPS) accumulator = 0;

        const balls = ballsRef.current;
        for (let i = 0; i < balls.length; i++) {
          const b = balls[i];
          const domEl = ballElsRef.current.get(b.id);
          if (domEl) {
            const d = b.radius * 2;
            domEl.style.width = `${d}px`;
            domEl.style.height = `${d}px`;
            domEl.style.transform = `translate3d(${b.x - b.radius}px, ${b.y - b.radius}px, 0) rotate(${b.rotation}deg)`;
          }
        }

        // Passive physics stack detection (3-ball instant or 2-ball after brief 0.35s rest!)
        const match = detectSnowmanStack(balls, {
          allowTwoBall: true,
          twoBallMinRestSec: TWO_BALL_REST_GRACE_SEC,
        });
        if (match) {
          const matchedBalls = match.ids
            .map((id) => balls.find((b) => b.id === id))
            .filter((b): b is PhysicsBall => Boolean(b));
          if (matchedBalls.length === match.kind) {
            const bBase = matchedBalls[0];
            const anchorSurf = findAnchorSurface(bBase.x, bBase.y + bBase.radius, 36);
            if (anchorSurf) {
              const sm = buildSnowmanOnSurface(
                anchorSurf,
                (bBase.x - anchorSurf.left) / Math.max(1, anchorSurf.width),
                matchedBalls.map((b) => b.radius),
                false
              );
              const idSet = new Set(match.ids);
              ballsRef.current = ballsRef.current.filter((b) => !idSet.has(b.id));
              if (snowmenRef.current.length >= MAX_TOTAL_SNOWMEN) {
                const oldest = snowmenRef.current.shift();
                if (oldest) burstSnowman(oldest, false);
              }
              snowmenRef.current = [...snowmenRef.current, sm];
              setSnowmanCount(snowmenRef.current.length);
              setCompletionToast(true);
              playWinterSound('complete', prefsRef.current.soundEnabled);
              spawnPuff(sm.x, sm.y - sm.rBase * 1.8, 22, sm.palette.scarf, 1.15);
              spawnRing(sm.x, sm.y - sm.rBase, sm.rBase * 0.7, sm.rBase * 2.4, sm.palette.scarf);
              syncBallIds();
            }
          }
        }
      } else {
        accumulator = 0;
      }

      // 4. Render World Snowmen + 1-Minute Burst Lifecycle + Auto Random Spawning
      let diedAny = false;
      for (let i = snowmenRef.current.length - 1; i >= 0; i--) {
        const sm = snowmenRef.current[i];
        const surf = surfaces.find((s) => s.key === sm.cardKey);
        const expired = isSnowmanExpired(sm.bornAt, wallNow, SNOWMAN_LIFETIME_MS);
        const lostAnchor =
          !surf ||
          !surf.el.isConnected ||
          surf.top < 54 ||
          surf.top > h - 22 ||
          surf.left + surf.width < 20 ||
          surf.left > w - 20;

        if (expired || lostAnchor) {
          burstSnowman(sm, expired);
          snowmenRef.current.splice(i, 1);
          diedAny = true;
          continue;
        }
        sm.x = surf.left + surf.width * sm.offsetXRatio;
        sm.y = surf.top;
        drawCanvasSnowman(ctx, sm, wallNow, timeSec, reducedMotionRef.current);
      }
      if (diedAny) {
        setSnowmanCount(snowmenRef.current.length);
        // Queue a quick replacement if an old snowman burst after 1 min!
        nextAutoSpawnAtRef.current = Math.min(nextAutoSpawnAtRef.current, wallNow + randomBetween(1800, 4000));
      }

      // Periodic automatic random snowman placement on fresh visible surfaces
      if (
        prefsRef.current.accumulationEnabled &&
        surfaces.length > 0 &&
        wallNow >= nextAutoSpawnAtRef.current
      ) {
        const autoCount = snowmenRef.current.filter((m) => m.isSample).length;
        if (autoCount < MAX_AUTO_SNOWMEN) {
          spawnRandomAutoSnowman();
        }
        nextAutoSpawnAtRef.current = wallNow + randomBetween(AUTO_SPAWN_MIN_MS, AUTO_SPAWN_MAX_MS);
      }

      // 5. Shockwave rings
      const rings = ringsRef.current;
      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.life++;
        const p = ring.life / ring.maxLife;
        if (p >= 1) {
          rings.splice(i, 1);
          continue;
        }
        ring.r = ring.maxR * p;
        ctx.globalAlpha = (1 - p) * 0.65;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 2.5 * (1 - p);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 6. Snow puffs & burst particles
      const puffs = puffsRef.current;
      for (let i = puffs.length - 1; i >= 0; i--) {
        const pt = puffs[i];
        pt.life++;
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.1;
        const pct = 1 - pt.life / pt.maxLife;
        if (pct <= 0) {
          puffs.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, pct * 0.92);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r * pct, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      const hasWork =
        (prefsRef.current.snowfallEnabled && !reducedMotionRef.current) ||
        prefsRef.current.accumulationEnabled ||
        ballsRef.current.length > 0 ||
        snowmenRef.current.length > 0 ||
        puffsRef.current.length > 0 ||
        ringsRef.current.length > 0;

      if (hasWork) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (running && !rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    prefsReady,
    isMobile,
    prefs.snowfallEnabled,
    prefs.accumulationEnabled,
    reducedMotion,
    buildSnowmanOnSurface,
    burstBall,
    burstSnowman,
    findAnchorSurface,
    spawnPuff,
    spawnRandomAutoSnowman,
    spawnRing,
    syncBallIds,
  ]);

  const handleResetAll = () => {
    killSnowmenAndFloatingBalls(true);
    segmentCacheRef.current.clear();
    nextAutoSpawnAtRef.current = Date.now() + randomBetween(AUTO_SPAWN_MIN_MS, AUTO_SPAWN_MAX_MS);
    measureSurfaces(true);
  };

  if (!prefsReady) return null;

  // Mobile (< 768px): ONLY tiny lightweight snowfall canvas — zero snowmen, snowballs, collection, or Winter button!
  if (isMobile) {
    return <canvas ref={canvasRef} className="winter-canvas" aria-hidden="true" />;
  }

  return (
    <>
      <canvas ref={canvasRef} className="winter-canvas" aria-hidden="true" />

      {ballIds.map((meta) => (
        <div
          key={meta.id}
          ref={(el) => {
            if (el) ballElsRef.current.set(meta.id, el);
            else ballElsRef.current.delete(meta.id);
          }}
          role="button"
          tabIndex={0}
          aria-label="Draggable snowball. Drop onto another ball to build a snowman instantly!"
          className={`winter-snowball${meta.isDragging ? ' is-dragging' : ''}${meta.radius >= 31 ? ' is-near-burst' : ''}`}
          style={{ width: `${meta.radius * 2}px`, height: `${meta.radius * 2}px` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            const b = ballsRef.current.find((x) => x.id === meta.id);
            if (!b) return;
            b.isDragging = true;
            b.restTimer = 0;
            dragRef.current = {
              id: b.id,
              pointerId: e.pointerId,
              offsetX: e.clientX - b.x,
              offsetY: e.clientY - b.y,
              lastX: b.x,
              lastY: b.y,
              lastT: performance.now(),
              vx: 0,
              vy: 0,
            };
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            syncBallIds();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const b = ballsRef.current.find((x) => x.id === meta.id);
              if (b) {
                b.radius += 5;
                if (shouldBurstSnowball(b.radius)) burstBall(b);
                else syncBallIds();
              }
            }
          }}
        />
      ))}

      <div className="winter-dock">
        {completionToast && (
          <div className="winter-toast" role="status">
            <span>Your Debuggerzz Snowman is Ready! ⛄</span>
            <button
              type="button"
              className="winter-icon-close"
              aria-label="Dismiss snowman message"
              onClick={() => setCompletionToast(false)}
            >
              <X size={12} />
            </button>
          </div>
        )}

        {panelOpen && (
          <div className="winter-panel">
            <div className="winter-panel-header">
              <span className="winter-panel-title">
                <Snowflake size={13} style={{ color: '#22c55e' }} />
                Winter Physics Lab
              </span>
              <button
                type="button"
                className="winter-icon-close"
                aria-label="Close winter panel"
                onClick={() => setPanelOpen(false)}
              >
                <X size={13} />
              </button>
            </div>

            <div className="winter-panel-tip">
              <strong>Drag</strong> across snow on <strong>cards &amp; buttons</strong> to roll snowballs (hover only brushes snow). Drop one ball on top of another for an instant <strong>2-ball</strong> snowman, drop a 3rd to make it <strong>3-ball</strong>! Snowmen burst after <strong>1 min</strong> &amp; fresh ones appear randomly. Merge past <strong>{MAX_SNOWBALL_RADIUS * 2}px</strong> to burst!
            </div>

            <div className="winter-btn-row">
              <button
                type="button"
                className="winter-btn winter-btn-primary"
                onClick={() => {
                  const first = surfacesRef.current.find(
                    (s) => s.el.isConnected && s.kind === 'card' && s.top >= 110 && s.top <= window.innerHeight - 80
                  );
                  const rx = first
                    ? first.left + first.width * randomBetween(0.2, 0.8)
                    : window.innerWidth * randomBetween(0.25, 0.72);
                  const ry = first ? Math.max(76, first.top - 95) : 110;
                  spawnBall(rx, ry, randomBetween(12, 20), (Math.random() - 0.5) * 70, -50);
                }}
              >
                <Plus size={12} /> Drop Snowball
              </button>
              <button
                type="button"
                className="winter-btn"
                onClick={() => {
                  measureSurfaces(false);
                  spawnRandomAutoSnowman();
                }}
              >
                <Sparkles size={12} /> Random
              </button>
            </div>

            <button type="button" className="winter-btn" onClick={handleResetAll}>
              <RotateCcw size={12} /> Reset Snow &amp; Snowmen
            </button>

            <div className="winter-toggles">
              <div className="winter-toggle-row">
                <span>Snowfall</span>
                <button
                  type="button"
                  className={`winter-switch${prefs.snowfallEnabled ? ' is-on' : ''}`}
                  aria-pressed={prefs.snowfallEnabled}
                  onClick={() => updatePrefs({ snowfallEnabled: !prefs.snowfallEnabled })}
                >
                  {prefs.snowfallEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="winter-toggle-row">
                <span>Cards, Buttons &amp; Snowmen</span>
                <button
                  type="button"
                  className={`winter-switch${prefs.accumulationEnabled ? ' is-on' : ''}`}
                  aria-pressed={prefs.accumulationEnabled}
                  onClick={() => updatePrefs({ accumulationEnabled: !prefs.accumulationEnabled })}
                >
                  {prefs.accumulationEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="winter-toggle-row">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  {prefs.soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                  Sound Effects
                </span>
                <button
                  type="button"
                  className={`winter-switch${prefs.soundEnabled ? ' is-on' : ''}`}
                  aria-pressed={prefs.soundEnabled}
                  onClick={() => updatePrefs({ soundEnabled: !prefs.soundEnabled })}
                >
                  {prefs.soundEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          className={`winter-fab${prefs.snowfallEnabled ? ' is-active' : ''}`}
          onClick={() => setPanelOpen((v) => !v)}
          aria-expanded={panelOpen}
          aria-label="Toggle Winter Wonderland controls"
        >
          <Snowflake size={14} className="winter-fab-flake" />
          <span>Winter</span>
          <span className="winter-fab-badge">⛄ {snowmanCount}</span>
        </button>
      </div>
    </>
  );
}
