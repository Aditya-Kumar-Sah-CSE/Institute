'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Play, 
  Pause, 
  Volume2, 
  VolumeX, 
  Heart, 
  Music, 
  Music2, 
  RotateCcw, 
  LayoutDashboard, 
  Trophy, 
  Lock,
  Star,
  CheckCircle2,
  AlertTriangle,
  Zap,
  ArrowLeft,
  Flame,
  Gamepad2,
  Download,
  Shield as ShieldIcon,
  Award,
  Smartphone,
  Monitor,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import {
  formatExactElapsedMs,
  LEADERBOARD_PAGE_SIZE,
  LeaderboardPaginationBar,
  LeaderboardPodium,
} from '@/components/shared/LeaderboardPodium';
import {
  type GameThemeId,
  type MascotExpression,
  type BirdKind,
  type BirdEntity,
  type BirdProjectile,
  type SkyDrop,
  type SkyDropKind,
  type WeatherParticle,
  THEME_CONFIGS,
  prefetchThemeBackground,
  prefetchBirdSprites,
  createWeatherParticles,
  drawThemedBackground,
  drawMascotBall,
  drawFlyingBird,
  drawVehicleBase,
  createRandomSkyDrop,
} from '@/features/code-arena/game/mascotBreakerEngine';
import {
  STORE_ITEMS,
  DEFAULT_LOADOUT,
  type CharacterSkinId,
  type ClothId,
  type WeaponId,
  type VehicleId,
  type StoreCategory,
  type StoreItem,
  type EquippedLoadout,
} from '@/features/code-arena/game/mascotBreakerStore';
import LoadoutPreviewCanvas, { StoreItemPreviewCanvas } from '@/features/code-arena/game/LoadoutPreviewCanvas';

// --- GAME CONFIGURATIONS & INTERFACES ---
interface GameLevel {
  id: number;
  title: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Expert' | 'Master' | 'Legend';
  theme: GameThemeId;
  ballSpeed: number;
  paddleWidth: number;
  rows: number;
  cols: number;
  lives: number;
  xpReward: number;
  targetScore: number;
  brickColors: string[];
}

const LEVELS: GameLevel[] = [
  { id: 1, title: 'Warm Up', difficulty: 'Easy', theme: 'sunny', ballSpeed: 5.5, paddleWidth: 190, rows: 3, cols: 6, lives: 3, xpReward: 20, targetScore: 1000, brickColors: ['#38bdf8', '#facc15', '#34d399'] },
  { id: 2, title: 'First Challenge', difficulty: 'Easy', theme: 'sunny', ballSpeed: 6.0, paddleWidth: 180, rows: 3, cols: 8, lives: 3, xpReward: 25, targetScore: 1800, brickColors: ['#0ea5e9', '#fbbf24', '#10b981'] },
  { id: 3, title: 'Snow Breeze', difficulty: 'Medium', theme: 'snow', ballSpeed: 6.8, paddleWidth: 170, rows: 4, cols: 8, lives: 3, xpReward: 35, targetScore: 3000, brickColors: ['#bae6fd', '#60a5fa', '#a5f3fc', '#c084fc'] },
  { id: 4, title: 'Frosty Flock', difficulty: 'Medium', theme: 'snow', ballSpeed: 7.4, paddleWidth: 160, rows: 4, cols: 9, lives: 3, xpReward: 40, targetScore: 4000, brickColors: ['#ef4444', '#60a5fa', '#38bdf8', '#e0f2fe'] },
  { id: 5, title: 'Guardian Condor', difficulty: 'Hard', theme: 'sunset', ballSpeed: 8.0, paddleWidth: 155, rows: 5, cols: 9, lives: 3, xpReward: 75, targetScore: 5500, brickColors: ['#ef4444', '#f59e0b', '#ec4899', '#3b82f6', '#06b6d4'] }, // Boss Level
  { id: 6, title: 'Sunset Glide', difficulty: 'Hard', theme: 'sunset', ballSpeed: 8.4, paddleWidth: 145, rows: 5, cols: 10, lives: 3, xpReward: 60, targetScore: 6500, brickColors: ['#f43f5e', '#fb923c', '#facc15', '#a855f7', '#38bdf8'] },
  { id: 7, title: 'Aurora Chaos', difficulty: 'Expert', theme: 'aurora', ballSpeed: 8.9, paddleWidth: 135, rows: 6, cols: 10, lives: 3, xpReward: 70, targetScore: 8000, brickColors: ['#2dd4bf', '#a855f7', '#ec4899', '#10b981', '#6366f1', '#06b6d4'] },
  { id: 8, title: 'Expert Sky Arena', difficulty: 'Expert', theme: 'aurora', ballSpeed: 9.4, paddleWidth: 125, rows: 6, cols: 11, lives: 2, xpReward: 85, targetScore: 10000, brickColors: ['#ef4444', '#f59e0b', '#2dd4bf', '#a855f7', '#06b6d4', '#4ade80'] },
  { id: 9, title: 'Thunder Flock', difficulty: 'Master', theme: 'storm', ballSpeed: 9.8, paddleWidth: 115, rows: 7, cols: 11, lives: 2, xpReward: 100, targetScore: 12000, brickColors: ['#ef4444', '#f43f5e', '#ec4899', '#a855f7', '#6366f1', '#3b82f6', '#06b6d4'] },
  { id: 10, title: 'Debuggerzz Sky Overlord', difficulty: 'Legend', theme: 'storm', ballSpeed: 10.3, paddleWidth: 105, rows: 7, cols: 12, lives: 2, xpReward: 150, targetScore: 16000, brickColors: ['#3b82f6', '#a855f7', '#ef4444', '#f59e0b', '#10b981', '#ec4899', '#06b6d4'] }, // Boss Level
  { id: 11, title: 'Sunny Meadow', difficulty: 'Medium', theme: 'sunny', ballSpeed: 8.5, paddleWidth: 165, rows: 5, cols: 9, lives: 3, xpReward: 65, targetScore: 7000, brickColors: ['#facc15', '#4ade80', '#38bdf8', '#fb923c', '#22d3ee'] },
  { id: 12, title: 'Snowfall Peaks', difficulty: 'Hard', theme: 'snow', ballSpeed: 9.4, paddleWidth: 150, rows: 5, cols: 10, lives: 3, xpReward: 80, targetScore: 8500, brickColors: ['#e0f2fe', '#7dd3fc', '#38bdf8', '#818cf8', '#f472b6'] },
  { id: 13, title: 'Golden Sunset', difficulty: 'Hard', theme: 'sunset', ballSpeed: 9.8, paddleWidth: 140, rows: 6, cols: 10, lives: 3, xpReward: 95, targetScore: 10000, brickColors: ['#fb923c', '#f43f5e', '#fbbf24', '#c084fc', '#f472b6', '#38bdf8'] },
  { id: 14, title: 'Arctic Blizzard', difficulty: 'Expert', theme: 'snow', ballSpeed: 10.3, paddleWidth: 130, rows: 6, cols: 11, lives: 2, xpReward: 115, targetScore: 12500, brickColors: ['#bae6fd', '#38bdf8', '#6366f1', '#ec4899', '#facc15', '#a5f3fc'] },
  { id: 15, title: 'Sky Emperor Storm', difficulty: 'Legend', theme: 'storm', ballSpeed: 11.0, paddleWidth: 115, rows: 7, cols: 12, lives: 2, xpReward: 180, targetScore: 18000, brickColors: ['#a855f7', '#f43f5e', '#facc15', '#22d3ee', '#10b981', '#ec4899', '#6366f1'] }, // Boss Level
];

// --- VIRTUAL GAME RESOLUTION ---
const GAME_WIDTH = 1280;
const GAME_HEIGHT = 720;
const PADDLE_HEIGHT = 22;
const BALL_RADIUS = 18;
const BRICK_PADDING = 14;
const BRICK_TOP_OFFSET = 92;
const BRICK_HEIGHT = 34;
const MAX_PARTICLES = 120;
const MAX_FRAGMENTS = 120;


type GameScreen = 'LOBBY' | 'STORE' | 'PREVIEW' | 'PLAYING' | 'PAUSED' | 'GAME_OVER' | 'VICTORY' | 'LEADERBOARD' | 'ACHIEVEMENTS' | 'INFINITE_VICTORY';
type PowerUpType = 'WIDE_PADDLE' | 'MULTI_BALL' | 'FIRE_BALL' | 'EXTRA_LIFE' | 'SLOW_MOTION' | 'SCORE_BOOST' | 'BOTTOM_SHIELD' | 'MAGNET' | 'ENLARGE';
type BrickType = BirdKind;
type Brick = BirdEntity;

interface BallTrail {
  x: number;
  y: number;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  active: boolean;
  trail: BallTrail[];
}

interface PowerUp {
  x: number;
  y: number;
  vy: number;
  type: PowerUpType;
  width: number;
  height: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
}

interface BrickFragment {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  rotVelocity: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
}

interface FloatingText {
  id: number;
  text: string;
  x: number;
  y: number;
  alpha: number;
  color: string;
}

interface LocalStats {
  completedLevels: number[];
  unlockedLevels: number[];
  bestScores: Record<number, number>;
  stars: Record<number, number>;
  highestWave: number;
  bestInfiniteScore: number;
  dailyStreak: number;
  currentHearts: number;
  coins: number;
  xp?: number;
  totalXP: number;
  userLevel: string;
  achievements: string[];
  milestones: string[];
}

interface LeaderboardEntry {
  rank: number;
  user_id: string;
  name: string;
  avatar_url: string | null;
  score: number;
  level?: number;
  wave?: number;
  survival_time: number;
}

export default function GamePage() {
  // Screen and UI states
  const [screen, setScreen] = useState<GameScreen>('LOBBY');
  const [activeLevel, setActiveLevel] = useState<GameLevel>(LEVELS[0]);
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [maxCombo, setMaxCombo] = useState<number>(0);
  const [lives, setLives] = useState<number>(3);
  const [activePowerUp, setActivePowerUp] = useState<PowerUpType | null>(null);
  const [powerupDurationLeft, setPowerupDurationLeft] = useState<number>(0);
  const [perfQuality, setPerfQuality] = useState<'HIGH' | 'MEDIUM' | 'LOW'>('HIGH');
  const [goldBricksBrokenCount, setGoldBricksBrokenCount] = useState<number>(0);

  // Endless Mode specific states
  const [infiniteWave, setInfiniteWave] = useState<number>(1);
  const [infiniteTheme, setInfiniteTheme] = useState<GameThemeId>('sunny');
  const [infiniteRebuildTime, setInfiniteRebuildTime] = useState<number>(12); // seconds
  const [rebuildCountdown, setRebuildCountdown] = useState<number>(12); // real-time visual
  const [isRebuilding, setIsRebuilding] = useState<boolean>(false);
  const [gamePlayMode, setGamePlayMode] = useState<'challenge' | 'infinite'>('challenge');
  const [hudMood, setHudMood] = useState<{ mood: MascotExpression; text: string }>({ mood: 'jump', text: 'READY! ✨' });

  // Dual Health & Enlarge Size States
  const [mascotHp, setMascotHp] = useState<number>(100);
  const [maxMascotHp, setMaxMascotHp] = useState<number>(100);
  const [baseHp, setBaseHp] = useState<number>(100);
  const [maxBaseHp, setMaxBaseHp] = useState<number>(100);
  const [mascotScale, setMascotScale] = useState<number>(1);

  // Authenticated Armory Store States
  const [storeItems, setStoreItems] = useState<StoreItem[]>(STORE_ITEMS);
  const [unlockedStoreIds, setUnlockedStoreIds] = useState<string[]>(
    STORE_ITEMS.filter(i => i.defaultUnlocked).map(i => i.id)
  );
  const [equippedLoadout, setEquippedLoadout] = useState<EquippedLoadout>(DEFAULT_LOADOUT);
  const [storeCategory, setStoreCategory] = useState<StoreCategory>('character');
  const [storeBusyId, setStoreBusyId] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [previewStoreItemId, setPreviewStoreItemId] = useState<string | null>(null);

  // Boss Stage Intros
  const [showBossIntro, setShowBossIntro] = useState<boolean>(false);
  const [bossHealth, setBossHealth] = useState<number>(10);
  const [maxBossHealth, setMaxBossHealth] = useState<number>(10);

  // Settings & Responsive Orientation
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [musicEnabled, setMusicEnabled] = useState<boolean>(true);
  const [showRotationOverlay, setShowRotationOverlay] = useState<boolean>(false);
  const [pwaInstallSupported, setPwaInstallSupported] = useState<boolean>(false);
  
  const [isLandscape, setIsLandscape] = useState<boolean>(false);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone;
      setIsStandalone(isStandaloneMode);
    }
  }, []);

  const toggleOrientation = async () => {
    try {
      if (!isLandscape) {
        if (containerRef.current?.requestFullscreen && !document.fullscreenElement) {
          try {
            await containerRef.current.requestFullscreen();
          } catch (fsErr) {
            console.warn('Fullscreen request failed:', fsErr);
          }
        }
        if (window.screen && window.screen.orientation && 'lock' in window.screen.orientation) {
          try {
            await (window.screen.orientation as any).lock('landscape');
            setIsLandscape(true);
          } catch (lockErr: any) {
            console.warn('Orientation lock failed:', lockErr);
            if (lockErr.name === 'NotSupportedError' || lockErr.name === 'SecurityError') {
              alert('Rotate Display is not supported on this device/browser in this mode.');
            } else {
              alert(`Could not rotate display: ${lockErr.message}`);
            }
          }
        } else {
          alert('Display rotation is not supported by your browser.');
        }
      } else {
        if (window.screen && window.screen.orientation && 'unlock' in window.screen.orientation) {
          try {
            (window.screen.orientation as any).unlock();
          } catch (unlockErr) {
            console.warn('Orientation unlock failed:', unlockErr);
          }
        }
        if (document.fullscreenElement && document.exitFullscreen) {
          try {
            await document.exitFullscreen();
          } catch (fsErr) {
            console.warn('Exit fullscreen failed:', fsErr);
          }
        }
        setIsLandscape(false);
      }
    } catch (e: any) {
      console.error('Unexpected error in toggleOrientation:', e);
      alert(`Unexpected error: ${e.message}`);
    }
  };
  
  // Leaderboards States
  const [leaderboardTab, setLeaderboardTab] = useState<'daily' | 'weekly' | 'all'>('all');
  const [leaderboardModeFilter, setLeaderboardModeFilter] = useState<'challenge' | 'infinite'>('challenge');
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [leaderboardPage, setLeaderboardPage] = useState<number>(1);
  const [userRank, setUserRank] = useState<LeaderboardEntry | null>(null);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState<boolean>(false);

  // Sync state
  const [syncPending, setSyncPending] = useState<boolean>(false);
  
  // FPS Monitor
  const [fps, setFps] = useState<number>(60);
  const frameCountRef = useRef<number>(0);
  const lastFpsTimeRef = useRef<number>(0);

  // Progression Storage
  const [stats, setStats] = useState<LocalStats>({
    completedLevels: [],
    unlockedLevels: [1],
    bestScores: {},
    stars: {},
    highestWave: 0,
    bestInfiniteScore: 0,
    dailyStreak: 0,
    currentHearts: 3,
    coins: 0,
    totalXP: 0,
    userLevel: 'Beginner',
    achievements: [],
    milestones: []
  });

  const nextCampaignLevel = useMemo(() => {
    const nextUnfinished = LEVELS.find((lvl, idx) => {
      const isUnlocked = idx === 0 || stats.unlockedLevels?.includes(lvl.id);
      const isDone = stats.completedLevels?.includes(lvl.id);
      return isUnlocked && !isDone;
    });
    if (nextUnfinished) return nextUnfinished;
    const unlockedIds = stats.unlockedLevels || [1];
    const highestUnlocked = Math.max(1, ...unlockedIds);
    return LEVELS.find((l) => l.id === highestUnlocked) || LEVELS[0];
  }, [stats.unlockedLevels, stats.completedLevels]);

  const activePreviewItem = useMemo(
    () => (previewStoreItemId ? storeItems.find((i) => i.id === previewStoreItemId) || null : null),
    [previewStoreItemId, storeItems]
  );

  const storePreviewLoadout = useMemo<EquippedLoadout>(() => {
    if (!activePreviewItem) return equippedLoadout;
    return {
      character: activePreviewItem.category === 'character' ? (activePreviewItem.id as CharacterSkinId) : equippedLoadout.character,
      weapon: activePreviewItem.category === 'weapon' ? (activePreviewItem.id as WeaponId) : equippedLoadout.weapon,
      cloth: activePreviewItem.category === 'cloth' ? (activePreviewItem.id as ClothId) : equippedLoadout.cloth,
      vehicle: activePreviewItem.category === 'vehicle' ? (activePreviewItem.id as VehicleId) : equippedLoadout.vehicle,
    };
  }, [activePreviewItem, equippedLoadout]);

  const filteredStoreItems = useMemo(
    () => storeItems.filter((item) => item.category === storeCategory),
    [storeItems, storeCategory]
  );

  const [earnedStars, setEarnedStars] = useState<number>(0);
  const [earnedXP, setEarnedXP] = useState<number>(0);
  const [earnedCoins, setEarnedCoins] = useState<number>(0);
  const [sessionAchievements, setSessionAchievements] = useState<string[]>([]);
  const [sessionMilestones, setSessionMilestones] = useState<string[]>([]);

  // References for rendering and game loop
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const bgmTimerRef = useRef<NodeJS.Timeout | null>(null);
  const bgmStepRef = useRef<number>(0);
  const animationIdRef = useRef<number | null>(null);

  // Live Game Engine Refs (bypassing React re-renders for 60fps physics)
  const paddleRef = useRef({ x: 540, targetX: 540, width: 190, targetWidth: 190, speed: 13.0 });
  const ballsRef = useRef<Ball[]>([]);
  const bricksRef = useRef<Brick[]>([]);
  const powerUpsRef = useRef<PowerUp[]>([]);
  const skyDropsRef = useRef<SkyDrop[]>([]);
  const birdProjectilesRef = useRef<BirdProjectile[]>([]);
  const weatherRef = useRef<WeatherParticle[]>(createWeatherParticles(55, GAME_WIDTH, GAME_HEIGHT));
  const particlesRef = useRef<Particle[]>([]);
  const fragmentsRef = useRef<BrickFragment[]>([]);
  const floatTextsRef = useRef<FloatingText[]>([]);
  const shakeTimerRef = useRef<number>(0);
  const comboRef = useRef<number>(0);
  const frameTickRef = useRef<number>(0);
  const skyDropSpawnTickRef = useRef<number>(180);
  const mascotMoodRef = useRef<MascotExpression>('jump');
  const moodTimerRef = useRef<number | null>(null);
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const sessionStartTimeRef = useRef<number>(0);
  
  // Powerup state refs
  const powerupTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isFireballRef = useRef<boolean>(false);
  const isScoreBoostRef = useRef<boolean>(false);
  const hasBottomShieldRef = useRef<boolean>(false);
  const isMagnetRef = useRef<boolean>(false);
  const isSlowMotionRef = useRef<boolean>(false);
  const mascotScaleRef = useRef<number>(1);
  const enlargeTimerRef = useRef<number | null>(null);
  const mascotHpRef = useRef<number>(100);
  const maxMascotHpRef = useRef<number>(100);
  const baseHpRef = useRef<number>(100);
  const maxBaseHpRef = useRef<number>(100);
  const weaponHitCountRef = useRef<number>(0);
  const equippedLoadoutRef = useRef<EquippedLoadout>(DEFAULT_LOADOUT);

  useEffect(() => {
    equippedLoadoutRef.current = equippedLoadout;
  }, [equippedLoadout]);

  // Current session ID & level refs
  const activeSessionIdRef = useRef<string | null>(null);
  const isGameEndingRef = useRef<boolean>(false);
  const activeLevelRef = useRef<GameLevel>(activeLevel);

  useEffect(() => {
    activeLevelRef.current = activeLevel;
  }, [activeLevel]);

  // Timer Ref for Rebuild countdown in Infinite Mode
  const infiniteRebuildTimerRef = useRef<NodeJS.Timeout | null>(null);
  const rebuildSecondsLeftRef = useRef<number>(12);

  // Boss movement ref
  const bossDirectionRef = useRef<number>(1);
  const bossPositionXRef = useRef<number>(540);

  // --- AUDIO SYNTHESIZER ---
  const initAudio = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }, []);

  const setMascotMood = useCallback((mood: MascotExpression, text: string, durationMs = 1100) => {
    mascotMoodRef.current = mood;
    setHudMood({ mood, text });
    if (moodTimerRef.current) window.clearTimeout(moodTimerRef.current);
    if (durationMs > 0) {
      moodTimerRef.current = window.setTimeout(() => {
        const restMood: MascotExpression = isFireballRef.current ? 'fire' : 'jump';
        mascotMoodRef.current = restMood;
        setHudMood({ mood: restMood, text: restMood === 'fire' ? 'FIRE DASH! 🔥' : 'FLYING! ✨' });
      }, durationMs);
    }
  }, []);

  const playSound = useCallback((
    type:
      | 'bounce'
      | 'brick'
      | 'powerup'
      | 'life'
      | 'gameover'
      | 'victory'
      | 'boss_hit'
      | 'explosive'
      | 'jump'
      | 'bird_hit'
      | 'coin'
      | 'shield'
      | 'hurt'
      | 'sad_weep'
      | 'achievement'
      | 'bird_attack'
  ) => {
    if (!soundEnabled) return;
    const ctx = initAudio();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.18, now);
    masterGain.connect(ctx.destination);

    if (type === 'bounce' || type === 'jump') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(type === 'jump' ? 290 : 261.63, now);
      osc.frequency.exponentialRampToValueAtTime(type === 'jump' ? 540 : 130.81, now + 0.09);
      gain.gain.setValueAtTime(0.38, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.09);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.095);
    } else if (type === 'brick' || type === 'bird_hit') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type === 'bird_hit' ? 'sine' : 'square';
      osc.frequency.setValueAtTime(type === 'bird_hit' ? 680 : 329.63, now);
      osc.frequency.exponentialRampToValueAtTime(type === 'bird_hit' ? 360 : 164.81, now + 0.08);
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.08);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.085);
    } else if (type === 'coin') {
      [987.77, 1318.51].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.06);
        gain.gain.setValueAtTime(0.26, now + i * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.06 + 0.14);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now + i * 0.06);
        osc.stop(now + i * 0.06 + 0.15);
      });
    } else if (type === 'shield') {
      [523.25, 659.25, 987.77].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.03);
        gain.gain.setValueAtTime(0.22, now + i * 0.03);
        gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.03 + 0.18);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now + i * 0.03);
        osc.stop(now + i * 0.03 + 0.19);
      });
    } else if (type === 'hurt') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.linearRampToValueAtTime(95, now + 0.18);
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.19);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (type === 'sad_weep') {
      [349.23, 311.13, 261.63].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.14);
        gain.gain.setValueAtTime(0.28, now + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.14 + 0.22);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.23);
      });
    } else if (type === 'bird_attack') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.07);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.08);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.085);
    } else if (type === 'explosive') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.linearRampToValueAtTime(30, now + 0.45);
      gain.gain.setValueAtTime(0.7, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.45);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.45);
    } else if (type === 'boss_hit') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.linearRampToValueAtTime(110, now + 0.15);
      gain.gain.setValueAtTime(0.5, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.15);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (type === 'powerup') {
      const notes = [392, 523.25, 659.25, 783.99]; // G4, C5, E5, G5
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.06);
        gain.gain.setValueAtTime(0.2, now + i * 0.06);
        gain.gain.linearRampToValueAtTime(0.01, now + i * 0.06 + 0.1);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now + i * 0.06);
        osc.stop(now + i * 0.06 + 0.1);
      });
    } else if (type === 'life') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(130.81, now);
      osc.frequency.linearRampToValueAtTime(329.63, now + 0.3);
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.3);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'gameover') {
      [220, 196, 174.61, 110].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + idx * 0.12);
        gain.gain.setValueAtTime(0.35, now + idx * 0.12);
        gain.gain.linearRampToValueAtTime(0.01, now + idx * 0.12 + 0.25);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now + idx * 0.12);
        osc.stop(now + idx * 0.12 + 0.25);
      });
    } else if (type === 'victory' || type === 'achievement') {
      [523.25, 659.25, 783.99, 1046.50].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.35, now + idx * 0.09);
        gain.gain.linearRampToValueAtTime(0.01, now + idx * 0.09 + 0.3);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.3);
      });
    }
  }, [soundEnabled, initAudio]);

  // Synthwave BGM loop
  useEffect(() => {
    if (!musicEnabled || screen !== 'PLAYING') {
      if (bgmTimerRef.current) clearInterval(bgmTimerRef.current);
      return;
    }

    const bassNotes = [110, 110, 130.81, 146.83, 110, 110, 98, 87.31];
    bgmStepRef.current = 0;

    bgmTimerRef.current = setInterval(() => {
      const ctx = initAudio();
      if (!ctx || ctx.state !== 'running') return;

      const now = ctx.currentTime;
      const freq = bassNotes[bgmStepRef.current % bassNotes.length];
      bgmStepRef.current++;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320, now);
      filter.frequency.exponentialRampToValueAtTime(100, now + 0.16);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.16);
    }, 180);

    return () => {
      if (bgmTimerRef.current) clearInterval(bgmTimerRef.current);
    };
  }, [musicEnabled, screen, initAudio]);

  // Haptic feedback API
  const triggerHaptic = (duration: number) => {
    if (typeof window !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(duration);
      } catch {}
    }
  };

  // Fullscreen + Landscape orientations
  const requestFullscreenAndLandscape = () => {
    if (typeof window === 'undefined') return;
    const container = containerRef.current;
    if (container) {
      if (container.requestFullscreen) {
        container.requestFullscreen().catch(() => {});
      } else if ((container as any).webkitRequestFullscreen) {
        (container as any).webkitRequestFullscreen();
      }
    }
  };

  const exitFullscreenAndLandscape = () => {
    if (typeof window === 'undefined') return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Detect PWA Installation prompt support
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      setPwaInstallSupported(true);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  const triggerPwaInstall = () => {
    window.dispatchEvent(new CustomEvent('show-pwa-install'));
  };

  // Safe area window sizes listener
  useEffect(() => {
    const handleResize = () => {
      if (typeof window !== 'undefined') {
        const isPortrait = window.innerHeight > window.innerWidth;
        const isMobile = window.innerWidth <= 768 || window.innerHeight <= 768;
        if (isMobile && isPortrait && screen === 'PLAYING') {
          setShowRotationOverlay(true);
        } else {
          setShowRotationOverlay(false);
        }
      }
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    handleResize();

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [screen]);

  // Auto-pause when page goes to background
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && screen === 'PLAYING') {
        setScreen('PAUSED');
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [screen]);

  // Disable body scroll when gameplay is active
  useEffect(() => {
    if (screen === 'PLAYING') {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [screen]);

  // Helper to normalize progress payload
  const parseServerProgress = (p: any): LocalStats => {
    return {
      unlockedLevels: p.unlocked_levels || p.unlockedLevels || [1],
      completedLevels: p.completed_levels || p.completedLevels || [],
      bestScores: p.level_scores || p.bestScores || p.best_scores || {},
      stars: p.stars || {},
      highestWave: p.highest_wave ?? p.highestWave ?? 0,
      bestInfiniteScore: p.best_infinite_score ?? p.bestInfiniteScore ?? 0,
      achievements: p.achievements || [],
      milestones: p.milestones || [],
      dailyStreak: p.daily_streak || p.dailyStreak || 1,
      currentHearts: p.current_hearts ?? p.currentHearts ?? 3,
      xp: p.xp || 0,
      totalXP: p.total_xp ?? p.totalXP ?? p.xp ?? 0,
      coins: p.coins || 0,
      userLevel: p.userLevel || p.user_level || 'Beginner'
    };
  };

  // Fetch Progress & stats from Server
  const fetchProgress = useCallback(async () => {
    try {
      const res = await fetch('/api/code-arena/game/progress');
      const data = await res.json();
      if (data.success && data.progress) {
        const normalized = parseServerProgress(data.progress);
        setStats(normalized);
        try {
          localStorage.setItem('smartlearn_breaker_stats', JSON.stringify(normalized));
        } catch {}
        
        // Sync local stats to Server if local has better scores
        try {
          const cached = localStorage.getItem('smartlearn_breaker_stats');
          if (cached) {
            const local = JSON.parse(cached);
            let needsSync = false;
            
            // Check if local unlocked levels or wave is higher
            if (local.highestWave > normalized.highestWave || 
                local.completedLevels?.length > normalized.completedLevels?.length) {
              needsSync = true;
            }

            if (needsSync) {
              setSyncPending(true);
              const syncRes = await fetch('/api/code-arena/game/progress/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  levelScores: local.bestScores || {},
                  stars: local.stars || {},
                  completedLevels: local.completedLevels || [],
                  unlockedLevels: local.unlockedLevels || [1],
                  highestWave: local.highestWave || 0,
                  bestInfiniteScore: local.bestInfiniteScore || 0,
                  achievements: local.achievements || [],
                  milestones: local.milestones || []
                })
              });
              const syncData = await syncRes.json();
              if (syncData.success && syncData.progress) {
                const synced = parseServerProgress({
                  ...syncData.progress,
                  xp: data.progress.xp,
                  coins: data.progress.coins,
                  userLevel: data.progress.userLevel
                });
                setStats(synced);
                localStorage.setItem('smartlearn_breaker_stats', JSON.stringify(synced));
              }
            }
          }
        } catch {}
      }
    } catch (e) {
      // Fallback to local storage if offline
      const cached = localStorage.getItem('smartlearn_breaker_stats');
      if (cached) {
        setStats(JSON.parse(cached));
      }
    } finally {
      setSyncPending(false);
    }
  }, []);

  useEffect(() => {
    fetchProgress();
    const loadStore = async () => {
      try {
        const res = await fetch('/api/code-arena/game/store');
        if (!res.ok) return;
        const data = await res.json();
        if (data.success) {
          if (Array.isArray(data.items)) setStoreItems(data.items);
          if (Array.isArray(data.unlockedIds)) setUnlockedStoreIds(data.unlockedIds);
          if (data.equipped) setEquippedLoadout(data.equipped);
          if (typeof data.coins === 'number') {
            setStats(prev => ({ ...prev, coins: data.coins }));
          }
        }
      } catch {
        // Keep defaults gracefully if offline
      }
    };
    loadStore();
    prefetchBirdSprites();
    prefetchThemeBackground('sunny');
  }, [fetchProgress]);

  const handleStoreAction = async (action: 'buy' | 'equip', itemId: string) => {
    setStoreBusyId(itemId);
    setStoreError(null);
    try {
      const res = await fetch('/api/code-arena/game/store', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, itemId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStoreError(data.error || 'Store action failed');
        playSound('hurt');
        return;
      }
      if (Array.isArray(data.unlockedIds)) setUnlockedStoreIds(data.unlockedIds);
      if (data.equipped) setEquippedLoadout(data.equipped);
      if (typeof data.coins === 'number') {
        setStats(prev => ({ ...prev, coins: data.coins }));
      }
      playSound(action === 'buy' ? 'coin' : 'powerup');
    } catch {
      setStoreError('Network error while updating loadout');
    } finally {
      setStoreBusyId(null);
    }
  };

  // Load Leaderboard Scores
  const fetchLeaderboard = useCallback(async () => {
    setLoadingLeaderboard(true);
    try {
      const res = await fetch(`/api/code-arena/game/leaderboard?mode=${leaderboardModeFilter}&period=${leaderboardTab}`);
      const data = await res.json();
      if (data.success) {
        setLeaderboardEntries(data.leaderboard || []);
        setUserRank(data.userRank || null);
      }
    } catch (e) {
      console.error('Leaderboard load failed', e);
    } finally {
      setLoadingLeaderboard(false);
    }
  }, [leaderboardModeFilter, leaderboardTab]);

  useEffect(() => {
    if (screen === 'LEADERBOARD') {
      fetchLeaderboard();
    }
  }, [screen, fetchLeaderboard]);

  // Initialize Bricks matching visual materials configurations
  const initLevelBricks = useCallback((level: GameLevel) => {
    const bricks: Brick[] = [];
    const cols = level.cols;
    const rows = level.rows;
    const totalPaddingX = BRICK_PADDING * (cols + 1);
    const brickWidth = (GAME_WIDTH - totalPaddingX) / cols;

    // Boss level layouts (Levels 5, 10, etc.)
    const isBossStage = level.id % 5 === 0;

    if (isBossStage) {
      // BOSS LEVEL DESIGN
      const coreHp = level.id === 5 ? 10 : 20;
      setBossHealth(coreHp);
      setMaxBossHealth(coreHp);

      // 1. Core Boss Bird at Top Center
      bricks.push({
        id: 'boss_core',
        x: (GAME_WIDTH - 220) / 2,
        y: BRICK_TOP_OFFSET + 36,
        baseY: BRICK_TOP_OFFSET + 36,
        width: 220,
        height: 62,
        vx: 2.0,
        bobPhase: 0,
        wingPhase: 0,
        attackCooldown: 140,
        color: '#f43f5e',
        type: 'BOSS_CORE',
        durability: coreHp,
        maxDurability: coreHp,
        scoreValue: 5000,
        destroyed: false,
        hitFlashTime: 0
      });

      bossPositionXRef.current = (GAME_WIDTH - 220) / 2;

      // 2. Shield guardian birds protecting boss core
      for (let c = 0; c < cols; c++) {
        const shieldX = BRICK_PADDING + c * (brickWidth + BRICK_PADDING);
        if (c >= 2 && c <= cols - 3) {
          const sy = BRICK_TOP_OFFSET + 124;
          bricks.push({
            id: `boss_shield_${c}`,
            x: shieldX,
            y: sy,
            baseY: sy,
            width: brickWidth,
            height: BRICK_HEIGHT,
            vx: 1.5,
            bobPhase: c * 0.5,
            wingPhase: c * 0.7,
            attackCooldown: 240 + c * 35,
            color: '#a855f7',
            type: 'BOSS_SHIELD',
            durability: 3,
            maxDurability: 3,
            scoreValue: 400,
            destroyed: false,
            hitFlashTime: 0
          });
        }
      }

      // 3. Iron Wing escorts
      const unbrY = BRICK_TOP_OFFSET + 50;
      bricks.push({
        id: 'unbr_l',
        x: BRICK_PADDING + 80,
        y: unbrY,
        baseY: unbrY,
        width: 80,
        height: BRICK_HEIGHT,
        vx: 1.2,
        bobPhase: 0.4,
        wingPhase: 0.4,
        attackCooldown: 99999,
        color: '#475569',
        type: 'UNBREAKABLE',
        durability: 999,
        maxDurability: 999,
        scoreValue: 0,
        destroyed: false,
        hitFlashTime: 0
      });

      bricks.push({
        id: 'unbr_r',
        x: GAME_WIDTH - BRICK_PADDING - 160,
        y: unbrY,
        baseY: unbrY,
        width: 80,
        height: BRICK_HEIGHT,
        vx: -1.2,
        bobPhase: 1.4,
        wingPhase: 1.4,
        attackCooldown: 99999,
        color: '#475569',
        type: 'UNBREAKABLE',
        durability: 999,
        maxDurability: 999,
        scoreValue: 0,
        destroyed: false,
        hitFlashTime: 0
      });

      bricksRef.current = bricks;
      return;
    }

    const baseFlySpeed = 0.75 + Math.min(1.6, level.id * 0.11);

    // NORMAL FLYING BIRD FLOCK DESIGN
    for (let r = 0; r < rows; r++) {
      const rowDir = r % 2 === 0 ? 1 : -1;
      for (let c = 0; c < cols; c++) {
        const isGolden = Math.random() < 0.05;
        const isExplosive = !isGolden && Math.random() < 0.08;
        const isUnbreakable = !isGolden && !isExplosive && (level.difficulty === 'Expert' || level.difficulty === 'Master' || level.difficulty === 'Legend') && r === 0 && (c === 1 || c === cols - 2);
        const isRegen = !isGolden && !isExplosive && !isUnbreakable && Math.random() < 0.06;
        const isShield = !isGolden && !isExplosive && !isUnbreakable && !isRegen && Math.random() < 0.05;
        const isPower = !isGolden && !isExplosive && !isUnbreakable && !isRegen && !isShield && Math.random() < 0.12;

        let bType: BrickType = 'NORMAL';
        let durability = 1;
        let color = level.brickColors[r % level.brickColors.length];
        let scoreVal = 100;

        if (isUnbreakable) {
          bType = 'UNBREAKABLE';
          durability = 999;
          color = '#475569';
          scoreVal = 0;
        } else if (isGolden) {
          bType = 'GOLDEN';
          color = '#fbbf24';
          scoreVal = 500;
        } else if (isExplosive) {
          bType = 'EXPLOSIVE';
          color = '#f97316';
          scoreVal = 200;
        } else if (isRegen) {
          bType = 'REGEN';
          color = '#ec4899';
          durability = 2;
          scoreVal = 250;
        } else if (isShield) {
          bType = 'SHIELD';
          color = '#3b82f6';
          durability = 2;
          scoreVal = 300;
        } else if (isPower) {
          bType = 'POWER';
          color = '#10b981';
          scoreVal = 150;
        } else {
          if (r === 0 && level.rows > 3) {
            bType = 'STRONG';
            durability = 3;
            color = '#ef4444';
            scoreVal = 300;
          } else if (r === 1 && level.rows > 4) {
            bType = 'STRONG';
            durability = 2;
            color = '#a855f7';
            scoreVal = 200;
          }
        }

        const by = BRICK_TOP_OFFSET + r * (BRICK_HEIGHT + BRICK_PADDING);
        bricks.push({
          id: `bird_${r}_${c}`,
          x: BRICK_PADDING + c * (brickWidth + BRICK_PADDING),
          y: by,
          baseY: by,
          width: brickWidth,
          height: BRICK_HEIGHT,
          vx: rowDir * (baseFlySpeed + (r % 2) * 0.2),
          bobPhase: c * 0.6 + r * 0.4,
          wingPhase: (c + r) * 0.85,
          attackCooldown: 180 + Math.floor(Math.random() * 340),
          color,
          type: bType,
          durability,
          maxDurability: durability,
          scoreValue: scoreVal,
          destroyed: false,
          hitFlashTime: 0,
          shieldActive: bType === 'SHIELD'
        });
      }
    }
    bricksRef.current = bricks;
  }, []);

  // Initialize Endless Mode Flying Birds Wave
  const initEndlessBricks = useCallback((waveIndex: number) => {
    const bricks: Brick[] = [];
    const cols = 9;
    const rows = Math.min(6, 3 + Math.floor(waveIndex / 4));
    const totalPaddingX = BRICK_PADDING * (cols + 1);
    const brickWidth = (GAME_WIDTH - totalPaddingX) / cols;
    const baseFlySpeed = 0.85 + Math.min(1.8, waveIndex * 0.14);

    for (let r = 0; r < rows; r++) {
      const rowDir = r % 2 === 0 ? 1 : -1;
      for (let c = 0; c < cols; c++) {
        const rand = Math.random();
        let bType: BrickType = 'NORMAL';
        let durability = 1;
        let color = '#38bdf8';
        let scoreVal = 100;

        if (rand < 0.05) {
          bType = 'GOLDEN';
          color = '#fbbf24';
          scoreVal = 500;
        } else if (rand < 0.12) {
          bType = 'EXPLOSIVE';
          color = '#f97316';
          scoreVal = 200;
        } else if (rand < 0.18) {
          bType = 'POWER';
          color = '#10b981';
          scoreVal = 150;
        } else if (rand < 0.22 && waveIndex > 3) {
          bType = 'REGEN';
          color = '#ec4899';
          durability = 2;
          scoreVal = 250;
        } else if (rand < 0.26 && waveIndex > 5) {
          bType = 'SHIELD';
          color = '#06b6d4';
          durability = 2;
          scoreVal = 300;
        } else if (rand < 0.30 && waveIndex > 4) {
          bType = 'UNBREAKABLE';
          durability = 999;
          color = '#475569';
          scoreVal = 0;
        } else if (r === 0 && waveIndex > 2) {
          bType = 'STRONG';
          durability = Math.min(3, 2 + Math.floor(waveIndex / 6));
          color = '#ef4444';
          scoreVal = durability * 100;
        }

        const by = BRICK_TOP_OFFSET + r * (BRICK_HEIGHT + BRICK_PADDING);
        bricks.push({
          id: `endless_bird_${r}_${c}_w${waveIndex}`,
          x: BRICK_PADDING + c * (brickWidth + BRICK_PADDING),
          y: by,
          baseY: by,
          width: brickWidth,
          height: BRICK_HEIGHT,
          vx: rowDir * (baseFlySpeed + (r % 2) * 0.2),
          bobPhase: c * 0.65 + r * 0.35,
          wingPhase: (c + r) * 0.9,
          attackCooldown: 160 + Math.floor(Math.random() * 320),
          color,
          type: bType,
          durability,
          maxDurability: durability,
          scoreValue: scoreVal,
          destroyed: false,
          hitFlashTime: 0,
          shieldActive: bType === 'SHIELD'
        });
      }
    }
    bricksRef.current = bricks;
  }, []);

  const selectLevelForPlay = (level: GameLevel) => {
    activeLevelRef.current = level;
    setGamePlayMode('challenge');
    setActiveLevel(level);
    setScreen('PREVIEW');
  };

  const selectInfiniteForPlay = () => {
    setGamePlayMode('infinite');
    setScreen('PREVIEW');
  };

  // Start secure game session from Server
  const startSecureSession = async (overrideLevelId?: number | null) => {
    try {
      const res = await fetch('/api/code-arena/game/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: gamePlayMode,
          level: gamePlayMode === 'challenge' ? (overrideLevelId ?? activeLevelRef.current.id) : null,
          wave: gamePlayMode === 'infinite' ? infiniteWave : null
        })
      });
      const data = await res.json();
      if (data.success && data.sessionId) {
        activeSessionIdRef.current = data.sessionId;
        return true;
      }
    } catch (e) {
      console.error('Failed to create server game session', e);
    }
    return false;
  };

  const startGame = async (levelToStart?: GameLevel | React.SyntheticEvent) => {
    const isGameLevel = (obj: any): obj is GameLevel => Boolean(obj && typeof obj.id === 'number' && typeof obj.ballSpeed === 'number');
    const levelObj = (gamePlayMode === 'challenge' && isGameLevel(levelToStart)) ? levelToStart : activeLevelRef.current;
    activeLevelRef.current = levelObj;
    if (gamePlayMode === 'challenge') {
      setActiveLevel(levelObj);
    }

    isGameEndingRef.current = false;
    const isStarted = await startSecureSession(gamePlayMode === 'challenge' ? levelObj.id : null);
    if (!isStarted) {
      // Try again or alert offline
      alert('Could not start a secure game session. Please check your connection.');
      return;
    }

    sessionStartTimeRef.current = Date.now();
    setGoldBricksBrokenCount(0);

    const loadout = equippedLoadoutRef.current;
    const rawSpeed = gamePlayMode === 'challenge'
      ? levelObj.ballSpeed
      : 5.5 + Math.min(4.0, (infiniteWave - 1) * 0.35);
    const speed = loadout.character === 'ninja' ? rawSpeed * 1.05 : rawSpeed;

    const basePaddleW = gamePlayMode === 'challenge' ? levelObj.paddleWidth : 170;
    const paddleW = loadout.vehicle === 'buggy' ? basePaddleW + 14 : basePaddleW;
    const paddleSpeed = loadout.vehicle === 'jet' ? 16.2 : 13.0;

    const initMaxMascotHp = loadout.character === 'robospark' ? 115 : 100;
    const initMaxBaseHp =
      loadout.vehicle === 'tank'
        ? 150
        : loadout.vehicle === 'jet'
        ? 125
        : loadout.vehicle === 'buggy'
        ? 120
        : 100;

    mascotHpRef.current = initMaxMascotHp;
    maxMascotHpRef.current = initMaxMascotHp;
    setMascotHp(initMaxMascotHp);
    setMaxMascotHp(initMaxMascotHp);

    baseHpRef.current = initMaxBaseHp;
    maxBaseHpRef.current = initMaxBaseHp;
    setBaseHp(initMaxBaseHp);
    setMaxBaseHp(initMaxBaseHp);

    mascotScaleRef.current = 1;
    setMascotScale(1);
    if (enlargeTimerRef.current) window.clearTimeout(enlargeTimerRef.current);
    weaponHitCountRef.current = 0;

    if (gamePlayMode === 'challenge') {
      initLevelBricks(levelObj);
      setLives(levelObj.lives);
      
      const isBoss = levelObj.id % 5 === 0;
      if (isBoss) {
        setShowBossIntro(true);
        setTimeout(() => setShowBossIntro(false), 2400);
      }
    } else {
      setInfiniteWave(1);
      initEndlessBricks(1);
      setLives(3);
      setIsRebuilding(false);
      rebuildSecondsLeftRef.current = 12;
      setRebuildCountdown(12);

      // Start rebuild interval countdowns
      startRebuildCountdown(12);
    }

    // Set paddle virtual coordinates
    paddleRef.current = {
      x: (GAME_WIDTH - paddleW) / 2,
      targetX: (GAME_WIDTH - paddleW) / 2,
      width: paddleW,
      targetWidth: paddleW,
      speed: paddleSpeed
    };
    
    // Set ball coordinates and clear trail
    ballsRef.current = [
      {
        x: GAME_WIDTH / 2,
        y: GAME_HEIGHT - 65,
        vx: (Math.random() > 0.5 ? 1 : -1) * speed * 0.7,
        vy: -speed * 0.9,
        speed: speed,
        active: true,
        trail: []
      }
    ];

    powerUpsRef.current = [];
    skyDropsRef.current = [];
    birdProjectilesRef.current = [];
    particlesRef.current = [];
    fragmentsRef.current = [];
    floatTextsRef.current = [];
    comboRef.current = 0;
    frameTickRef.current = 0;
    skyDropSpawnTickRef.current = 150;
    
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setActivePowerUp(null);
    setPowerupDurationLeft(0);
    isFireballRef.current = false;
    isScoreBoostRef.current = false;
    hasBottomShieldRef.current = false;
    isMagnetRef.current = false;
    isSlowMotionRef.current = false;
    setMascotMood('jump', 'LET\'S GO! ✨', 1200);

    const activeTheme: GameThemeId = gamePlayMode === 'challenge' ? levelObj.theme : infiniteTheme;
    prefetchThemeBackground(activeTheme);
    
    if (powerupTimerRef.current) clearInterval(powerupTimerRef.current);

    requestFullscreenAndLandscape();
    setScreen('PLAYING');
    initAudio();
    playSound('jump');
  };

  const startRebuildCountdown = (sec: number) => {
    if (infiniteRebuildTimerRef.current) clearInterval(infiniteRebuildTimerRef.current);
    rebuildSecondsLeftRef.current = sec;
    setRebuildCountdown(sec);

    infiniteRebuildTimerRef.current = setInterval(() => {
      rebuildSecondsLeftRef.current = parseFloat((rebuildSecondsLeftRef.current - 0.1).toFixed(1));
      setRebuildCountdown(rebuildSecondsLeftRef.current);

      if (rebuildSecondsLeftRef.current <= 0) {
        clearInterval(infiniteRebuildTimerRef.current!);
        triggerInfiniteRebuild();
      }
    }, 100);
  };

  const triggerInfiniteRebuild = () => {
    setIsRebuilding(true);
    triggerHaptic(80);
    playSound('life');

    // Trigger sliding text
    spawnFloatText('WAVE REBUILDING!', GAME_WIDTH / 2, GAME_HEIGHT / 2 - 40, '#a855f7');

    setTimeout(() => {
      // Rebuild bricks
      const nextWave = infiniteWave + 1;
      setInfiniteWave(nextWave);
      initEndlessBricks(nextWave);
      setIsRebuilding(false);

      // Scale rebuild time: wave 1: 12s, wave 2: 11.5s, wave 3: 11s, etc. (capped at min 6s)
      const nextRebuildTime = Math.max(6, 12.5 - (nextWave * 0.5));
      setInfiniteRebuildTime(nextRebuildTime);
      startRebuildCountdown(nextRebuildTime);
    }, 1200);
  };

  // Spark burst particles
  const triggerBurst = (x: number, y: number, color: string, count = 10) => {
    const list = particlesRef.current;
    
    // Reduce counts on Low Quality mode to sustain 60 FPS
    const budgetCount = perfQuality === 'LOW' ? Math.floor(count * 0.4) : count;

    if (list.length > MAX_PARTICLES) {
      list.splice(0, budgetCount);
    }
    for (let i = 0; i < budgetCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 4.5 + 2;
      list.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: Math.random() * 3 + 2,
        color,
        alpha: 1.0,
        decay: Math.random() * 0.022 + 0.015
      });
    }
  };

  // Fragment burst splits brick physically
  const triggerFragments = (bx: number, by: number, bw: number, bh: number, color: string) => {
    const list = fragmentsRef.current;
    
    // Quality scaling budgets
    const rows = perfQuality === 'LOW' ? 1 : 2;
    const cols = perfQuality === 'LOW' ? 2 : 4;
    const fragW = bw / cols;
    const fragH = bh / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (list.length >= MAX_FRAGMENTS) {
          list.shift(); // Evict oldest
        }

        const fx = bx + c * fragW + fragW / 2;
        const fy = by + r * fragH + fragH / 2;

        const centerX = bx + bw / 2;
        const centerY = by + bh / 2;
        const angle = Math.atan2(fy - centerY, fx - centerX) + (Math.random() - 0.5) * 0.4;
        const speed = Math.random() * 4 + 3.5;

        list.push({
          x: fx,
          y: fy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - (Math.random() * 2 + 2), // POP UP
          rotation: Math.random() * Math.PI * 2,
          rotVelocity: (Math.random() - 0.5) * 0.28,
          size: Math.random() * 4 + 5,
          color,
          alpha: 1.0,
          decay: Math.random() * 0.015 + 0.012
        });
      }
    }
  };

  const spawnFloatText = (text: string, x: number, y: number, color = '#ffffff') => {
    floatTextsRef.current.push({
      id: Math.random(),
      text,
      x,
      y,
      alpha: 1.0,
      color
    });
  };

  // Spawn dropping power-ups from broken special bricks
  const maybeSpawnPowerUp = (x: number, y: number, brickType: BrickType) => {
    let rollChance = 0.16; // default 16% drop chance
    if (brickType === 'POWER') rollChance = 1.0; // 100% drop on POWER brick

    if (Math.random() < rollChance) {
      const types: PowerUpType[] = ['WIDE_PADDLE', 'MULTI_BALL', 'FIRE_BALL', 'EXTRA_LIFE', 'SLOW_MOTION', 'SCORE_BOOST', 'BOTTOM_SHIELD', 'MAGNET', 'ENLARGE'];
      const chosen = types[Math.floor(Math.random() * types.length)];
      const colors: Record<PowerUpType, string> = {
        WIDE_PADDLE: '#06b6d4',
        MULTI_BALL: '#a855f7',
        FIRE_BALL: '#ef4444',
        EXTRA_LIFE: '#10b981',
        SLOW_MOTION: '#3b82f6',
        SCORE_BOOST: '#f59e0b',
        BOTTOM_SHIELD: '#00f0ff',
        MAGNET: '#ec4899',
        ENLARGE: '#facc15',
      };

      powerUpsRef.current.push({
        x,
        y,
        vy: 3.0, 
        type: chosen,
        width: 32,
        height: 32,
        color: colors[chosen]
      });
    }
  };

  const applyPowerUp = (type: PowerUpType) => {
    playSound(type === 'BOTTOM_SHIELD' ? 'shield' : type === 'EXTRA_LIFE' ? 'life' : type === 'ENLARGE' ? 'achievement' : 'powerup');
    triggerHaptic(60);
    setActivePowerUp(type);
    setPowerupDurationLeft(100);
    
    spawnFloatText(type.replace('_', ' '), paddleRef.current.x + paddleRef.current.width / 2, GAME_HEIGHT - 85, '#00f0ff');

    if (type === 'ENLARGE') {
      const steps = [1, 1.5, 2, 3];
      const idx = steps.indexOf(mascotScaleRef.current);
      const nextScale = steps[Math.min(steps.length - 1, idx === -1 ? 1 : idx + 1)];
      mascotScaleRef.current = nextScale;
      setMascotScale(nextScale);
      setMascotMood('celebrate', `GIANT ${nextScale}X! 🍄`, 1800);
      spawnFloatText(`MASCOT ${nextScale}X!`, paddleRef.current.x + paddleRef.current.width / 2, GAME_HEIGHT - 110, '#facc15');
      if (enlargeTimerRef.current) window.clearTimeout(enlargeTimerRef.current);
      enlargeTimerRef.current = window.setTimeout(() => {
        mascotScaleRef.current = 1;
        setMascotScale(1);
      }, 14000);
      setActivePowerUp(null);
    } else if (type === 'EXTRA_LIFE') {
      setLives(prev => Math.min(6, prev + 1));
      mascotHpRef.current = Math.min(maxMascotHpRef.current, mascotHpRef.current + 35);
      setMascotHp(mascotHpRef.current);
      baseHpRef.current = Math.min(maxBaseHpRef.current, baseHpRef.current + 35);
      setBaseHp(baseHpRef.current);
      setMascotMood('celebrate', 'HEART & REPAIR! ❤️', 1200);
      setActivePowerUp(null);
    } else if (type === 'WIDE_PADDLE') {
      const currentWidth = gamePlayMode === 'challenge' ? activeLevel.paddleWidth : 170;
      paddleRef.current.targetWidth = currentWidth * 1.5;
      startPowerupDurationTimer(8000, () => {
        paddleRef.current.targetWidth = currentWidth;
      });
    } else if (type === 'SLOW_MOTION') {
      isSlowMotionRef.current = true;
      ballsRef.current.forEach(b => {
        b.vx *= 0.65;
        b.vy *= 0.65;
      });
      startPowerupDurationTimer(8000, () => {
        isSlowMotionRef.current = false;
        ballsRef.current.forEach(b => {
          b.vx /= 0.65;
          b.vy /= 0.65;
        });
      });
    } else if (type === 'FIRE_BALL') {
      isFireballRef.current = true;
      const fireMs = equippedLoadoutRef.current.character === 'phoenix' ? 10000 : 8000;
      setMascotMood('fire', 'FIRE DASH! 🔥', fireMs);
      startPowerupDurationTimer(fireMs, () => {
        isFireballRef.current = false;
      });
    } else if (type === 'SCORE_BOOST') {
      isScoreBoostRef.current = true;
      setMascotMood('celebrate', '2X BOOST! ⭐', 1400);
      startPowerupDurationTimer(9000, () => {
        isScoreBoostRef.current = false;
      });
    } else if (type === 'BOTTOM_SHIELD') {
      hasBottomShieldRef.current = true;
      setMascotMood('celebrate', 'SHIELD UP! 🛡️', 1200);
      setActivePowerUp(null);
    } else if (type === 'MAGNET') {
      isMagnetRef.current = true;
      setMascotMood('celebrate', 'MAGNET ON! 🧲', 1200);
      startPowerupDurationTimer(9000, () => {
        isMagnetRef.current = false;
      });
    } else if (type === 'MULTI_BALL') {
      const active = ballsRef.current.filter(b => b.active);
      if (active.length > 0) {
        const base = active[0];
        const newBalls = [
          { x: base.x, y: base.y, vx: base.vx * 0.85 + 2, vy: base.vy * 0.85, speed: base.speed, active: true, trail: [] },
          { x: base.x, y: base.y, vx: base.vx * 0.85 - 2, vy: base.vy * 0.85, speed: base.speed, active: true, trail: [] }
        ];
        ballsRef.current.push(...newBalls);
      }
      setMascotMood('celebrate', 'MASCOT CLONES! 👥', 1200);
      setActivePowerUp(null);
    }
  };

  const applySkyDrop = (drop: SkyDrop) => {
    const cx = drop.x + drop.width / 2;
    const cy = drop.y + drop.height / 2;
    triggerBurst(cx, cy, drop.color, 10);

    if (drop.kind === 'COIN') {
      playSound('coin');
      const clothMult = equippedLoadoutRef.current.cloth === 'cape' ? 1.15 : 1;
      const bonus = Math.round((isScoreBoostRef.current ? 200 : 100) * clothMult);
      setScore(prev => prev + bonus);
      spawnFloatText(`🪙 +${bonus}`, cx, cy - 10, '#fbbf24');
      setMascotMood('celebrate', 'COIN! 🪙', 900);
      return;
    }

    const kindMap: Record<Exclude<SkyDropKind, 'COIN'>, PowerUpType> = {
      ENLARGE: 'ENLARGE',
      HEART: 'EXTRA_LIFE',
      SHIELD: 'BOTTOM_SHIELD',
      MAGNET: 'MAGNET',
      FIRE_DASH: 'FIRE_BALL',
      STAR_BOOST: 'SCORE_BOOST',
      CLONE_SQUAD: 'MULTI_BALL',
      SNOW_FREEZE: 'SLOW_MOTION',
      WIDE_PADDLE: 'WIDE_PADDLE',
    };
    applyPowerUp(kindMap[drop.kind]);
  };

  const startPowerupDurationTimer = (duration: number, onEnd: () => void) => {
    if (powerupTimerRef.current) clearInterval(powerupTimerRef.current);
    
    const steps = 20;
    const intervalTime = duration / steps;
    let stepCount = 0;

    powerupTimerRef.current = setInterval(() => {
      stepCount++;
      setPowerupDurationLeft(((steps - stepCount) / steps) * 100);

      if (stepCount >= steps) {
        clearInterval(powerupTimerRef.current!);
        onEnd();
        setActivePowerUp(null);
      }
    }, intervalTime);
  };

  // Keyboard controls listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['Space', 'ArrowLeft', 'ArrowRight', 'KeyP', 'Escape'].includes(e.code) && (screen === 'PLAYING' || screen === 'PAUSED')) {
        e.preventDefault();
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.right = true;
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (screen === 'PLAYING') setScreen('PAUSED');
        else if (screen === 'PAUSED') setScreen('PLAYING');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.right = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [screen]);

  // Pointer position mapping
  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || screen !== 'PLAYING') return;
    const rect = canvasRef.current.getBoundingClientRect();
    const relativeX = e.clientX - rect.left;
    
    const canvasX = (relativeX * GAME_WIDTH) / rect.width;
    const newTarget = canvasX - paddleRef.current.width / 2;
    paddleRef.current.targetX = Math.max(0, Math.min(GAME_WIDTH - paddleRef.current.width, newTarget));
  };

  // Trigger explosive brick radius damages
  const triggerExplosionDamage = (targetBrick: Brick) => {
    const radius = 170; // 170px explosion radius
    const bricks = bricksRef.current;
    playSound('explosive');
    triggerHaptic(100);

    // Screen shake
    if (perfQuality !== 'LOW') {
      shakeTimerRef.current = 16;
    }

    bricks.forEach(b => {
      if (b.destroyed || b.id === targetBrick.id) return;
      const dx = b.x + b.width / 2 - (targetBrick.x + targetBrick.width / 2);
      const dy = b.y + b.height / 2 - (targetBrick.y + targetBrick.height / 2);
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < radius) {
        if (b.type !== 'UNBREAKABLE') {
          b.durability = 0;
          b.destroyed = true;
          triggerFragments(b.x, b.y, b.width, b.height, b.color);
          triggerBurst(b.x + b.width / 2, b.y + b.height / 2, b.color, 8);
          
          const pts = b.scoreValue;
          setScore(prev => prev + pts);
          spawnFloatText(`+${pts}`, b.x + b.width / 2, b.y, b.color);
        } else {
          // Spark unbreakable
          triggerBurst(b.x + b.width / 2, b.y + b.height / 2, '#475569', 5);
        }
      }
    });
  };

  // Main Canvas Render & Physics Loops
  useEffect(() => {
    if (screen !== 'PLAYING') {
      if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let previousTimestamp = 0;
    lastFpsTimeRef.current = performance.now();
    frameCountRef.current = 0;

    const themeOrder: GameThemeId[] = ['sunny', 'snow', 'sunset', 'aurora', 'storm'];
    const startThemeIdx = Math.max(0, themeOrder.indexOf(infiniteTheme));
    const currentThemeId: GameThemeId =
      gamePlayMode === 'challenge'
        ? activeLevel.theme
        : themeOrder[(startThemeIdx + infiniteWave - 1) % themeOrder.length];
    prefetchThemeBackground(currentThemeId);

    const gameLoop = (timestamp: number) => {
      if (!previousTimestamp) previousTimestamp = timestamp;
      
      // Delta-time scaling to avoid drops / tab background jumps
      const delta = Math.min((timestamp - previousTimestamp) / 16.666, 1.8); 
      previousTimestamp = timestamp;
      frameTickRef.current += delta;
      const tick = frameTickRef.current;

      // FPS calculation
      frameCountRef.current++;
      if (timestamp - lastFpsTimeRef.current >= 1000) {
        setFps(frameCountRef.current);
        frameCountRef.current = 0;
        lastFpsTimeRef.current = timestamp;
      }

      // Setup clean high-DPI scaling Matrix
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const canvasRect = canvas.getBoundingClientRect();
      const w = canvasRect.width;
      const h = canvasRect.height;

      // Update backing store resolution dynamically to avoid high-DPI blur/clip
      const targetWidth = Math.floor(w * dpr);
      const targetHeight = Math.floor(h * dpr);
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.scale(w / GAME_WIDTH, h / GAME_HEIGHT);

      // Camera Shake
      if (shakeTimerRef.current > 0) {
        shakeTimerRef.current--;
        const shakeX = (Math.random() - 0.5) * 6;
        const shakeY = (Math.random() - 0.5) * 6;
        ctx.translate(shakeX, shakeY);
      }

      // 1. Draw Themed Sky + Online Lightweight Background Image + Weather
      drawThemedBackground(
        ctx,
        currentThemeId,
        GAME_WIDTH,
        GAME_HEIGHT,
        tick,
        weatherRef.current,
        perfQuality,
        delta
      );

      // 2. Move Flying Birds (Left <-> Right patrol + gentle sine wave + Boss swoop + Bird Attacks)
      const isBossLevel = gamePlayMode === 'challenge' && activeLevel.id % 5 === 0;
      const flySpeedScale = isSlowMotionRef.current ? 0.55 : 1.0;

      if (isBossLevel) {
        const coreBird = bricksRef.current.find(b => b.type === 'BOSS_CORE');
        if (coreBird && !coreBird.destroyed) {
          bossPositionXRef.current += bossDirectionRef.current * 1.8 * flySpeedScale * delta;
          if (bossPositionXRef.current + coreBird.width >= GAME_WIDTH - 20) {
            bossDirectionRef.current = -1;
          } else if (bossPositionXRef.current <= 20) {
            bossDirectionRef.current = 1;
          }
          coreBird.x = bossPositionXRef.current;
          coreBird.vx = bossDirectionRef.current * 1.8;
          coreBird.y = coreBird.baseY + Math.sin(tick * 0.05) * 7;
        }

        bricksRef.current.forEach(b => {
          if (b.type === 'BOSS_SHIELD' && !b.destroyed) {
            b.x += bossDirectionRef.current * 1.8 * flySpeedScale * delta;
            b.vx = bossDirectionRef.current * 1.8;
            b.y = b.baseY + Math.sin(tick * 0.07 + b.bobPhase) * 5;
          }
        });
      }

      bricksRef.current.forEach(b => {
        if (b.destroyed) return;
        if (!isBossLevel || (b.type !== 'BOSS_CORE' && b.type !== 'BOSS_SHIELD')) {
          b.x += b.vx * flySpeedScale * delta;
          if (b.x <= 12) {
            b.x = 12;
            b.vx = Math.abs(b.vx);
          } else if (b.x + b.width >= GAME_WIDTH - 12) {
            b.x = GAME_WIDTH - 12 - b.width;
            b.vx = -Math.abs(b.vx);
          }
          b.y = b.baseY + Math.sin(tick * 0.06 + b.bobPhase) * 4.5;
        }

        // Periodic Bird Attacks (fair cap of 4 active projectiles)
        const canAttack =
          b.type === 'BOSS_CORE' ||
          b.type === 'STRONG' ||
          b.type === 'EXPLOSIVE' ||
          (activeLevel.id >= 2 && b.type === 'NORMAL');
        if (canAttack && birdProjectilesRef.current.length < 4) {
          b.attackCooldown -= flySpeedScale * delta;
          if (b.attackCooldown <= 0) {
            const isBossAttacker = b.type === 'BOSS_CORE';
            b.attackCooldown = isBossAttacker
              ? 125 + Math.random() * 70
              : Math.max(260, 560 - activeLevel.id * 18) + Math.random() * 240;

            // Only a random subset shoots so screen stays readable
            if (isBossAttacker || Math.random() < 0.38) {
              birdProjectilesRef.current.push({
                id: Math.random(),
                x: b.x + b.width / 2,
                y: b.y + b.height,
                vx: (Math.random() - 0.5) * 1.2,
                vy: (isBossAttacker ? 4.3 : 3.2) + Math.min(1.4, activeLevel.id * 0.08),
                radius: isBossAttacker ? 9 : 6.5,
                color: currentThemeId === 'snow' ? '#7dd3fc' : b.type === 'EXPLOSIVE' || isBossAttacker ? '#f97316' : '#f43f5e',
                kind: currentThemeId === 'snow' ? 'ice' : isBossAttacker || b.type === 'EXPLOSIVE' ? 'ember' : 'feather',
              });
              playSound('bird_attack');
            }
          }
        }
      });

      // 3. Random Sky Drops spawning across the sky (Hearts, Shields, Coins, Magnets, Fire, etc.)
      skyDropSpawnTickRef.current -= delta;
      if (skyDropSpawnTickRef.current <= 0) {
        skyDropSpawnTickRef.current = 240 + Math.random() * 140;
        if (skyDropsRef.current.length < 4) {
          skyDropsRef.current.push(createRandomSkyDrop(GAME_WIDTH));
        }
      }

      // Move Paddle
      const pad = paddleRef.current;
      if (keysRef.current.left) {
        pad.targetX = Math.max(0, pad.targetX - pad.speed * delta);
      }
      if (keysRef.current.right) {
        pad.targetX = Math.min(GAME_WIDTH - pad.width, pad.targetX + pad.speed * delta);
      }
      
      pad.width += (pad.targetWidth - pad.width) * 0.08 * delta;
      pad.x += (pad.targetX - pad.x) * 0.20 * delta; 
      const paddleY = GAME_HEIGHT - PADDLE_HEIGHT - 8;

      // Bottom Laser Safety Shield
      if (hasBottomShieldRef.current) {
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.8)';
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 15;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, GAME_HEIGHT - 6);
        ctx.lineTo(GAME_WIDTH, GAME_HEIGHT - 6);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Update Mascot Balls & Trails (using dynamic 1x / 1.5x / 2x / 3x enlarged radius + saber reach)
      const balls = ballsRef.current;
      const curLoadout = equippedLoadoutRef.current;
      const mascotRadius = BALL_RADIUS * mascotScaleRef.current + (curLoadout.weapon === 'saber' ? 4 : 0);
      let activeBallCount = 0;

      balls.forEach(ball => {
        if (!ball.active) return;
        activeBallCount++;

        ball.trail.push({ x: ball.x, y: ball.y });
        if (ball.trail.length > 8) {
          ball.trail.shift();
        }

        const stepsCount = ball.speed > 9.5 ? 2 : 1;
        const subVx = (ball.vx * delta) / stepsCount;
        const subVy = (ball.vy * delta) / stepsCount;

        for (let step = 0; step < stepsCount; step++) {
          ball.x += subVx;
          ball.y += subVy;

          // Wall collisions
          if (ball.x - mascotRadius <= 0) {
            ball.x = mascotRadius;
            ball.vx = Math.abs(ball.vx);
            playSound('bounce');
          } else if (ball.x + mascotRadius >= GAME_WIDTH) {
            ball.x = GAME_WIDTH - mascotRadius;
            ball.vx = -Math.abs(ball.vx);
            playSound('bounce');
          }

          if (ball.y - mascotRadius <= 0) {
            ball.y = mascotRadius;
            ball.vy = Math.abs(ball.vy);
            playSound('bounce');
          }

          // Bottom boundary (shield vs lost mascot)
          if (ball.y + mascotRadius >= GAME_HEIGHT - 8) {
            if (hasBottomShieldRef.current) {
              ball.y = GAME_HEIGHT - 12 - mascotRadius;
              ball.vy = -Math.abs(ball.vy);
              hasBottomShieldRef.current = false;
              playSound('shield');
              triggerHaptic(40);
              setMascotMood('sad', 'SHIELD BROKEN! 😢', 1200);
              spawnFloatText('SHIELD SAVED YOU!', ball.x, GAME_HEIGHT - 24, '#00f0ff');
              break;
            } else {
              ball.active = false;
              triggerBurst(ball.x, GAME_HEIGHT - 12, '#ef4444', 10);
              break;
            }
          }

          // Vehicle Base Bounce -> Jump Animation + Sound
          if (
            ball.y + mascotRadius >= paddleY &&
            ball.y - mascotRadius <= paddleY + PADDLE_HEIGHT &&
            ball.x + mascotRadius * 0.45 >= pad.x &&
            ball.x - mascotRadius * 0.45 <= pad.x + pad.width &&
            ball.vy > 0
          ) {
            const relativeHit = (ball.x - (pad.x + pad.width / 2)) / (pad.width / 2);
            const maxAngle = Math.PI / 2.6;
            const bounceAngle = Math.max(-maxAngle, Math.min(maxAngle, relativeHit * maxAngle));
            
            ball.vx = ball.speed * Math.sin(bounceAngle);
            ball.vy = -ball.speed * Math.cos(bounceAngle);

            if (isMagnetRef.current) {
              const targetBird = bricksRef.current.find(br => !br.destroyed && br.type !== 'UNBREAKABLE');
              if (targetBird) {
                const dx = targetBird.x + targetBird.width / 2 - ball.x;
                ball.vx += Math.sign(dx) * 1.1;
              }
            }
            
            playSound('jump');
            triggerHaptic(20);
            if (!isFireballRef.current) {
              setMascotMood('jump', 'JUMP! ✨', 700);
            }
            break;
          }

          // Collision: Mascot kills/hits Flying Birds
          const bricks = bricksRef.current;

          for (let bIdx = 0; bIdx < bricks.length; bIdx++) {
            const b = bricks[bIdx];
            if (b.destroyed) continue;

            const closestX = Math.max(b.x, Math.min(ball.x, b.x + b.width));
            const closestY = Math.max(b.y, Math.min(ball.y, b.y + b.height));
            const distX = ball.x - closestX;
            const distY = ball.y - closestY;
            const dist = Math.sqrt(distX * distX + distY * distY);

            if (dist < mascotRadius) {
              b.hitFlashTime = 4;
              weaponHitCountRef.current++;
              const hitDamage =
                isFireballRef.current
                  ? 999
                  : curLoadout.weapon === 'bow' && weaponHitCountRef.current % 3 === 0
                  ? 2
                  : 1;

              if (b.type !== 'UNBREAKABLE') {
                if (b.type === 'BOSS_CORE') {
                  b.durability = Math.max(0, b.durability - (hitDamage === 999 ? 2 : hitDamage));
                  setBossHealth(b.durability);
                  playSound('boss_hit');
                  triggerHaptic(40);
                  triggerBurst(ball.x, ball.y, '#f43f5e', 7);
                  setMascotMood('celebrate', hitDamage > 1 ? 'SOLAR CRIT! ⚡' : 'BOSS HIT! ⚡', 900);

                  if (b.durability <= 0) {
                    b.destroyed = true;
                    if (!isGameEndingRef.current) {
                      isGameEndingRef.current = true;
                      if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
                      triggerFragments(b.x, b.y, b.width, b.height, '#f43f5e');
                      triggerBurst(b.x + b.width / 2, b.y + b.height / 2, '#ef4444', 35);
                      setMascotMood('celebrate', 'BOSS DEFEATED! 🏆', 2500);
                      setScore(prev => prev + 5000);
                      spawnFloatText('+5000 BOSS BIRD KO!', b.x + b.width / 2, b.y, '#f43f5e');
                      playSound('achievement');
                      setTimeout(() => handleVictory(true), 600);
                    }
                  }
                  
                  if (!isFireballRef.current) {
                    if (Math.abs(distX) > Math.abs(distY)) ball.vx = -ball.vx;
                    else ball.vy = -ball.vy;
                  }
                  break;
                }

                b.durability = Math.max(0, b.durability - hitDamage);

                if (b.durability <= 0) {
                  b.destroyed = true;
                  triggerFragments(b.x, b.y, b.width, b.height, b.color);
                  triggerBurst(b.x + b.width / 2, b.y + b.height / 2, b.color, 12);
                  maybeSpawnPowerUp(b.x + b.width / 2, b.y + b.height / 2, b.type);

                  // Thunder Hammer AoE shockwave splash on nearby bird
                  if (curLoadout.weapon === 'hammer') {
                    const neighbor = bricks.find(
                      other =>
                        !other.destroyed &&
                        other.id !== b.id &&
                        other.type !== 'UNBREAKABLE' &&
                        other.type !== 'BOSS_CORE' &&
                        Math.hypot(other.x - b.x, other.y - b.y) < 110
                    );
                    if (neighbor) {
                      neighbor.durability = Math.max(0, neighbor.durability - 1);
                      neighbor.hitFlashTime = 4;
                      if (neighbor.durability <= 0) {
                        neighbor.destroyed = true;
                        triggerBurst(neighbor.x + neighbor.width / 2, neighbor.y + neighbor.height / 2, '#c084fc', 10);
                      }
                    }
                  }

                  comboRef.current++;
                  setCombo(comboRef.current);
                  setMaxCombo(prev => Math.max(prev, comboRef.current));

                  if (b.type === 'GOLDEN') {
                    setGoldBricksBrokenCount(prev => prev + 1);
                    playSound('coin');
                    setMascotMood('celebrate', 'GOLDEN BIRD! 🪙', 1100);
                  } else if (b.type === 'EXPLOSIVE') {
                    triggerExplosionDamage(b);
                    setMascotMood('celebrate', 'BOOM KO! 💥', 1100);
                  } else if (comboRef.current > 0 && comboRef.current % 5 === 0) {
                    playSound('achievement');
                    setMascotMood('celebrate', `ACHIEVEMENT x${comboRef.current}! 🏆`, 1300);
                  } else {
                    playSound('bird_hit');
                    setMascotMood('celebrate', 'BIRD KO! 🤩', 800);
                  }

                  const scoreMultiplier = isScoreBoostRef.current ? 2 : 1;
                  const kitsuneBonus = curLoadout.character === 'kitsune' ? 1.1 : 1;
                  const comboMultiplier = 1 + Math.floor(comboRef.current / 4) * 0.5;
                  const points = Math.floor(b.scoreValue * comboMultiplier * scoreMultiplier * kitsuneBonus);

                  setScore(prev => prev + points);
                  spawnFloatText(`+${points}`, b.x + b.width / 2, b.y, b.color);

                  if (b.type === 'GOLDEN' && perfQuality !== 'LOW') {
                    shakeTimerRef.current = 10;
                  }

                  if (gamePlayMode === 'challenge' && !isBossLevel && !isGameEndingRef.current) {
                    const remainingBreakable = bricks.filter(br => !br.destroyed && br.type !== 'UNBREAKABLE').length;
                    if (remainingBreakable === 0) {
                      isGameEndingRef.current = true;
                      if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
                      playSound('achievement');
                      setMascotMood('celebrate', 'STAGE CLEAR! 🏆', 2000);
                      setTimeout(() => handleVictory(false), 300);
                    }
                  }
                } else {
                  triggerBurst(ball.x, ball.y, b.color, 5);
                  playSound('bird_hit');
                }
              } else {
                triggerBurst(ball.x, ball.y, '#94a3b8', 6);
                playSound('bounce');
              }

              if (!isFireballRef.current) {
                if (Math.abs(distX) > Math.abs(distY)) {
                  ball.vx = -ball.vx;
                } else {
                  ball.vy = -ball.vy;
                }
              }
              break;
            }
          }

          if (gamePlayMode === 'challenge' && !isBossLevel && !isGameEndingRef.current) {
            const remainingBreakable = bricks.filter(br => !br.destroyed && br.type !== 'UNBREAKABLE').length;
            if (remainingBreakable === 0) {
              isGameEndingRef.current = true;
              if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
              playSound('achievement');
              setMascotMood('celebrate', 'STAGE CLEAR! 🏆', 2000);
              setTimeout(() => handleVictory(false), 300);
              break;
            }
          }
        }
      });

      // Handle Mascot lives & Sad/Weep expressions
      if (activeBallCount === 0) {
        comboRef.current = 0;
        setCombo(0);
        triggerHaptic(100);
        
        setLives(prev => {
          const next = prev - 1;
          if (next <= 0) {
            setMascotMood('weep', 'WEEP! 😭', 2000);
            playSound('sad_weep');
            handleGameOver();
          } else {
            const speed = gamePlayMode === 'challenge' 
              ? activeLevel.ballSpeed 
              : 5.5 + Math.min(4.0, (infiniteWave - 1) * 0.35);

            ballsRef.current = [
              {
                x: GAME_WIDTH / 2,
                y: GAME_HEIGHT - 65,
                vx: (Math.random() > 0.5 ? 1 : -1) * speed * 0.7,
                vy: -speed * 0.9,
                speed: speed,
                active: true,
                trail: []
              }
            ];
            setActivePowerUp(null);
            setPowerupDurationLeft(0);
            isFireballRef.current = false;
            isScoreBoostRef.current = false;
            hasBottomShieldRef.current = false;
            isMagnetRef.current = false;
            isSlowMotionRef.current = false;
            playSound('sad_weep');
            setMascotMood(next === 1 ? 'weep' : 'sad', next === 1 ? 'LAST HEART! 😭' : 'MISSED! 😢', 1400);
          }
          return next;
        });
      }

      // Update Bird Attack Projectiles -> Damages BOTH Mascot HP & Base Vehicle HP
      const projectiles = birdProjectilesRef.current;
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const bp = projectiles[i];
        bp.x += bp.vx * flySpeedScale * delta;
        bp.y += bp.vy * flySpeedScale * delta;

        // Direct hit on flying Mascot
        const hitMascot = balls.some(ball => {
          if (!ball.active) return false;
          return Math.hypot(ball.x - bp.x, ball.y - bp.y) < mascotRadius + bp.radius;
        });
        if (hitMascot) {
          projectiles.splice(i, 1);
          if (isFireballRef.current) {
            playSound('bounce');
            setScore(prev => prev + 30);
            triggerBurst(bp.x, bp.y, '#fb923c', 6);
            spawnFloatText('+30 FIRE BURN!', bp.x, bp.y - 8, '#fb923c');
          } else {
            let dmg = 25;
            if (curLoadout.cloth === 'parka' && bp.kind === 'ice') dmg -= 5;
            if (curLoadout.cloth === 'cybersuit') dmg -= 4;
            mascotHpRef.current = Math.max(0, mascotHpRef.current - dmg);
            setMascotHp(mascotHpRef.current);
            playSound('hurt');
            triggerHaptic(75);
            triggerBurst(bp.x, bp.y, '#ef4444', 9);
            spawnFloatText(`-${dmg} MASCOT HP!`, bp.x, bp.y - 10, '#f43f5e');
            setMascotMood('hurt', 'MASCOT HURT! 😣', 1100);

            if (mascotHpRef.current <= 0) {
              mascotHpRef.current = maxMascotHpRef.current;
              setMascotHp(mascotHpRef.current);
              setLives(prev => {
                const next = prev - 1;
                if (next <= 0) {
                  setMascotMood('weep', 'WEEP! 😭', 2000);
                  playSound('sad_weep');
                  handleGameOver();
                } else {
                  setMascotMood('weep', 'HEART LOST! 😭', 1300);
                  playSound('sad_weep');
                }
                return next;
              });
            }
          }
          continue;
        }

        // Hit Vehicle Base -> Reduces Base Vehicle HP (unless Bottom Shield active)
        if (
          bp.y + bp.radius >= paddleY &&
          bp.y - bp.radius <= paddleY + PADDLE_HEIGHT &&
          bp.x >= pad.x &&
          bp.x <= pad.x + pad.width
        ) {
          projectiles.splice(i, 1);
          if (hasBottomShieldRef.current) {
            hasBottomShieldRef.current = false;
            playSound('shield');
            triggerBurst(bp.x, paddleY, '#00f0ff', 8);
            spawnFloatText('SHIELD BLOCKED!', bp.x, paddleY - 12, '#00f0ff');
            setMascotMood('sad', 'SHIELD CRACKED! 😢', 1100);
          } else {
            const baseDmg = 20;
            baseHpRef.current = Math.max(0, baseHpRef.current - baseDmg);
            setBaseHp(baseHpRef.current);
            playSound('hurt');
            triggerHaptic(80);
            if (perfQuality !== 'LOW') shakeTimerRef.current = 9;
            triggerBurst(bp.x, paddleY, '#f97316', 10);
            spawnFloatText(`-${baseDmg} BASE HP!`, bp.x, paddleY - 14, '#fb923c');
            setMascotMood('hurt', 'BASE HIT! 😣', 1100);

            if (baseHpRef.current <= 0) {
              baseHpRef.current = maxBaseHpRef.current;
              setBaseHp(baseHpRef.current);
              spawnFloatText('BASE REPAIRED (-1 ❤️)', pad.x + pad.width / 2, paddleY - 26, '#ef4444');
              setLives(prev => {
                const next = prev - 1;
                if (next <= 0) {
                  setMascotMood('weep', 'WEEP! 😭', 2000);
                  playSound('sad_weep');
                  handleGameOver();
                } else {
                  setMascotMood('weep', 'BASE DOWN! 😭', 1300);
                  playSound('sad_weep');
                }
                return next;
              });
            }
          }
          continue;
        }

        if (bp.y > GAME_HEIGHT + 20) {
          projectiles.splice(i, 1);
        }
      }

      // Update Random Sky Drops (Collectible by Mascot OR Vehicle Base)
      const skyDrops = skyDropsRef.current;
      for (let i = skyDrops.length - 1; i >= 0; i--) {
        const drop = skyDrops[i];
        drop.wobblePhase += 0.08 * delta;
        drop.x += (drop.vx + Math.sin(drop.wobblePhase) * 0.5) * delta;
        drop.y += drop.vy * delta;

        if (isMagnetRef.current) {
          const targetX = pad.x + pad.width / 2 - drop.width / 2;
          drop.x += Math.sign(targetX - drop.x) * 2.1 * delta;
        }

        const dropCx = drop.x + drop.width / 2;
        const dropCy = drop.y + drop.height / 2;

        const caughtByPaddle =
          drop.y + drop.height >= paddleY &&
          drop.y <= paddleY + PADDLE_HEIGHT &&
          dropCx >= pad.x - 6 &&
          dropCx <= pad.x + pad.width + 6;

        const caughtByMascot = balls.some(ball => {
          if (!ball.active) return false;
          return Math.hypot(ball.x - dropCx, ball.y - dropCy) < mascotRadius + drop.width * 0.55;
        });

        if (caughtByPaddle || caughtByMascot) {
          applySkyDrop(drop);
          skyDrops.splice(i, 1);
          continue;
        }

        if (drop.y > GAME_HEIGHT + 30) {
          skyDrops.splice(i, 1);
        }
      }

      // Update bird-dropped Power-ups
      const powerUps = powerUpsRef.current;
      for (let idx = powerUps.length - 1; idx >= 0; idx--) {
        const pu = powerUps[idx];
        pu.y += pu.vy * delta;
        if (isMagnetRef.current) {
          const targetX = pad.x + pad.width / 2 - pu.width / 2;
          pu.x += Math.sign(targetX - pu.x) * 2.0 * delta;
        }

        if (
          pu.y + pu.height >= GAME_HEIGHT - PADDLE_HEIGHT - 8 &&
          pu.y <= GAME_HEIGHT - 8 &&
          pu.x + pu.width >= pad.x &&
          pu.x <= pad.x + pad.width
        ) {
          applyPowerUp(pu.type);
          powerUps.splice(idx, 1);
          continue;
        }

        if (pu.y > GAME_HEIGHT) {
          powerUps.splice(idx, 1);
        }
      }

      // Update Particles
      const particles = particlesRef.current;
      for (let idx = particles.length - 1; idx >= 0; idx--) {
        const p = particles[idx];
        p.x += p.vx * delta;
        p.y += p.vy * delta;
        p.alpha -= p.decay * delta;
        if (p.alpha <= 0) particles.splice(idx, 1);
      }

      // Update Debris physical fragments with gravity
      const fragments = fragmentsRef.current;
      for (let idx = fragments.length - 1; idx >= 0; idx--) {
        const f = fragments[idx];
        f.vy += 0.25 * delta;
        f.x += f.vx * delta;
        f.y += f.vy * delta;
        f.rotation += f.rotVelocity * delta;
        f.alpha -= f.decay * delta;
        if (f.alpha <= 0) fragments.splice(idx, 1);
      }

      // Update Float text popups
      const fTexts = floatTextsRef.current;
      for (let idx = fTexts.length - 1; idx >= 0; idx--) {
        const ft = fTexts[idx];
        ft.y -= 1.0 * delta;
        ft.alpha -= 0.024 * delta;
        if (ft.alpha <= 0) fTexts.splice(idx, 1);
      }

      // --- RENDERING CANVAS DRAW CALLS ---
      // Draw Equipped Vehicle Base
      drawVehicleBase(
        ctx,
        pad.x,
        paddleY,
        pad.width,
        PADDLE_HEIGHT,
        curLoadout.vehicle,
        baseHpRef.current / Math.max(1, maxBaseHpRef.current),
        hasBottomShieldRef.current,
        isMagnetRef.current,
        tick
      );

      // Draw Flying Birds
      bricksRef.current.forEach(b => {
        if (b.destroyed) return;
        if (b.hitFlashTime > 0) b.hitFlashTime--;
        drawFlyingBird(ctx, b, tick);
      });

      // Draw Bird Attack Projectiles
      projectiles.forEach(bp => {
        ctx.save();
        ctx.fillStyle = bp.color;
        ctx.shadowColor = bp.color;
        ctx.shadowBlur = perfQuality === 'LOW' ? 0 : 10;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, bp.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bp.x, bp.y - 1.5, bp.radius * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // Draw Sky Drops (Hearts, Shields, Coins, Magnets...)
      skyDrops.forEach(drop => {
        const cx = drop.x + drop.width / 2;
        const cy = drop.y + drop.height / 2;
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.strokeStyle = drop.color;
        ctx.lineWidth = 2.2;
        ctx.shadowColor = drop.color;
        ctx.shadowBlur = perfQuality === 'LOW' ? 0 : 10;
        ctx.beginPath();
        ctx.arc(cx, cy, drop.width / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(drop.emoji, cx, cy + 1);
        ctx.restore();
      });

      // Draw bird-dropped Power-ups
      powerUps.forEach(pu => {
        ctx.fillStyle = pu.color;
        ctx.shadowColor = pu.color;
        ctx.shadowBlur = perfQuality === 'LOW' ? 0 : 8;
        ctx.beginPath();
        ctx.arc(pu.x + pu.width / 2, pu.y + pu.height / 2, pu.width / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.fillStyle = '#000000';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pu.type[0], pu.x + pu.width / 2, pu.y + pu.height / 2);
      });

      // Draw Mascot Balls & Ghost Trails
      balls.forEach(ball => {
        if (!ball.active) return;

        if (perfQuality !== 'LOW') {
          ball.trail.forEach((t, i) => {
            const trailAlpha = (i / ball.trail.length) * 0.25;
            ctx.fillStyle = isFireballRef.current ? `rgba(249, 115, 22, ${trailAlpha})` : `rgba(165, 243, 252, ${trailAlpha})`;
            ctx.beginPath();
            ctx.arc(t.x, t.y, mascotRadius * 0.65, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        drawMascotBall(
          ctx,
          ball.x,
          ball.y,
          mascotRadius,
          mascotMoodRef.current,
          isFireballRef.current,
          hasBottomShieldRef.current,
          tick,
          ball.vx,
          curLoadout
        );
      });

      // Draw debris physical fragments
      fragments.forEach(f => {
        ctx.save();
        ctx.globalAlpha = f.alpha;
        ctx.fillStyle = f.color;
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rotation);
        ctx.fillRect(-f.size / 2, -f.size / 2, f.size, f.size);
        ctx.restore();
      });

      // Draw burst particles
      particles.forEach(p => {
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // Draw floating score text pops
      fTexts.forEach(ft => {
        ctx.save();
        ctx.globalAlpha = ft.alpha;
        ctx.fillStyle = ft.color;
        ctx.font = 'bold 18px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      });

      ctx.restore();
      animationIdRef.current = requestAnimationFrame(gameLoop);
    };

    animationIdRef.current = requestAnimationFrame(gameLoop);

    return () => {
      if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
    };
  }, [screen, activeLevel, infiniteTheme, playSound, setMascotMood, initLevelBricks, initEndlessBricks, gamePlayMode, infiniteWave, perfQuality]);

  const handleVictory = async (bossCompleted = false) => {
    if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
    if (infiniteRebuildTimerRef.current) clearInterval(infiniteRebuildTimerRef.current);
    exitFullscreenAndLandscape();
    playSound('victory');
    triggerHaptic(150);

    const currentLvl = activeLevelRef.current;
    const nextLevelId = currentLvl.id + 1;

    // Update local stats state immediately so Next Level unlocks synchronously
    setStats(prev => {
      const completedSet = new Set([...(prev.completedLevels || []), currentLvl.id]);
      const unlockedSet = new Set([...(prev.unlockedLevels || [1]), currentLvl.id]);
      if (currentLvl.id < LEVELS.length) {
        unlockedSet.add(nextLevelId);
      }
      const updated: LocalStats = {
        ...prev,
        completedLevels: Array.from(completedSet),
        unlockedLevels: Array.from(unlockedSet),
        bestScores: { ...prev.bestScores, [currentLvl.id]: Math.max(prev.bestScores?.[currentLvl.id] || 0, score) }
      };
      try {
        localStorage.setItem('smartlearn_breaker_stats', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    setScreen('VICTORY');

    // Call submit secure session API on Server
    const duration = Math.floor((Date.now() - sessionStartTimeRef.current) / 1000);
    
    try {
      const res = await fetch('/api/code-arena/game/session/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeSessionIdRef.current,
          score,
          duration,
          combo: maxCombo,
          livesRemaining: lives,
          goldBricksBroken: goldBricksBrokenCount,
          bossKilled: bossCompleted
        })
      });
      const data = await res.json();
      if (data.success) {
        setEarnedStars(data.starsEarned || 1);
        setEarnedXP(data.xpGained || 0);
        setEarnedCoins(data.coinsGained || 0);
        setSessionAchievements(data.newAchievements || []);
        setSessionMilestones(data.newMilestones || []);
        
        // Reconcile server unlocked levels to ensure single source of truth
        if (data.unlockedLevels) {
          setStats(prev => ({
            ...prev,
            completedLevels: Array.from(new Set([...(prev.completedLevels || []), currentLvl.id])),
            unlockedLevels: Array.from(new Set([...(prev.unlockedLevels || []), ...data.unlockedLevels, nextLevelId]))
          }));
        }

        // Refresh profile stats
        fetchProgress();
      }
    } catch (e) {
      console.error('Failed to submit score to Server', e);
      let stars = 1;
      if (score > currentLvl.targetScore * 1.3) stars = 3;
      else if (score > currentLvl.targetScore) stars = 2;
      setEarnedStars(stars);
      setEarnedXP(currentLvl.xpReward);
      setEarnedCoins(15);
    }
  };

  const handleGameOver = async () => {
    if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
    if (infiniteRebuildTimerRef.current) clearInterval(infiniteRebuildTimerRef.current);
    exitFullscreenAndLandscape();
    playSound('gameover');
    triggerHaptic(200);

    const duration = Math.floor((Date.now() - sessionStartTimeRef.current) / 1000);

    // Call submit session API on Server
    try {
      const res = await fetch('/api/code-arena/game/session/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeSessionIdRef.current,
          score,
          duration,
          wave: gamePlayMode === 'infinite' ? infiniteWave : 1,
          combo: maxCombo,
          livesRemaining: 0,
          goldBricksBroken: goldBricksBrokenCount,
          bossKilled: false
        })
      });
      const data = await res.json();
      if (data.success) {
        setEarnedXP(data.xpGained || 0);
        setEarnedCoins(data.coinsGained || 0);
        setSessionAchievements(data.newAchievements || []);
        setSessionMilestones(data.newMilestones || []);
        
        fetchProgress();
      }
    } catch (e) {
      console.error('Failed to submit failed session to Server', e);
      if (gamePlayMode === 'infinite') {
        const local: LocalStats = {
          ...stats,
          highestWave: Math.max(stats.highestWave || 0, infiniteWave),
          bestInfiniteScore: Math.max(stats.bestInfiniteScore || 0, score)
        };
        setStats(local);
        localStorage.setItem('smartlearn_breaker_stats', JSON.stringify(local));
      }
    }

    if (gamePlayMode === 'infinite') {
      setScreen('INFINITE_VICTORY');
    } else {
      setScreen('GAME_OVER');
    }
  };

  const exitGame = () => {
    if (animationIdRef.current) cancelAnimationFrame(animationIdRef.current);
    if (infiniteRebuildTimerRef.current) clearInterval(infiniteRebuildTimerRef.current);
    exitFullscreenAndLandscape();
    setScreen('LOBBY');
  };

  return (
    <div 
      className="code-arena-page game-shell" 
      ref={containerRef} 
      style={{ 
        background: 'var(--bg-main, #040814)', 
        minHeight: '100dvh', 
        width: '100%',
        maxWidth: '100dvw',
        display: 'flex', 
        flexDirection: 'column', 
        color: '#f8fafc', 
        overflow: 'hidden',
        position: 'fixed',
        inset: 0,
        boxSizing: 'border-box'
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: `
        .game-shell, .game-shell * {
          box-sizing: border-box !important;
        }
        
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        
        .game-shell ::-webkit-scrollbar {
          display: none !important;
        }
        
        .game-shell {
          scrollbar-width: none !important;
          -ms-overflow-style: none !important;
        }

        .pulsing-glow {
          box-shadow: 0 0 15px rgba(6, 182, 212, 0.4);
          animation: pulseGlow 2s infinite ease-in-out;
        }

        @keyframes pulseGlow {
          0% { box-shadow: 0 0 10px rgba(6, 182, 212, 0.3); }
          50% { box-shadow: 0 0 25px rgba(6, 182, 212, 0.6); }
          100% { box-shadow: 0 0 10px rgba(6, 182, 212, 0.3); }
        }

        @media (max-width: 480px) {
          .game-header-title-text {
            display: none !important;
          }
          .game-header-install-btn {
            display: none !important;
          }
          .game-header-xp-pill {
            padding: 4px 8px !important;
          }
          .game-header-xp-text {
            font-size: 11px !important;
          }
        }

        @media (max-width: 768px) {
          .game-lobby-hero-grid {
            grid-template-columns: 1fr !important;
          }
          .game-store-grid {
            grid-template-columns: 1fr !important;
          }
          .game-missions-grid {
            grid-template-columns: 1fr !important;
          }
          .game-store-header {
            flex-direction: column !important;
            align-items: flex-start !important;
          }
        }

        @media (max-width: 400px) {
          .game-header-badges-btn {
            display: none !important;
          }
          .game-store-btn-text {
            display: none !important;
          }
        }
      `}} />

      {/* Device Rotation Overlay Dialog */}
      {showRotationOverlay && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(7, 10, 20, 0.96)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '20px', zIndex: 1000, padding: '24px', textAlign: 'center' }}>
          <RotateCcw size={48} color="#f97316" style={{ animation: 'spin 4s linear infinite' }} />
          <h3 style={{ fontSize: '22px', fontWeight: 900, margin: 0, color: 'white' }}>ROTATE YOUR DEVICE</h3>
          <p style={{ fontSize: '13px', color: '#cbd5e1', maxWidth: '320px', margin: 0 }}>
            Landscape mode offers the best gaming experience. Turn your device horizontally.
          </p>
          <div style={{ display: 'flex', gap: '12px', marginTop: '10px' }}>
            <button 
              onClick={() => {
                setShowRotationOverlay(false);
                requestFullscreenAndLandscape();
              }}
              style={{ background: 'linear-gradient(135deg, #00f0ff, #3b82f6)', border: 'none', color: 'white', padding: '10px 20px', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
            >
              Rotate & Play
            </button>
            <button 
              onClick={() => setShowRotationOverlay(false)}
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: '#cbd5e1', padding: '10px 20px', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
            >
              Portrait
            </button>
          </div>
        </div>
      )}

      {/* Top Header Navigation Panel */}
      {screen !== 'PLAYING' && screen !== 'PAUSED' && (
        <header className="game-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '12px 16px', borderBottom: '1px solid var(--border-divider, #1e293b)', background: 'rgba(7, 10, 20, 0.8)', backdropFilter: 'blur(8px)', position: 'sticky', top: 0, zIndex: 10, width: '100%', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <Link 
              href="/code-arena" 
              onClick={exitFullscreenAndLandscape}
              style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', padding: '6px 10px', borderRadius: '8px', color: '#cbd5e1', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none', flexShrink: 0 }}
            >
              <ArrowLeft size={14} /> Exit
            </Link>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '15px', fontWeight: 800, color: 'var(--neon-cyan, #06b6d4)', minWidth: 0 }}>
              <Gamepad2 size={16} style={{ flexShrink: 0 }} /> 
              <span className="game-header-title-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Mascot Sky Breaker</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
            {isStandalone && (
              <button 
                onClick={toggleOrientation}
                title="Toggle Display Orientation"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', padding: '6px 10px', borderRadius: '8px', color: isLandscape ? '#06b6d4' : '#cbd5e1', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
              >
                {isLandscape ? <><Monitor size={13} /> Landscape</> : <><Smartphone size={13} /> Portrait</>}
              </button>
            )}
            <button 
              onClick={() => setScreen(screen === 'STORE' ? 'LOBBY' : 'STORE')}
              style={{
                background: screen === 'STORE' ? 'rgba(6, 182, 212, 0.2)' : 'rgba(255,255,255,0.05)',
                border: screen === 'STORE' ? '1px solid rgba(6, 182, 212, 0.45)' : '1px solid rgba(255,255,255,0.1)',
                padding: '6px 10px',
                borderRadius: '8px',
                color: screen === 'STORE' ? '#22d3ee' : '#cbd5e1',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <ShoppingBag size={13} color="#22d3ee" /> <span className="game-store-btn-text">Store</span>
            </button>
            <button 
              onClick={() => setScreen(screen === 'LEADERBOARD' ? 'LOBBY' : 'LEADERBOARD')}
              style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', padding: '6px 10px', borderRadius: '8px', color: '#cbd5e1', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <Trophy size={13} color="#facc15" /> Leaderboard
            </button>
            <button 
              onClick={() => setScreen(screen === 'ACHIEVEMENTS' ? 'LOBBY' : 'ACHIEVEMENTS')}
              className="game-header-badges-btn"
              style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', padding: '6px 10px', borderRadius: '8px', color: '#cbd5e1', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <Award size={13} color="#a855f7" /> Badges
            </button>
            
            {pwaInstallSupported && (
              <button 
                onClick={triggerPwaInstall}
                className="game-header-install-btn"
                style={{ background: 'rgba(6, 182, 212, 0.1)', border: '1px solid rgba(6, 182, 212, 0.25)', padding: '6px 12px', borderRadius: '14px', color: '#22d3ee', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', cursor: 'pointer' }}
              >
                <Download size={12} /> Install
              </button>
            )}

            <div className="game-header-xp-pill" style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(168, 85, 247, 0.1)', border: '1px solid rgba(168, 85, 247, 0.25)', padding: '6px 12px', borderRadius: '14px' }}>
              <Zap size={12} color="#a855f7" fill="#a855f7" />
              <span className="game-header-xp-text" style={{ fontSize: '12px', fontWeight: 700, color: '#c084fc' }}>{stats.totalXP} XP</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(234, 179, 8, 0.1)', border: '1px solid rgba(234, 179, 8, 0.25)', padding: '6px 12px', borderRadius: '14px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#fbbf24' }}>🪙 {stats.coins}</span>
            </div>
          </div>
        </header>
      )}

      {/* RENDER ACTIVE LOBBY / PREMIUM GAMING LANDING HUB */}
      {screen === 'LOBBY' && (
        <div style={{ flex: 1, padding: '20px 16px 36px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', boxSizing: 'border-box' }}>
          <div style={{ width: '100%', maxWidth: '1160px', display: 'flex', flexDirection: 'column', gap: '20px', boxSizing: 'border-box' }}>
            {/* Top Hero Row: Theme Preview Canvas + Equipped Loadout Card */}
            <div className="game-lobby-hero-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))', gap: '16px', alignItems: 'stretch' }}>
              {/* Left Hero Card: Live Theme & Loadout Canvas Preview */}
              <div style={{ background: 'linear-gradient(145deg, rgba(15, 23, 42, 0.88), rgba(7, 10, 20, 0.92))', border: '1px solid rgba(6, 182, 212, 0.25)', borderRadius: '20px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px', boxShadow: '0 20px 45px rgba(0, 0, 0, 0.45)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: 'rgba(6, 182, 212, 0.12)', border: '1px solid rgba(6,182,212,0.3)', padding: '3px 10px', borderRadius: '9999px', fontSize: '9px', fontWeight: 800, letterSpacing: '1px', color: '#22d3ee', textTransform: 'uppercase' }}>
                      <Sparkles size={10} /> MASCOT SKY ARCADE
                    </span>
                    <h2 style={{ fontSize: 'clamp(22px, 3vw, 30px)', fontWeight: 950, background: 'linear-gradient(to right, #00f0ff, #c084fc)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', margin: '6px 0 2px 0' }}>
                      Mascot Sky Breaker
                    </h2>
                    <p style={{ fontSize: '12px', color: '#94a3b8', margin: 0 }}>
                      Real flying birds, vehicle defense, bird attacks & 1.5x–3x Enlarge Coins!
                    </p>
                  </div>
                </div>

                {/* Live Theme + Character + Vehicle Preview */}
                <LoadoutPreviewCanvas themeId={infiniteTheme} loadout={equippedLoadout} width={540} height={210} />

                {/* Sky Theme Selector */}
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {(Object.keys(THEME_CONFIGS) as GameThemeId[]).map((tid) => {
                    const t = THEME_CONFIGS[tid];
                    const selected = infiniteTheme === tid;
                    return (
                      <button
                        key={tid}
                        onClick={() => {
                          setInfiniteTheme(tid);
                          prefetchThemeBackground(tid);
                        }}
                        style={{
                          background: selected ? 'rgba(6, 182, 212, 0.22)' : 'rgba(255,255,255,0.03)',
                          border: selected ? '1px solid rgba(6, 182, 212, 0.55)' : '1px solid rgba(255,255,255,0.08)',
                          borderRadius: '9999px',
                          color: selected ? '#22d3ee' : '#94a3b8',
                          fontSize: '10px',
                          fontWeight: 800,
                          padding: '5px 10px',
                          cursor: 'pointer',
                        }}
                      >
                        {t.emoji} {t.label}
                      </button>
                    );
                  })}
                </div>

                {/* Primary CTAs */}
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: 'auto' }}>
                  <button
                    onClick={selectInfiniteForPlay}
                    className="pulsing-glow"
                    style={{ flex: '1 1 180px', background: 'linear-gradient(135deg, #00f0ff, #3b82f6)', border: 'none', borderRadius: '12px', padding: '12px 16px', color: '#030712', fontWeight: 900, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                  >
                    <Play size={16} fill="#030712" /> Play Endless Mode
                  </button>
                  <button
                    onClick={() => setScreen('STORE')}
                    style={{ flex: '1 1 160px', background: 'linear-gradient(135deg, rgba(168, 85, 247, 0.22), rgba(236, 72, 153, 0.2))', border: '1px solid rgba(168, 85, 247, 0.45)', borderRadius: '12px', padding: '12px 16px', color: '#f8fafc', fontWeight: 800, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                  >
                    <ShoppingBag size={15} color="#c084fc" /> Armory Store
                  </button>
                </div>
              </div>

              {/* Right Card: Equipped Loadout, Stats & Quality */}
              <div style={{ background: 'rgba(15, 23, 42, 0.72)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '20px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <span style={{ fontSize: '10px', fontWeight: 800, color: '#94a3b8', letterSpacing: '1px' }}>EQUIPPED LOADOUT</span>
                    <h3 style={{ margin: '2px 0 0 0', fontSize: '17px', fontWeight: 900, color: 'white' }}>Combat Gear & Vehicle</h3>
                  </div>
                  <div style={{ background: 'rgba(234, 179, 8, 0.14)', border: '1px solid rgba(234, 179, 8, 0.35)', padding: '5px 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 800, color: '#fbbf24' }}>
                    🪙 {stats.coins}
                  </div>
                </div>

                {/* 4 Equipped Slots */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  {(
                    [
                      { label: 'CHARACTER', id: equippedLoadout.character },
                      { label: 'WEAPON', id: equippedLoadout.weapon },
                      { label: 'OUTFIT', id: equippedLoadout.cloth },
                      { label: 'VEHICLE BASE', id: equippedLoadout.vehicle },
                    ] as const
                  ).map((slot) => {
                    const item = storeItems.find((s) => s.id === slot.id);
                    return (
                      <div
                        key={slot.label}
                        onClick={() => {
                          if (item) setStoreCategory(item.category);
                          setScreen('STORE');
                        }}
                        style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '12px', padding: '10px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '3px' }}
                      >
                        <span style={{ fontSize: '9px', fontWeight: 800, color: '#64748b', letterSpacing: '0.8px' }}>{slot.label}</span>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <span>{item?.badge || '✨'}</span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item?.name || slot.id}</span>
                        </div>
                        <span style={{ fontSize: '10px', color: '#22d3ee', fontWeight: 600 }}>{item?.perkLabel || 'Standard'}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Endless Stats + Performance Quality */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(6, 182, 212, 0.08)', border: '1px solid rgba(6, 182, 212, 0.2)', borderRadius: '12px', padding: '10px 12px', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '10px', color: '#22d3ee', fontWeight: 800 }}>♾️ ENDLESS RECORD</div>
                    <div style={{ fontSize: '12px', color: '#e2e8f0', fontWeight: 700, marginTop: '2px' }}>
                      Best: {stats.bestInfiniteScore} • Wave {stats.highestWave}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '4px', background: 'rgba(0,0,0,0.3)', padding: '3px', borderRadius: '8px' }}>
                    {(['HIGH', 'MEDIUM', 'LOW'] as const).map((quality) => (
                      <button
                        key={quality}
                        onClick={() => setPerfQuality(quality)}
                        style={{
                          background: perfQuality === quality ? 'rgba(6, 182, 212, 0.25)' : 'transparent',
                          border: 'none',
                          borderRadius: '6px',
                          color: perfQuality === quality ? '#22d3ee' : '#64748b',
                          fontSize: '9px',
                          fontWeight: 800,
                          padding: '4px 7px',
                          cursor: 'pointer',
                        }}
                      >
                        {quality}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Next Campaign Level Quick-Launch CTA */}
                <div style={{ marginTop: 'auto', background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(6, 182, 212, 0.14))', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '14px', padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '9px', fontWeight: 800, color: '#34d399', letterSpacing: '0.8px' }}>
                        {nextCampaignLevel.id % 5 === 0 ? '👑 BOSS NEXT' : '🎯 NEXT CAMPAIGN'}
                      </span>
                      <span style={{ fontSize: '9px', color: '#cbd5e1', background: 'rgba(255,255,255,0.06)', padding: '1px 6px', borderRadius: '9999px', fontWeight: 700 }}>
                        {THEME_CONFIGS[nextCampaignLevel.theme].emoji} {THEME_CONFIGS[nextCampaignLevel.theme].label}
                      </span>
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 900, color: '#ffffff', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      LVL {nextCampaignLevel.id.toString().padStart(2, '0')}: {nextCampaignLevel.title}
                    </div>
                    <div style={{ fontSize: '10px', color: '#94a3b8' }}>
                      +{nextCampaignLevel.xpReward} XP • 🪙 {Math.round(nextCampaignLevel.xpReward * 0.8)} Reward
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      selectLevelForPlay(nextCampaignLevel);
                      startGame(nextCampaignLevel);
                    }}
                    style={{
                      background: 'linear-gradient(135deg, #10b981, #06b6d4)',
                      border: 'none',
                      borderRadius: '11px',
                      padding: '10px 16px',
                      color: '#030712',
                      fontSize: '12px',
                      fontWeight: 900,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      flexShrink: 0,
                      boxShadow: '0 6px 18px rgba(16, 185, 129, 0.25)',
                    }}
                  >
                    <Play size={14} fill="#030712" /> Play Next Level
                  </button>
                </div>
              </div>
            </div>

            {/* Challenge Missions Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
              <div>
                <span style={{ fontSize: '10px', color: '#22d3ee', fontWeight: 800, letterSpacing: '1px' }}>CAMPAIGN MISSIONS</span>
                <h3 style={{ margin: '2px 0 0 0', fontSize: '18px', fontWeight: 900, color: 'white' }}>Challenge Stages (15 Themed Skies)</h3>
              </div>
              <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                {stats.completedLevels?.length || 0} / {LEVELS.length} Cleared
              </span>
            </div>

            {/* Responsive Multi-Column Mission Grid */}
            <div className="game-missions-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))', gap: '12px', width: '100%' }}>
              {LEVELS.map((level, idx) => {
                const isFirst = idx === 0;
                const isCompleted = stats.completedLevels?.includes(level.id);
                const isLocked = !isFirst && !stats.unlockedLevels?.includes(level.id);
                const isActive = !isLocked && !isCompleted;
                const levelStars = stats.stars?.[level.id] || 0;
                const bestScore = stats.bestScores?.[level.id] || 0;
                const isBoss = level.id % 5 === 0;

                return (
                  <div
                    key={level.id}
                    onClick={() => !isLocked && selectLevelForPlay(level)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                      background: isLocked ? 'rgba(30, 41, 59, 0.25)' : isActive ? 'rgba(6, 182, 212, 0.09)' : 'rgba(255, 255, 255, 0.03)',
                      border: isLocked ? '1px solid rgba(255,255,255,0.04)' : isActive ? '1px solid rgba(6,182,212,0.4)' : '1px solid rgba(255,255,255,0.08)',
                      borderRadius: '16px',
                      padding: '14px',
                      cursor: isLocked ? 'not-allowed' : 'pointer',
                      transition: 'all 0.2s ease',
                      opacity: isLocked ? 0.52 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '9px',
                          display: 'grid',
                          placeItems: 'center',
                          background: isLocked ? '#1e293b' : isBoss ? 'linear-gradient(135deg, #f43f5e, #be123c)' : isCompleted ? '#10b981' : 'linear-gradient(135deg, #06b6d4, #a855f7)',
                          flexShrink: 0,
                        }}>
                          {isLocked ? <Lock size={14} color="#64748b" /> : isBoss ? <span style={{ fontSize: '13px' }}>👑</span> : isCompleted ? <CheckCircle2 size={14} color="white" /> : <Play size={14} color="white" fill="white" />}
                        </div>
                        <div>
                          <span style={{ fontSize: '10px', fontWeight: 800, color: isLocked ? '#64748b' : isBoss ? '#f43f5e' : '#22d3ee' }}>
                            {isBoss ? '👑 BOSS ' : ''}LVL {level.id.toString().padStart(2, '0')}
                          </span>
                          <div style={{ fontSize: '14px', fontWeight: 800, color: isLocked ? '#94a3b8' : 'white' }}>
                            {level.title}
                          </div>
                        </div>
                      </div>
                      {!isLocked && (
                        <div style={{ display: 'flex', gap: '1px' }}>
                          {[1, 2, 3].map((starIndex) => (
                            <Star
                              key={starIndex}
                              size={12}
                              fill={starIndex <= levelStars ? '#facc15' : 'transparent'}
                              color={starIndex <= levelStars ? '#eab308' : 'rgba(255,255,255,0.15)'}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '9px', background: level.difficulty === 'Easy' ? 'rgba(16,185,129,0.12)' : level.difficulty === 'Medium' ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)', border: level.difficulty === 'Easy' ? '1px solid rgba(16,185,129,0.25)' : level.difficulty === 'Medium' ? '1px solid rgba(245,158,11,0.25)' : '1px solid rgba(239,68,68,0.25)', padding: '2px 7px', borderRadius: '6px', color: level.difficulty === 'Easy' ? '#34d399' : level.difficulty === 'Medium' ? '#fbbf24' : '#f87171', fontWeight: 700 }}>
                          {level.difficulty}
                        </span>
                        <span style={{ fontSize: '9px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)', padding: '2px 7px', borderRadius: '6px', color: '#cbd5e1', fontWeight: 700 }}>
                          {THEME_CONFIGS[level.theme].emoji} {THEME_CONFIGS[level.theme].label}
                        </span>
                      </div>
                      <span style={{ fontSize: '10px', color: bestScore > 0 ? '#94a3b8' : '#22d3ee', fontWeight: 700 }}>
                        {bestScore > 0 ? `Best: ${bestScore}` : `+${level.xpReward} XP • 🪙 ${Math.round(level.xpReward * 0.8)}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* RENDER ARMORY STORE SCREEN */}
      {screen === 'STORE' && (
        <div style={{ flex: 1, padding: '20px 16px 36px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', boxSizing: 'border-box' }}>
          <div style={{ width: '100%', maxWidth: '1040px', display: 'flex', flexDirection: 'column', gap: '16px', boxSizing: 'border-box' }}>
            <div className="game-store-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <span style={{ fontSize: '10px', color: '#c084fc', fontWeight: 800, letterSpacing: '1px' }}>ARMORY & VEHICLE HANGAR</span>
                <h2 style={{ margin: '2px 0 0 0', fontSize: '24px', fontWeight: 950, color: 'white' }}>Mascot Gear & Base Vehicles</h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ background: 'rgba(234, 179, 8, 0.14)', border: '1px solid rgba(234, 179, 8, 0.35)', padding: '6px 14px', borderRadius: '9999px', fontSize: '13px', fontWeight: 800, color: '#fbbf24' }}>
                  🪙 {stats.coins} Coins
                </div>
                <button
                  onClick={() => setScreen('LOBBY')}
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', padding: '8px 14px', borderRadius: '10px', color: '#e2e8f0', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  ← Back to Hub
                </button>
              </div>
            </div>

            {/* Live Preview in Store (supports both Equipped & Locked try-on!) */}
            <div style={{ position: 'relative' }}>
              <LoadoutPreviewCanvas themeId={infiniteTheme} loadout={storePreviewLoadout} width={760} height={190} />
              {activePreviewItem && (
                <div style={{ position: 'absolute', top: '10px', left: '10px', right: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', pointerEvents: 'auto' }}>
                  <span style={{ background: 'rgba(7, 10, 20, 0.85)', border: `1px solid ${activePreviewItem.accent}`, color: '#f8fafc', padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: 800, backdropFilter: 'blur(8px)' }}>
                    {unlockedStoreIds.includes(activePreviewItem.id) || activePreviewItem.price === 0 ? '✨' : '🔒 LOCKED PREVIEW:'} {activePreviewItem.name} ({activePreviewItem.perkLabel})
                  </span>
                  <button
                    onClick={() => setPreviewStoreItemId(null)}
                    style={{ background: 'rgba(15, 23, 42, 0.85)', border: '1px solid rgba(255,255,255,0.2)', color: '#cbd5e1', padding: '4px 10px', borderRadius: '9999px', fontSize: '10px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    ✕ Reset Preview
                  </button>
                </div>
              )}
            </div>

            {/* Category Tabs */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'character', label: '🦊 Characters' },
                  { id: 'weapon', label: '⚔️ Weapons' },
                  { id: 'cloth', label: '🧥 Outfits' },
                  { id: 'vehicle', label: '🚀 Base Vehicles' },
                ] as const
              ).map((tab) => {
                const active = storeCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setStoreCategory(tab.id);
                      setPreviewStoreItemId(null);
                    }}
                    style={{
                      background: active ? 'linear-gradient(135deg, rgba(6, 182, 212, 0.24), rgba(168, 85, 247, 0.24))' : 'rgba(255,255,255,0.04)',
                      border: active ? '1px solid rgba(6, 182, 212, 0.5)' : '1px solid rgba(255,255,255,0.08)',
                      color: active ? '#f8fafc' : '#94a3b8',
                      padding: '8px 16px',
                      borderRadius: '12px',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {storeError && (
              <div style={{ background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: '10px', padding: '10px 14px', color: '#fca5a5', fontSize: '12px', fontWeight: 700 }}>
                {storeError}
              </div>
            )}

            <div className="game-store-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '14px' }}>
              {filteredStoreItems.map((item) => {
                  const owned = item.price === 0 || unlockedStoreIds.includes(item.id);
                  const equipped =
                    equippedLoadout.character === item.id ||
                    equippedLoadout.weapon === item.id ||
                    equippedLoadout.cloth === item.id ||
                    equippedLoadout.vehicle === item.id;
                  const busy = storeBusyId === item.id;
                  const canAfford = stats.coins >= item.price;
                  const isLocked = !owned;
                  const isPreviewing = previewStoreItemId === item.id;

                  return (
                    <div
                      key={item.id}
                      onMouseEnter={() => setPreviewStoreItemId(item.id)}
                      onClick={() => setPreviewStoreItemId(item.id)}
                      style={{
                        background: isPreviewing
                          ? 'rgba(168, 85, 247, 0.14)'
                          : equipped
                          ? 'rgba(6, 182, 212, 0.1)'
                          : isLocked
                          ? 'rgba(15, 23, 42, 0.85)'
                          : 'rgba(15, 23, 42, 0.72)',
                        border: isPreviewing
                          ? '1px solid rgba(192, 132, 252, 0.65)'
                          : equipped
                          ? '1px solid rgba(6, 182, 212, 0.5)'
                          : isLocked
                          ? '1px solid rgba(255,255,255,0.08)'
                          : '1px solid rgba(255,255,255,0.08)',
                        borderRadius: '16px',
                        padding: '16px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        position: 'relative',
                        overflow: 'hidden',
                        cursor: 'pointer',
                      }}
                    >
                      {/* Locked overlay pill over live visual preview */}
                      {isLocked && (
                        <div style={{ position: 'absolute', top: '8px', right: '8px', background: 'rgba(0,0,0,0.72)', border: '1px solid rgba(251, 191, 36, 0.35)', borderRadius: '8px', padding: '3px 8px', display: 'flex', alignItems: 'center', gap: '4px', zIndex: 2 }}>
                          <Lock size={10} color="#fbbf24" />
                          <span style={{ fontSize: '9px', fontWeight: 800, color: '#fbbf24' }}>PREVIEW</span>
                        </div>
                      )}

                      {/* Real Live Canvas Preview for every item (Characters, Weapons, Outfits, Vehicles) */}
                      <div style={{
                        width: '100%',
                        borderRadius: '12px',
                        border: isLocked ? '1px dashed rgba(251, 191, 36, 0.25)' : `1px solid ${item.accent}35`,
                        overflow: 'hidden',
                        position: 'relative',
                      }}>
                        <StoreItemPreviewCanvas item={item} baseLoadout={equippedLoadout} themeId={infiniteTheme} />
                        <span style={{ position: 'absolute', bottom: '5px', left: '7px', fontSize: '14px', background: 'rgba(7, 10, 20, 0.65)', padding: '1px 5px', borderRadius: '6px' }}>{item.badge}</span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '10px', fontWeight: 800, color: owned ? '#34d399' : '#fbbf24', background: owned ? 'rgba(16,185,129,0.12)' : 'rgba(234,179,8,0.12)', border: owned ? '1px solid rgba(16,185,129,0.3)' : '1px solid rgba(234,179,8,0.3)', padding: '3px 8px', borderRadius: '9999px' }}>
                          {equipped ? 'EQUIPPED' : owned ? 'OWNED' : `🪙 ${item.price}`}
                        </span>
                        <span style={{ fontSize: '9px', color: isPreviewing ? '#c084fc' : '#64748b', fontWeight: 700 }}>
                          {isPreviewing ? '👁️ On Stage' : isLocked ? (canAfford ? '✨ Unlockable' : `Need ${item.price - stats.coins}`) : 'Ready'}
                        </span>
                      </div>

                      <div>
                        <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 900, color: 'white' }}>{item.name}</h4>
                        <p style={{ margin: '4px 0 0 0', fontSize: '11px', color: '#94a3b8', lineHeight: 1.4 }}>{item.description}</p>
                      </div>

                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#22d3ee', background: 'rgba(6,182,212,0.08)', padding: '5px 8px', borderRadius: '8px' }}>
                        ⚡ {item.perkLabel}
                      </div>

                      <button
                        disabled={equipped || busy || (!owned && !canAfford)}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStoreAction(owned ? 'equip' : 'buy', item.id);
                        }}
                        style={{
                          marginTop: 'auto',
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '10px',
                          border: 'none',
                          background: equipped
                            ? 'rgba(16, 185, 129, 0.2)'
                            : owned
                            ? 'linear-gradient(135deg, #06b6d4, #3b82f6)'
                            : canAfford
                            ? 'linear-gradient(135deg, #f59e0b, #ea580c)'
                            : 'rgba(255,255,255,0.06)',
                          color: equipped ? '#6ee7b7' : owned || canAfford ? '#ffffff' : '#64748b',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: equipped || busy || (!owned && !canAfford) ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {busy
                          ? 'Processing...'
                          : equipped
                          ? '✓ Equipped'
                          : owned
                          ? 'Equip'
                          : canAfford
                          ? `Unlock (${item.price} 🪙)`
                          : `Need ${item.price} 🪙`}
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* RENDER LEVEL PREVIEW SCREEN */}
      {screen === 'PREVIEW' && (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: '16px', boxSizing: 'border-box', width: '100%', minHeight: 0 }}>
          <div style={{ background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '20px', padding: '24px', maxWidth: '400px', width: 'min(92%, 400px)', textAlign: 'center', backdropFilter: 'blur(20px)', boxShadow: '0 20px 40px rgba(0,0,0,0.5)', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', boxSizing: 'border-box' }}>
            <span style={{ color: 'var(--neon-cyan)', fontSize: '11px', fontWeight: 800, letterSpacing: '2px' }}>
              {gamePlayMode === 'challenge' ? 'LEVEL PREVIEW' : 'INFINITE RUN PREVIEW'}
            </span>
            
            <div style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              background: gamePlayMode === 'challenge' && activeLevel.id % 5 === 0 ? 'linear-gradient(135deg, #f43f5e, #be123c)' : 'linear-gradient(135deg, #06b6d4, #a855f7)',
              display: 'grid',
              placeItems: 'center',
              margin: '14px auto 10px auto',
              boxShadow: '0 0 15px rgba(6,182,212,0.2)',
              flexShrink: 0
            }}>
              <Gamepad2 size={22} color="white" />
            </div>

            <h3 style={{ fontSize: '18px', fontWeight: 950, margin: '0 0 4px 0', color: 'white' }}>
              {gamePlayMode === 'challenge' ? `Level ${activeLevel.id}: ${activeLevel.title}` : 'Endless Rebuilder'}
            </h3>
            <span style={{ fontSize: '11px', color: '#94a3b8' }}>
              {gamePlayMode === 'challenge' ? `Target score: ${activeLevel.targetScore} points` : 'Survive brick rebuild timers!'}
            </span>

            {/* Portrait game preview visual graphic */}
            <div style={{ 
              margin: '14px auto', 
              padding: '12px', 
              background: 'rgba(6, 9, 19, 0.6)', 
              border: '1px dashed rgba(6, 182, 212, 0.4)', 
              borderRadius: '12px', 
              display: 'flex', 
              flexDirection: 'column', 
              alignItems: 'center', 
              gap: '8px',
              maxWidth: '260px',
              width: '100%',
              boxSizing: 'border-box'
            }}>
              <div style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.4)', letterSpacing: '1px' }}>GAMEPLAY PREVIEW</div>
              {/* Brick rows */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', width: '100%', justifyContent: 'center' }}>
                {gamePlayMode === 'challenge' ? (
                  Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} style={{ width: '32px', height: '8px', borderRadius: '2px', background: activeLevel.brickColors[i % activeLevel.brickColors.length] || '#06b6d4', opacity: 0.85 }} />
                  ))
                ) : (
                  Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} style={{ width: '32px', height: '8px', borderRadius: '2px', background: i % 2 === 0 ? '#ec4899' : '#06b6d4', opacity: 0.85 }} />
                  ))
                )}
              </div>
              {/* Ball & Paddle */}
              <div style={{ position: 'relative', width: '100%', height: '40px', marginTop: '6px' }}>
                <div style={{ position: 'absolute', left: '55%', top: '25%', width: '8px', height: '8px', borderRadius: '50%', background: '#fff', boxShadow: '0 0 8px #00f0ff' }} />
                <div style={{ position: 'absolute', left: '35%', bottom: '5px', width: '50px', height: '6px', borderRadius: '3px', background: '#06b6d4', boxShadow: '0 0 6px #06b6d4' }} />
              </div>
              <div style={{ fontSize: '10px', color: '#94a3b8', fontStyle: 'italic', lineHeight: '1.2' }}>
                Landscape gameplay activates on start
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', margin: '14px 0', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ fontSize: '9px', color: '#64748b', fontWeight: 700 }}>DIFFICULTY</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#facc15' }}>
                  {gamePlayMode === 'challenge' ? activeLevel.difficulty : 'Scaling'}
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ fontSize: '9px', color: '#64748b', fontWeight: 700 }}>BASE REWARD</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '2px' }}>
                  <Zap size={11} color="#10b981" fill="#10b981" /> 
                  {gamePlayMode === 'challenge' ? `+${activeLevel.xpReward} XP` : '2 XP / wave'}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button 
                onClick={() => startGame()}
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  background: gamePlayMode === 'challenge' && activeLevel.id % 5 === 0 ? 'linear-gradient(135deg, #f43f5e, #be123c)' : 'linear-gradient(135deg, #00f0ff, #3b82f6)',
                  border: 'none',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 0 20px rgba(0,240,255,0.25)',
                }}
              >
                START GAME
              </button>
              
              <button 
                onClick={() => setScreen('LOBBY')}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: 'transparent',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  color: '#94a3b8',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Back to Lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RENDER GAMEPLAY CANVAS CONTAINER */}
      {(screen === 'PLAYING' || screen === 'PAUSED') && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 0, position: 'relative', width: '100%', height: '100%', boxSizing: 'border-box' }}>
          
          {/* HUD Layer Overlay Panel */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '6px',
              width: 'calc(100% - 16px)',
              maxWidth: '1200px',
              position: 'absolute',
              top: '8px',
              background: 'rgba(7, 10, 20, 0.78)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              padding: '6px 12px',
              borderRadius: '10px',
              zIndex: 40,
              pointerEvents: 'auto',
              backdropFilter: 'blur(8px)',
              boxSizing: 'border-box'
            }}
          >
            
            {/* Lives + Mascot HP + Base Vehicle HP */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ fontSize: '9px', color: '#94a3b8', fontWeight: 800 }}>LIVES</span>
                <div style={{ display: 'flex', gap: '2px' }}>
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <Heart
                      key={idx}
                      size={13}
                      fill={idx < lives ? '#ef4444' : 'transparent'}
                      color={idx < lives ? '#ef4444' : 'rgba(255,255,255,0.1)'}
                      style={{ display: idx < lives || idx < 3 ? 'block' : 'none' }}
                    />
                  ))}
                </div>
              </div>

              {/* Mascot HP bar */}
              <div style={{ display: 'flex', flexDirection: 'column', width: '76px', gap: '2px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8px', fontWeight: 800, color: '#34d399' }}>
                  <span>MASCOT</span>
                  <span>{Math.max(0, Math.round(mascotHp))}</span>
                </div>
                <div style={{ width: '100%', height: '4px', background: 'rgba(16, 185, 129, 0.2)', borderRadius: '2px', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.max(0, Math.min(100, (mascotHp / Math.max(1, maxMascotHp)) * 100))}%`, height: '100%', background: mascotHp / Math.max(1, maxMascotHp) < 0.35 ? '#ef4444' : '#10b981', transition: 'width 0.15s ease' }} />
                </div>
              </div>

              {/* Base Vehicle HP bar */}
              <div style={{ display: 'flex', flexDirection: 'column', width: '76px', gap: '2px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8px', fontWeight: 800, color: '#38bdf8' }}>
                  <span>BASE</span>
                  <span>{Math.max(0, Math.round(baseHp))}</span>
                </div>
                <div style={{ width: '100%', height: '4px', background: 'rgba(56, 189, 248, 0.2)', borderRadius: '2px', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.max(0, Math.min(100, (baseHp / Math.max(1, maxBaseHp)) * 100))}%`, height: '100%', background: baseHp / Math.max(1, maxBaseHp) < 0.35 ? '#f97316' : '#0ea5e9', transition: 'width 0.15s ease' }} />
                </div>
              </div>

              {mascotScale > 1 && (
                <span style={{ fontSize: '9px', fontWeight: 900, color: '#fde047', background: 'rgba(234, 179, 8, 0.18)', border: '1px solid rgba(250, 204, 21, 0.45)', padding: '2px 6px', borderRadius: '9999px' }}>
                  🔥 {mascotScale}x GIANT
                </span>
              )}
            </div>
 
            {/* Score, Mood & Combo */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ textAlign: 'center' }}>
                <span style={{ display: 'block', fontSize: '8px', color: '#94a3b8', fontWeight: 800 }}>SCORE</span>
                <span style={{ fontSize: '15px', fontWeight: 900, color: 'var(--neon-cyan, #06b6d4)' }}>{score}</span>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  background:
                    hudMood.mood === 'hurt' || hudMood.mood === 'sad' || hudMood.mood === 'weep'
                      ? 'rgba(239, 68, 68, 0.16)'
                      : hudMood.mood === 'celebrate'
                      ? 'rgba(250, 204, 21, 0.18)'
                      : 'rgba(6, 182, 212, 0.14)',
                  border:
                    hudMood.mood === 'hurt' || hudMood.mood === 'sad' || hudMood.mood === 'weep'
                      ? '1px solid rgba(239, 68, 68, 0.35)'
                      : hudMood.mood === 'celebrate'
                      ? '1px solid rgba(250, 204, 21, 0.4)'
                      : '1px solid rgba(6, 182, 212, 0.3)',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  fontSize: '10px',
                  fontWeight: 800,
                  color: '#f8fafc',
                }}
              >
                <span>{hudMood.text}</span>
              </div>
              
              {combo > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '2px', background: 'rgba(249,115,22,0.15)', border: '1px solid rgba(249,115,22,0.3)', padding: '2px 6px', borderRadius: '6px' }}>
                  <Flame size={10} color="#f97316" fill="#f97316" />
                  <span style={{ fontSize: '10px', fontWeight: 900, color: '#fdba74' }}>x{combo}</span>
                </div>
              )}
            </div>

            {/* Rebuild Countdowns for Infinite mode */}
            {gamePlayMode === 'infinite' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(168, 85, 247, 0.15)', border: '1px solid rgba(168, 85, 247, 0.3)', padding: '2px 8px', borderRadius: '6px' }}>
                <span style={{ fontSize: '9px', fontWeight: 800, color: '#c084fc' }}>WAVE {infiniteWave}</span>
                <span style={{ fontSize: '10px', color: '#e9d5ff', fontWeight: 800 }}>REBUILD: {rebuildCountdown}s</span>
              </div>
            )}

            {/* Boss healthbar indicator */}
            {gamePlayMode === 'challenge' && activeLevel.id % 5 === 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', width: '120px', gap: '2px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8px', fontWeight: 800, color: '#f43f5e' }}>
                  <span>BOSS CORE</span>
                  <span>{bossHealth} / {maxBossHealth} HP</span>
                </div>
                <div style={{ width: '100%', height: '4px', background: 'rgba(244, 63, 94, 0.2)', borderRadius: '2px', overflow: 'hidden' }}>
                  <div style={{ width: `${(bossHealth / maxBossHealth) * 100}%`, height: '100%', background: '#f43f5e', transition: 'width 0.1s ease' }} />
                </div>
              </div>
            )}
 
            {/* Level & Settings Controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '11px', fontWeight: 900 }}>
                {gamePlayMode === 'challenge'
                  ? `${THEME_CONFIGS[activeLevel.theme].emoji} LVL ${activeLevel.id}`
                  : `${THEME_CONFIGS[(['sunny', 'snow', 'sunset', 'aurora', 'storm'] as GameThemeId[])[(Math.max(0, ['sunny', 'snow', 'sunset', 'aurora', 'storm'].indexOf(infiniteTheme)) + infiniteWave - 1) % 5]].emoji} ♾️ ENDLESS`}
              </span>
              
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <button
                  onClick={() => setMusicEnabled(!musicEnabled)}
                  title="Toggle Music"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: musicEnabled ? 'var(--neon-cyan)' : '#64748b', cursor: 'pointer', padding: '5px 7px', display: 'inline-flex', alignItems: 'center' }}
                >
                  {musicEnabled ? <Music size={14} /> : <Music2 size={14} />}
                </button>
                <button
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  title="Toggle Sound"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: soundEnabled ? 'var(--neon-cyan)' : '#64748b', cursor: 'pointer', padding: '5px 7px', display: 'inline-flex', alignItems: 'center' }}
                >
                  {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                </button>
                {isStandalone && (
                  <button
                    onClick={toggleOrientation}
                    title="Toggle Display Orientation"
                    style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: isLandscape ? 'var(--neon-cyan)' : '#64748b', cursor: 'pointer', padding: '5px 7px', display: 'inline-flex', alignItems: 'center' }}
                  >
                    {isLandscape ? <Monitor size={14} /> : <Smartphone size={14} />}
                  </button>
                )}
                <button
                  onClick={() => setScreen(screen === 'PLAYING' ? 'PAUSED' : 'PLAYING')}
                  title="Pause / Resume (P or Esc)"
                  style={{ background: 'rgba(6, 182, 212, 0.18)', border: '1px solid rgba(6, 182, 212, 0.45)', borderRadius: '6px', color: '#f8fafc', cursor: 'pointer', padding: '5px 9px', fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  {screen === 'PLAYING' ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}
                </button>
                <button
                  onClick={exitGame}
                  title="Exit to Lobby"
                  style={{ background: 'rgba(239, 68, 68, 0.18)', border: '1px solid rgba(239, 68, 68, 0.45)', borderRadius: '6px', color: '#fca5a5', cursor: 'pointer', padding: '5px 9px', fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <ArrowLeft size={13} /> Exit
                </button>
              </div>
            </div>
          </div>
  
          {/* Fully Immersive Gameplay Canvas Layer (Preserving Aspect Ratio) */}
          <div style={{ 
            position: 'relative', 
            width: '100%', 
            height: '100%', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center', 
            overflow: 'hidden', 
            background: '#060913',
            boxSizing: 'border-box'
          }}>
            
            {/* Live game FPS counter (development only) */}
            {process.env.NODE_ENV === 'development' && (
              <div style={{ position: 'absolute', bottom: '10px', left: '10px', background: 'rgba(0,0,0,0.6)', padding: '3px 6px', borderRadius: '4px', fontSize: '9px', color: '#10b981', zIndex: 10 }}>
                FPS: {fps} | Quality: {perfQuality}
              </div>
            )}

            {/* Boss Intro Animation layer */}
            {showBossIntro && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(7, 10, 20, 0.4)', zIndex: 9, pointerEvents: 'none', animation: 'pulseGlow 1.2s infinite' }}>
                <span style={{ fontSize: '13px', fontWeight: 900, color: '#f43f5e', letterSpacing: '3px' }}>⚠️ BOSS SKY WARNING ⚠️</span>
                <h1 style={{ fontSize: '28px', fontWeight: 950, color: 'white', margin: '4px 0', textShadow: '0 0 10px #f43f5e' }}>THE SKY BOSS CONDOR</h1>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>Defeat the Condor Boss & dodge its attacks!</span>
              </div>
            )}

            {/* Bottom active powerup timer bar */}
            {activePowerUp && (
              <div style={{ position: 'absolute', bottom: '12px', width: '220px', background: 'rgba(7, 10, 20, 0.7)', border: '1px solid rgba(255,255,255,0.08)', padding: '4px 8px', borderRadius: '6px', zIndex: 9, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', fontWeight: 800, color: '#00f0ff' }}>
                  <span>{activePowerUp.replace('_', ' ')}</span>
                  <span>ACTIVE</span>
                </div>
                <div style={{ width: '100%', height: '3px', background: 'rgba(0, 240, 255, 0.2)', borderRadius: '2px', overflow: 'hidden' }}>
                  <div style={{ width: `${powerupDurationLeft}%`, height: '100%', background: '#00f0ff' }} />
                </div>
              </div>
            )}
 
            <canvas 
              ref={canvasRef}
              width={GAME_WIDTH}
              height={GAME_HEIGHT}
              onPointerMove={handlePointerMove}
              style={{ 
                display: 'block', 
                width: '100%', 
                height: '100%', 
                maxWidth: '100%',
                maxHeight: '100%',
                aspectRatio: '16/9',
                objectFit: 'contain',
                margin: 'auto',
                cursor: 'crosshair',
                touchAction: 'none', 
                userSelect: 'none',
                WebkitUserSelect: 'none'
              }}
            />
 
            {/* Active Pause Menu Overlay */}
            {screen === 'PAUSED' && (
              <div style={{ position: 'absolute', inset: 0, background: 'rgba(7, 10, 20, 0.8)', backdropFilter: 'blur(5px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '16px', zIndex: 20 }}>
                <div style={{ background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '16px', padding: '24px', width: 'min(92%, 360px)', textAlign: 'center', boxSizing: 'border-box', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto' }}>
                  <span style={{ display: 'inline-block', background: 'rgba(6, 182, 212, 0.1)', border: '1px solid rgba(6, 182, 212, 0.3)', padding: '4px 12px', borderRadius: '8px', fontSize: '10px', fontWeight: 800, color: 'var(--neon-cyan)', marginBottom: '10px' }}>
                    GAME PAUSED
                  </span>
                  <h3 style={{ fontSize: '20px', fontWeight: 900, margin: '0 0 16px 0', color: 'white' }}>Mascot Sky Breaker</h3>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <button 
                      onClick={() => setScreen('PLAYING')}
                      style={{ width: '100%', background: 'linear-gradient(135deg, #00f0ff, #3b82f6)', border: 'none', color: 'white', padding: '10px 16px', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Resume Game
                    </button>
                    <button 
                      onClick={() => startGame()}
                      style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: '10px 16px', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Restart Game
                    </button>
                    <button 
                      onClick={exitGame}
                      style={{ width: '100%', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', color: '#f87171', padding: '10px 16px', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Exit to Lobby
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* RENDER VICTORY SCREEN */}
      {screen === 'VICTORY' && (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: '16px', boxSizing: 'border-box', minHeight: 0 }}>
          <div style={{ background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: '20px', padding: '24px', maxWidth: '400px', width: 'min(92%, 400px)', textAlign: 'center', backdropFilter: 'blur(20px)', boxShadow: '0 20px 40px rgba(0,0,0,0.5)', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', boxSizing: 'border-box' }}>
            
            <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'center', marginBottom: '12px' }}>
              {[1, 2, 3].map(idx => (
                <Star 
                  key={idx}
                  size={24}
                  fill={idx <= earnedStars ? '#facc15' : 'transparent'}
                  color={idx <= earnedStars ? '#eab308' : 'rgba(255,255,255,0.1)'}
                />
              ))}
            </div>

            <h3 style={{ fontSize: '22px', fontWeight: 900, color: '#10b981', margin: '0 0 4px 0' }}>LEVEL COMPLETE!</h3>
            <span style={{ fontSize: '11px', color: '#94a3b8' }}>Excellent reflection angles!</span>

            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', padding: '12px 16px', margin: '14px 0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Score</span>
                <span style={{ fontWeight: 800, color: 'var(--neon-cyan)' }}>{score} pts</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Best Combo</span>
                <span style={{ fontWeight: 800, color: '#f97316' }}>{maxCombo}x blocks</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '6px', marginTop: '2px' }}>
                <span style={{ color: '#64748b' }}>XP Gained</span>
                <span style={{ fontWeight: 800, color: '#a855f7', display: 'flex', alignItems: 'center', gap: '2px' }}>
                  <Zap size={11} color="#a855f7" fill="#a855f7" /> +{earnedXP} XP
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Coins Earned</span>
                <span style={{ fontWeight: 800, color: '#fbbf24' }}>🪙 +{earnedCoins} Coins</span>
              </div>
            </div>

            {sessionAchievements.length > 0 && (
              <div style={{ marginBottom: '14px', background: 'rgba(168, 85, 247, 0.1)', border: '1px solid rgba(168, 85, 247, 0.25)', padding: '8px 10px', borderRadius: '10px', textAlign: 'left' }}>
                <span style={{ fontSize: '9px', fontWeight: 800, color: '#c084fc', display: 'block', marginBottom: '4px' }}>🏆 ACHIEVEMENTS UNLOCKED!</span>
                {sessionAchievements.map((ach, i) => (
                  <div key={i} style={{ fontSize: '12px', fontWeight: 700, color: 'white' }}>• {ach.replace('_', ' ').toUpperCase()}</div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {activeLevel.id < LEVELS.length ? (
                <button 
                  onClick={() => {
                    const nextId = activeLevel.id + 1;
                    const next = LEVELS.find(l => l.id === nextId);
                    if (next) {
                      selectLevelForPlay(next);
                      startGame(next);
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    background: 'linear-gradient(135deg, #10b981, #059669)',
                    border: 'none',
                    color: 'white',
                    fontSize: '14px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    boxShadow: '0 0 15px rgba(16,185,129,0.25)',
                  }}
                >
                  ▶ PLAY NEXT LEVEL (LVL {activeLevel.id + 1})
                </button>
              ) : (
                <div style={{ color: '#facc15', fontWeight: 800, fontSize: '14px', marginBottom: '8px' }}>
                  🏆 ALL LEVELS COMPLETED!
                </div>
              )}

              <button 
                onClick={() => startGame()}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: 'transparent',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  color: '#94a3b8',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Replay Level
              </button>

              <button 
                onClick={exitGame}
                style={{
                  width: '100%',
                  padding: '8px 16px',
                  borderRadius: '10px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--neon-cyan)',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Exit to Lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RENDER GAME OVER SCREEN */}
      {screen === 'GAME_OVER' && (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: '16px', boxSizing: 'border-box', minHeight: 0 }}>
          <div style={{ background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '20px', padding: '24px', maxWidth: '400px', width: 'min(92%, 400px)', textAlign: 'center', backdropFilter: 'blur(20px)', boxShadow: '0 20px 40px rgba(0,0,0,0.5)', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', boxSizing: 'border-box' }}>
            
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '12px',
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 16px auto'
            }}>
              <AlertTriangle size={28} color="#ef4444" />
            </div>

            <h3 style={{ fontSize: '22px', fontWeight: 900, color: '#ef4444', margin: '0 0 4px 0' }}>GAME OVER</h3>
            <p style={{ fontSize: '12px', color: '#94a3b8', margin: '0 0 16px 0' }}>Keep practicing, you will clear the blocks next time!</p>

            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', padding: '12px 16px', margin: '14px 0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Your Score</span>
                <span style={{ fontWeight: 800, color: '#f87171' }}>{score} pts</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Target Goal</span>
                <span style={{ fontWeight: 800, color: 'white' }}>{activeLevel.targetScore} pts</span>
              </div>
              {earnedXP > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '6px' }}>
                  <span style={{ color: '#64748b' }}>XP Reward</span>
                  <span style={{ fontWeight: 800, color: '#c084fc' }}>+{earnedXP} XP</span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button 
                onClick={() => startGame()}
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  background: 'linear-gradient(135deg, #ef4444, #dc2626)',
                  border: 'none',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 0 15px rgba(239,68,68,0.25)',
                }}
              >
                TRY AGAIN
              </button>

              <button 
                onClick={exitGame}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: 'transparent',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  color: '#94a3b8',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Exit to Lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RENDER INFINITE MODE END-RUN SCREEN */}
      {screen === 'INFINITE_VICTORY' && (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: '16px', boxSizing: 'border-box', minHeight: 0 }}>
          <div style={{ background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(168,85,247,0.3)', borderRadius: '20px', padding: '24px', maxWidth: '400px', width: 'min(92%, 400px)', textAlign: 'center', backdropFilter: 'blur(20px)', boxShadow: '0 20px 40px rgba(0,0,0,0.5)', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', boxSizing: 'border-box' }}>
            
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '12px',
              background: 'rgba(168, 85, 247, 0.1)',
              border: '1px solid rgba(168, 85, 247, 0.25)',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 16px auto'
            }}>
              <Trophy size={28} color="#a855f7" />
            </div>

            <h3 style={{ fontSize: '22px', fontWeight: 900, color: '#c084fc', margin: '0 0 4px 0' }}>♾️ RUN COMPLETE</h3>
            <span style={{ fontSize: '11px', color: '#94a3b8' }}>Excellent endless run!</span>

            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', padding: '12px 16px', margin: '14px 0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Wave Reached</span>
                <span style={{ fontWeight: 800, color: '#a855f7' }}>Wave {infiniteWave}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Final Score</span>
                <span style={{ fontWeight: 800, color: 'var(--neon-cyan)' }}>{score} pts</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Best Combo</span>
                <span style={{ fontWeight: 800, color: '#f97316' }}>{maxCombo}x blocks</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '6px', marginTop: '2px' }}>
                <span style={{ color: '#64748b' }}>XP Award</span>
                <span style={{ fontWeight: 800, color: '#a855f7', display: 'flex', alignItems: 'center', gap: '2px' }}>
                  <Zap size={11} color="#a855f7" fill="#a855f7" /> +{earnedXP} XP
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: '#64748b' }}>Coins Earned</span>
                <span style={{ fontWeight: 800, color: '#fbbf24' }}>🪙 +{earnedCoins} Coins</span>
              </div>
            </div>

            {sessionMilestones.length > 0 && (
              <div style={{ marginBottom: '14px', background: 'rgba(0, 240, 255, 0.1)', border: '1px solid rgba(0, 240, 255, 0.25)', padding: '8px 10px', borderRadius: '10px', textAlign: 'left' }}>
                <span style={{ fontSize: '9px', fontWeight: 800, color: '#00f0ff', display: 'block', marginBottom: '4px' }}>⚡ MILESTONES REACHED!</span>
                {sessionMilestones.map((ms, i) => (
                  <div key={i} style={{ fontSize: '12px', fontWeight: 700, color: 'white' }}>• {ms.replace('_', ' ').toUpperCase()}</div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button 
                onClick={() => startGame()}
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  background: 'linear-gradient(135deg, #00f0ff, #3b82f6)',
                  border: 'none',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 0 15px rgba(0,240,255,0.25)',
                }}
              >
                PLAY AGAIN
              </button>

              <button 
                onClick={exitGame}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: 'transparent',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  color: '#94a3b8',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Exit to Lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LEADERBOARD SCREEN OVERLAY */}
      {screen === 'LEADERBOARD' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '16px', width: '100%', boxSizing: 'border-box', overflowY: 'auto' }}>
          <div style={{ background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '20px', padding: '20px', maxWidth: '500px', width: '100%', boxSizing: 'border-box', backdropFilter: 'blur(20px)' }}>
            
            <h3 style={{ fontSize: '20px', fontWeight: 950, color: 'white', margin: '0 0 12px 0', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
              <Trophy size={20} color="#facc15" /> Global Leaderboards
            </h3>

            {/* Mode Selector */}
            <div style={{ display: 'flex', gap: '6px', background: 'rgba(0,0,0,0.2)', padding: '4px', borderRadius: '8px', marginBottom: '12px' }}>
              <button
                onClick={() => setLeaderboardModeFilter('challenge')}
                style={{ flex: 1, background: leaderboardModeFilter === 'challenge' ? 'rgba(6, 182, 212, 0.15)' : 'transparent', border: 'none', borderRadius: '6px', color: leaderboardModeFilter === 'challenge' ? '#00f0ff' : '#94a3b8', padding: '6px 12px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
              >
                Challenge Mode
              </button>
              <button
                onClick={() => setLeaderboardModeFilter('infinite')}
                style={{ flex: 1, background: leaderboardModeFilter === 'infinite' ? 'rgba(6, 182, 212, 0.15)' : 'transparent', border: 'none', borderRadius: '6px', color: leaderboardModeFilter === 'infinite' ? '#00f0ff' : '#94a3b8', padding: '6px 12px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
              >
                Endless Mode
              </button>
            </div>

            {/* Daily/Weekly/All-Time tabs */}
            <div style={{ display: 'flex', gap: '6px', borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: '10px', marginBottom: '14px' }}>
              {(['daily', 'weekly', 'all'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setLeaderboardTab(tab)}
                  style={{
                    flex: 1,
                    background: 'transparent',
                    borderTop: 'none',
                    borderLeft: 'none',
                    borderRight: 'none',
                    borderBottom: leaderboardTab === tab ? '2px solid #a855f7' : '2px solid transparent',
                    color: leaderboardTab === tab ? '#c084fc' : '#64748b',
                    fontWeight: 800,
                    fontSize: '11px',
                    padding: '6px 0',
                    cursor: 'pointer',
                    textTransform: 'uppercase'
                  }}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Stepped Top 3 Podium + Paginated 20/page Rank List */}
            {!loadingLeaderboard && leaderboardEntries.length > 0 && (
              <LeaderboardPodium
                compact={true}
                entries={leaderboardEntries.slice(0, 3).map((e) => ({
                  id: e.user_id,
                  rank: e.rank,
                  name: e.name,
                  avatar_url: e.avatar_url || null,
                  primaryMetric: `${e.score} pts`,
                  exactTimeLabel: formatExactElapsedMs((e.survival_time || 0) * 1000),
                  isCurrentUser: userRank?.user_id === e.user_id,
                }))}
              />
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto', marginBottom: '10px' }}>
              {loadingLeaderboard ? (
                <div style={{ textAlign: 'center', padding: '20px', color: '#94a3b8', fontSize: '12px' }}>Loading rankings...</div>
              ) : leaderboardEntries.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '20px', color: '#64748b', fontSize: '12px' }}>No entries found for this period.</div>
              ) : (
                leaderboardEntries
                  .slice((leaderboardPage - 1) * LEADERBOARD_PAGE_SIZE, leaderboardPage * LEADERBOARD_PAGE_SIZE)
                  .map((entry) => (
                  <div 
                    key={entry.user_id}
                    style={{ 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '10px', 
                      background: 'rgba(255,255,255,0.01)', 
                      border: '1px solid rgba(255,255,255,0.03)', 
                      padding: '8px 12px', 
                      borderRadius: '10px' 
                    }}
                  >
                    <span style={{ 
                      width: '28px', 
                      fontSize: '11px', 
                      fontWeight: 900, 
                      color: entry.rank === 1 ? '#fbbf24' : entry.rank === 2 ? '#cbd5e1' : entry.rank === 3 ? '#b45309' : '#64748b',
                      textAlign: 'center'
                    }}>
                      #{entry.rank}
                    </span>
                    <div style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: 'rgba(255,255,255,0.1)',
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: '10px',
                      overflow: 'hidden'
                    }}>
                      {entry.avatar_url ? (
                        <img src={entry.avatar_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        entry.name[0]
                      )}
                    </div>
                    <span style={{ flex: 1, fontSize: '12px', fontWeight: 700, color: 'white', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.name}
                    </span>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--neon-cyan)' }}>
                      {entry.score} pts
                    </span>
                  </div>
                ))
              )}
            </div>

            {!loadingLeaderboard && (
              <LeaderboardPaginationBar
                currentPage={Math.min(leaderboardPage, Math.max(1, Math.ceil(leaderboardEntries.length / LEADERBOARD_PAGE_SIZE)))}
                totalPages={Math.max(1, Math.ceil(leaderboardEntries.length / LEADERBOARD_PAGE_SIZE))}
                totalItems={leaderboardEntries.length}
                pageSize={LEADERBOARD_PAGE_SIZE}
                itemLabel="players"
                onPageChange={(p) => setLeaderboardPage(p)}
              />
            )}

            {/* Current user rank summary panel */}
            {userRank && (
              <div style={{ background: 'rgba(168, 85, 247, 0.1)', border: '1px solid rgba(168, 85, 247, 0.25)', padding: '10px 12px', borderRadius: '10px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#c084fc' }}>YOUR RANKING</span>
                <span style={{ fontSize: '13px', fontWeight: 900, color: 'white' }}>Rank #{userRank.rank} ({userRank.score} pts)</span>
              </div>
            )}

            <button 
              onClick={() => setScreen('LOBBY')}
              style={{
                width: '100%',
                padding: '10px 16px',
                borderRadius: '10px',
                background: 'transparent',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#cbd5e1',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Back to Lobby
            </button>
          </div>
        </div>
      )}

      {/* BADGES & ACHIEVEMENTS SCREEN */}
      {screen === 'ACHIEVEMENTS' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '16px', width: '100%', boxSizing: 'border-box', overflowY: 'auto' }}>
          <div style={{ background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '20px', padding: '20px', maxWidth: '500px', width: '100%', boxSizing: 'border-box', backdropFilter: 'blur(20px)' }}>
            
            <h3 style={{ fontSize: '19px', fontWeight: 950, color: 'white', margin: '0 0 14px 0', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
              <Award size={20} color="#c084fc" /> Arcade Achievements
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '340px', overflowY: 'auto', marginBottom: '16px', paddingRight: '4px' }}>
              {[
                { id: 'first_break', title: 'First Break', desc: 'Destroy your first brick', icon: '🧱' },
                { id: 'combo_master', title: 'Combo Master', desc: 'Reach x10 combo multiplier', icon: '🔥' },
                { id: 'boss_slayer', title: 'Boss Slayer', desc: 'Defeat a guardian brick core', icon: '👑' },
                { id: 'endless_runner', title: 'Endless Runner', desc: 'Reach Wave 25 in Endless mode', icon: '♾️' },
                { id: 'gold_hunter', title: 'Gold Hunter', desc: 'Destroy 25 golden bricks', icon: '🏆' },
                { id: 'perfect_run', title: 'Perfect Run', desc: 'Complete a level without losing a heart', icon: '❤️' },
                { id: 'champion', title: 'Champion', desc: 'Complete all 10 challenge stages', icon: '🏆' }
              ].map(ach => {
                const isUnlocked = stats.achievements?.includes(ach.id);
                return (
                  <div 
                    key={ach.id}
                    style={{ 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '12px', 
                      background: isUnlocked ? 'rgba(168,85,247,0.06)' : 'rgba(255,255,255,0.01)', 
                      border: isUnlocked ? '1px solid rgba(168,85,247,0.25)' : '1px solid rgba(255,255,255,0.04)', 
                      padding: '10px 14px', 
                      borderRadius: '12px',
                      opacity: isUnlocked ? 1 : 0.5
                    }}
                  >
                    <span style={{ fontSize: '20px' }}>{ach.icon}</span>
                    <div style={{ flex: 1 }}>
                      <span style={{ fontSize: '13px', fontWeight: 800, color: 'white', display: 'block' }}>{ach.title}</span>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>{ach.desc}</span>
                    </div>
                    {isUnlocked ? (
                      <span style={{ fontSize: '9px', background: 'rgba(16,185,129,0.15)', color: '#34d399', border: '1px solid rgba(16,185,129,0.3)', padding: '2px 8px', borderRadius: '8px', fontWeight: 800 }}>UNLOCKED</span>
                    ) : (
                      <span style={{ fontSize: '9px', background: 'rgba(255,255,255,0.05)', color: '#64748b', border: '1px solid rgba(255,255,255,0.08)', padding: '2px 8px', borderRadius: '8px', fontWeight: 800 }}>LOCKED</span>
                    )}
                  </div>
                );
              })}
            </div>

            <button 
              onClick={() => setScreen('LOBBY')}
              style={{
                width: '100%',
                padding: '10px 16px',
                borderRadius: '10px',
                background: 'transparent',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#cbd5e1',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Back to Lobby
            </button>
          </div>
        </div>
      )}

      {/* Footer Quote */}
      {screen !== 'PLAYING' && screen !== 'PAUSED' && (
        <footer style={{ textAlign: 'center', padding: '16px 20px', fontSize: '10px', color: '#475569', borderTop: '1px solid rgba(255, 255, 255, 0.02)', flexShrink: 0 }}>
          <span>Debuggerzz Mascot Sky Breaker • 60 FPS Sky Arena Engine v3.5 • Authenticated Armory</span>
        </footer>
      )}
    </div>
  );
}
