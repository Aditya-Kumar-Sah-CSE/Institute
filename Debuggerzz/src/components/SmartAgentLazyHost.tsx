'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSmartAgentLauncher } from '@/features/analytics/context/SmartAgentShellContext';

const DynamicSmartAgentRuntimeBundle = dynamic(
  () => import('@/features/analytics/components/SmartAgentRuntimeBundle'),
  { ssr: false }
);

export default function SmartAgentLazyHost() {
  const { isOpen } = useSmartAgentLauncher();
  const [hasActivated, setHasActivated] = useState(false);

  useEffect(() => {
    if (isOpen && !hasActivated) {
      setHasActivated(true);
    }
  }, [isOpen, hasActivated]);

  if (!hasActivated) return null;
  return <DynamicSmartAgentRuntimeBundle />;
}

