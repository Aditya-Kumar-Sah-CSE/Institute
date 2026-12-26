'use client';

import { useState, useEffect, useRef } from 'react';

const RECOVERY_TIMEOUT_MS = 10_000;

export default function GlobalLoading() {
  const [showRecovery, setShowRecovery] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    timerRef.current = setTimeout(() => {
      setShowRecovery(true);
    }, RECOVERY_TIMEOUT_MS);

    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return (
    <div className="ui-splash" role="status" aria-busy="true" aria-live="polite">
      <div className="ui-splash-mark">
        <div className="ui-splash-ring" aria-hidden="true" />
        <img
          src="/icon-192x192.png"
          alt="Debuggerzz"
          width={84}
          height={84}
          className="ui-splash-logo"
        />
      </div>

      <h2 className="ui-splash-title">Debuggerzz</h2>

      {!showRecovery ? (
        <div className="ui-loading-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : (
        <div className="ui-splash-recovery" role="alert" aria-live="assertive">
          <p>Still loading&hellip; The server may be temporarily unavailable.</p>
          <div className="ui-splash-actions">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ui-splash-btn ui-splash-btn--primary"
            >
              Retry
            </button>
            <a href="/login" className="ui-splash-btn">
              Go to Login
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
