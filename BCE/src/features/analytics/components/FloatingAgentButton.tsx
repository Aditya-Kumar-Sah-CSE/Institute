'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSmartAgentSession } from '../context/SmartAgentSessionContext';

const DynamicSmartAgentDrawer = dynamic(() => import('./SmartAgentDrawer'), {
  ssr: false,
});

/**
 * Smart Agent Provider component:
 * Lazily downloads and mounts SmartAgentDrawer only once opened.
 */
export default function FloatingAgentButton() {
  const { isOpen } = useSmartAgentSession();
  const [hasOpened, setHasOpened] = useState(false);

  useEffect(() => {
    if (isOpen && !hasOpened) {
      setHasOpened(true);
    }
  }, [isOpen, hasOpened]);

  if (!hasOpened) return null;
  return <DynamicSmartAgentDrawer />;
}


