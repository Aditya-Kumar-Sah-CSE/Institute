'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Database, FileText, ArrowUpRight, Loader2 } from 'lucide-react';
import { ModuleErrorBoundary } from '@/components/shared/ModuleErrorBoundary';

const SQLEditor = dynamic(() => import('@/components/sql/SQLEditor'), {
  ssr: false,
  loading: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '24px', color: '#94a3b8' }}>
      <Loader2 size={16} className="animate-spin" /> Loading SQL Sandbox...
    </div>
  ),
});

const VoiceLatexEditor = dynamic(() => import('@/components/latex/VoiceLatexEditor'), {
  ssr: false,
  loading: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '24px', color: '#94a3b8' }}>
      <Loader2 size={16} className="animate-spin" /> Loading LaTeX & KaTeX Workspace...
    </div>
  ),
});

export default function UnifiedLabWorkspace({ initialTab = 'sql' }: { initialTab?: 'sql' | 'latex' }) {
  const [activeTab, setActiveTab] = useState<'sql' | 'latex'>(initialTab);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
      <div
        role="tablist"
        aria-label="SQL and LaTeX Lab Switcher"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          padding: '10px 14px',
          borderRadius: '12px',
          background: 'rgba(15, 23, 42, 0.72)',
          border: '1px solid rgba(148, 163, 184, 0.2)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sql'}
            onClick={() => setActiveTab('sql')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              border: activeTab === 'sql' ? '1px solid rgba(6, 182, 212, 0.6)' : '1px solid transparent',
              background: activeTab === 'sql' ? 'rgba(6, 182, 212, 0.16)' : 'transparent',
              color: activeTab === 'sql' ? '#22d3ee' : '#94a3b8',
            }}
          >
            <Database size={15} /> SQL Lab
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'latex'}
            onClick={() => setActiveTab('latex')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              border: activeTab === 'latex' ? '1px solid rgba(168, 85, 247, 0.6)' : '1px solid transparent',
              background: activeTab === 'latex' ? 'rgba(168, 85, 247, 0.16)' : 'transparent',
              color: activeTab === 'latex' ? '#c084fc' : '#94a3b8',
            }}
          >
            <FileText size={15} /> LaTeX &amp; PDF Lab
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px', color: '#94a3b8' }}>
          <Link href="/dashboard/sql-editor" style={{ color: '#38bdf8', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            Standalone SQL <ArrowUpRight size={13} />
          </Link>
          <Link href="/latex-editor" style={{ color: '#c084fc', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            Standalone LaTeX <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>

      <ModuleErrorBoundary title={activeTab === 'sql' ? 'SQL Lab' : 'LaTeX & PDF Lab'}>
        {activeTab === 'sql' ? <SQLEditor /> : <VoiceLatexEditor />}
      </ModuleErrorBoundary>
    </div>
  );
}

