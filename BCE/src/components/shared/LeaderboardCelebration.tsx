'use client';

import React, { useEffect, useRef } from 'react';

interface FlyerConfettiParticle {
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
  shape: 'flyer' | 'ribbon' | 'star' | 'circle' | 'triangle';
  alpha: number;
  decay: number;
  gravity: number;
  drag: number;
}

const CELEBRATION_COLORS = [
  '#fbbf24', // Gold
  '#38bdf8', // Sky Cyan
  '#f472b6', // Pink
  '#a855f7', // Violet
  '#34d399', // Emerald
  '#fb923c', // Orange
  '#ffffff', // Sparkle White
];

const FLYER_GLYPHS = ['🎊', '🎉', '✨', '🏆', '🥇', '🎈'];

function drawStar(ctx: CanvasRenderingContext2D, outerRadius: number, innerRadius: number): void {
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

/**
 * Fires corner & podium party popper cannons, fluttering ribbons, and festive flyers
 * whenever `triggerKey` changes to a truthy/non-zero value. Non-blocking (pointer-events: none).
 */
export default function LeaderboardCelebration({
  triggerKey,
  intensity = 'standard',
  showPoppers = true,
}: {
  triggerKey: number | string;
  intensity?: 'standard' | 'grand';
  showPoppers?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!triggerKey) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const syncCanvas = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncCanvas();
    window.addEventListener('resize', syncCanvas);

    const particles: FlyerConfettiParticle[] = [];
    const shapes: FlyerConfettiParticle['shape'][] = [
      'flyer',
      'ribbon',
      'ribbon',
      'star',
      'triangle',
      'circle',
    ];
    const baseSpeed = Math.max(11, Math.min(23, Math.hypot(width, height) * 0.014));

    const spawnBurst = (originX: number, originY: number, baseAngle: number, spread: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const angle = baseAngle + (Math.random() - 0.5) * spread;
        const speed = baseSpeed * (0.55 + Math.random() * 0.72);
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 5 + Math.random() * 6.5,
          color: CELEBRATION_COLORS[(i + Math.floor(Math.random() * 3)) % CELEBRATION_COLORS.length],
          rotation: Math.random() * Math.PI * 2,
          rotationSpeed: (Math.random() - 0.5) * 0.22,
          tiltAngle: Math.random() * Math.PI,
          tiltSpeed: 0.08 + Math.random() * 0.14,
          shape: shapes[i % shapes.length],
          alpha: 1,
          decay: intensity === 'grand' ? 0.0048 + Math.random() * 0.003 : 0.0065 + Math.random() * 0.004,
          gravity: 0.25 + Math.random() * 0.09,
          drag: 0.983,
        });
      }
    };

    const primaryCount = intensity === 'grand' ? 56 : 40;
    const centerCount = intensity === 'grand' ? 32 : 20;

    // Bottom-left & bottom-right 45deg Party Poppers + Top podium flyer shower
    spawnBurst(22, height - 22, -Math.PI / 4, Math.PI / 4, primaryCount);
    spawnBurst(width - 22, height - 22, (-3 * Math.PI) / 4, Math.PI / 4, primaryCount);

    const wave2Timer = window.setTimeout(() => {
      spawnBurst(width * 0.5, 16, Math.PI / 2, Math.PI * 0.78, centerCount);
      spawnBurst(26, height - 26, -Math.PI / 4, Math.PI / 4.5, Math.round(primaryCount * 0.45));
      spawnBurst(width - 26, height - 26, (-3 * Math.PI) / 4, Math.PI / 4.5, Math.round(primaryCount * 0.45));
    }, 220);

    let rafId = 0;
    const render = () => {
      ctx.clearRect(0, 0, width, height);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.vx = p.vx * p.drag + Math.sin(p.tiltAngle) * 0.14;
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
        ctx.scale(1, Math.cos(p.tiltAngle) * 0.72 + 0.28);
        ctx.fillStyle = p.color;

        if (p.shape === 'flyer') {
          // Tapered diagonal party flyer pennant
          ctx.beginPath();
          ctx.moveTo(-p.size, -p.size * 0.38);
          ctx.lineTo(p.size, 0);
          ctx.lineTo(-p.size * 0.7, p.size * 0.42);
          ctx.closePath();
          ctx.fill();
        } else if (p.shape === 'ribbon') {
          ctx.fillRect(-p.size * 0.7, -p.size * 0.25, p.size * 1.4, p.size * 0.5);
        } else if (p.shape === 'star') {
          drawStar(ctx, p.size * 0.65, p.size * 0.3);
        } else if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -p.size * 0.55);
          ctx.lineTo(p.size * 0.52, p.size * 0.45);
          ctx.lineTo(-p.size * 0.52, p.size * 0.45);
          ctx.closePath();
          ctx.fill();
        }

        ctx.restore();
      }

      if (particles.length > 0) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.clearTimeout(wave2Timer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncCanvas);
      ctx.clearRect(0, 0, width, height);
    };
  }, [triggerKey, intensity]);

  if (!triggerKey) return null;

  return (
    <div
      key={`lb-cel-${triggerKey}`}
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 90,
        overflow: 'hidden',
      }}
      aria-hidden="true"
    >
      <style>{`
        @keyframes lbPopperLeft {
          0% { transform: translate(-24px, 24px) scale(0.5) rotate(-14deg); opacity: 0; }
          20% { transform: translate(8px, -8px) scale(1.22) rotate(0deg); opacity: 1; }
          65% { transform: translate(0, 0) scale(1) rotate(0deg); opacity: 1; }
          100% { transform: translate(-10px, 10px) scale(0.85) rotate(-8deg); opacity: 0; }
        }
        @keyframes lbPopperRight {
          0% { transform: translate(24px, 24px) scale(0.5) rotate(14deg); opacity: 0; }
          20% { transform: translate(-8px, -8px) scale(1.22) rotate(0deg); opacity: 1; }
          65% { transform: translate(0, 0) scale(1) rotate(0deg); opacity: 1; }
          100% { transform: translate(10px, 10px) scale(0.85) rotate(8deg); opacity: 0; }
        }
        @keyframes lbFlyerFloat {
          0% { transform: translateY(-10vh) translateX(0px) rotate(0deg) scale(0.85); opacity: 0; }
          12% { opacity: 0.95; }
          50% { transform: translateY(45vh) translateX(22px) rotate(180deg) scale(1.05); opacity: 0.85; }
          100% { transform: translateY(105vh) translateX(-18px) rotate(360deg) scale(0.8); opacity: 0; }
        }
      `}</style>

      {/* Top drifting festive flyers */}
      {Array.from({ length: intensity === 'grand' ? 14 : 9 }).map((_, i) => (
        <span
          key={`flyer-${i}`}
          style={{
            position: 'absolute',
            top: '-36px',
            left: `${(i * 11 + 6) % 92}vw`,
            fontSize: `${1.15 + (i % 3) * 0.28}rem`,
            filter: 'drop-shadow(0 0 8px rgba(251, 191, 36, 0.55))',
            animation: `lbFlyerFloat ${2.6 + (i % 4) * 0.45}s cubic-bezier(0.25, 0.46, 0.45, 0.94) ${(i % 5) * 0.12}s forwards`,
          }}
        >
          {FLYER_GLYPHS[i % FLYER_GLYPHS.length]}
        </span>
      ))}

      {/* Corner 45deg Party Poppers */}
      {showPoppers && (
        <>
          <div
            style={{
              position: 'fixed',
              bottom: '18px',
              left: '18px',
              fontSize: 'clamp(2.2rem, 4.2vw, 3.2rem)',
              lineHeight: 1,
              filter: 'drop-shadow(0 0 14px rgba(251, 191, 36, 0.75))',
              animation: 'lbPopperLeft 1.15s cubic-bezier(0.22, 1, 0.36, 1) forwards',
            }}
          >
            🎉
          </div>
          <div
            style={{
              position: 'fixed',
              bottom: '18px',
              right: '18px',
              fontSize: 'clamp(2.2rem, 4.2vw, 3.2rem)',
              lineHeight: 1,
              filter: 'drop-shadow(0 0 14px rgba(56, 189, 248, 0.75))',
              animation: 'lbPopperRight 1.15s cubic-bezier(0.22, 1, 0.36, 1) forwards',
            }}
          >
            <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}>🎉</span>
          </div>
        </>
      )}

      {/* 60fps Particle Cannon Canvas */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}

