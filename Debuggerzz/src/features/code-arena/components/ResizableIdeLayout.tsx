'use client';

import { useState, useEffect, useRef } from 'react';
import { BookOpen, Code2, Play } from 'lucide-react';
import ProblemStatementRenderer, { ProblemData } from './ProblemStatementRenderer';
import CodeEditor from './CodeEditor';
import { useLivePageContext } from '@/features/analytics/context/LivePageContext';

export default function ResizableIdeLayout({ problemData }: { problemData: ProblemData }) {
  const [leftWidth, setLeftWidth] = useState(32); // default 32%
  const [isResizing, setIsResizing] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileTab, setMobileTab] = useState<'statement' | 'editor' | 'results'>('statement');
  const containerRef = useRef<HTMLDivElement>(null);
  const { setLiveContext } = useLivePageContext();

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 900);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    setLiveContext({
      route: `/code-arena/problems/${problemData.id}`,
      pageType: 'dsa_problem',
      pageTitle: problemData.title,
      loadState: 'ready',
      currentEntity: {
        type: 'problem',
        id: problemData.id,
        title: problemData.title,
        metadata: {
          difficulty: problemData.difficulty,
          topic: problemData.source_type || 'DSA'
        }
      },
      problemContext: {
        title: problemData.title,
        statement: problemData.statement || problemData.description || '',
        inputFormat: problemData.input_format || problemData.inputDescription || '',
        outputFormat: problemData.output_format || problemData.outputDescription || '',
        constraints: problemData.constraints || '',
        examples: (problemData.examples || problemData.samples || []).map(sample => ({
          input: sample.input || '',
          output: sample.output || sample.expected_output || '',
          explanation: sample.explanation || undefined
        })),
        explanation: problemData.explanation || '',
        starterCode: problemData.starterCode || undefined,
        functionSignature: typeof problemData.signature === 'string' ? problemData.signature : undefined,
        supportedLanguages: problemData.supported_languages || undefined
      },
      availableActions: ['submit_code', 'run_tests', 'search_youtube']
    });
  }, [problemData, setLiveContext]);

  useEffect(() => {
    const saved = localStorage.getItem('bce:ide-split-width');
    if (saved) {
      const parsed = parseFloat(saved);
      if (parsed >= 20 && parsed <= 80) {
        setLeftWidth(parsed);
      }
    }
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing || !containerRef.current || isMobile) return;
      const containerRect = containerRef.current.getBoundingClientRect();
      const newWidthPx = e.clientX - containerRect.left;
      const percentage = (newWidthPx / containerRect.width) * 100;
      if (percentage >= 20 && percentage <= 80) {
        setLeftWidth(percentage);
      }
    };

    const handleMouseUp = () => {
      if (isResizing) {
        setIsResizing(false);
        localStorage.setItem('bce:ide-split-width', leftWidth.toFixed(2));
      }
    };

    if (isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, leftWidth, isMobile]);

  return (
    <div 
      ref={containerRef}
      className={`code-arena-ide-layout resizable-ide ${isMobile ? 'is-mobile-view' : ''}`}
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        width: '100%',
        position: 'relative'
      }}
    >
      {/* Mobile Tab Switcher: Statement / Code Editor / Result (CSS-shown <= 900px) */}
      <div className="mobile-ide-tab-bar" role="tablist" aria-label="Arena panel switcher">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'statement'}
          className={`mobile-ide-tab-btn ${mobileTab === 'statement' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('statement')}
        >
          <BookOpen size={14} /> <span>Statement</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'editor'}
          className={`mobile-ide-tab-btn ${mobileTab === 'editor' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('editor')}
        >
          <Code2 size={14} /> <span>Editor</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'results'}
          className={`mobile-ide-tab-btn ${mobileTab === 'results' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('results')}
        >
          <Play size={14} /> <span>Result</span>
        </button>
      </div>

      {/* Left panel: Statement */}
      <section 
        className="code-statement-panel" 
        style={{ 
          width: isMobile ? '100%' : `${leftWidth}%`,
          minWidth: 0,
          display: isMobile && mobileTab !== 'statement' ? 'none' : 'block',
          height: isMobile ? 'auto' : '100%'
        }}
      >
        <ProblemStatementRenderer problem={problemData} />
      </section>

      {/* Resizer bar (Desktop Only) */}
      {!isMobile && (
        <div
          className="ide-resizer-bar"
          onMouseDown={handleMouseDown}
          style={{
            width: '8px',
            cursor: 'col-resize',
            background: isResizing ? 'var(--neon-cyan)' : 'transparent',
            borderLeft: '1px solid var(--glass-border)',
            borderRight: '1px solid var(--glass-border)',
            flexShrink: 0,
            zIndex: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            userSelect: 'none'
          }}
          title="Drag to resize panels"
        >
          <div style={{
            width: '2px',
            height: '24px',
            background: 'var(--text-muted)',
            borderRadius: '1px'
          }} />
        </div>
      )}

      {/* Right panel: Editor */}
      <div 
        className="code-editor-resizable-wrapper" 
        style={{ 
          width: isMobile ? '100%' : `${100 - leftWidth}%`,
          minWidth: 0,
          display: isMobile && mobileTab === 'statement' ? 'none' : 'flex',
          flexDirection: 'column',
          height: isMobile ? 'auto' : '100%',
          minHeight: isMobile ? '440px' : '0'
        }}
      >
        <CodeEditor
          key={problemData.id}
          problem={problemData}
          samples={problemData.samples as any}
          mobileTab={isMobile ? (mobileTab === 'results' ? 'results' : 'editor') : undefined}
          onMobileTabChange={isMobile ? (tab) => setMobileTab(tab) : undefined}
        />
      </div>
    </div>
  );
}
