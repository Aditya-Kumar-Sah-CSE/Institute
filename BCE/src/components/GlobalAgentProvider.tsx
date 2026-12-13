'use client';

import React from 'react';
import { LivePageContextProvider } from '@/features/analytics/context/LivePageContext';
import { SmartAgentShellProvider } from '@/features/analytics/context/SmartAgentShellContext';
import SmartAgentLazyHost from '@/components/SmartAgentLazyHost';

/**
 * Global lightweight Smart Agent launcher provider at root layout level.
 * Defers downloading @google/genai, DOM scanners, voice session engines, and cursor overlay until opened.
 */
export default function GlobalAgentProvider({ children }: { children: React.ReactNode }) {
  return (
    <LivePageContextProvider>
      <SmartAgentShellProvider>
        {children}
        <SmartAgentLazyHost />
      </SmartAgentShellProvider>
    </LivePageContextProvider>
  );
}
