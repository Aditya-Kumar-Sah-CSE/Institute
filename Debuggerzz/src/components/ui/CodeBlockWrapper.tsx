'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { Copy, Check } from 'lucide-react';

const LANGUAGE_DISPLAY_MAP: Record<string, string> = {
  cpp: 'C++',
  'c++': 'C++',
  c: 'C',
  java: 'Java',
  python: 'Python',
  py: 'Python',
  javascript: 'JavaScript',
  js: 'JavaScript',
  typescript: 'TypeScript',
  ts: 'TypeScript',
  go: 'Go',
  golang: 'Go',
  rust: 'Rust',
  rs: 'Rust',
  kotlin: 'Kotlin',
  kt: 'Kotlin',
  sql: 'SQL',
  html: 'HTML',
  css: 'CSS',
  bash: 'Bash',
  sh: 'Bash',
  json: 'JSON',
  text: 'Plain Text',
  plaintext: 'Plain Text',
};

export function normalizeCodeLanguage(lang: string): string {
  const clean = (lang || '').toLowerCase().trim();
  if (clean === 'c++' || clean === 'cpp') return 'cpp';
  if (clean === 'py') return 'python';
  if (clean === 'js') return 'javascript';
  if (clean === 'ts') return 'typescript';
  if (clean === 'rs') return 'rust';
  if (clean === 'kt') return 'kotlin';
  if (clean === 'plaintext' || clean === 'text') return 'text';
  return clean || 'text';
}

export function getDisplayCodeLanguage(lang: string): string {
  const clean = (lang || '').toLowerCase().trim();
  return LANGUAGE_DISPLAY_MAP[clean] || (lang ? lang.toUpperCase() : 'Code');
}

const LazySyntaxHighlighter = dynamic(() => import('./LazySyntaxHighlighter'), {
  ssr: false,
});

export function CodeBlockWrapper({
  language,
  code,
  margin = '1.25rem 0',
  extraActions,
}: {
  language: string;
  code: string;
  margin?: string;
  extraActions?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [highlightReady, setHighlightReady] = useState(false);

  React.useEffect(() => {
    const win = typeof window !== 'undefined' ? (window as any) : null;
    if (win && typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => setHighlightReady(true), { timeout: 350 });
      return () => win.cancelIdleCallback(id);
    }
    const timer = setTimeout(() => setHighlightReady(true), 60);
    return () => clearTimeout(timer);
  }, []);

  const handleCopy = () => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const normLang = normalizeCodeLanguage(language);
  const displayLang = getDisplayCodeLanguage(language);

  return (
    <div
      style={{
        margin,
        borderRadius: '8px',
        overflow: 'hidden',
        border: '1px solid var(--border, rgba(255, 255, 255, 0.12))',
        background: '#141414',
        boxShadow: 'var(--shadow-sm, 0 4px 16px rgba(0, 0, 0, 0.25))',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          padding: '6px 12px',
          background: 'rgba(255, 255, 255, 0.04)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          fontSize: '11px',
          fontWeight: 700,
          color: 'var(--text-muted, #94a3b8)',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            style={{
              display: 'inline-block',
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: 'var(--primary)',
            }}
          />
          <span style={{ textTransform: 'uppercase', letterSpacing: '0.5px', color: '#e2e8f0' }}>
            {displayLang}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {extraActions}
          <button
            type="button"
            onClick={handleCopy}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              background: copied ? 'rgba(34, 197, 94, 0.15)' : 'rgba(255, 255, 255, 0.06)',
              border: copied ? '1px solid rgba(34, 197, 94, 0.4)' : '1px solid rgba(255, 255, 255, 0.12)',
              color: copied ? '#4ade80' : '#cbd5e1',
              padding: '3px 9px',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            title="Copy code to clipboard"
            aria-label="Copy code"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      {highlightReady ? (
        <LazySyntaxHighlighter language={normLang} code={code} />
      ) : (
        <pre
          style={{
            margin: 0,
            padding: '12px 14px',
            background: 'transparent',
            color: '#e2e8f0',
            fontSize: '13px',
            fontFamily: "'Fira Code', 'Cascadia Code', 'JetBrains Mono', Consolas, monospace",
            lineHeight: '1.58',
            overflowX: 'auto',
          }}
        >
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

