'use client';

import React, { createContext, useContext, useState, useCallback, useRef, ReactNode } from 'react';
import { LivePageContext, ProblemContext, buildDefaultLiveContext } from '@/lib/ai/live-page-context';
import type { DOMActionResult, WhitelistedActionType } from '@/lib/ai/live-dom-executor';

export interface LivePageRuntimeBridge {
  getCurrentPageContext: () => LivePageContext;
  executeDOMActionOnPage: (
    actionType: WhitelistedActionType | string,
    query: string | number,
    valueToType?: string,
    elementIndex?: number
  ) => DOMActionResult;
  resetLiveContext: () => void;
}

interface LivePageContextValue {
  liveContext: LivePageContext;
  setLiveContext: (ctx: Partial<LivePageContext>) => void;
  resetLiveContext: () => void;
  getCurrentPageContext: () => LivePageContext;
  executeDOMActionOnPage: (
    actionType: WhitelistedActionType | string,
    query: string | number,
    valueToType?: string,
    elementIndex?: number
  ) => DOMActionResult;
  registerRuntimeBridge: (bridge: LivePageRuntimeBridge | null) => void;
  mergeProblemContext: (previous: ProblemContext | undefined, next: ProblemContext | undefined) => ProblemContext | undefined;
  replaceLiveContext: React.Dispatch<React.SetStateAction<LivePageContext>>;
}

const LivePageContextObj = createContext<LivePageContextValue | undefined>(undefined);

function getClientRoute(): string {
  if (typeof window === 'undefined') return '/dashboard';
  return `${window.location.pathname}${window.location.search || ''}` || '/dashboard';
}

export function LivePageContextProvider({ children }: { children: ReactNode }) {
  const [contextState, setContextState] = useState<LivePageContext>(() => buildDefaultLiveContext('/dashboard'));
  const bridgeRef = useRef<LivePageRuntimeBridge | null>(null);

  const mergeProblemContext = useCallback((previous: ProblemContext | undefined, next: ProblemContext | undefined) => {
    if (!previous) return next;
    if (!next) return previous;
    return {
      ...previous,
      ...next,
      title: next.title || previous.title,
      statement: next.statement || previous.statement,
      inputFormat: next.inputFormat || previous.inputFormat,
      outputFormat: next.outputFormat || previous.outputFormat,
      constraints: next.constraints || previous.constraints,
      examples: next.examples.length > 0 ? next.examples : previous.examples,
      explanation: next.explanation || previous.explanation,
      starterCode: next.starterCode || previous.starterCode,
      functionSignature: next.functionSignature || previous.functionSignature,
      supportedLanguages: next.supportedLanguages || previous.supportedLanguages,
      selectedLanguage: next.selectedLanguage || previous.selectedLanguage,
      editorContent: next.editorContent || previous.editorContent,
    };
  }, []);

  const setLiveContext = useCallback((newCtx: Partial<LivePageContext>) => {
    const route = newCtx.route || getClientRoute();
    setContextState(prev => ({
      ...prev,
      ...newCtx,
      problemContext: mergeProblemContext(prev.problemContext, newCtx.problemContext),
      route,
      timestamp: Date.now(),
    }));
  }, [mergeProblemContext]);

  const registerRuntimeBridge = useCallback((bridge: LivePageRuntimeBridge | null) => {
    bridgeRef.current = bridge;
  }, []);

  const resetLiveContext = useCallback(() => {
    bridgeRef.current?.resetLiveContext();
  }, []);

  const getCurrentPageContext = useCallback((): LivePageContext => {
    if (bridgeRef.current) {
      return bridgeRef.current.getCurrentPageContext();
    }
    return contextState;
  }, [contextState]);

  const executeDOMActionOnPage = useCallback((
    actionType: WhitelistedActionType | string,
    query: string | number,
    valueToType?: string,
    elementIndex?: number
  ): DOMActionResult => {
    if (bridgeRef.current) {
      return bridgeRef.current.executeDOMActionOnPage(actionType, query, valueToType, elementIndex);
    }
    return {
      success: false,
      actionType: String(actionType) as WhitelistedActionType,
      message: 'AI runtime is initializing. Please retry in a moment.',
    };
  }, []);

  return (
    <LivePageContextObj.Provider
      value={{
        liveContext: contextState,
        setLiveContext,
        resetLiveContext,
        getCurrentPageContext,
        executeDOMActionOnPage,
        registerRuntimeBridge,
        mergeProblemContext,
        replaceLiveContext: setContextState,
      }}
    >
      {children}
    </LivePageContextObj.Provider>
  );
}

export function useLivePageContext(): LivePageContextValue {
  const ctx = useContext(LivePageContextObj);
  if (!ctx) {
    const fallbackCtx = buildDefaultLiveContext('/dashboard');
    return {
      liveContext: fallbackCtx,
      setLiveContext: () => {},
      resetLiveContext: () => {},
      getCurrentPageContext: () => fallbackCtx,
      executeDOMActionOnPage: (actionType) => ({
        success: false,
        actionType: String(actionType) as WhitelistedActionType,
        message: 'LivePageContext not initialized.',
      }),
      registerRuntimeBridge: () => {},
      mergeProblemContext: (_prev, next) => next,
      replaceLiveContext: () => {},
    };
  }
  return ctx;
}
