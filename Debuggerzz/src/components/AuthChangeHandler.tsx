'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { isPublicClientPath } from '@/lib/auth-validation';

if (typeof window !== 'undefined') {
  const originalError = console.error;
  console.error = (...args: any[]) => {
    const fullText = args
      .map((a) => {
        if (!a) return '';
        if (typeof a === 'string') return a;
        if (a instanceof Error) return `${a.message} ${a.stack || ''}`;
        if (typeof Event !== 'undefined' && a instanceof Event) {
          const ev = a as ErrorEvent;
          return `[${ev.type || 'Event'}] ${ev.message || (ev.target as HTMLElement)?.tagName || 'Resource error'}`;
        }
        try {
          return typeof a === 'object' ? JSON.stringify(a) : String(a);
        } catch {
          return String(a);
        }
      })
      .join(' ');

    if (
      fullText.includes('We are cleaning up async info that was not on the parent Suspense boundary') ||
      fullText.includes('removePreviousSuspendedBy') ||
      fullText.includes('fdprocessedid') ||
      fullText.includes('hydration mismatch') ||
      fullText.includes('data-agent-runtime-id') ||
      fullText.includes('A tree hydrated') ||
      fullText.includes("didn't match") ||
      fullText.includes('Hydration failed') ||
      fullText.includes('Text content does not match') ||
      fullText.includes('ERR Canceled') ||
      fullText.includes('Canceled: Canceled') ||
      fullText.includes('Operation Canceled') ||
      fullText.includes('The user aborted a request') ||
      fullText.includes('object ErrorEvent') ||
      fullText.includes('ErrorEvent') ||
      fullText.includes('Script error.')
    ) {
      return;
    }
    originalError(...args);
  };

  window.addEventListener(
    'error',
    (event) => {
      const isResourceError = event.target && event.target !== window && event.target instanceof HTMLElement;
      const isScriptError = event.message === 'Script error.' || !event.error;
      const isErrorEventObj = String(event.error || '').includes('ErrorEvent') || String(event.message || '').includes('ErrorEvent');

      if (isResourceError || isScriptError || isErrorEventObj) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true
  );

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    let msg = '';
    let name = '';

    if (typeof reason === 'string') {
      msg = reason;
    } else if (reason instanceof Error) {
      msg = reason.message;
      name = reason.name;
    } else if (typeof Event !== 'undefined' && reason instanceof Event) {
      const ev = reason as ErrorEvent;
      msg = ev.message || 'ErrorEvent';
      name = ev.type || 'ErrorEvent';
    } else if (reason && typeof reason === 'object') {
      msg = reason.message || reason.error?.message || String(reason);
      name = reason.name || reason.error?.name || '';
    } else {
      msg = String(reason || '');
    }

    if (
      msg.includes('Canceled') ||
      msg.includes('ERR Canceled') ||
      msg.includes('object ErrorEvent') ||
      msg.includes('ErrorEvent') ||
      msg.includes('Script error') ||
      name === 'Canceled' ||
      name === 'AbortError' ||
      name === 'ErrorEvent'
    ) {
      event.preventDefault();
    }
  });
}

function hasSupabaseAuthCookie(): boolean {
  if (typeof document === 'undefined') return false;
  return /(?:^|;\s*)(?:sb-|supabase-)/.test(document.cookie || '');
}

/**
 * Dynamically imports @/lib/supabase/client and @/lib/cache/offlineDb (Dexie)
 * ONLY when an authenticated session cookie exists or on sign-out.
 * Keeps ~315 KB raw (~86 KB gzip) of unused SDK + Dexie out of public routes
 * and off the initial critical path of dashboard & compiler pages.
 */
export default function AuthChangeHandler() {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const lastUserRef = useRef<string | null>(null);
  const subscribedRef = useRef(false);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (subscribedRef.current || !hasSupabaseAuthCookie()) return;

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    let idleId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const startAuthListener = async () => {
      if (cancelled || subscribedRef.current) return;
      subscribedRef.current = true;

      try {
        const { createClient } = await import('@/lib/supabase/client');
        if (cancelled) return;
        const supabase = createClient();

        supabase.auth
          .getSession()
          .then(({ data }) => {
            if (data?.session?.user) {
              lastUserRef.current = data.session.user.id;
            }
          })
          .catch(() => {});

        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange(async (event, session) => {
          if (session?.user) {
            lastUserRef.current = session.user.id;
          }

          if (event === 'SIGNED_OUT') {
            const userId = lastUserRef.current;
            if (userId) {
              try {
                const { clearOfflineCache, hasPendingGitHubSolutions } = await import('@/lib/cache/offlineDb');
                const preservePendingOutbox = await hasPendingGitHubSolutions(userId);
                await clearOfflineCache(userId, { preservePendingOutbox });
                if (preservePendingOutbox) {
                  window.dispatchEvent(
                    new CustomEvent('debuggerzz:github-pending-preserved', { detail: { userId } })
                  );
                }
              } catch {
                // Non-critical offline cache cleanup failure
              }
              lastUserRef.current = null;
            }

            try {
              const authKeyPrefixes = ['sb-', 'supabase.auth.', 'supabase-'];
              Object.keys(localStorage).forEach((key) => {
                if (authKeyPrefixes.some((p) => key.startsWith(p))) {
                  localStorage.removeItem(key);
                }
              });
              Object.keys(sessionStorage).forEach((key) => {
                if (authKeyPrefixes.some((p) => key.startsWith(p))) {
                  sessionStorage.removeItem(key);
                }
              });
            } catch {
              // Ignore storage restrictions
            }

            // Do not hijack public/auth pages (e.g. /, /verify-email, /reset-password, /share/*)
            if (!isPublicClientPath(pathnameRef.current)) {
              const returnTo = `${window.location.pathname}${window.location.search || ''}`;
              window.location.href = `/login?next=${encodeURIComponent(returnTo)}`;
            }
          }
        });

        unsubscribe = () => subscription.unsubscribe();
      } catch {
        subscribedRef.current = false;
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => void startAuthListener(), { timeout: 2000 });
    } else {
      timerId = setTimeout(() => void startAuthListener(), 800);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
      if (unsubscribe) {
        unsubscribe();
        subscribedRef.current = false;
      }
    };
  }, [pathname]);

  return null;
}
