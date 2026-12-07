'use client';

import React from 'react';

export type AlertVariant = 'neutral' | 'success' | 'warning' | 'destructive';

interface AlertProps {
  variant?: AlertVariant;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  role?: 'alert' | 'status';
}

export default function Alert({
  variant = 'neutral',
  icon,
  children,
  className = '',
  role = variant === 'destructive' ? 'alert' : 'status',
}: AlertProps) {
  return (
    <div className={`ui-alert ui-alert-${variant} ${className}`.trim()} role={role}>
      {icon && <span style={{ display: 'inline-flex', alignItems: 'center', marginTop: '2px', flexShrink: 0 }}>{icon}</span>}
      <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
    </div>
  );
}

