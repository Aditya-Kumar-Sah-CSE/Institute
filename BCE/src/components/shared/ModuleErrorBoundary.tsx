'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ModuleErrorBoundaryProps {
  title: string;
  children: React.ReactNode;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ModuleErrorBoundary extends React.Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ModuleErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error inside workspace module.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            padding: '24px',
            borderRadius: '12px',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            background: 'rgba(127, 29, 29, 0.16)',
            color: '#fecaca',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
            <AlertTriangle size={18} />
            <span>{this.props.title} encountered a workspace error</span>
          </div>
          <p style={{ fontSize: '13px', opacity: 0.9, margin: 0 }}>{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            style={{
              alignSelf: 'flex-start',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '8px',
              background: 'rgba(255,255,255,0.1)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.2)',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={14} /> Retry Workspace
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

