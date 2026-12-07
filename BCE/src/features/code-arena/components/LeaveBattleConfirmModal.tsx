'use client';

import Button from '@/components/ui/Button';
import { AlertTriangle, LoaderCircle, LogOut } from 'lucide-react';

interface LeaveBattleConfirmModalProps {
  isOpen: boolean;
  battleStatus?: string | null;
  isLeaving: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function LeaveBattleConfirmModal({
  isOpen,
  battleStatus,
  isLeaving,
  error,
  onCancel,
  onConfirm,
}: LeaveBattleConfirmModalProps) {
  if (!isOpen) return null;

  const isLiveOrFinalizing = battleStatus === 'LIVE' || battleStatus === 'FINALIZING';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-battle-dialog-title"
      data-testid="leave-battle-modal"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000010,
        background: 'rgba(2, 6, 23, 0.76)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={() => {
        if (!isLeaving) onCancel();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          background: 'var(--bg-elevated, #0f172a)',
          border: '1px solid var(--destructive-border, rgba(239, 68, 68, 0.4))',
          borderRadius: 'var(--radius-xl, 16px)',
          padding: '20px',
          boxShadow: '0 24px 48px rgba(0, 0, 0, 0.5)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#f87171',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <LogOut size={18} />
          </div>
          <div>
            <h3
              id="leave-battle-dialog-title"
              style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--foreground, #f8fafc)' }}
            >
              Are you sure you want to leave this battle?
            </h3>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--muted-foreground, #94a3b8)' }}>
              {isLiveOrFinalizing
                ? 'Your participation will end immediately. The battle will continue normally for all other participants.'
                : 'You will be removed from this battle roster.'}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#fca5a5',
              fontSize: '12px',
              fontWeight: 600,
            }}
          >
            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isLeaving}
            onClick={onCancel}
            data-testid="cancel-leave-battle-btn"
          >
            Stay in Battle
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={isLeaving}
            onClick={onConfirm}
            data-testid="confirm-leave-battle-btn"
          >
            {isLeaving ? <LoaderCircle size={14} className="animate-spin" /> : <LogOut size={14} />}
            {isLeaving ? 'Leaving...' : 'Leave Battle'}
          </Button>
        </div>
      </div>
    </div>
  );
}

