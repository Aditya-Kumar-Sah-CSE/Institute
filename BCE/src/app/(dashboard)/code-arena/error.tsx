'use client';

import { useEffect } from 'react';
import Button from '@/components/ui/Button';

export default function CodeArenaError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Code Arena Boundary Error:', error);
  }, [error]);

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '65vh',
      padding: '24px 16px',
      textAlign: 'center',
      background: 'var(--card)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius-xl)',
      gap: '16px',
      margin: '24px auto',
      width: '100%',
      maxWidth: '600px',
      boxSizing: 'border-box',
      boxShadow: 'var(--shadow-md)'
    }}>
      <h2 style={{
        fontSize: 'clamp(1.5rem, 5vw, 2rem)',
        fontWeight: 700,
        color: 'var(--foreground)',
        margin: 0
      }}>
        Code Arena Offline
      </h2>
      <p style={{ color: 'var(--muted-foreground)', maxWidth: '500px', lineHeight: '1.6', margin: 0, fontSize: '0.95rem' }}>
        The Arena or Compiler module is temporarily unavailable or experiencing high traffic. The rest of Debuggerzz remains fully functional. You can try restarting the arena workspace.
      </p>
      {error.message && (
        <pre style={{
          background: 'var(--destructive-subtle)',
          padding: '12px 16px',
          borderRadius: 'var(--radius-md)',
          fontFamily: 'var(--font-code)',
          fontSize: '0.82rem',
          color: 'var(--destructive)',
          maxWidth: '100%',
          overflowX: 'auto',
          border: '1px solid var(--destructive-border)',
          margin: 0,
          boxSizing: 'border-box',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word'
        }}>
          {error.message}
        </pre>
      )}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '12px',
        marginTop: '8px',
        justifyContent: 'center',
        width: '100%',
        maxWidth: '440px'
      }}>
        <Button 
          variant="secondary" 
          onClick={() => window.location.href = '/dashboard'}
          style={{ flex: '1 1 180px', minWidth: '160px', textAlign: 'center', boxSizing: 'border-box' }}
        >
          Return to LMS Dashboard
        </Button>
        <Button 
          variant="primary" 
          onClick={() => reset()}
          style={{ flex: '1 1 180px', minWidth: '160px', textAlign: 'center', boxSizing: 'border-box' }}
        >
          Restart Arena Workspace
        </Button>
      </div>
    </div>
  );
}
