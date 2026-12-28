'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

interface ActiveButton {
  element: HTMLElement;
  pendingRequests: number;
  minTimePassed: boolean;
  isNavigation: boolean;
  overlay: HTMLElement;
  minTimer: ReturnType<typeof setTimeout> | null;
  navTimer: ReturnType<typeof setTimeout> | null;
}

const FETCH_ASSOCIATION_WINDOW_MS = 80;
const MIN_PULSE_MS = 120;
const NAV_BUTTON_TIMEOUT_MS = 1200;
const NAV_SETTLE_MS = 80;
const ROUTE_PROGRESS_TIMEOUT_MS = 8000;
const ROUTE_PROGRESS_RESET_MS = 320;

export default function GlobalButtonLoadingHandler() {
  const pathname = usePathname();
  const activeButtonsRef = useRef<Set<ActiveButton>>(new Set());
  const lastClickedRef = useRef<{ element: HTMLElement; timestamp: number } | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const progressActiveRef = useRef(false);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const progressTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressRafRef = useRef<number | null>(null);
  const lastPathnameRef = useRef(pathname);

  const finishProgressRef = useRef<() => void>(() => {});

  useEffect(() => {
    const activeButtons = activeButtonsRef.current;
    const timers = timersRef.current;

    const clearTrackedTimeout = (id: ReturnType<typeof setTimeout> | null) => {
      if (id !== null) {
        clearTimeout(id);
        timers.delete(id);
      }
    };

    const schedule = (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    };

    const stopButtonAnimation = (btn: ActiveButton) => {
      clearTrackedTimeout(btn.minTimer);
      clearTrackedTimeout(btn.navTimer);
      btn.minTimer = null;
      btn.navTimer = null;
      btn.element.classList.remove('premium-loading-active');
      if (btn.overlay.parentNode === btn.element) {
        btn.element.removeChild(btn.overlay);
      }
      activeButtons.delete(btn);
    };

    const checkAndStopButton = (btn: ActiveButton) => {
      if (btn.minTimePassed && btn.pendingRequests === 0 && !btn.isNavigation) {
        stopButtonAnimation(btn);
      }
    };

    const stopNavigationAnimations = () => {
      if (activeButtons.size === 0) return;
      for (const btn of activeButtons) {
        if (btn.isNavigation) {
          stopButtonAnimation(btn);
        }
      }
    };

    const startRouteProgress = () => {
      const bar = progressBarRef.current;
      if (!bar) return;

      clearTrackedTimeout(progressResetTimerRef.current);
      progressResetTimerRef.current = null;
      clearTrackedTimeout(progressTimeoutRef.current);

      if (progressRafRef.current !== null) {
        cancelAnimationFrame(progressRafRef.current);
        progressRafRef.current = null;
      }

      bar.classList.remove('is-done');
      if (progressActiveRef.current) {
        // Restart animation cleanly without forcing synchronous layout reflow
        bar.classList.remove('is-active');
        progressRafRef.current = requestAnimationFrame(() => {
          progressRafRef.current = null;
          bar.classList.add('is-active');
        });
      } else {
        bar.classList.add('is-active');
      }
      progressActiveRef.current = true;

      progressTimeoutRef.current = schedule(() => {
        progressTimeoutRef.current = null;
        finishRouteProgress();
      }, ROUTE_PROGRESS_TIMEOUT_MS);
    };

    const finishRouteProgress = () => {
      if (!progressActiveRef.current) return;
      progressActiveRef.current = false;

      clearTrackedTimeout(progressTimeoutRef.current);
      progressTimeoutRef.current = null;

      const bar = progressBarRef.current;
      if (!bar) return;

      bar.classList.remove('is-active');
      bar.classList.add('is-done');

      clearTrackedTimeout(progressResetTimerRef.current);
      progressResetTimerRef.current = schedule(() => {
        progressResetTimerRef.current = null;
        bar.classList.remove('is-done');
      }, ROUTE_PROGRESS_RESET_MS);
    };

    finishProgressRef.current = () => {
      stopNavigationAnimations();
      finishRouteProgress();
    };

    const findAssociatedButton = (): ActiveButton | null => {
      if (activeButtons.size === 0) return null;
      const lastClicked = lastClickedRef.current;
      if (!lastClicked || Date.now() - lastClicked.timestamp >= FETCH_ASSOCIATION_WINDOW_MS) {
        return null;
      }
      for (const btn of activeButtons) {
        if (btn.element === lastClicked.element) {
          return btn;
        }
      }
      return null;
    };

    const triggerGlow = (element: HTMLElement) => {
      if (
        element.classList.contains('premium-loading-active') ||
        (element as HTMLButtonElement).disabled ||
        element.hasAttribute('data-no-global-loader') ||
        element.getAttribute('aria-busy') === 'true'
      ) {
        return;
      }

      const isNavigation =
        element.tagName === 'A' ||
        element.closest('a') !== null ||
        element.getAttribute('href') !== null ||
        element.closest('[href]') !== null;

      const overlay = document.createElement('span');
      overlay.className = 'premium-border-flow-overlay';
      overlay.setAttribute('aria-hidden', 'true');

      const glow = document.createElement('span');
      glow.className = 'premium-border-flow-glow';
      overlay.appendChild(glow);

      element.classList.add('premium-loading-active');
      element.appendChild(overlay);

      const btnObj: ActiveButton = {
        element,
        pendingRequests: 0,
        minTimePassed: false,
        isNavigation,
        overlay,
        minTimer: null,
        navTimer: null,
      };

      activeButtons.add(btnObj);
      lastClickedRef.current = { element, timestamp: Date.now() };

      btnObj.minTimer = schedule(() => {
        btnObj.minTimer = null;
        btnObj.minTimePassed = true;
        checkAndStopButton(btnObj);

        if (btnObj.isNavigation && activeButtons.has(btnObj)) {
          btnObj.navTimer = schedule(() => {
            btnObj.navTimer = null;
            if (activeButtons.has(btnObj)) {
              stopButtonAnimation(btnObj);
            }
          }, NAV_BUTTON_TIMEOUT_MS);
        }
      }, MIN_PULSE_MS);
    };

    const isInternalNavigationClick = (e: MouseEvent, anchor: HTMLAnchorElement): boolean => {
      if (e.defaultPrevented || e.button !== 0) return false;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
      if (anchor.target && anchor.target !== '_self') return false;
      if (anchor.hasAttribute('download') || anchor.hasAttribute('data-no-global-loader')) return false;

      const rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
        return false;
      }

      try {
        const targetUrl = new URL(anchor.href, window.location.href);
        if (targetUrl.origin !== window.location.origin) return false;
        // Skip same-page route/query clicks
        if (
          targetUrl.pathname === window.location.pathname &&
          targetUrl.search === window.location.search
        ) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    };

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
      if (anchor && isInternalNavigationClick(e, anchor)) {
        startRouteProgress();
      }

      const interactiveEl = target.closest('button, a, [role="button"]') as HTMLElement | null;
      if (!interactiveEl) return;

      const isExplicitSubmit =
        interactiveEl.tagName === 'BUTTON' &&
        (interactiveEl as HTMLButtonElement).type === 'submit';
      const wantsGlobalLoader = interactiveEl.getAttribute('data-global-loader') === 'true';

      if (!isExplicitSubmit && !wantsGlobalLoader) {
        return;
      }

      if (interactiveEl.classList.contains('premium-loading-active')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      triggerGlow(interactiveEl);
    };

    const handleSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null;
      if (!form) return;
      const submitBtn =
        (e.submitter as HTMLElement | null) ||
        (form.querySelector('button[type="submit"]') as HTMLElement | null);
      if (submitBtn) {
        triggerGlow(submitBtn);
      }
    };

    document.addEventListener('click', handleClick, true);
    document.addEventListener('submit', handleSubmit, true);

    const originalFetch = window.fetch;
    window.fetch = function (...args) {
      const associatedBtn = findAssociatedButton();
      if (!associatedBtn) {
        return originalFetch.apply(this, args);
      }

      associatedBtn.pendingRequests++;
      return originalFetch.apply(this, args).finally(() => {
        associatedBtn.pendingRequests = Math.max(0, associatedBtn.pendingRequests - 1);
        checkAndStopButton(associatedBtn);
      });
    };

    const originalSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      const associatedBtn = findAssociatedButton();
      if (!associatedBtn) {
        return originalSend.call(this, body);
      }

      associatedBtn.pendingRequests++;
      this.addEventListener(
        'loadend',
        () => {
          associatedBtn.pendingRequests = Math.max(0, associatedBtn.pendingRequests - 1);
          checkAndStopButton(associatedBtn);
        },
        { once: true }
      );

      return originalSend.call(this, body);
    };

    const settleNavigation = () => {
      if (activeButtons.size === 0 && !progressActiveRef.current) return;
      schedule(() => {
        stopNavigationAnimations();
        finishRouteProgress();
      }, NAV_SETTLE_MS);
    };

    const originalPushState = window.history.pushState;
    window.history.pushState = function (...args) {
      originalPushState.apply(this, args);
      settleNavigation();
    };

    const originalReplaceState = window.history.replaceState;
    window.history.replaceState = function (...args) {
      originalReplaceState.apply(this, args);
      settleNavigation();
    };

    const handlePopState = () => {
      stopNavigationAnimations();
      finishRouteProgress();
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('submit', handleSubmit, true);
      window.fetch = originalFetch;
      XMLHttpRequest.prototype.send = originalSend;
      window.history.pushState = originalPushState;
      window.history.replaceState = originalReplaceState;
      window.removeEventListener('popstate', handlePopState);

      for (const id of timers) {
        clearTimeout(id);
      }
      timers.clear();
      if (progressRafRef.current !== null) {
        cancelAnimationFrame(progressRafRef.current);
        progressRafRef.current = null;
      }
      progressTimeoutRef.current = null;
      progressResetTimerRef.current = null;

      for (const btn of Array.from(activeButtons)) {
        stopButtonAnimation(btn);
      }
    };
  }, []);

  useEffect(() => {
    if (lastPathnameRef.current !== pathname) {
      lastPathnameRef.current = pathname;
      finishProgressRef.current();
    }
  }, [pathname]);

  return <div ref={progressBarRef} className="ui-route-progress" aria-hidden="true" />;
}
