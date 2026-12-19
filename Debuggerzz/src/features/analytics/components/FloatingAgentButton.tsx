'use client';

import React from 'react';
import SmartAgentLazyHost from '@/components/SmartAgentLazyHost';

/**
 * Legacy wrapper preserved for compatibility; mounts only the lazy AI runtime trigger host.
 */
export default function FloatingAgentButton() {
  return <SmartAgentLazyHost />;
}


