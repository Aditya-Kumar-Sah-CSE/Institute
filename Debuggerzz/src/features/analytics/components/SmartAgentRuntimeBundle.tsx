'use client';

import React, { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useLivePageContext } from '@/features/analytics/context/LivePageContext';
import { extractLiveDOMContext, invalidateDOMCache, isScanningDOM } from '@/lib/ai/live-dom-reader';
import { executeLiveDOMAction, type DOMActionResult, type WhitelistedActionType } from '@/lib/ai/live-dom-executor';
import { SmartAgentSessionProvider, useSmartAgentSession } from '@/features/analytics/context/SmartAgentSessionContext';
import { useSmartAgentLauncher } from '@/features/analytics/context/SmartAgentShellContext';
import SmartAgentDrawer from '@/features/analytics/components/SmartAgentDrawer';
import AgentInteractionCursor from '@/features/analytics/components/AgentInteractionCursor';

function LivePageRuntimeActivator() {
  const pathname = usePathname();
  const { registerRuntimeBridge, mergeProblemContext, replaceLiveContext } = useLivePageContext();
  const fullRoute =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search || ''}` || pathname || '/dashboard'
      : pathname || '/dashboard';

  useEffect(() => {
    registerRuntimeBridge({
      resetLiveContext: () => {
        invalidateDOMCache();
        const fresh = extractLiveDOMContext(fullRoute, true);
        replaceLiveContext((prev) => ({
          ...fresh,
          problemContext: mergeProblemContext(prev.problemContext, fresh.problemContext),
        }));
      },
      getCurrentPageContext: () => {
        invalidateDOMCache();
        const fresh = extractLiveDOMContext(fullRoute, true);
        replaceLiveContext((prev) => ({
          ...fresh,
          problemContext: mergeProblemContext(prev.problemContext, fresh.problemContext),
        }));
        return fresh;
      },
      executeDOMActionOnPage: (
        actionType: WhitelistedActionType | string,
        query: string | number,
        valueToType?: string,
        elementIndex?: number
      ): DOMActionResult => {
        const res = executeLiveDOMAction(actionType, query, valueToType, elementIndex);
        setTimeout(() => {
          invalidateDOMCache();
          const fresh = extractLiveDOMContext(fullRoute, true);
          replaceLiveContext((prev) => ({
            ...fresh,
            problemContext: mergeProblemContext(prev.problemContext, fresh.problemContext),
          }));
        }, 150);
        return res;
      },
    });
    return () => registerRuntimeBridge(null);
  }, [fullRoute, mergeProblemContext, registerRuntimeBridge, replaceLiveContext]);

  useEffect(() => {
    invalidateDOMCache();
    const timer = setTimeout(() => {
      const freshCtx = extractLiveDOMContext(fullRoute, true);
      replaceLiveContext((prev) => ({
        ...freshCtx,
        problemContext: mergeProblemContext(prev.problemContext, freshCtx.problemContext),
      }));
    }, 100);
    return () => clearTimeout(timer);
  }, [fullRoute, mergeProblemContext, replaceLiveContext]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const observer = new MutationObserver((mutations) => {
      if (isScanningDOM) return;
      const isRelevant = mutations.some((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'data-agent-runtime-id') {
          return false;
        }
        const target = mutation.target as HTMLElement | null;
        if (!target) return false;
        return !target.closest('.smart-agent-drawer, .smart-mentor-drawer');
      });
      if (!isRelevant) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (isScanningDOM) return;
        invalidateDOMCache();
        const updatedCtx = extractLiveDOMContext(fullRoute, true);
        replaceLiveContext((prev) => ({
          ...updatedCtx,
          problemContext: mergeProblemContext(prev.problemContext, updatedCtx.problemContext),
        }));
      }, 150);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'disabled', 'aria-expanded', 'aria-hidden', 'aria-selected', 'role', 'data-agent-action', 'data-agent-label'],
    });
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }, [fullRoute, mergeProblemContext, replaceLiveContext]);

  return null;
}

function SmartAgentShellBridge() {
  const { isOpen: shellOpen, setIsOpen: setShellOpen, pendingPrompt, clearPendingPrompt } = useSmartAgentLauncher();
  const { isOpen: runtimeOpen, openDrawer, closeDrawer } = useSmartAgentSession();
  const prevShellOpenRef = useRef(shellOpen);
  const prevRuntimeOpenRef = useRef(runtimeOpen);
  const handledInitialPromptRef = useRef(false);

  useEffect(() => {
    if (!handledInitialPromptRef.current && shellOpen && pendingPrompt) {
      handledInitialPromptRef.current = true;
      openDrawer(pendingPrompt);
      clearPendingPrompt();
    }
  }, [shellOpen, pendingPrompt, openDrawer, clearPendingPrompt]);

  useEffect(() => {
    const shellChanged = prevShellOpenRef.current !== shellOpen;
    const runtimeChanged = prevRuntimeOpenRef.current !== runtimeOpen;

    if (shellChanged) {
      prevShellOpenRef.current = shellOpen;
      if (shellOpen) {
        openDrawer(pendingPrompt || undefined);
        if (pendingPrompt) clearPendingPrompt();
      } else if (runtimeOpen) {
        closeDrawer();
      }
      prevRuntimeOpenRef.current = shellOpen;
      return;
    }

    if (runtimeChanged) {
      prevRuntimeOpenRef.current = runtimeOpen;
      if (runtimeOpen !== shellOpen) {
        prevShellOpenRef.current = runtimeOpen;
        setShellOpen(runtimeOpen);
      }
    }
  }, [shellOpen, runtimeOpen, pendingPrompt, openDrawer, closeDrawer, clearPendingPrompt, setShellOpen]);

  return null;
}

export default function SmartAgentRuntimeBundle() {
  const { isOpen } = useSmartAgentLauncher();
  return (
    <SmartAgentSessionProvider initialOpen={isOpen}>
      <LivePageRuntimeActivator />
      <SmartAgentShellBridge />
      <SmartAgentDrawer />
      <AgentInteractionCursor />
    </SmartAgentSessionProvider>
  );
}
