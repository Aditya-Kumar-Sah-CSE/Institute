'use client';

import { useEffect, useRef } from 'react';

export type CelebrationVariant = 'badge' | 'xp';

interface CelebrationEffectsProps {
  /** Unique key per badge/XP popup instance so every reward triggers a fresh burst & sound */
  triggerKey: string;
  /** 'badge' for bigger celebratory fanfare & confetti; 'xp' for snappy XP pop */
  variant?: CelebrationVariant;
  /** Primary falling emoji/symbol in background/foreground layers */
  starSymbol?: string;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  rotationSpeed: number;
  tiltAngle: number;
  tiltSpeed: number;
  shape: 'ribbon' | 'star' | 'circle' | 'triangle';
  alpha: number;
  decay: number;
  gravity: number;
  drag: number;
}

const CONFETTI_COLORS = [
  '#FFD700', // Gold
  '#FF4D8D', // Neon Pink
  '#00F0FF', // Cyan
  '#B14DFF', // Purple
  '#10B981', // Emerald
  '#FF8A00', // Orange
  '#FFFFFF', // Sparkle White
];

const FG_STAR_SYMBOLS = ['⭐', '✨', '🌟', '⭐', '✨'];

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockAttached = false;
let lastSoundKey = '';
let lastSoundAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks/resumes the shared Web Audio context on user gestures so subsequent
 * automatic badge/XP celebrations can play audio smoothly.
 */
export function unlockCelebrationAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore browser autoplay rejection before user gesture
    });
  }
}

if (typeof window !== 'undefined' && !audioUnlockAttached) {
  audioUnlockAttached = true;
  const handleFirstGesture = () => {
    unlockCelebrationAudio();
  };
  window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
  window.addEventListener('keydown', handleFirstGesture, { passive: true });
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const frameCount = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function schedulePopperPop(ctx: AudioContext, startTime: number, panValue: number): void {
  const merger =
    typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  const outputNode: AudioNode = merger ?? ctx.destination;
  if (merger) {
    merger.pan.setValueAtTime(panValue, startTime);
    merger.connect(ctx.destination);
  }

  // Crisp compressed-air confetti pop burst (filtered white noise)
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = createNoiseBuffer(ctx, 0.14);

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(2400, startTime);
  bandpass.frequency.exponentialRampToValueAtTime(520, startTime + 0.11);
  bandpass.Q.setValueAtTime(0.9, startTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.001, startTime);
  noiseGain.gain.linearRampToValueAtTime(0.28, startTime + 0.006);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.13);

  noiseSrc.connect(bandpass);
  bandpass.connect(noiseGain);
  noiseGain.connect(outputNode);

  noiseSrc.start(startTime);
  noiseSrc.stop(startTime + 0.14);

  // Punchy low-mid popper thump
  const thumpOsc = ctx.createOscillator();
  const thumpGain = ctx.createGain();
  thumpOsc.type = 'triangle';
  thumpOsc.frequency.setValueAtTime(175, startTime);
  thumpOsc.frequency.exponentialRampToValueAtTime(48, startTime + 0.085);

  thumpGain.gain.setValueAtTime(0.001, startTime);
  thumpGain.gain.linearRampToValueAtTime(0.24, startTime + 0.004);
  thumpGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.09);

  thumpOsc.connect(thumpGain);
  thumpGain.connect(outputNode);
  thumpOsc.start(startTime);
  thumpOsc.stop(startTime + 0.095);
}

function scheduleChimeNote(
  ctx: AudioContext,
  freq: number,
  startTime: number,
  durationSec: number,
  peakGain: number
): void {
  const osc = ctx.createOscillator();
  const shimmerOsc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, startTime);

  // Subtle octave sparkle harmonic
  shimmerOsc.type = 'sine';
  shimmerOsc.frequency.setValueAtTime(freq * 2, startTime);

  const shimmerGain = ctx.createGain();
  shimmerGain.gain.setValueAtTime(0.25, startTime);

  gain.gain.setValueAtTime(0.001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + durationSec);

  osc.connect(gain);
  shimmerOsc.connect(shimmerGain);
  shimmerGain.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  shimmerOsc.start(startTime);
  osc.stop(startTime + durationSec + 0.02);
  shimmerOsc.stop(startTime + durationSec + 0.02);
}

/**
 * Plays synthesized left+right party popper pops followed by a celebratory chime
 * for badge unlocks or XP awards. Deduplicates calls with the same key within 500ms.
 */
export function playCelebrationSound(
  variant: CelebrationVariant = 'badge',
  dedupeKey?: string
): void {
  const nowMs = Date.now();
  if (dedupeKey && dedupeKey === lastSoundKey && nowMs - lastSoundAt < 500) {
    return;
  }
  if (dedupeKey) {
    lastSoundKey = dedupeKey;
    lastSoundAt = nowMs;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const triggerNotes = () => {
    const t = ctx.currentTime + 0.01;
    // Bottom-left & bottom-right stereo party popper snaps
    schedulePopperPop(ctx, t, -0.65);
    schedulePopperPop(ctx, t + 0.055, 0.65);

    if (variant === 'badge') {
      // Triumphant badge fanfare arpeggio: C5 -> E5 -> G5 -> B5 -> C6
      const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
      notes.forEach((freq, idx) => {
        const isFinal = idx === notes.length - 1;
        scheduleChimeNote(
          ctx,
          freq,
          t + 0.06 + idx * 0.075,
          isFinal ? 0.55 : 0.28,
          isFinal ? 0.13 : 0.095
        );
      });
    } else {
      // Snappy XP sparkle chime: E5 -> A5 -> C#6 -> E6
      const notes = [659.25, 880.0, 1108.73, 1318.51];
      notes.forEach((freq, idx) => {
        const isFinal = idx === notes.length - 1;
        scheduleChimeNote(
          ctx,
          freq,
          t + 0.04 + idx * 0.055,
          isFinal ? 0.36 : 0.2,
          isFinal ? 0.11 : 0.085
        );
      });
    }
  };

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(triggerNotes)
      .catch(() => {
        // Silently skip if browser blocks playback before first user gesture
      });
  } else {
    triggerNotes();
  }
}

function drawStarShape(
  ctx: CanvasRenderingContext2D,
  outerRadius: number,
  innerRadius: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export default function CelebrationEffects({
  triggerKey,
  variant = 'badge',
  starSymbol = '⭐',
}: CelebrationEffectsProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    playCelebrationSound(variant, triggerKey);

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const syncCanvasSize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncCanvasSize();
    window.addEventListener('resize', syncCanvasSize);

    const particles: ConfettiParticle[] = [];
    const shapes: ConfettiParticle['shape'][] = ['ribbon', 'ribbon', 'star', 'circle', 'triangle'];
    const baseSpeed = Math.max(12, Math.min(24, Math.hypot(width, height) * 0.015));

    const spawnCornerCannon = (originX: number, originY: number, baseAngleRad: number, count: number) => {
      for (let i = 0; i < count; i++) {
        // Fan out tightly around the 45° diagonal angle (±21°)
        const angle = baseAngleRad + (Math.random() - 0.5) * (Math.PI / 4.2);
        const speed = baseSpeed * (0.58 + Math.random() * 0.72);
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 5 + Math.random() * 6,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          rotation: Math.random() * Math.PI * 2,
          rotationSpeed: (Math.random() - 0.5) * 0.24,
          tiltAngle: Math.random() * Math.PI,
          tiltSpeed: 0.08 + Math.random() * 0.14,
          shape: shapes[i % shapes.length],
          alpha: 1,
          decay: variant === 'badge' ? 0.0055 + Math.random() * 0.004 : 0.012 + Math.random() * 0.007,
          gravity: 0.28 + Math.random() * 0.1,
          drag: 0.982,
        });
      }
    };

    const burstCount = variant === 'badge' ? 54 : 34;
    const secondaryCount = variant === 'badge' ? 24 : 14;

    // Primary 45° blasts from bottom-left (-45°) and bottom-right (-135°)
    spawnCornerCannon(18, height - 18, -Math.PI / 4, burstCount);
    spawnCornerCannon(width - 18, height - 18, (-3 * Math.PI) / 4, burstCount);

    const secondaryTimer = window.setTimeout(() => {
      spawnCornerCannon(18, height - 18, -Math.PI / 4, secondaryCount);
      spawnCornerCannon(width - 18, height - 18, (-3 * Math.PI) / 4, secondaryCount);
    }, 180);

    let rafId = 0;
    const renderFrame = () => {
      ctx.clearRect(0, 0, width, height);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.rotationSpeed;
        p.tiltAngle += p.tiltSpeed;
        p.alpha -= p.decay;

        if (p.alpha <= 0 || p.y > height + 40) {
          particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(1, Math.cos(p.tiltAngle) * 0.7 + 0.3);
        ctx.fillStyle = p.color;

        if (p.shape === 'ribbon') {
          ctx.fillRect(-p.size * 0.65, -p.size * 0.28, p.size * 1.3, p.size * 0.56);
        } else if (p.shape === 'star') {
          drawStarShape(ctx, p.size * 0.68, p.size * 0.32);
        } else if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -p.size * 0.55);
          ctx.lineTo(p.size * 0.55, p.size * 0.45);
          ctx.lineTo(-p.size * 0.55, p.size * 0.45);
          ctx.closePath();
          ctx.fill();
        }

        ctx.restore();
      }

      if (particles.length > 0) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.clearTimeout(secondaryTimer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncCanvasSize);
      ctx.clearRect(0, 0, width, height);
    };
  }, [triggerKey, variant]);

  const bgCount = variant === 'badge' ? 22 : 16;
  const fgCount = variant === 'badge' ? 12 : 8;

  return (
    <>
      {/* Background falling stars behind the modal */}
      <div className="falling-stars falling-stars-bg no-share" aria-hidden="true">
        {[...Array(bgCount)].map((_, i) => (
          <div
            suppressHydrationWarning
            key={`bg-${i}`}
            className="star"
            style={{
              left: `${(i * 19 + 4) % 98}vw`,
              animationDuration: `${2.4 + ((i * 11) % 3)}s`,
              animationDelay: `${((i * 7) % 18) / 10}s`,
              fontSize: `${1.15 + (i % 3) * 0.25}rem`,
            }}
          >
            {starSymbol}
          </div>
        ))}
      </div>

      {/* Foreground falling stars & sparkles passing in front of the modal */}
      <div className="falling-stars falling-stars-fg no-share" aria-hidden="true">
        {[...Array(fgCount)].map((_, i) => (
          <div
            suppressHydrationWarning
            key={`fg-${i}`}
            className="star star-fg"
            style={{
              left: `${(i * 23 + 9) % 96}vw`,
              animationDuration: `${1.9 + ((i * 5) % 3) * 0.55}s`,
              animationDelay: `${((i * 4) % 14) / 10}s`,
              fontSize: `${0.95 + (i % 3) * 0.2}rem`,
            }}
          >
            {variant === 'xp' && i % 3 === 0 ? starSymbol : FG_STAR_SYMBOLS[i % FG_STAR_SYMBOLS.length]}
          </div>
        ))}
      </div>

      {/* Corner 45deg Party Popper launchers */}
      <div
        key={`popper-left-${triggerKey}`}
        className="party-popper-launcher party-popper-left no-share"
        aria-hidden="true"
      >
        <span className="party-popper-emoji">🎉</span>
        <span className="party-popper-burst-cone" />
      </div>
      <div
        key={`popper-right-${triggerKey}`}
        className="party-popper-launcher party-popper-right no-share"
        aria-hidden="true"
      >
        <span className="party-popper-emoji">🎉</span>
        <span className="party-popper-burst-cone" />
      </div>

      {/* Foreground 60fps 45deg confetti physics canvas */}
      <canvas ref={canvasRef} className="confetti-cannon-canvas no-share" aria-hidden="true" />
    </>
  );
}

