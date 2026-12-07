'use client';

import React from 'react';

export interface TabOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

interface TabsProps<T extends string> {
  items: TabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  className?: string;
}

export default function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = 'Filter options',
  className = '',
}: TabsProps<T>) {
  return (
    <div className={`ui-tabs ${className}`.trim()} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const isActive = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            suppressHydrationWarning
            onClick={() => onChange(item.id)}
            className={`ui-tab-btn ${isActive ? 'active' : ''}`.trim()}
          >
            {item.icon}
            <span>{item.label}</span>
            {typeof item.count === 'number' && <span className="ui-tab-count">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

