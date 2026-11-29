export type GameThemeId = 'sunny' | 'snow' | 'sunset' | 'aurora' | 'storm';

export type MascotExpression = 'jump' | 'celebrate' | 'hurt' | 'sad' | 'weep' | 'fire';

export type BirdKind =
  | 'NORMAL'
  | 'STRONG'
  | 'GOLDEN'
  | 'POWER'
  | 'EXPLOSIVE'
  | 'REGEN'
  | 'SHIELD'
  | 'UNBREAKABLE'
  | 'BOSS_CORE'
  | 'BOSS_SHIELD';

export type SkyDropKind =
  | 'HEART'
  | 'SHIELD'
  | 'COIN'
  | 'MAGNET'
  | 'FIRE_DASH'
  | 'STAR_BOOST'
  | 'CLONE_SQUAD'
  | 'SNOW_FREEZE'
  | 'WIDE_PADDLE';

export interface BirdEntity {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  baseY: number;
  bobPhase: number;
  wingPhase: number;
  color: string;
  type: BirdKind;
  durability: number;
  maxDurability: number;
  scoreValue: number;
  destroyed: boolean;
  hitFlashTime: number;
  shieldActive?: boolean;
  attackCooldown: number;
}

export interface BirdProjectile {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  kind: 'feather' | 'ember' | 'ice';
}

export interface SkyDrop {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  kind: SkyDropKind;
  color: string;
  label: string;
  emoji: string;
  wobblePhase: number;
}

export interface WeatherParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
}

export interface ThemeDefinition {
  id: GameThemeId;
  label: string;
  emoji: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  accentColor: string;
  tintOverlay: string;
  weatherType: 'sunbeams' | 'snow' | 'clouds' | 'stars' | 'rain';
  wikiQuery: string;
  picsumIds: number[];
}

export const THEME_CONFIGS: Record<GameThemeId, ThemeDefinition> = {
  sunny: {
    id: 'sunny',
    label: 'Sunny Sky',
    emoji: '☀️',
    skyTop: '#0284c7',
    skyMid: '#38bdf8',
    skyBottom: '#bae6fd',
    accentColor: '#facc15',
    tintOverlay: 'rgba(12, 34, 68, 0.36)',
    weatherType: 'sunbeams',
    wikiQuery: 'sunny blue sky meadow clouds landscape',
    picsumIds: [10, 11, 15, 28],
  },
  snow: {
    id: 'snow',
    label: 'Snowy Peaks',
    emoji: '❄️',
    skyTop: '#0f172a',
    skyMid: '#1e3a5f',
    skyBottom: '#7dd3fc',
    accentColor: '#e0f2fe',
    tintOverlay: 'rgba(10, 22, 46, 0.45)',
    weatherType: 'snow',
    wikiQuery: 'snowy mountain winter landscape sky',
    picsumIds: [29, 256, 326, 405],
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset Horizon',
    emoji: '🌅',
    skyTop: '#311042',
    skyMid: '#be185d',
    skyBottom: '#fb923c',
    accentColor: '#fdba74',
    tintOverlay: 'rgba(24, 12, 38, 0.42)',
    weatherType: 'clouds',
    wikiQuery: 'golden sunset sky clouds horizon',
    picsumIds: [16, 17, 104, 136],
  },
  aurora: {
    id: 'aurora',
    label: 'Night Aurora',
    emoji: '🌌',
    skyTop: '#030712',
    skyMid: '#0f172a',
    skyBottom: '#134e4a',
    accentColor: '#2dd4bf',
    tintOverlay: 'rgba(5, 10, 24, 0.46)',
    weatherType: 'stars',
    wikiQuery: 'aurora borealis night sky',
    picsumIds: [903, 984, 1002, 1036],
  },
  storm: {
    id: 'storm',
    label: 'Neon Storm',
    emoji: '⚡',
    skyTop: '#09090b',
    skyMid: '#1e1b4b',
    skyBottom: '#312e81',
    accentColor: '#a855f7',
    tintOverlay: 'rgba(7, 10, 24, 0.52)',
    weatherType: 'rain',
    wikiQuery: 'storm clouds dramatic sky',
    picsumIds: [179, 249, 258, 307],
  },
};

const bgImageCache = new Map<GameThemeId, HTMLImageElement>();
const bgFetchInFlight = new Set<GameThemeId>();

function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new window.Image();
    img.decoding = 'async';
    const timeout = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Fetches lightweight (<100KB) themed landscape/sky background images from
 * Wikimedia Commons & Lorem Picsum with zero auth keys and caches them for
 * 60fps canvas rendering. Never blocks or crashes offline.
 */
export async function prefetchThemeBackground(themeId: GameThemeId): Promise<HTMLImageElement | null> {
  const existing = bgImageCache.get(themeId);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return existing;
  }
  if (bgFetchInFlight.has(themeId) || typeof window === 'undefined') {
    return existing ?? null;
  }

  bgFetchInFlight.add(themeId);
  const cfg = THEME_CONFIGS[themeId];

  try {
    // Source 1: Wikimedia Commons CORS-enabled open search API (960px lightweight thumb)
    try {
      const wikiUrl =
        `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(cfg.wikiQuery)}` +
        `&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url&iiurlwidth=960&origin=*&format=json`;
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch(wikiUrl, { signal: controller.signal });
      window.clearTimeout(timer);

      if (res.ok) {
        const json = await res.json();
        const pages = json?.query?.pages ? Object.values(json.query.pages) as Array<{
          imageinfo?: Array<{ thumburl?: string; url?: string }>;
        }> : [];
        const candidates = pages
          .map((p) => p.imageinfo?.[0]?.thumburl || p.imageinfo?.[0]?.url)
          .filter((u): u is string => Boolean(u && /\.(jpe?g|png|webp)(\?|$)/i.test(u)));

        if (candidates.length > 0) {
          const pickedUrl = candidates[Math.floor(Math.random() * candidates.length)];
          const loaded = await loadImageElement(pickedUrl);
          if (loaded) {
            bgImageCache.set(themeId, loaded);
            return loaded;
          }
        }
      }
    } catch {
      // Fall through cleanly to secondary lightweight API
    }

    // Source 2: Lorem Picsum lightweight resized WebP endpoint
    const fallbackId = cfg.picsumIds[Math.floor(Math.random() * cfg.picsumIds.length)];
    let picsumUrl = `https://picsum.photos/id/${fallbackId}/960/540.webp?blur=1`;

    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3000);
      const listRes = await fetch(`https://picsum.photos/v2/list?page=${Math.floor(Math.random() * 4) + 1}&limit=20`, {
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (listRes.ok) {
        const list = (await listRes.json()) as Array<{ id: string; width: number; height: number }>;
        const landscape = list.filter((item) => item.width > item.height);
        if (landscape.length > 0) {
          const pick = landscape[Math.floor(Math.random() * landscape.length)];
          picsumUrl = `https://picsum.photos/id/${pick.id}/960/540.webp?blur=1`;
        }
      }
    } catch {
      // Keep deterministic Picsum ID URL
    }

    const loadedPicsum = await loadImageElement(picsumUrl);
    if (loadedPicsum) {
      bgImageCache.set(themeId, loadedPicsum);
      return loadedPicsum;
    }
    return null;
  } finally {
    bgFetchInFlight.delete(themeId);
  }
}

export function getCachedThemeImage(themeId: GameThemeId): HTMLImageElement | null {
  const img = bgImageCache.get(themeId);
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

export function createWeatherParticles(count: number, width: number, height: number): WeatherParticle[] {
  return Array.from({ length: count }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    vx: (Math.random() - 0.5) * 0.8,
    vy: 0.7 + Math.random() * 1.9,
    size: 1.5 + Math.random() * 3.2,
    alpha: 0.25 + Math.random() * 0.55,
  }));
}

/**
 * Draws the sky/theme background (fetched API image blended over rich procedural
 * sky gradient + animated weather overlay like snowfall, sunbeams, or aurora stars).
 */
export function drawThemedBackground(
  ctx: CanvasRenderingContext2D,
  themeId: GameThemeId,
  width: number,
  height: number,
  tick: number,
  weather: WeatherParticle[],
  perfQuality: 'HIGH' | 'MEDIUM' | 'LOW',
  delta: number
): void {
  const theme = THEME_CONFIGS[themeId];

  // 1. Procedural Sky Gradient (instant frame-1 guarantee)
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, theme.skyTop);
  grad.addColorStop(0.55, theme.skyMid);
  grad.addColorStop(1, theme.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Cached Online Theme Background Image (scaled cover + subtle atmospheric tint)
  const bgImg = getCachedThemeImage(themeId);
  if (bgImg) {
    const imgRatio = bgImg.naturalWidth / bgImg.naturalHeight;
    const canvasRatio = width / height;
    let drawW = width;
    let drawH = height;
    let drawX = 0;
    let drawY = 0;
    if (imgRatio > canvasRatio) {
      drawW = height * imgRatio;
      drawX = (width - drawW) / 2;
    } else {
      drawH = width / imgRatio;
      drawY = (height - drawH) / 2;
    }
    ctx.save();
    ctx.globalAlpha = 0.58;
    ctx.drawImage(bgImg, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Darken slightly so flying birds, projectiles, and mascot pop cleanly
  ctx.fillStyle = theme.tintOverlay;
  ctx.fillRect(0, 0, width, height);

  // 3. Theme-specific Sky & Weather Accents
  if (theme.weatherType === 'sunbeams') {
    ctx.save();
    const sunGrad = ctx.createRadialGradient(width * 0.86, height * 0.14, 12, width * 0.86, height * 0.14, 190);
    sunGrad.addColorStop(0, 'rgba(254, 240, 138, 0.85)');
    sunGrad.addColorStop(0.35, 'rgba(250, 204, 21, 0.25)');
    sunGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(width * 0.86, height * 0.14, 190, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (perfQuality === 'LOW') return;

  weather.forEach((p, idx) => {
    if (theme.weatherType === 'snow') {
      p.y += p.vy * 0.9 * delta;
      p.x += (Math.sin(tick * 0.02 + idx) * 0.65 + p.vx * 0.4) * delta;
      if (p.y > height + 8) {
        p.y = -8;
        p.x = Math.random() * width;
      }
      ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme.weatherType === 'rain') {
      p.y += p.vy * 3.4 * delta;
      p.x -= 0.7 * delta;
      if (p.y > height + 12) {
        p.y = -12;
        p.x = Math.random() * width;
      }
      ctx.strokeStyle = `rgba(167, 139, 250, ${p.alpha * 0.65})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - 3, p.y + 12);
      ctx.stroke();
    } else if (theme.weatherType === 'stars') {
      const twinkle = 0.35 + Math.abs(Math.sin(tick * 0.03 + idx)) * 0.65;
      ctx.fillStyle = `rgba(165, 243, 252, ${p.alpha * twinkle})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y * 0.65, p.size * 0.55, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Drifting sunlit clouds / sparkles
      p.x += (0.25 + p.size * 0.08) * delta;
      if (p.x > width + 30) p.x = -30;
      ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha * 0.25})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y * 0.55, p.size * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/**
 * Draws the flying 2D Spirit Mascot ball sprite with expressive moods:
 * jump, celebrate (kill/achievement), hurt, sad, weep, and fire dash.
 */
export function drawMascotBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  mood: MascotExpression,
  isFire: boolean,
  isShielded: boolean,
  tick: number,
  vx: number
): void {
  ctx.save();
  ctx.translate(x, y);

  // Subtle squash/stretch & directional lean
  const tilt = Math.max(-0.22, Math.min(0.22, vx * 0.02));
  const bounceSquash = mood === 'jump' ? 1 + Math.sin(tick * 0.35) * 0.06 : 1;
  ctx.rotate(tilt);
  ctx.scale(radius / 22, (radius / 22) * bounceSquash);

  // Fire aura or shield ring
  if (isFire || mood === 'fire') {
    const fireGlow = ctx.createRadialGradient(0, 0, 12, 0, 0, 34);
    fireGlow.addColorStop(0, 'rgba(251, 146, 60, 0.75)');
    fireGlow.addColorStop(0.6, 'rgba(239, 68, 68, 0.38)');
    fireGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = fireGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
  } else if (isShielded) {
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ears
  ctx.fillStyle = '#6c6158';
  ctx.strokeStyle = '#3b332d';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(-11, -17, 4.5, 8, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(11, -17, 4.5, 8, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Top Leaf
  ctx.save();
  ctx.rotate(Math.sin(tick * 0.16) * 0.12);
  ctx.fillStyle = '#67b875';
  ctx.strokeStyle = '#354b38';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(3, -23, 6.5, 3.6, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Waving Arms
  const armWave = mood === 'celebrate' ? Math.sin(tick * 0.45) * 6 : Math.sin(tick * 0.2) * 2.5;
  ctx.fillStyle = '#6a5f56';
  ctx.strokeStyle = '#3b332d';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(-20, 1 - armWave * 0.5, 5, 7, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(20, -2 - armWave * 0.6, 5, 7, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Main chubby body
  const bodyGrad = ctx.createLinearGradient(0, -20, 0, 21);
  bodyGrad.addColorStop(0, isFire ? '#b45309' : '#85796f');
  bodyGrad.addColorStop(1, isFire ? '#7c2d12' : '#584e47');
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = '#3b332d';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, 1, 20, 19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream belly
  ctx.fillStyle = '#f5ecdc';
  ctx.beginPath();
  ctx.ellipse(0, 7, 13.5, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Belly chevrons
  ctx.strokeStyle = '#5b5046';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  [-6, 0, 6].forEach((cx) => {
    ctx.beginPath();
    ctx.moveTo(cx - 2.5, 4);
    ctx.lineTo(cx, 1.5);
    ctx.lineTo(cx + 2.5, 4);
    ctx.stroke();
  });

  // Cheeks
  ctx.fillStyle = mood === 'hurt' ? 'rgba(239, 68, 68, 0.65)' : 'rgba(224, 154, 139, 0.72)';
  ctx.beginPath();
  ctx.ellipse(-11.5, -2.5, 3, 1.8, 0, 0, Math.PI * 2);
  ctx.ellipse(11.5, -2.5, 3, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dynamic Eyes & Expressions
  ctx.strokeStyle = '#2d241e';
  ctx.lineWidth = 1.9;
  if (mood === 'hurt') {
    // > < flinching eyes
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(-5.5, -7.5);
    ctx.lineTo(-10, -5);
    ctx.moveTo(10, -10);
    ctx.lineTo(5.5, -7.5);
    ctx.lineTo(10, -5);
    ctx.stroke();
  } else if (mood === 'sad' || mood === 'weep') {
    // Sad glossy eyes + brows
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-7.5, -7.5, 4.2, 0, Math.PI * 2);
    ctx.arc(7.5, -7.5, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(-7.5, -6.5, 2.2, 0, Math.PI * 2);
    ctx.arc(7.5, -6.5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Worried eyebrows
    ctx.beginPath();
    ctx.moveTo(-11, -11.5);
    ctx.lineTo(-5, -13.5);
    ctx.moveTo(11, -11.5);
    ctx.lineTo(5, -13.5);
    ctx.stroke();

    // Animated teardrops for weep/sad
    if (mood === 'weep') {
      const tearDropOffset = (tick % 16) * 0.45;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(-8.5, -2 + tearDropOffset, 2.1, 0, Math.PI * 2);
      ctx.arc(8.5, -2 + ((tearDropOffset + 3) % 7), 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (mood === 'celebrate') {
    // Sparkling golden star/happy arc eyes
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(-7.5, -8, 4.4, 0, Math.PI * 2);
    ctx.arc(7.5, -8, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2d241e';
    ctx.beginPath();
    ctx.arc(-7.5, -8, 2.1, 0, Math.PI * 2);
    ctx.arc(7.5, -8, 2.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Jump / Fire / Normal cute eyes
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-7.5, -7.8, 4.3, 0, Math.PI * 2);
    ctx.arc(7.5, -7.8, 4.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isFire ? '#dc2626' : '#2d241e';
    ctx.beginPath();
    ctx.arc(-7, -7.8, 2.3, 0, Math.PI * 2);
    ctx.arc(8, -7.8, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-8, -8.8, 0.9, 0, Math.PI * 2);
    ctx.arc(7, -8.8, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose & Mouth
  ctx.fillStyle = '#3b332d';
  ctx.beginPath();
  ctx.ellipse(0, -4.5, 2, 1.3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3b332d';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (mood === 'celebrate' || mood === 'jump') {
    ctx.arc(0, -2.5, 3.8, 0.1, Math.PI - 0.1);
  } else if (mood === 'hurt' || mood === 'sad' || mood === 'weep') {
    ctx.arc(0, 1.5, 3.5, Math.PI + 0.2, -0.2);
  } else {
    ctx.moveTo(-2.8, -2);
    ctx.quadraticCurveTo(0, 0, 2.8, -2);
  }
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws lightweight animated flying Birds replacing static rectangular bricks.
 */
export function drawFlyingBird(
  ctx: CanvasRenderingContext2D,
  b: BirdEntity,
  tick: number
): void {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const isBoss = b.type === 'BOSS_CORE';
  const facing = b.vx >= 0 ? 1 : -1;
  const flap = Math.sin(tick * 0.26 + b.wingPhase) * (isBoss ? 12 : 8);

  ctx.save();
  ctx.translate(cx, cy);

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(3, b.height * 0.36, b.width * 0.34, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);

  const rx = b.width * (isBoss ? 0.42 : 0.36);
  const ry = b.height * (isBoss ? 0.45 : 0.42);

  // Hit flash override
  const bodyColor =
    b.hitFlashTime > 0
      ? '#ffffff'
      : b.type === 'GOLDEN'
      ? '#fbbf24'
      : b.type === 'UNBREAKABLE'
      ? '#64748b'
      : b.color;

  // Tail feathers
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.moveTo(-rx * 0.78, 0);
  ctx.lineTo(-rx * 1.25, -ry * 0.45);
  ctx.lineTo(-rx * 1.15, ry * 0.35);
  ctx.closePath();
  ctx.fill();

  // Back Wing
  ctx.fillStyle = b.hitFlashTime > 0 ? '#ffffff' : 'rgba(255, 255, 255, 0.28)';
  ctx.beginPath();
  ctx.ellipse(-2, -ry * 0.35 + flap * 0.45, rx * 0.45, ry * 0.55, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Bird Body
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = b.type === 'GOLDEN' ? '#fef08a' : 'rgba(15, 23, 42, 0.75)';
  ctx.lineWidth = isBoss ? 3 : 1.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Light belly highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.beginPath();
  ctx.ellipse(rx * 0.14, ry * 0.24, rx * 0.52, ry * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Flapping Front Wing
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.moveTo(-rx * 0.2, 0);
  ctx.quadraticCurveTo(-rx * 0.15, -ry * 1.25 - flap, rx * 0.35, -ry * 0.25 - flap * 0.4);
  ctx.quadraticCurveTo(0, ry * 0.25, -rx * 0.2, 0);
  ctx.fill();
  ctx.stroke();

  // Sharp Beak
  ctx.fillStyle = b.type === 'EXPLOSIVE' ? '#ef4444' : '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(rx * 0.85, -ry * 0.22);
  ctx.lineTo(rx * 1.32, 0);
  ctx.lineTo(rx * 0.85, ry * 0.25);
  ctx.closePath();
  ctx.fill();

  // Expressive Bird Eye (fierce for boss/explosive/strong)
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(rx * 0.45, -ry * 0.22, isBoss ? 6 : 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = b.type === 'EXPLOSIVE' || isBoss ? '#dc2626' : '#0f172a';
  ctx.beginPath();
  ctx.arc(rx * 0.52, -ry * 0.22, isBoss ? 3 : 1.9, 0, Math.PI * 2);
  ctx.fill();

  if (isBoss || b.type === 'STRONG' || b.type === 'EXPLOSIVE') {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = isBoss ? 2.5 : 1.6;
    ctx.beginPath();
    ctx.moveTo(rx * 0.22, -ry * 0.58);
    ctx.lineTo(rx * 0.7, -ry * 0.34);
    ctx.stroke();
  }

  // Boss Crown or Shield Aura
  if (isBoss) {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(-12, -ry);
    ctx.lineTo(-6, -ry - 12);
    ctx.lineTo(0, -ry - 4);
    ctx.lineTo(6, -ry - 13);
    ctx.lineTo(12, -ry);
    ctx.closePath();
    ctx.fill();
  } else if (b.type === 'SHIELD') {
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx + 5, ry + 5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();

  // Mini HP dots above armored/multi-hit birds (not unbreakable/boss)
  if (!isBoss && b.type !== 'UNBREAKABLE' && b.maxDurability > 1) {
    const dotSize = 3;
    const totalW = b.maxDurability * 8;
    for (let i = 0; i < b.maxDurability; i++) {
      ctx.fillStyle = i < b.durability ? '#22d3ee' : 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.arc(cx - totalW / 2 + i * 8 + 4, b.y - 4, dotSize, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function createRandomSkyDrop(canvasWidth: number): SkyDrop {
  const pool: Array<{ kind: SkyDropKind; color: string; label: string; emoji: string }> = [
    { kind: 'COIN', color: '#fbbf24', label: '+COIN', emoji: '🪙' },
    { kind: 'HEART', color: '#ef4444', label: '+HEART', emoji: '❤️' },
    { kind: 'SHIELD', color: '#00f0ff', label: 'SHIELD', emoji: '🛡️' },
    { kind: 'MAGNET', color: '#ec4899', label: 'MAGNET', emoji: '🧲' },
    { kind: 'FIRE_DASH', color: '#f97316', label: 'FIRE', emoji: '🔥' },
    { kind: 'STAR_BOOST', color: '#eab308', label: '2X STAR', emoji: '⭐' },
    { kind: 'CLONE_SQUAD', color: '#a855f7', label: 'CLONES', emoji: '👥' },
    { kind: 'SNOW_FREEZE', color: '#60a5fa', label: 'SLOW-MO', emoji: '❄️' },
    { kind: 'WIDE_PADDLE', color: '#10b981', label: 'WIDE', emoji: '🛸' },
  ];
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return {
    id: Math.random(),
    x: 60 + Math.random() * (canvasWidth - 140),
    y: -24,
    vx: (Math.random() - 0.5) * 0.9,
    vy: 2.2 + Math.random() * 1.1,
    width: 34,
    height: 34,
    kind: pick.kind,
    color: pick.color,
    label: pick.label,
    emoji: pick.emoji,
    wobblePhase: Math.random() * Math.PI * 2,
  };
}

