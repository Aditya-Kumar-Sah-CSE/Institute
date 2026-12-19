import {
  type CharacterSkinId,
  type ClothId,
  type EquippedLoadout,
  type VehicleId,
  type WeaponId,
  DEFAULT_LOADOUT,
} from './mascotBreakerStore';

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
  | 'ENLARGE'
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

const BIRD_SPRITE_URLS: Record<BirdKind, string> = {
  NORMAL: 'https://api.iconify.design/fluent-emoji/bird.svg',
  STRONG: 'https://api.iconify.design/fluent-emoji/eagle.svg',
  GOLDEN: 'https://api.iconify.design/fluent-emoji/phoenix-bird.svg',
  POWER: 'https://api.iconify.design/fluent-emoji/parrot.svg',
  EXPLOSIVE: 'https://api.iconify.design/noto/rooster.svg',
  REGEN: 'https://api.iconify.design/fluent-emoji/owl.svg',
  SHIELD: 'https://api.iconify.design/noto/peacock.svg',
  UNBREAKABLE: 'https://api.iconify.design/noto/dove.svg',
  BOSS_CORE: 'https://api.iconify.design/noto/eagle.svg',
  BOSS_SHIELD: 'https://api.iconify.design/noto/owl.svg',
};

const bgImageCache = new Map<GameThemeId, HTMLImageElement>();
const bgFetchInFlight = new Set<GameThemeId>();
const birdSpriteCache = new Map<BirdKind, HTMLImageElement>();
let birdPrefetchStarted = false;

function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const timeout = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      // Retry once without crossOrigin if remote server strips CORS headers
      const fallbackImg = new window.Image();
      fallbackImg.decoding = 'async';
      fallbackImg.onload = () => resolve(fallbackImg);
      fallbackImg.onerror = () => resolve(null);
      fallbackImg.src = url;
    };
    img.src = url;
  });
}

/**
 * Prefetches real transparent lightweight bird SVG sprites from Iconify open API
 * so flying birds render with authentic lifelike plumage at 60fps.
 */
export function prefetchBirdSprites(): void {
  if (typeof window === 'undefined' || birdPrefetchStarted) return;
  birdPrefetchStarted = true;
  (Object.keys(BIRD_SPRITE_URLS) as BirdKind[]).forEach((kind) => {
    loadImageElement(BIRD_SPRITE_URLS[kind]).then((img) => {
      if (img) {
        birdSpriteCache.set(kind, img);
      }
    });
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
        const pages = json?.query?.pages
          ? (Object.values(json.query.pages) as Array<{
              imageinfo?: Array<{ thumburl?: string; url?: string }>;
            }>)
          : [];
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

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, theme.skyTop);
  grad.addColorStop(0.55, theme.skyMid);
  grad.addColorStop(1, theme.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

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

  ctx.fillStyle = theme.tintOverlay;
  ctx.fillRect(0, 0, width, height);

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
      p.x += (0.25 + p.size * 0.08) * delta;
      if (p.x > width + 30) p.x = -30;
      ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha * 0.25})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y * 0.55, p.size * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function getCharacterPalette(skin: CharacterSkinId) {
  switch (skin) {
    case 'kitsune':
      return { top: '#fb923c', bottom: '#ea580c', belly: '#fff7ed', ear: '#f97316', outline: '#7c2d12' };
    case 'robospark':
      return { top: '#38bdf8', bottom: '#0284c7', belly: '#e0f2fe', ear: '#64748b', outline: '#0f172a' };
    case 'phoenix':
      return { top: '#fde047', bottom: '#d97706', belly: '#fef9c3', ear: '#f59e0b', outline: '#78350f' };
    case 'ninja':
      return { top: '#4c1d95', bottom: '#1e1b4b', belly: '#ddd6fe', ear: '#312e81', outline: '#09090b' };
    case 'spirit':
    default:
      return { top: '#85796f', bottom: '#584e47', belly: '#f5ecdc', ear: '#6c6158', outline: '#3b332d' };
  }
}

function drawWeaponProp(ctx: CanvasRenderingContext2D, weapon: WeaponId, tick: number) {
  ctx.save();
  ctx.translate(22, -2);
  ctx.rotate(Math.sin(tick * 0.22) * 0.2);

  if (weapon === 'saber') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(-2, 4, 4, 8);
    ctx.strokeStyle = '#22d3ee';
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.lineTo(0, -18);
    ctx.stroke();
  } else if (weapon === 'bow') {
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(-4, -2, 12, -Math.PI / 2.2, Math.PI / 2.2);
    ctx.stroke();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-2, -13);
    ctx.lineTo(-2, 9);
    ctx.stroke();
  } else if (weapon === 'hammer') {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-1.5, -6, 3, 18);
    ctx.fillStyle = '#c084fc';
    ctx.strokeStyle = '#4c1d95';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-8, -14, 16, 9, 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Acorn wand
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.lineTo(0, -10);
    ctx.stroke();
    ctx.fillStyle = '#a3e635';
    ctx.beginPath();
    ctx.arc(0, -12, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws the equipped Mascot character + outfit + weapon + scale (1x, 1.5x, 2x, 3x)
 * and dynamic expression ('jump', 'celebrate', 'hurt', 'sad', 'weep', 'fire').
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
  vx: number,
  loadout: Partial<EquippedLoadout> = {}
): void {
  const charSkin: CharacterSkinId = loadout.character || DEFAULT_LOADOUT.character;
  const cloth: ClothId = loadout.cloth || DEFAULT_LOADOUT.cloth;
  const weapon: WeaponId = loadout.weapon || DEFAULT_LOADOUT.weapon;
  const pal = getCharacterPalette(charSkin);

  ctx.save();
  ctx.translate(x, y);

  const tilt = Math.max(-0.22, Math.min(0.22, vx * 0.02));
  const bounceSquash = mood === 'jump' ? 1 + Math.sin(tick * 0.35) * 0.06 : 1;
  ctx.rotate(tilt);
  ctx.scale(radius / 22, (radius / 22) * bounceSquash);

  // Fire aura or shield ring
  if (isFire || mood === 'fire') {
    const fireGlow = ctx.createRadialGradient(0, 0, 12, 0, 0, 34);
    fireGlow.addColorStop(0, 'rgba(251, 146, 60, 0.78)');
    fireGlow.addColorStop(0.6, 'rgba(239, 68, 68, 0.4)');
    fireGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = fireGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
  } else if (isShielded) {
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Hero Royal Cape behind character
  if (cloth === 'cape') {
    const capeWave = Math.sin(tick * 0.25) * 4;
    ctx.fillStyle = '#e11d48';
    ctx.strokeStyle = '#881337';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-13, -4);
    ctx.quadraticCurveTo(-24, 12 + capeWave, -15, 22);
    ctx.lineTo(15, 22);
    ctx.quadraticCurveTo(24, 12 - capeWave, 13, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Kitsune twin tails
  if (charSkin === 'kitsune') {
    ctx.fillStyle = '#fb923c';
    ctx.strokeStyle = pal.outline;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(-19, 10 + Math.sin(tick * 0.2) * 3, 9, 4.5, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Ears / Antenna
  ctx.fillStyle = pal.ear;
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2;
  if (charSkin === 'robospark') {
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(0, -26);
    ctx.stroke();
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(0, -27, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.ellipse(-11, -17, 4.5, charSkin === 'kitsune' ? 10 : 8, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(11, -17, 4.5, charSkin === 'kitsune' ? 10 : 8, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Leaf crown (for leaf outfit or default spirit)
  if (cloth === 'leaf' || charSkin === 'spirit') {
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
  }

  // Waving Arms
  const armWave = mood === 'celebrate' ? Math.sin(tick * 0.45) * 6 : Math.sin(tick * 0.2) * 2.5;
  ctx.fillStyle = pal.bottom;
  ctx.strokeStyle = pal.outline;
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
  bodyGrad.addColorStop(0, isFire ? '#b45309' : pal.top);
  bodyGrad.addColorStop(1, isFire ? '#7c2d12' : pal.bottom);
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, 1, 20, 19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Belly patch
  ctx.fillStyle = pal.belly;
  ctx.beginPath();
  ctx.ellipse(0, 7, 13.5, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Outfit visual overlays (Parka Scarf / Cybersuit stripes)
  if (cloth === 'parka') {
    ctx.fillStyle = '#7dd3fc';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-14, 0, 28, 6, 3);
    ctx.fill();
    ctx.stroke();
  } else if (cloth === 'cybersuit') {
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, 4);
    ctx.lineTo(0, 9);
    ctx.lineTo(12, 4);
    ctx.stroke();
  }

  // Ninja headband
  if (charSkin === 'ninja') {
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-17, -14, 34, 4.5);
  }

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
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(-5.5, -7.5);
    ctx.lineTo(-10, -5);
    ctx.moveTo(10, -10);
    ctx.lineTo(5.5, -7.5);
    ctx.lineTo(10, -5);
    ctx.stroke();
  } else if (mood === 'sad' || mood === 'weep') {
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

    ctx.beginPath();
    ctx.moveTo(-11, -11.5);
    ctx.lineTo(-5, -13.5);
    ctx.moveTo(11, -11.5);
    ctx.lineTo(5, -13.5);
    ctx.stroke();

    if (mood === 'weep') {
      const tearDropOffset = (tick % 16) * 0.45;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(-8.5, -2 + tearDropOffset, 2.1, 0, Math.PI * 2);
      ctx.arc(8.5, -2 + ((tearDropOffset + 3) % 7), 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (mood === 'celebrate') {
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
    ctx.fillStyle = charSkin === 'robospark' ? '#22d3ee' : '#ffffff';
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

  // Equipped Weapon
  drawWeaponProp(ctx, weapon, tick);

  ctx.restore();
}

/**
 * Draws the equipped Base Vehicle ('hoverboard', 'buggy', 'tank', 'jet')
 * with animated thrusters/wheels, damage state indicators, and shield aura.
 */
export function drawVehicleBase(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  vehicle: VehicleId,
  hpRatio: number,
  isShielded: boolean,
  isMagnet: boolean,
  tick: number
): void {
  ctx.save();
  const cx = x + width / 2;
  const glowColor = isMagnet
    ? '#ec4899'
    : isShielded
    ? '#00f0ff'
    : vehicle === 'tank'
    ? '#10b981'
    : vehicle === 'jet'
    ? '#a855f7'
    : vehicle === 'buggy'
    ? '#fb923c'
    : '#06b6d4';

  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 12;

  if (vehicle === 'tank') {
    // Armored Tank Hull + Turret + Treads
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(x + 4, y + height * 0.45, width - 8, height * 0.55, 6);
    ctx.fill();

    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.roundRect(x + 12, y, width - 24, height * 0.65, 6);
    ctx.fill();

    // Central launch turret
    ctx.fillStyle = '#34d399';
    ctx.fillRect(cx - 8, y - 7, 16, 8);

    // Tread wheels
    ctx.fillStyle = '#64748b';
    const wheels = 5;
    for (let i = 0; i < wheels; i++) {
      const wx = x + 16 + ((width - 32) * i) / (wheels - 1);
      ctx.beginPath();
      ctx.arc(wx, y + height * 0.74, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (vehicle === 'buggy') {
    // Sky Buggy with spring pad & spinning wheels
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.roundRect(x + 8, y + 2, width - 16, height * 0.68, 8);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.fillRect(x + 20, y + 5, width - 40, 4);

    // Spinning wheels
    const wheelAngle = tick * 0.25;
    [x + 18, x + width - 18].forEach((wx) => {
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(wx, y + height * 0.72, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(wx, y + height * 0.72);
      ctx.lineTo(wx + Math.cos(wheelAngle) * 5, y + height * 0.72 + Math.sin(wheelAngle) * 5);
      ctx.stroke();
    });
  } else if (vehicle === 'jet') {
    // Supersonic Interceptor Jet Wing
    const jetGrad = ctx.createLinearGradient(x, y, x + width, y);
    jetGrad.addColorStop(0, '#6366f1');
    jetGrad.addColorStop(0.5, '#c084fc');
    jetGrad.addColorStop(1, '#6366f1');
    ctx.fillStyle = jetGrad;
    ctx.beginPath();
    ctx.moveTo(x, y + height * 0.7);
    ctx.lineTo(cx - 18, y);
    ctx.lineTo(cx + 18, y);
    ctx.lineTo(x + width, y + height * 0.7);
    ctx.lineTo(x + width - 12, y + height);
    ctx.lineTo(x + 12, y + height);
    ctx.closePath();
    ctx.fill();

    // Cockpit glow
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.ellipse(cx, y + 6, 16, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Aero Hoverboard
    ctx.fillStyle = glowColor;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.roundRect(x + 10, y + 4, Math.max(12, width - 20), 4, 3);
    ctx.fill();
  }

  // Animated thrusters underneath
  const flameH = 5 + Math.sin(tick * 0.5) * 3;
  ctx.fillStyle = 'rgba(34, 211, 238, 0.7)';
  [x + width * 0.25, x + width * 0.75].forEach((fx) => {
    ctx.beginPath();
    ctx.moveTo(fx - 6, y + height);
    ctx.lineTo(fx, y + height + flameH);
    ctx.lineTo(fx + 6, y + height);
    ctx.closePath();
    ctx.fill();
  });

  // Low HP damage warning tint
  if (hpRatio < 0.4) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 2, y, width - 4, height);
  }

  ctx.restore();
}

/**
 * Draws lightweight real flying Bird sprites fetched from Iconify open API
 * with wing-bob physics, directional flip, hit flash, and HP indicators.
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
  const sprite = birdSpriteCache.get(b.type);

  ctx.save();
  ctx.translate(cx, cy);

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(2, b.height * 0.42, b.width * 0.34, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  const wobbleRot = Math.sin(tick * 0.22 + b.wingPhase) * 0.08;
  const flapScaleY = 1 + Math.sin(tick * 0.32 + b.wingPhase) * 0.08;
  // Most emoji/bird sprites face left naturally, so flip X when moving right
  ctx.scale(-facing, flapScaleY);
  ctx.rotate(wobbleRot);

  if (b.type === 'SHIELD') {
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.width * 0.48, b.height * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (isBoss) {
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.width * 0.45, b.height * 0.58, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (sprite && sprite.complete && sprite.naturalWidth > 0) {
    const drawSize = isBoss ? Math.min(b.width, b.height) * 1.15 : Math.max(b.height * 1.18, Math.min(b.width * 0.82, 46));
    if (b.hitFlashTime > 0) {
      ctx.globalAlpha = 0.45;
    }
    ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.globalAlpha = 1;
  } else {
    // Lightweight instant vector bird fallback while sprite downloads
    const rx = b.width * (isBoss ? 0.42 : 0.34);
    const ry = b.height * (isBoss ? 0.45 : 0.4);
    ctx.fillStyle = b.hitFlashTime > 0 ? '#ffffff' : b.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Mini HP dots above multi-hit birds
  if (!isBoss && b.type !== 'UNBREAKABLE' && b.maxDurability > 1) {
    const totalW = b.maxDurability * 8;
    for (let i = 0; i < b.maxDurability; i++) {
      ctx.fillStyle = i < b.durability ? '#22d3ee' : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(cx - totalW / 2 + i * 8 + 4, b.y - 4, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function createRandomSkyDrop(canvasWidth: number): SkyDrop {
  const pool: Array<{ kind: SkyDropKind; color: string; label: string; emoji: string }> = [
    { kind: 'ENLARGE', color: '#facc15', label: 'ENLARGE!', emoji: '🍄' },
    { kind: 'ENLARGE', color: '#facc15', label: 'ENLARGE!', emoji: '🍄' },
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
