'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Database, ArrowUpRight, Loader2 } from 'lucide-react';
import { ModuleErrorBoundary } from '@/components/shared/ModuleErrorBoundary';

const SQLEditor = dynamic(() => import('@/components/sql/SQLEditor'), {
  ssr: false,
  loading: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '24px', color: '#94a3b8' }}>
      <Loader2 size={16} className="animate-spin" /> Loading SQL Sandbox...
    </div>
  ),
});

export default function UnifiedLabWorkspace() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          padding: '10px 14px',
          borderRadius: '12px',
          background: 'var(--card)',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              border: '1px solid var(--primary)',
              background: 'var(--subtle-green)',
              color: 'var(--primary)',
            }}
          >
            <Database size={15} /> SQL Lab
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px', color: 'var(--muted-foreground)' }}>
          <Link href="/dashboard/sql-editor" style={{ color: 'var(--primary)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            Standalone SQL <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>

      <ModuleErrorBoundary title="SQL Lab">
        <SQLEditor />
      </ModuleErrorBoundary>
    </div>
  );
}

