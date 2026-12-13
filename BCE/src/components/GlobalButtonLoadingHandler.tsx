'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

interface ActiveButton {
  element: HTMLElement;
  startTime: number;
  pendingRequests: number;
  minTimePassed: boolean;
  isNavigation: boolean;
  overlay: HTMLElement;
}

export default function GlobalButtonLoadingHandler() {
  const pathname = usePathname();
  const activeButtonsRef = useRef<Set<ActiveButton>>(new Set());
  const lastClickedRef = useRef<{ element: HTMLElement; timestamp: number } | null>(null);

  // Stop animations when Next.js pathname changes (navigation complete)
  useEffect(() => {
    activeButtonsRef.current.forEach((btn) => {
      if (btn.isNavigation) {
        stopButtonAnimation(btn);
      }
    });
  }, [pathname]);

  const stopButtonAnimation = (btn: ActiveButton) => {
    btn.element.classList.remove('premium-loading-active');
    if (btn.element.contains(btn.overlay)) {
      btn.element.removeChild(btn.overlay);
    }
    activeButtonsRef.current.delete(btn);
  };

  const checkAndStopButton = (btn: ActiveButton) => {
    if (btn.minTimePassed && btn.pendingRequests === 0 && !btn.isNavigation) {
      stopButtonAnimation(btn);
    }
  };

  const triggerGlow = (element: HTMLElement) => {
    // Avoid double animation or triggering on disabled / opt-out elements
    if (
      element.classList.contains('premium-loading-active') ||
      (element as any).disabled ||
      element.hasAttribute('data-no-global-loader') ||
      element.getAttribute('aria-busy') === 'true'
    ) {
      return;
    }

    // Determine if it's a link or triggers navigation
    const isNavigation = 
      element.tagName === 'A' || 
      element.closest('a') !== null ||
      element.getAttribute('href') !== null ||
      element.closest('[href]') !== null;

    // Create premium border flow elements
    const overlay = document.createElement('span');
    overlay.className = 'premium-border-flow-overlay';
    
    const glow = document.createElement('span');
    glow.className = 'premium-border-flow-glow';
    overlay.appendChild(glow);

    element.classList.add('premium-loading-active');
    element.appendChild(overlay);

    const btnObj: ActiveButton = {
      element,
      startTime: Date.now(),
      pendingRequests: 0,
      minTimePassed: false,
      isNavigation,
      overlay,
    };

    activeButtonsRef.current.add(btnObj);

    // Track last clicked button to associate with incoming fetches/requests
    lastClickedRef.current = { element, timestamp: Date.now() };

    // Brief visual pulse without blocking responsive UI transitions
    setTimeout(() => {
      btnObj.minTimePassed = true;
      checkAndStopButton(btnObj);

      if (btnObj.isNavigation) {
        setTimeout(() => {
          if (activeButtonsRef.current.has(btnObj)) {
            stopButtonAnimation(btnObj);
          }
        }, 1200);
      }
    }, 120);
  };

  useEffect(() => {
    // Only apply loading border flow to explicit form submits or opt-in buttons
    // so tabs, IDE controls, modals, and links respond immediately with zero click stall.
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const interactiveEl = target?.closest('button, a, [role="button"]') as HTMLElement | null;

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

    // 2. Intercept form submits (e.g. Enter key submits)
    const handleSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      const submitBtn = e.submitter || form.querySelector('button[type="submit"]') as HTMLElement;
      if (submitBtn) {
        triggerGlow(submitBtn);
      }
    };

    document.addEventListener('click', handleClick, true);
    document.addEventListener('submit', handleSubmit, true);

    // 3. Patch window.fetch to associate requests with active buttons
    const originalFetch = window.fetch;
    window.fetch = async function (...args) {
      const lastClicked = lastClickedRef.current;
      let associatedBtn: ActiveButton | null = null;

      // If a fetch starts within 80ms of a button click, associate it
      if (lastClicked && Date.now() - lastClicked.timestamp < 80) {
        associatedBtn = Array.from(activeButtonsRef.current).find(
          (btn) => btn.element === lastClicked.element
        ) || null;
      }

      if (associatedBtn) {
        associatedBtn.pendingRequests++;
      }

      try {
        return await originalFetch.apply(this, args);
      } finally {
        if (associatedBtn) {
          associatedBtn.pendingRequests = Math.max(0, associatedBtn.pendingRequests - 1);
          checkAndStopButton(associatedBtn);
        }
      }
    };

    // 4. Patch XMLHttpRequest to capture XHR-based requests
    const originalSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      const lastClicked = lastClickedRef.current;
      let associatedBtn: ActiveButton | null = null;

      if (lastClicked && Date.now() - lastClicked.timestamp < 80) {
        associatedBtn = Array.from(activeButtonsRef.current).find(
          (btn) => btn.element === lastClicked.element
        ) || null;
      }

      if (associatedBtn) {
        associatedBtn.pendingRequests++;
        
        const handleResponse = () => {
          if (associatedBtn) {
            associatedBtn.pendingRequests = Math.max(0, associatedBtn.pendingRequests - 1);
            checkAndStopButton(associatedBtn);
          }
        };

        this.addEventListener('loadend', handleResponse);
      }

      return originalSend.call(this, body);
    };

    // 5. Intercept Next.js navigation push/replace state
    const originalPushState = window.history.pushState;
    window.history.pushState = function (...args) {
      originalPushState.apply(this, args);
      // Short delay to let state transition and stop any active navigation animations
      setTimeout(() => {
        activeButtonsRef.current.forEach((btn) => {
          if (btn.isNavigation) {
            stopButtonAnimation(btn);
          }
        });
      }, 100);
    };

    const originalReplaceState = window.history.replaceState;
    window.history.replaceState = function (...args) {
      originalReplaceState.apply(this, args);
      setTimeout(() => {
        activeButtonsRef.current.forEach((btn) => {
          if (btn.isNavigation) {
            stopButtonAnimation(btn);
          }
        });
      }, 100);
    };

    const handlePopState = () => {
      activeButtonsRef.current.forEach((btn) => {
        if (btn.isNavigation) {
          stopButtonAnimation(btn);
        }
      });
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
    };
  }, []);

  return null;
}
