'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

interface SmartAgentShellContextValue {
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pendingPrompt: string | null;
  openDrawer: (initialPrompt?: string) => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  clearPendingPrompt: () => void;
}

const SmartAgentShellContext = createContext<SmartAgentShellContextValue | undefined>(undefined);

function isBattleAiBlocked(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.battleAiLocked === '1';
}

export function SmartAgentShellProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const openDrawer = useCallback((initialPrompt?: string) => {
    if (isBattleAiBlocked()) {
      setIsOpen(false);
      return;
    }
    if (typeof initialPrompt === 'string' && initialPrompt.trim().length > 0) {
      setPendingPrompt(initialPrompt);
    }
    setIsOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggleDrawer = useCallback(() => {
    if (isBattleAiBlocked()) {
      setIsOpen(false);
      return;
    }
    setIsOpen((prev) => !prev);
  }, []);

  const clearPendingPrompt = useCallback(() => {
    setPendingPrompt(null);
  }, []);

  useEffect(() => {
    const handleToggle = () => toggleDrawer();
    const handleOpen = (ev: Event) => {
      const prompt = (ev as CustomEvent)?.detail?.prompt;
      openDrawer(typeof prompt === 'string' ? prompt : undefined);
    };
    const handleBattleAiLock = (ev: Event) => {
      const locked = Boolean((ev as CustomEvent)?.detail?.locked) || isBattleAiBlocked();
      if (locked) {
        setIsOpen(false);
      }
    };
    const handleRestrictedShortcut = (e: KeyboardEvent) => {
      if (!isBattleAiBlocked()) return;
      const key = e.key?.toLowerCase();
      if ((e.ctrlKey || e.metaKey || e.altKey) && (key === 'k' || key === 'a' || key === '.')) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
      }
    };

    window.addEventListener('toggleSmartAgentDrawer', handleToggle);
    window.addEventListener('openSmartAgentDrawer', handleOpen);
    window.addEventListener('bce:battle-ai-lock', handleBattleAiLock);
    window.addEventListener('keydown', handleRestrictedShortcut, true);
    return () => {
      window.removeEventListener('toggleSmartAgentDrawer', handleToggle);
      window.removeEventListener('openSmartAgentDrawer', handleOpen);
      window.removeEventListener('bce:battle-ai-lock', handleBattleAiLock);
      window.removeEventListener('keydown', handleRestrictedShortcut, true);
    };
  }, [openDrawer, toggleDrawer]);

  return (
    <SmartAgentShellContext.Provider
      value={{
        isOpen,
        setIsOpen,
        pendingPrompt,
        openDrawer,
        closeDrawer,
        toggleDrawer,
        clearPendingPrompt,
      }}
    >
      {children}
    </SmartAgentShellContext.Provider>
  );
}

export function useSmartAgentLauncher() {
  const ctx = useContext(SmartAgentShellContext);
  if (!ctx) {
    throw new Error('useSmartAgentLauncher must be used within SmartAgentShellProvider');
  }
  return ctx;
}

