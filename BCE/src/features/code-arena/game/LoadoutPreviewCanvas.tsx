'use client';

import React, { useEffect, useRef } from 'react';
import {
  type GameThemeId,
  createWeatherParticles,
  drawMascotBall,
  drawThemedBackground,
  drawVehicleBase,
  prefetchBirdSprites,
  prefetchThemeBackground,
} from './mascotBreakerEngine';
import { type EquippedLoadout } from './mascotBreakerStore';

interface LoadoutPreviewCanvasProps {
  themeId: GameThemeId;
  loadout: EquippedLoadout;
  width?: number;
  height?: number;
  className?: string;
}

export default function LoadoutPreviewCanvas({
  themeId,
  loadout,
  width = 380,
  height = 200,
  className = '',
}: LoadoutPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const weatherRef = useRef(createWeatherParticles(24, width, height));

  useEffect(() => {
    prefetchThemeBackground(themeId);
    prefetchBirdSprites();
  }, [themeId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let tick = 0;

    const render = () => {
      tick += 0.8;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      drawThemedBackground(ctx, themeId, width, height, tick, weatherRef.current, 'MEDIUM', 1);

      const bobY = height * 0.44 + Math.sin(tick * 0.08) * 10;
      drawMascotBall(
        ctx,
        width * 0.5,
        bobY,
        28,
        'celebrate',
        loadout.character === 'phoenix',
        false,
        tick,
        Math.cos(tick * 0.06) * 2,
        loadout
      );

      drawVehicleBase(
        ctx,
        width * 0.5 - 64,
        height - 34,
        128,
        18,
        loadout.vehicle,
        1,
        false,
        false,
        tick
      );

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [themeId, loadout, width, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        borderRadius: '14px',
        objectFit: 'cover',
      }}
      className={className}
    />
  );
}

