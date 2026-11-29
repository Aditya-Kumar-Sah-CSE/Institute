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
import {
  type CharacterSkinId,
  type ClothId,
  type EquippedLoadout,
  type StoreItem,
  type VehicleId,
  type WeaponId,
  DEFAULT_LOADOUT,
} from './mascotBreakerStore';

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
    let lastDraw = 0;

    const render = (now: number) => {
      if (now - lastDraw >= 33) {
        lastDraw = now;
        tick += 1.1;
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
      }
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

/**
 * Lightweight animated canvas preview for ANY individual Armory Store item
 * (locked or unlocked Character, Weapon, Outfit/Cloth, or Base Vehicle).
 */
export function StoreItemPreviewCanvas({
  item,
  baseLoadout,
  themeId = 'aurora',
}: {
  item: StoreItem;
  baseLoadout: EquippedLoadout;
  themeId?: GameThemeId;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const previewLoadout: EquippedLoadout = {
      character: item.category === 'character' ? (item.id as CharacterSkinId) : baseLoadout.character || DEFAULT_LOADOUT.character,
      weapon: item.category === 'weapon' ? (item.id as WeaponId) : baseLoadout.weapon || DEFAULT_LOADOUT.weapon,
      cloth: item.category === 'cloth' ? (item.id as ClothId) : baseLoadout.cloth || DEFAULT_LOADOUT.cloth,
      vehicle: item.category === 'vehicle' ? (item.id as VehicleId) : baseLoadout.vehicle || DEFAULT_LOADOUT.vehicle,
    };

    const width = 220;
    const height = 84;
    let rafId = 0;
    let tick = 0;
    let lastDraw = 0;

    const renderFrame = (now: number) => {
      // Throttled to ~24 FPS so grid of locked/unlocked items stays ultra-light on mobile
      if (now - lastDraw >= 42) {
        lastDraw = now;
        tick += 1.2;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const tw = Math.floor(width * dpr);
        const th = Math.floor(height * dpr);
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        // Subtle studio radial spotlight behind item
        const bgGrad = ctx.createRadialGradient(width / 2, height * 0.5, 6, width / 2, height * 0.5, 110);
        bgGrad.addColorStop(0, `${item.accent}33`);
        bgGrad.addColorStop(1, 'rgba(15, 23, 42, 0.25)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        if (item.category === 'vehicle') {
          const bobX = Math.sin(tick * 0.05) * 8;
          drawVehicleBase(
            ctx,
            width / 2 - 58 + bobX,
            height * 0.52,
            116,
            18,
            item.id as VehicleId,
            1,
            true,
            false,
            tick
          );
          drawMascotBall(
            ctx,
            width / 2 + bobX,
            height * 0.28 + Math.sin(tick * 0.1) * 3,
            14,
            'jump',
            false,
            false,
            tick,
            0,
            previewLoadout
          );
        } else {
          // Showcase Mascot with the specific character skin, weapon or cloth
          drawMascotBall(
            ctx,
            width / 2,
            height * 0.54 + Math.sin(tick * 0.09) * 4,
            23,
            item.category === 'weapon' ? 'celebrate' : 'jump',
            previewLoadout.character === 'phoenix',
            false,
            tick,
            1.4,
            previewLoadout
          );
        }

        ctx.restore();
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [item, baseLoadout, themeId]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '84px',
        display: 'block',
        borderRadius: '10px',
      }}
    />
  );
}
