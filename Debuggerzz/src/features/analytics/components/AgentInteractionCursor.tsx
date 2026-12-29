'use client';

import React, { useEffect, useState, useRef } from 'react';
import {
  AgentInteractionState,
  AgentVisualStatePayload,
  subscribeAgentVisualState,
  getScanProgress,
} from '@/lib/ai/agent-visual-state';

interface AgentInteractionCursorProps {
  sessionActive?: boolean;
}

// Debuggerzz green & neutral palette only (no obstructing blue/cyan/purple glow)
const STATE_COLORS: Record<AgentInteractionState, { fill: string; glow: string; badgeBg: string }> = {
  idle:       { fill: '#22c55e', glow: 'rgba(34,197,94,0.35)',  badgeBg: 'rgba(10,10,10,0.92)' },
  scanning:   { fill: '#22c55e', glow: 'rgba(34,197,94,0.45)',  badgeBg: 'rgba(10,10,10,0.92)' },
  reading:    { fill: '#4ade80', glow: 'rgba(74,222,128,0.4)',  badgeBg: 'rgba(10,10,10,0.92)' },
  resolving:  { fill: '#22c55e', glow: 'rgba(34,197,94,0.35)',  badgeBg: 'rgba(10,10,10,0.92)' },
  targeting:  { fill: '#22c55e', glow: 'rgba(34,197,94,0.45)',  badgeBg: 'rgba(10,10,10,0.92)' },
  clicking:   { fill: '#4ade80', glow: 'rgba(74,222,128,0.55)', badgeBg: 'rgba(10,10,10,0.92)' },
  typing:     { fill: '#22c55e', glow: 'rgba(34,197,94,0.4)',   badgeBg: 'rgba(10,10,10,0.92)' },
  selecting:  { fill: '#4ade80', glow: 'rgba(74,222,128,0.4)',  badgeBg: 'rgba(10,10,10,0.92)' },
  scrolling:  { fill: '#22c55e', glow: 'rgba(34,197,94,0.3)',   badgeBg: 'rgba(10,10,10,0.92)' },
  navigating: { fill: '#22c55e', glow: 'rgba(34,197,94,0.4)',   badgeBg: 'rgba(10,10,10,0.92)' },
  verifying:  { fill: '#4ade80', glow: 'rgba(74,222,128,0.4)',  badgeBg: 'rgba(10,10,10,0.92)' },
  success:    { fill: '#22c55e', glow: 'rgba(34,197,94,0.5)',   badgeBg: 'rgba(10,10,10,0.92)' },
  error:      { fill: '#ef4444', glow: 'rgba(239,68,68,0.45)',  badgeBg: 'rgba(10,10,10,0.92)' },
};

const AUTO_HIDE_STATES = new Set<AgentInteractionState>(['success', 'error', 'resolving', 'reading', 'scanning', 'verifying']);

export default function AgentInteractionCursor({ sessionActive }: AgentInteractionCursorProps) {
  const [visualState, setVisualState] = useState<AgentVisualStatePayload>({
    state: 'idle',
    timestamp: 0,
  });
  const [placeBadgeAbove, setPlaceBadgeAbove] = useState(false);

  const cursorElRef = useRef<HTMLDivElement | null>(null);
  const currentPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const targetPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopRaf = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  // GPU-composited transform animation via direct DOM ref (zero 60fps React re-renders)
  const scheduleMove = () => {
    if (rafRef.current !== null || typeof window === 'undefined') return;
    const step = () => {
      rafRef.current = null;
      const el = cursorElRef.current;
      if (!el) return;
      const cur = currentPosRef.current;
      const tgt = targetPosRef.current;
      const dx = tgt.x - cur.x;
      const dy = tgt.y - cur.y;
      if (Math.abs(dx) < 0.8 && Math.abs(dy) < 0.8) {
        cur.x = tgt.x;
        cur.y = tgt.y;
        el.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
        return;
      }
      cur.x += dx * 0.22;
      cur.y += dy * 0.22;
      el.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    const unsubscribe = subscribeAgentVisualState((payload) => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }

      if (payload.state === 'idle') {
        stopRaf();
        setVisualState(payload);
        return;
      }

      // Only show cursor when there is a real targeted DOM element or explicit action message
      const hasTarget = Boolean(payload.targetRect && payload.targetRect.width > 0 && payload.targetRect.height > 0);
      if (hasTarget && payload.targetRect) {
        const nextX = payload.targetRect.left + Math.min(payload.targetRect.width * 0.5, 48);
        const nextY = payload.targetRect.top + Math.min(payload.targetRect.height * 0.5, 24);
        if (currentPosRef.current.x === 0 && currentPosRef.current.y === 0) {
          currentPosRef.current = { x: nextX, y: nextY };
        }
        targetPosRef.current = { x: nextX, y: nextY };
      } else if (typeof window !== 'undefined' && currentPosRef.current.x === 0) {
        // Place off to the lower-right corner area so it never blocks the editor center
        const x = Math.max(24, window.innerWidth - 460);
        const y = Math.max(88, window.innerHeight - 110);
        currentPosRef.current = { x, y };
        targetPosRef.current = { x, y };
      }

      setVisualState(payload);
      setPlaceBadgeAbove(
        typeof window !== 'undefined' && targetPosRef.current.y > window.innerHeight - 64
      );
      requestAnimationFrame(scheduleMove);

      if (AUTO_HIDE_STATES.has(payload.state)) {
        hideTimerRef.current = setTimeout(() => {
          stopRaf();
          setVisualState((prev) => (prev.timestamp === payload.timestamp ? { state: 'idle', timestamp: Date.now() } : prev));
        }, payload.state === 'success' || payload.state === 'error' ? 1400 : 1800);
      }
    });

    return () => {
      unsubscribe();
      stopRaf();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  // Explicitly clear overlay if parent signals session inactive
  useEffect(() => {
    if (sessionActive === false) {
      stopRaf();
      setVisualState({ state: 'idle', timestamp: Date.now() });
    }
  }, [sessionActive]);

  const { state, targetText, targetRect, message } = visualState;
  // Never obstruct the screen while idle or passively resolving a chat question
  if (state === 'idle' || state === 'resolving') return null;

  const colors = STATE_COLORS[state] || STATE_COLORS.idle;
  const scanProgress = getScanProgress();

  const displayText = (() => {
    if (message) return message;
    switch (state) {
      case 'scanning':
        return scanProgress.total > 0 ? `Scanning (${scanProgress.current}/${scanProgress.total})` : 'Scanning page...';
      case 'reading':
        return targetText ? `Reading: ${targetText}` : 'Reading content...';
      case 'targeting':
        return targetText ? `Target: ${targetText}` : 'Targeting...';
      case 'clicking':
        return targetText ? `Clicking: ${targetText}` : 'Clicking...';
      case 'typing':
        return targetText ? `Typing: ${targetText}` : 'Typing...';
      case 'selecting':
        return 'Selecting...';
      case 'scrolling':
        return 'Scrolling...';
      case 'navigating':
        return targetText ? `Opening: ${targetText}` : 'Opening...';
      case 'verifying':
        return 'Verifying...';
      case 'success':
        return 'Done';
      case 'error':
        return 'Action error';
      default:
        return '';
    }
  })();

  const hasBox = Boolean(targetRect && targetRect.width > 0 && targetRect.height > 0);

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 99999,
        overflow: 'hidden',
      }}
    >
      {hasBox && targetRect && (
        <div
          style={{
            position: 'fixed',
            top: `${targetRect.top}px`,
            left: `${targetRect.left}px`,
            width: `${targetRect.width}px`,
            height: `${targetRect.height}px`,
            border: `1.5px dashed ${colors.fill}`,
            borderRadius: '6px',
            boxShadow: `0 0 10px ${colors.glow}`,
            pointerEvents: 'none',
          }}
        />
      )}

      <div
        ref={cursorElRef}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          transform: 'translate3d(0px, 0px, 0)',
          willChange: 'transform',
          pointerEvents: 'none',
        }}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ filter: `drop-shadow(0 1px 6px ${colors.glow})` }}
        >
          <path
            d="M3 3L10.07 19.97L12.58 12.58L19.97 10.07L3 3Z"
            fill={colors.fill}
            stroke="#ffffff"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>

        {displayText && (
          <div
            style={{
              position: 'absolute',
              left: '22px',
              top: placeBadgeAbove ? '-28px' : '14px',
              maxWidth: '240px',
              padding: '3px 8px',
              borderRadius: '6px',
              border: `1px solid ${colors.fill}`,
              background: colors.badgeBg,
              fontSize: '10.5px',
              fontWeight: 600,
              color: '#f4f4f5',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              fontFamily: 'Inter, system-ui, sans-serif',
            }}
          >
            {displayText}
          </div>
        )}
      </div>
    </div>
  );
}
