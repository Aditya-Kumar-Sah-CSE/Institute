'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BellOff, CheckCircle2, AlertCircle } from 'lucide-react';
import PageSkeleton from '@/components/ui/PageSkeleton';

const SCOPE_LABELS: Record<string, string> = {
  all: 'all automated coding sheet emails',
  sheet_enrollment: 'enrollment confirmation emails',
  daily_progress: 'daily progress emails',
  weekly_summary: 'weekly summary emails',
};

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const [status, setStatus] = useState<'validating' | 'ready' | 'done' | 'invalid' | 'error'>('validating');
  const [scope, setScope] = useState<string>('all');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus('invalid');
      return;
    }
    fetch(`/api/email/unsubscribe?token=${encodeURIComponent(token)}`)
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (ok && json?.success) {
          setScope(json.scope || 'all');
          setStatus('ready');
        } else {
          setStatus('invalid');
        }
      })
      .catch(() => setStatus('invalid'));
  }, [token]);

  const handleAction = async (targetScope: string, resubscribe = false) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/email/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, scope: targetScope, resubscribe }),
      });
      const json = await res.json();
      if (res.ok && json?.success) {
        setScope(targetScope);
        setStatus('done');
      } else {
        setStatus('error');
      }
    } catch {
      setStatus('error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', background: 'var(--background)', color: 'var(--foreground)' }}>
      <div style={{ width: 'min(100%, 440px)', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '14px', padding: '28px 24px', textAlign: 'center' }}>
        {status === 'validating' && <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Validating your email link...</p>}

        {status === 'invalid' && (
          <>
            <AlertCircle size={32} style={{ color: 'var(--destructive)', margin: '0 auto 12px' }} />
            <h1 style={{ fontSize: '20px', margin: '0 0 8px' }}>Invalid or Expired Link</h1>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
              This unsubscribe link is no longer valid. You can still update your email preferences from your account settings.
            </p>
            <Link href="/settings/preferences" className="btn btn-primary btn-sm">Open Email Preferences</Link>
          </>
        )}

        {status === 'ready' && (
          <>
            <BellOff size={32} style={{ color: 'var(--primary)', margin: '0 auto 12px' }} />
            <h1 style={{ fontSize: '20px', margin: '0 0 8px' }}>Manage Email Subscription</h1>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
              Stop receiving <strong style={{ color: 'var(--foreground)' }}>{SCOPE_LABELS[scope] || 'these emails'}</strong>?
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleAction(scope, false)}
                className="btn btn-primary btn-sm"
                style={{ width: '100%' }}
              >
                {submitting ? 'Updating...' : `Unsubscribe from ${SCOPE_LABELS[scope] || 'emails'}`}
              </button>
              {scope !== 'all' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleAction('all', false)}
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%' }}
                >
                  Unsubscribe from All Emails
                </button>
              )}
              <Link href="/settings/preferences" style={{ fontSize: '12px', color: 'var(--primary)', marginTop: '6px' }}>
                Manage all preferences instead
              </Link>
            </div>
          </>
        )}

        {status === 'done' && (
          <>
            <CheckCircle2 size={32} style={{ color: 'var(--success)', margin: '0 auto 12px' }} />
            <h1 style={{ fontSize: '20px', margin: '0 0 8px' }}>Preferences Updated</h1>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
              You have been unsubscribed from <strong style={{ color: 'var(--foreground)' }}>{SCOPE_LABELS[scope] || 'these emails'}</strong>. Changes take effect immediately.
            </p>
            <Link href="/settings/preferences" className="btn btn-secondary btn-sm">Manage Preferences</Link>
          </>
        )}

        {status === 'error' && (
          <>
            <AlertCircle size={32} style={{ color: 'var(--destructive)', margin: '0 auto 12px' }} />
            <h1 style={{ fontSize: '20px', margin: '0 0 8px' }}>Update Failed</h1>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
              We could not update your subscription right now. Please try again or use your settings page.
            </p>
            <Link href="/settings/preferences" className="btn btn-primary btn-sm">Open Email Preferences</Link>
          </>
        )}
      </div>
    </main>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<PageSkeleton variant="auth" label="Loading unsubscribe page..." />}>
      <UnsubscribeContent />
    </Suspense>
  );
}

