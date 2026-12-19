'use client';

import { useEffect } from 'react';

/**
 * ROOT CAUSE 3 FIX — PWA reload loop guard
 *
 * The previous implementation used an in-memory `reloading` flag which is
 * reset whenever the component remounts (React Strict Mode, fast-refresh,
 * effect teardown + re-run). This meant `controllerchange` could fire
 * `window.location.reload()` repeatedly, creating a reload loop.
 *
 * Fix: persist the reload timestamp to sessionStorage so the cooldown
 * survives across the very reload we are triggering. Only one reload
 * is allowed per 10-second window per tab.
 */
const SW_RELOAD_KEY = 'sw_reload_ts';
const SW_RELOAD_COOLDOWN_MS = 10_000;

function isSafeToReloadForSwChange(): boolean {
  try {
    const raw = sessionStorage.getItem(SW_RELOAD_KEY);
    if (raw !== null) {
      const last = parseInt(raw, 10);
      if (!Number.isNaN(last) && Date.now() - last < SW_RELOAD_COOLDOWN_MS) {
        // Still within cooldown window — do NOT reload
        return false;
      }
    }
    // Record the timestamp BEFORE reloading so the cooldown is active on the
    // fresh page that loads after window.location.reload().
    sessionStorage.setItem(SW_RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    // sessionStorage unavailable (private-browsing restriction, storage quota, etc.)
    // Fall back to allowing the reload — matches the original behavior.
    return true;
  }
}

export default function PwaRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    const notifyUpdateAvailable = (reg: ServiceWorkerRegistration) => {
      window.dispatchEvent(
        new CustomEvent('pwa-update-available', { detail: { registration: reg } })
      );
    };

    const registerSw = () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          // Check if worker is already waiting
          if (reg.waiting) {
            notifyUpdateAvailable(reg);
          }

          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (newWorker) {
              newWorker.addEventListener('statechange', () => {
                if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                  notifyUpdateAvailable(reg);
                }
              });
            }
          });

          reg.update().catch(() => {});
        })
        .catch((err) => {
          console.error('[PwaRegister] ServiceWorker registration failed:', err);
        });
    };

    // Defer SW registration until idle so it never competes with LCP/TBT hydration
    let idleId: number | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(registerSw, { timeout: 3000 });
    } else {
      fallbackTimer = setTimeout(registerSw, 1500);
    }

    const onControllerChange = () => {
      if (isSafeToReloadForSwChange()) {
        console.log('[PwaRegister] New SW controller detected — reloading once to flush stale chunks.');
        window.location.reload();
      } else {
        console.log('[PwaRegister] SW controller changed but reload cooldown is active — skipping.');
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    };
  }, []);

  // Enforce portrait orientation by default for installed PWAs 
  // (since manifest orientation is "any" to allow runtime toggling)
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches) {
      if (window.screen && window.screen.orientation && 'lock' in window.screen.orientation) {
        try {
          (window.screen.orientation as any).lock('portrait').catch(() => {});
        } catch (e) {
          console.warn('[PwaRegister] Default portrait lock failed:', e);
        }
      }
    }
  }, []);

  return null;
}
