'use client';

import React from 'react';
import Button from '@/components/ui/Button';
import { Bot } from 'lucide-react';
import { useSmartAgentLauncher } from '../context/SmartAgentShellContext';

interface OpenAgentPlanButtonProps {
  label?: string;
  prompt?: string;
}

export default function OpenAgentPlanButton({
  label = 'Talk to Debuggerzz AI about your learning plan →',
  prompt = 'Explain my personalized learning plan, why these topics are recommended, and what I should study today.'
}: OpenAgentPlanButtonProps) {
  const { openDrawer } = useSmartAgentLauncher();

  return (
    <Button 
      variant="primary" 
      size="sm" 
      onClick={() => openDrawer(prompt)}
      style={{ 
        gap: '6px', 
        whiteSpace: 'nowrap',
        background: 'var(--primary)',
        color: 'var(--primary-foreground)',
        border: 'none',
        fontWeight: 'bold',
        padding: '10px 16px'
      }}
    >
      <Bot size={16} /> {label}
    </Button>
  );
}
