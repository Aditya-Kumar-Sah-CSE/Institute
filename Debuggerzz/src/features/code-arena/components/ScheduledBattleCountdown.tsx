'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Calendar, Clock, Play, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  formatBattleCountdown,
  formatScheduledStartLocal,
  resolveBattleStatus,
} from '../utils/battleUtils';

interface ScheduledBattleCountdownProps {
  battle: any;
  variant?: 'card' | 'lobby';
  onReachedStart?: () => void;
}

export function ScheduledBattleCountdown({
  battle,
  variant = 'card',
  onReachedStart,
}: ScheduledBattleCountdownProps) {
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const effectiveNow = nowMs ?? (battle?.start_time ? new Date(battle.start_time).getTime() : 0);
  const resolved = nowMs !== null ? resolveBattleStatus(battle, nowMs) : null;
  const startMs = battle?.start_time ? new Date(battle.start_time).getTime() : null;
  const endMs = battle?.end_time
    ? new Date(battle.end_time).getTime()
    : startMs
    ? startMs + (battle.duration_minutes || 30) * 60 * 1000
    : null;

  const isFutureScheduled = Boolean(
    battle?.start_time &&
      battle?.status !== 'LIVE' &&
      battle?.status !== 'COMPLETED' &&
      battle?.status !== 'CANCELLED' &&
      startMs &&
      (nowMs === null || startMs > nowMs)
  );

  const isLiveWithEnd = Boolean(
    (battle?.status === 'LIVE' || resolved === 'LIVE') &&
      endMs &&
      nowMs !== null &&
      endMs > nowMs
  );

  useEffect(() => {
    if (
      onReachedStart &&
      nowMs !== null &&
      battle?.status === 'SCHEDULED' &&
      startMs &&
      nowMs >= startMs
    ) {
      onReachedStart();
    }
  }, [nowMs, battle?.status, startMs, onReachedStart]);

  if (!isFutureScheduled && !isLiveWithEnd) {
    return null;
  }

  const targetIso = isFutureScheduled
    ? battle.start_time
    : new Date(endMs as number).toISOString();
  const countdown = formatBattleCountdown(targetIso, effectiveNow);
  const formattedStart = formatScheduledStartLocal(battle?.start_time);

  if (variant === 'lobby') {
    return (
      <div
        style={{
          width: '100%',
          padding: '14px 16px',
          borderRadius: 'var(--radius-lg)',
          background: 'var(--subtle-green)',
          border: '1px solid var(--subtle-green-border)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '6px',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--primary)',
          }}
        >
          <Clock size={14} /> Scheduled Battle Starts In
        </div>
        <div
          suppressHydrationWarning
          style={{
            fontSize: 'clamp(1.35rem, 4vw, 1.85rem)',
            fontWeight: 800,
            fontFamily: 'var(--font-code)',
            color: 'var(--foreground)',
            letterSpacing: '0.04em',
          }}
        >
          {nowMs === null ? '--:--:--' : countdown.label}
        </div>
        {formattedStart && (
          <div
            suppressHydrationWarning
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              color: 'var(--muted-foreground)',
            }}
          >
            <Calendar size={12} style={{ color: 'var(--primary)' }} /> Scheduled for {formattedStart}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        padding: '8px 10px',
        borderRadius: 'var(--radius-md)',
        background: isLiveWithEnd ? 'var(--subtle-green)' : 'var(--warning-subtle)',
        border: isLiveWithEnd ? '1px solid var(--subtle-green-border)' : '1px solid var(--warning-border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '11px',
            fontWeight: 700,
            color: isLiveWithEnd ? 'var(--primary)' : 'var(--warning-foreground)',
          }}
        >
          <Clock size={12} /> {isLiveWithEnd ? 'Ends in' : 'Starts in'}
        </span>
        <span
          suppressHydrationWarning
          style={{
            fontSize: '12px',
            fontWeight: 800,
            fontFamily: 'var(--font-code)',
            color: isLiveWithEnd ? 'var(--primary)' : 'var(--foreground)',
          }}
        >
          {nowMs === null ? '--:--' : countdown.label}
        </span>
      </div>
      {isFutureScheduled && formattedStart && (
        <div
          suppressHydrationWarning
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '11px',
            color: 'var(--muted-foreground)',
          }}
        >
          <Calendar size={11} /> {formattedStart}
        </div>
      )}
    </div>
  );
}

interface EarlyStartConfirmModalProps {
  battle: any;
  isLoading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function EarlyStartConfirmModal({
  battle,
  isLoading = false,
  onCancel,
  onConfirm,
}: EarlyStartConfirmModalProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (typeof document === 'undefined' || !battle) return null;

  const countdown = formatBattleCountdown(battle.start_time, nowMs);
  const scheduledDisplay = formatScheduledStartLocal(battle.start_time);

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000050,
        background: 'var(--bg-overlay)',
        backdropFilter: 'blur(6px)',
        display: 'grid',
        placeItems: 'center',
        padding: '16px',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="early-start-modal-title"
        style={{
          width: '100%',
          maxWidth: '440px',
          background: 'var(--bg-modal)',
          border: '1px solid var(--warning-border)',
          borderRadius: 'var(--radius-xl)',
          padding: '22px',
          boxShadow: 'var(--shadow-elevated)',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          color: 'var(--foreground)',
        }}
      >
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel early start"
          style={{
            position: 'absolute',
            top: '14px',
            right: '14px',
            background: 'var(--secondary)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--muted-foreground)',
            cursor: 'pointer',
            padding: '5px',
          }}
        >
          <X size={16} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--warning-subtle)',
              border: '1px solid var(--warning-border)',
              color: 'var(--warning)',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <AlertTriangle size={20} />
          </div>
          <div>
            <h3 id="early-start-modal-title" style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--foreground)' }}>
              Start Scheduled Battle Early?
            </h3>
            <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: 'var(--muted-foreground)' }}>
              {battle.title}
            </p>
          </div>
        </div>

        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--warning-subtle)',
            border: '1px solid var(--warning-border)',
            fontSize: '13px',
            lineHeight: 1.55,
            color: 'var(--foreground)',
          }}
        >
          <div>
            This battle is scheduled to start at{' '}
            <strong>{scheduledDisplay || 'a later time'}</strong>.
          </div>
          {!countdown.expired && (
            <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--warning-foreground)', fontWeight: 700 }}>
              Time remaining until scheduled start: <span style={{ fontFamily: 'var(--font-code)' }}>{countdown.label}</span>
            </div>
          )}
          <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--muted-foreground)' }}>
            Starting now will open all problems and start the {battle.duration_minutes || 30}-minute live contest clock immediately for all joined participants.
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
          <Button type="button" variant="secondary" onClick={onCancel} disabled={isLoading}>
            Keep Scheduled
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={onConfirm}
            isLoading={isLoading}
          >
            <Play size={14} /> Yes, Start Now
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

