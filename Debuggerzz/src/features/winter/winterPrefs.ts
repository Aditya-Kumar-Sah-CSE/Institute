export interface WinterPreferences {
  snowfallEnabled: boolean;
  accumulationEnabled: boolean;
  soundEnabled: boolean;
  snowmanStage: 0 | 1 | 2 | 3;
}

export const WINTER_PREFS_STORAGE_KEY = 'debuggerzz_winter_prefs_v1';

export const FIXED_PHYSICS_DT = 1 / 60;
export const MAX_SNOWBALL_RADIUS = 38;
export const MIN_SNOWBALL_RADIUS = 10;
export const SNOWBALL_BURST_RADIUS = 38;
export const SNOW_SEGMENTS_PER_CARD = 20;
export const SNOW_SEGMENTS_PER_BUTTON = 10;
/** Every snowman bursts gracefully after 1 minute (60,000 ms) */
export const SNOWMAN_LIFETIME_MS = 60_000;
/** Target automatic snowmen active at once */
export const MAX_AUTO_SNOWMEN = 2;
/** Hard cap on total simultaneous snowmen (auto + user-built) */
export const MAX_TOTAL_SNOWMEN = 6;

/** Always red carrot nose across every snowman palette */
export const SNOWMAN_CARROT_COLOR = '#dc2626';

export interface SnowmanPalette {
  name: string;
  cap: string;
  capDark: string;
  trim: string;
  scarf: string;
  scarfDark: string;
  button: string;
}

/** Cozy randomized winter cloth palettes (no bright neon blue/purple chrome) */
export const SNOWMAN_CLOTH_PALETTES: readonly SnowmanPalette[] = [
  {
    name: 'emerald',
    cap: '#15803d',
    capDark: '#14532d',
    trim: '#ffffff',
    scarf: '#22c55e',
    scarfDark: '#16a34a',
    button: '#1f2937',
  },
  {
    name: 'crimson',
    cap: '#b91c1c',
    capDark: '#7f1d1d',
    trim: '#fef2f2',
    scarf: '#dc2626',
    scarfDark: '#991b1b',
    button: '#171717',
  },
  {
    name: 'amber',
    cap: '#b45309',
    capDark: '#78350f',
    trim: '#fffbeb',
    scarf: '#d97706',
    scarfDark: '#92400e',
    button: '#1f2937',
  },
  {
    name: 'burgundy',
    cap: '#9f1239',
    capDark: '#6b0f2a',
    trim: '#fff1f2',
    scarf: '#be123c',
    scarfDark: '#881337',
    button: '#1f2937',
  },
  {
    name: 'charcoal',
    cap: '#27272a',
    capDark: '#18181b',
    trim: '#f4f4f5',
    scarf: '#3f3f46',
    scarfDark: '#27272a',
    button: '#d97706',
  },
  {
    name: 'pine-teal',
    cap: '#0f766e',
    capDark: '#115e59',
    trim: '#f0fdfa',
    scarf: '#14b8a6',
    scarfDark: '#0d9488',
    button: '#1f2937',
  },
  {
    name: 'slate',
    cap: '#334155',
    capDark: '#1e293b',
    trim: '#f8fafc',
    scarf: '#475569',
    scarfDark: '#334155',
    button: '#22c55e',
  },
  {
    name: 'cocoa',
    cap: '#7c2d12',
    capDark: '#431407',
    trim: '#fefce8',
    scarf: '#c2410c',
    scarfDark: '#9a3412',
    button: '#171717',
  },
];

export function pickRandomSnowmanPalette(rng: () => number = Math.random): SnowmanPalette {
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * SNOWMAN_CLOTH_PALETTES.length);
  return SNOWMAN_CLOTH_PALETTES[idx];
}

export const DEFAULT_WINTER_PREFS: WinterPreferences = {
  snowfallEnabled: true,
  accumulationEnabled: true,
  soundEnabled: false,
  snowmanStage: 0,
};

export interface PhysicsBall {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  omega: number; // rad/s angular velocity for no-slip rolling
  radius: number;
  rotation: number; // degrees
  isDragging?: boolean;
  isSample?: boolean;
  restTimer?: number;
  onSurface?: boolean;
}

export interface WorldSnowman {
  id: string;
  /** Strictly anchored card key — snowmen never float unanchored */
  cardKey: string;
  offsetXRatio: number;
  x: number;
  y: number; // bottom contact point Y
  balls: 2 | 3;
  rBase: number;
  rMid?: number;
  rHead: number;
  palette: SnowmanPalette;
  swayPhase: number;
  isSample: boolean;
  bornAt: number;
}

export interface SnowmanStackMatch {
  kind: 2 | 3;
  ids: [string, string] | [string, string, string];
}

export function sanitizeWinterPrefs(raw: unknown): WinterPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WINTER_PREFS };
  const obj = raw as Record<string, unknown>;
  const stageNum = Number(obj.snowmanStage);
  const snowmanStage: 0 | 1 | 2 | 3 =
    stageNum === 1 || stageNum === 2 || stageNum === 3 ? stageNum : 0;
  return {
    snowfallEnabled: typeof obj.snowfallEnabled === 'boolean' ? obj.snowfallEnabled : true,
    accumulationEnabled: typeof obj.accumulationEnabled === 'boolean' ? obj.accumulationEnabled : true,
    soundEnabled: typeof obj.soundEnabled === 'boolean' ? obj.soundEnabled : false,
    snowmanStage,
  };
}

export function loadWinterPrefs(): WinterPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_WINTER_PREFS };
  try {
    const raw = window.localStorage.getItem(WINTER_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WINTER_PREFS };
    return sanitizeWinterPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_WINTER_PREFS };
  }
}

export function saveWinterPrefs(prefs: WinterPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WINTER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

/** Compute visual diameter (px) of a snowball from its collected snow units (1..8). */
export function calcSnowballDiameter(units: number): number {
  const clamped = Math.max(1, Math.min(8, Number.isFinite(units) ? units : 1));
  return Math.round(28 + (clamped - 1) * 5.2);
}

/** Compute area-conserving merged radius when two snowballs combine. */
export function calcMergedRadius(rA: number, rB: number): number {
  const merged = Math.sqrt(rA * rA + rB * rB) * 0.96;
  return Math.round(merged * 10) / 10;
}

/** Returns true when a snowball has grown too big and should burst! */
export function shouldBurstSnowball(radius: number): boolean {
  return Number.isFinite(radius) && radius >= SNOWBALL_BURST_RADIUS;
}

/** Check whether two draggable snowballs overlap closely enough to merge. */
export function shouldMergeSnowballs(
  a: { x: number; y: number; radius?: number; units?: number },
  b: { x: number; y: number; radius?: number; units?: number }
): boolean {
  const ra = a.radius ?? calcSnowballDiameter(a.units ?? 1) / 2;
  const rb = b.radius ?? calcSnowballDiameter(b.units ?? 1) / 2;
  const dist = Math.hypot(a.x - b.x, a.y - b.y);
  return dist < (ra + rb) * 0.68;
}

/**
 * Impulse-based 2D circle-circle collision solver with:
 * - Solid-disc mass (r^2) and moment of inertia (0.5 * m * r^2)
 * - Baumgarte/projection positional correction to eliminate sinking/jitter
 * - Restitution damping for low-velocity resting stacks
 * - Coulomb tangential friction transferring spin (omega)
 */
export function resolveCircleCollisionImpulse(
  a: PhysicsBall,
  b: PhysicsBall,
  restitution = 0.22,
  friction = 0.38
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = a.radius + b.radius;
  if (dist <= 0.0001 || dist >= minDist) return false;

  const nx = dx / dist;
  const ny = dy / dist;
  const penetration = minDist - dist;

  const mA = a.radius * a.radius;
  const mB = b.radius * b.radius;
  const invMA = a.isDragging ? 0 : 1 / mA;
  const invMB = b.isDragging ? 0 : 1 / mB;
  const invMSum = invMA + invMB;
  if (invMSum === 0) return false;

  // Positional correction (prevents sinking & jitter on stacked snowballs)
  const slop = 0.15;
  const percent = 0.48;
  const corrMag = (Math.max(penetration - slop, 0) / invMSum) * percent;
  if (!a.isDragging) {
    a.x -= nx * corrMag * invMA;
    a.y -= ny * corrMag * invMA;
  }
  if (!b.isDragging) {
    b.x += nx * corrMag * invMB;
    b.y += ny * corrMag * invMB;
  }

  // Contact point vectors from centers
  const rAx = nx * a.radius;
  const rAy = ny * a.radius;
  const rBx = -nx * b.radius;
  const rBy = -ny * b.radius;

  // Relative velocity at contact (including angular omega x r = (-omega*ry, omega*rx))
  const vAx = a.vx - a.omega * rAy;
  const vAy = a.vy + a.omega * rAx;
  const vBx = b.vx - b.omega * rBy;
  const vBy = b.vy + b.omega * rBx;
  const rvx = vBx - vAx;
  const rvy = vBy - vAy;

  const velAlongNormal = rvx * nx + rvy * ny;
  if (velAlongNormal > 0) return true;

  // Suppress micro-bounces when balls are resting in a stack
  const e = Math.abs(velAlongNormal) < 48 ? 0 : restitution;
  const invIA = a.isDragging ? 0 : 2 / (mA * a.radius * a.radius);
  const invIB = b.isDragging ? 0 : 2 / (mB * b.radius * b.radius);

  const rACrossN = rAx * ny - rAy * nx;
  const rBCrossN = rBx * ny - rBy * nx;
  const denom = invMSum + rACrossN * rACrossN * invIA + rBCrossN * rBCrossN * invIB;
  const j = (-(1 + e) * velAlongNormal) / denom;

  const impX = j * nx;
  const impY = j * ny;
  if (!a.isDragging) {
    a.vx -= impX * invMA;
    a.vy -= impY * invMA;
    a.omega -= rACrossN * j * invIA;
  }
  if (!b.isDragging) {
    b.vx += impX * invMB;
    b.vy += impY * invMB;
    b.omega += rBCrossN * j * invIB;
  }

  // Coulomb tangential friction impulse (induces natural rolling spin)
  const txRaw = rvx - velAlongNormal * nx;
  const tyRaw = rvy - velAlongNormal * ny;
  const tLen = Math.hypot(txRaw, tyRaw);
  if (tLen > 0.0001) {
    const tx = txRaw / tLen;
    const ty = tyRaw / tLen;
    const rACrossT = rAx * ty - rAy * tx;
    const rBCrossT = rBx * ty - rBy * tx;
    const tDenom = invMSum + rACrossT * rACrossT * invIA + rBCrossT * rBCrossT * invIB;
    let jt = -(rvx * tx + rvy * ty) / tDenom;
    const maxFriction = friction * j;
    jt = Math.max(-maxFriction, Math.min(maxFriction, jt));

    if (!a.isDragging) {
      a.vx -= jt * tx * invMA;
      a.vy -= jt * ty * invMA;
      a.omega -= rACrossT * jt * invIA;
    }
    if (!b.isDragging) {
      b.vx += jt * tx * invMB;
      b.vy += jt * ty * invMB;
      b.omega += rBCrossT * jt * invIB;
    }
  }

  return true;
}

/**
 * Detect whether 3 balls (preferred immediately) OR 2 balls (after optional rest grace period)
 * are stacked vertically to form a snowman!
 */
export function detectSnowmanStack(
  balls: Array<{
    id: string;
    x: number;
    y: number;
    radius: number;
    isDragging?: boolean;
    restTimer?: number;
  }>,
  options: { allowTwoBall?: boolean; twoBallMinRestSec?: number } = {}
): SnowmanStackMatch | null {
  const candidates = balls.filter((b) => !b.isDragging);
  if (candidates.length < 2) return null;

  const isVerticallyStacked = (
    lower: { x: number; y: number; radius: number },
    upper: { x: number; y: number; radius: number }
  ) => {
    const dx = Math.abs(upper.x - lower.x);
    const dy = lower.y - upper.y;
    const maxX = Math.max(lower.radius, upper.radius) * 0.95 + 14;
    return (
      dx <= maxX &&
      dy >= (lower.radius + upper.radius) * 0.35 &&
      dy <= (lower.radius + upper.radius) * 1.45
    );
  };

  // 1. Prefer 3-ball stack immediately when present
  if (candidates.length >= 3) {
    for (let i = 0; i < candidates.length; i++) {
      const base = candidates[i];
      for (let j = 0; j < candidates.length; j++) {
        if (j === i) continue;
        const mid = candidates[j];
        if (!isVerticallyStacked(base, mid)) continue;
        for (let k = 0; k < candidates.length; k++) {
          if (k === i || k === j) continue;
          const head = candidates[k];
          if (isVerticallyStacked(mid, head)) {
            return { kind: 3, ids: [base.id, mid.id, head.id] };
          }
        }
      }
    }
  }

  // 2. Allow 2-ball snowman (base + head)
  if (options.allowTwoBall === false) return null;
  const minRest = options.twoBallMinRestSec ?? 0;
  for (let i = 0; i < candidates.length; i++) {
    const base = candidates[i];
    if ((base.restTimer ?? 0) < minRest) continue;
    for (let j = 0; j < candidates.length; j++) {
      if (j === i) continue;
      const head = candidates[j];
      if ((head.restTimer ?? 0) < minRest) continue;
      if (isVerticallyStacked(base, head)) {
        return { kind: 2, ids: [base.id, head.id] };
      }
    }
  }

  return null;
}

/**
 * Check whether a snowman has reached or exceeded its lifetime (default 60s) and should burst.
 */
export function isSnowmanExpired(
  bornAt: number,
  nowMs: number,
  lifetimeMs = SNOWMAN_LIFETIME_MS
): boolean {
  return Number.isFinite(bornAt) && Number.isFinite(nowMs) && nowMs - bornAt >= lifetimeMs;
}

/**
 * Check whether two snowballs released via drag-drop are vertically stacked enough
 * to immediately form a 2-ball snowman (returns ordered [lower, upper] or null).
 */
export function detectDropStackPair<T extends { id: string; x: number; y: number; radius: number }>(
  dragged: T,
  others: T[]
): [T, T] | null {
  let best: { pair: [T, T]; dist: number } | null = null;
  for (let i = 0; i < others.length; i++) {
    const o = others[i];
    if (o.id === dragged.id) continue;
    const dx = Math.abs(dragged.x - o.x);
    const maxR = Math.max(dragged.radius, o.radius);
    const sumR = dragged.radius + o.radius;
    if (dx > maxR * 1.32 + 18) continue;

    const absDy = Math.abs(dragged.y - o.y);
    if (absDy < sumR * 0.2 || absDy > sumR * 2.1) continue;

    const pair: [T, T] = dragged.y < o.y ? [o, dragged] : [dragged, o];
    const dist = Math.hypot(dx, absDy);
    if (!best || dist < best.dist) {
      best = { pair, dist };
    }
  }
  return best ? best.pair : null;
}

/** Backward-compatible 3-ball stack helper. */
export function detectVerticalSnowmanStack(
  balls: Array<{ id: string; x: number; y: number; radius: number; isDragging?: boolean }>
): [string, string, string] | null {
  const match = detectSnowmanStack(balls, { allowTwoBall: false });
  return match && match.kind === 3 ? (match.ids as [string, string, string]) : null;
}

/** Check whether a dropped snowball lands inside a target rectangular drop zone. */
export function isPointInRect(
  x: number,
  y: number,
  rect: { left: number; right: number; top: number; bottom: number },
  padding = 24
): boolean {
  return (
    x >= rect.left - padding &&
    x <= rect.right + padding &&
    y >= rect.top - padding &&
    y <= rect.bottom + padding
  );
}

/** Erase snow locally from a card's heightmap segments around normalized xRatio (0..1). Returns total wiped amount. */
export function wipeSnowSegments(
  segments: number[],
  xRatio: number,
  brushRadiusRatio = 0.08,
  strength = 0.55
): number {
  const len = segments.length;
  if (len === 0) return 0;
  let wiped = 0;
  for (let i = 0; i < len; i++) {
    const segCenter = (i + 0.5) / len;
    const dist = Math.abs(segCenter - xRatio);
    if (dist <= brushRadiusRatio) {
      const falloff = 1 - dist / brushRadiusRatio;
      const before = segments[i];
      const delta = Math.min(before, strength * falloff);
      segments[i] = Math.max(0, before - delta);
      wiped += delta;
    }
  }
  return wiped;
}

/** Subtle Web Audio API winter sound synthesis (strictly opt-in; zero external files). */
let sharedAudioCtx: AudioContext | null = null;

export function playWinterSound(
  kind: 'collect' | 'wipe' | 'merge' | 'burst' | 'stack' | 'complete',
  enabled: boolean
): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    const ctx = sharedAudioCtx;
    const now = ctx.currentTime;

    if (kind === 'collect' || kind === 'wipe') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'wipe' ? 760 : 980, now);
      osc.frequency.exponentialRampToValueAtTime(kind === 'wipe' ? 1120 : 1480, now + 0.07);
      gain.gain.setValueAtTime(kind === 'wipe' ? 0.018 : 0.032, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (kind === 'merge') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.13);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    } else if (kind === 'burst') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.19);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (kind === 'stack') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + i * 0.075;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.042, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.3);
      });
    }
  } catch {
    // Ignore audio permission or context errors gracefully
  }
}
