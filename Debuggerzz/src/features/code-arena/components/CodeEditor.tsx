'use client';

import '@/lib/monacoInit';
import dynamic from 'next/dynamic';
import { useState, useEffect, useRef, Suspense } from 'react';
import { createPortal } from 'react-dom';
import {
  Play,
  Send,
  RotateCcw,
  Maximize2,
  Minimize2,
  Terminal,
  Trash2,
  Copy,
  CheckCircle2,
  LoaderCircle,
  X,
  Code2,
  Zap,
  SlidersHorizontal,
  ExternalLink,
  Clock,
  Trophy,
  ArrowRight,
  Award,
  Brain,
  MessageSquare,
  AlertTriangle,
  GitBranch,
  RefreshCw,
  WifiOff,
  PlayCircle,
} from 'lucide-react';
import ConsoleVideoPanel from './ConsoleVideoPanel';
import { useGitHubEditorSync } from '@/features/github/useGitHubEditorSync';
import { shouldConfirmEditorOverwrite } from '@/features/github/client-service';
import { useSmartAgentLauncher } from '@/features/analytics/context/SmartAgentShellContext';
import type { CodeLanguage, NormalizedExecutionResult } from '../types';
import { useRouter } from 'next/navigation';
import type { ProblemData } from './ProblemStatementRenderer';
import { saveDraft, getDraft } from '../storage/problemStorage';
import PlatformLinkIcons from './PlatformLinkIcons';
import { getProblemExternalLinks } from '../utils/externalLinks';
import './CodeArena.css';
import { registerMonacoIntelliSense, intelliSenseEditorOptions } from '../lib/monacoIntelliSense';
import { extractConstraintTestCase } from '../lib/smartCodeAnalyzer';

import {
  saveLocalStorageBackup,
  buildBackupKey,
  clearLocalStorageBackup,
  restoreBackupIfNewer,
  VersionTracker,
} from '../lib/saveManager';
import { practiceAndBattleClipboardProps, recordInternalCopy, isInternalPaste, showExternalPasteWarning } from '../lib/clipboardPolicy';
import { highlightErrorInMonaco } from '../lib/errorHighlighter';
import {
  canRunInClientJsWorker,
  runJsInClientWorker,
  runJsSampleTestsClient,
  validateClientSyntax,
} from '../lib/clientSampleRunner';

const CLIENT_AI_PROMPT_VERSION = 'v3';
const CLIENT_AI_CACHE_MAX = 60;
const AI_UNAVAILABLE_MESSAGE = 'AI analysis temporarily unavailable';

const AI_LOADING_MESSAGES = [
  'Analyzing code structure...',
  'Understanding algorithmic approach...',
  'Evaluating time and space complexity...',
  'Checking optimization opportunities...',
  'Preparing AI review...',
] as const;

export interface VerifiedAiAnalysis {
  algorithmicApproach?: string;
  analyzedTime?: string;
  timeExplanation?: string;
  analyzedSpace?: string;
  spaceExplanation?: string;
  optimizationSuggestions?: string[];
  edgeCasesAndBugs?: string[];
  codeQuality?: string[];
  overallRating?: number;
  ratingLabel?: string;
  keyLogic?: string[];
  optimizationTip?: string;
  isRealAi: true;
}

const clientAiAnalysisCache = new Map<string, VerifiedAiAnalysis>();

function isVerifiedAiResponse(data: any): data is { analysis: VerifiedAiAnalysis; source: 'real_ai' | 'cache' } {
  return Boolean(
    data &&
    (data.source === 'real_ai' || data.source === 'cache') &&
    data.analysis &&
    data.analysis.isRealAi === true &&
    typeof data.analysis === 'object'
  );
}

async function computeClientAnalysisKey(problemKey: string, language: string, code: string): Promise<string> {
  const payload = `${CLIENT_AI_PROMPT_VERSION}\0${problemKey}\0${language.toLowerCase()}\0${code.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      return hex;
    } catch {
      // Fallback below
    }
  }
  // FNV-1a 64-bit fallback for non-secure contexts
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const c = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}:${payload.length}`;
}

function setClientAiCache(key: string, analysis: VerifiedAiAnalysis): void {
  if (clientAiAnalysisCache.has(key)) {
    clientAiAnalysisCache.delete(key);
  } else if (clientAiAnalysisCache.size >= CLIENT_AI_CACHE_MAX) {
    const oldest = clientAiAnalysisCache.keys().next().value;
    if (oldest !== undefined) clientAiAnalysisCache.delete(oldest);
  }
  clientAiAnalysisCache.set(key, analysis);
}

function useRotatingAiStatus(active: boolean): string {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    if (!active) {
      setIdx(0);
      return;
    }
    const id = window.setInterval(() => {
      setIdx((prev) => (prev + 1) % AI_LOADING_MESSAGES.length);
    }, 1800);
    return () => window.clearInterval(id);
  }, [active]);
  return AI_LOADING_MESSAGES[idx];
}

function AiAnalysisLoadingView({ compact = false }: { compact?: boolean }) {
  const statusMessage = useRotatingAiStatus(true);
  const widths = compact ? ['78%', '56%', '88%'] : ['62%', '84%', '48%', '76%', '58%'];

  return (
    <div className={`ai-loading-card${compact ? ' is-compact' : ''}`} role="status" aria-live="polite">
      <div className="ai-scan-bar-track" aria-hidden="true">
        <div className="ai-scan-bar-fill" />
      </div>
      <div className="ai-code-skeleton" aria-hidden="true">
        <div className="ai-code-scan-beam" />
        {widths.map((w, i) => (
          <div
            key={i}
            className={`ai-code-line${i === 1 || i === 3 ? ' is-accent' : ''}`}
            style={{ width: w }}
          />
        ))}
      </div>
      <div className="ai-status-row">
        <span className="ai-status-dot" aria-hidden="true" />
        <span key={statusMessage} className="ai-status-text">
          {statusMessage}
        </span>
      </div>
    </div>
  );
}

function AiAnalysisErrorView({
  message,
  onRetry,
  disabled,
}: {
  message: string;
  onRetry: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="ai-error-card" role="alert">
      <span className="ai-error-text">
        <AlertTriangle size={14} aria-hidden="true" />
        {message}
      </span>
      <button type="button" className="ai-retry-btn" onClick={onRetry} disabled={disabled}>
        Retry
      </button>
    </div>
  );
}

function AiAnalysisResultView({
  analysis,
  compact = false,
}: {
  analysis: VerifiedAiAnalysis;
  compact?: boolean;
}) {
  const optimizationItems =
    analysis.optimizationSuggestions && analysis.optimizationSuggestions.length > 0
      ? analysis.optimizationSuggestions
      : analysis.optimizationTip
      ? [analysis.optimizationTip]
      : [];

  const approachText = analysis.algorithmicApproach;
  const fallbackLogic =
    !approachText && analysis.keyLogic && analysis.keyLogic.length > 0 ? analysis.keyLogic : [];

  return (
    <div className="ai-result-stack">
      {/* Algorithmic Approach */}
      {(approachText || fallbackLogic.length > 0) && (
        <div className="ai-section-card is-highlight">
          <div className="ai-section-title">
            <Brain size={11} /> Algorithmic Approach
          </div>
          {approachText ? (
            <p className="ai-section-body">{approachText}</p>
          ) : (
            <ul className="ai-bullet-list">
              {fallbackLogic.map((item, idx) => (
                <li key={idx} className="ai-bullet-item">
                  <span className="ai-bullet-dot">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Time & Space Complexity with reasoning */}
      {(analysis.analyzedTime || analysis.analyzedSpace || analysis.timeExplanation || analysis.spaceExplanation) && (
        <div className="ai-complexity-grid">
          {(analysis.analyzedTime || analysis.timeExplanation) && (
            <div className="ai-complexity-card">
              <div className="ai-complexity-label">Time Complexity</div>
              {analysis.analyzedTime && (
                <div className="ai-complexity-value">{analysis.analyzedTime}</div>
              )}
              {analysis.timeExplanation && (
                <div className="ai-complexity-reason">{analysis.timeExplanation}</div>
              )}
            </div>
          )}
          {(analysis.analyzedSpace || analysis.spaceExplanation) && (
            <div className="ai-complexity-card">
              <div className="ai-complexity-label">Space Complexity</div>
              {analysis.analyzedSpace && (
                <div className="ai-complexity-value">{analysis.analyzedSpace}</div>
              )}
              {analysis.spaceExplanation && (
                <div className="ai-complexity-reason">{analysis.spaceExplanation}</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Optimization Suggestions */}
      {optimizationItems.length > 0 && (
        <div className="ai-section-card">
          <div className="ai-section-title">
            <Zap size={11} /> Optimization Suggestions
          </div>
          <ul className="ai-bullet-list">
            {(compact ? optimizationItems.slice(0, 2) : optimizationItems).map((item, idx) => (
              <li key={idx} className="ai-bullet-item">
                <span className="ai-bullet-dot">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Potential Bugs & Edge Cases (framed strictly as review notes, never claimed as verified) */}
      {!compact && analysis.edgeCasesAndBugs && analysis.edgeCasesAndBugs.length > 0 && (
        <div className="ai-section-card">
          <div className="ai-section-title">
            <AlertTriangle size={11} /> Potential Bugs &amp; Edge Cases
          </div>
          <ul className="ai-bullet-list">
            {analysis.edgeCasesAndBugs.map((item, idx) => (
              <li key={idx} className="ai-bullet-item">
                <span className="ai-bullet-dot">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Code Quality Observations */}
      {!compact && analysis.codeQuality && analysis.codeQuality.length > 0 && (
        <div className="ai-section-card">
          <div className="ai-section-title">
            <Code2 size={11} /> Code Quality Observations
          </div>
          <ul className="ai-bullet-list">
            {analysis.codeQuality.map((item, idx) => (
              <li key={idx} className="ai-bullet-item">
                <span className="ai-bullet-dot">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}


const Editor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: () => <div className="code-editor-loading">Loading IDE workspace editor…</div>,
});

const languageMap: Record<CodeLanguage, string> = {
  cpp17: 'cpp',
  c: 'c',
  java: 'java',
  python: 'python',
  javascript: 'javascript',
  html: 'html',
};

const starters: Record<CodeLanguage, string> = {
  cpp17: '#include <iostream>\nusing namespace std;\n\nint main() {\n    ios_base::sync_with_stdio(false);\n    cin.tie(NULL);\n    // Write your solution here\n    return 0;\n}',
  c: '#include <stdio.h>\n\nint main(void) {\n    // Write your solution here\n    return 0;\n}',
  java: 'import java.util.Scanner;\n\nclass Main {\n    public static void main(String[] args) {\n        // Write your solution here\n    }\n}',
  python: 'def solve():\n    # Write your solution here\n    pass\n\nif __name__ == "__main__":\n    solve()\n',
  javascript: "'use strict';\n\nfunction solve() {\n    // Write your solution here\n}\n\nsolve();\n",
  html: '<!-- Write your HTML/CSS/React code here -->',
};

type ConsoleTab = 'output' | 'error' | 'input' | 'tests' | 'video';

interface CodeAnalysisProps {
  runtimeMs?: number;
  memoryMb?: number;
  language?: string;
  passedTests?: number;
  totalTests?: number;
  xpAwarded?: number;
  solveTimeSeconds?: number;
  code?: string;
  problemTitle?: string;
  problemId?: string;
  layout?: 'vertical' | 'split';
  headerSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
  onCrossQuestionAgent?: (question?: string, analysis?: VerifiedAiAnalysis | null) => void;
}

function CodeAnalysisRatingSection({
  runtimeMs,
  memoryMb,
  language = 'cpp',
  passedTests,
  totalTests,
  xpAwarded = 5,
  solveTimeSeconds = 0,
  code = '',
  problemTitle,
  problemId,
  layout = 'vertical',
  headerSlot,
  footerSlot,
  onCrossQuestionAgent,
}: CodeAnalysisProps) {
  const [analysis, setAnalysis] = useState<VerifiedAiAnalysis | null>(null);
  const [isAiLoading, setIsAiLoading] = useState<boolean>(false);
  const [aiStatus, setAiStatus] = useState<'idle' | 'loading' | 'real_ai' | 'cached' | 'error'>('idle');
  const [aiError, setAiError] = useState<string | null>(null);
  const [crossQuestion, setCrossQuestion] = useState<string>('');
  const [crossAnswer, setCrossAnswer] = useState<string | null>(null);
  const [crossError, setCrossError] = useState<string | null>(null);
  const [isCrossLoading, setIsCrossLoading] = useState<boolean>(false);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiInFlightRef = useRef<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const crossInFlightRef = useRef<boolean>(false);

  const isRealAi = Boolean(analysis && (aiStatus === 'real_ai' || aiStatus === 'cached'));
  const hasRuntime = typeof runtimeMs === 'number' && Number.isFinite(runtimeMs) && runtimeMs >= 0;
  const hasMemory = typeof memoryMb === 'number' && Number.isFinite(memoryMb) && memoryMb >= 0;
  const hasTestCounts =
    typeof passedTests === 'number' &&
    Number.isFinite(passedTests) &&
    typeof totalTests === 'number' &&
    Number.isFinite(totalTests) &&
    totalTests > 0;

  // Reset AI state when code/language/problem changes; cancel any pending request. Never auto-call AI.
  useEffect(() => {
    requestSeqRef.current += 1;
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    aiInFlightRef.current = false;
    setAnalysis(null);
    setIsAiLoading(false);
    setAiError(null);
    setAiStatus('idle');
    setCrossAnswer(null);
    setCrossError(null);

    return () => {
      requestSeqRef.current += 1;
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
        aiAbortRef.current = null;
      }
    };
  }, [code, language, problemId, problemTitle]);

  const handleRequestAiAnalysis = async () => {
    if (!code.trim() || aiInFlightRef.current) return;
    aiInFlightRef.current = true;
    const seq = ++requestSeqRef.current;
    setIsAiLoading(true);
    setAiError(null);
    setAiStatus('loading');

    const controller = new AbortController();
    aiAbortRef.current = controller;

    try {
      const cacheKey = await computeClientAnalysisKey(String(problemId || problemTitle || 'problem'), language, code);
      if (seq !== requestSeqRef.current) return;
      const cached = clientAiAnalysisCache.get(cacheKey);
      if (cached) {
        setAnalysis(cached);
        setAiStatus('cached');
        return;
      }

      const payload: Record<string, unknown> = {
        problemId,
        problemTitle,
        language,
        code,
      };
      if (hasRuntime) payload.runtimeMs = runtimeMs;
      if (hasMemory) payload.memoryMb = memoryMb;
      if (hasTestCounts) {
        payload.passedTests = passedTests;
        payload.totalTests = totalTests;
      }

      const res = await fetch('/api/coding/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (seq !== requestSeqRef.current) return;

      if (!res.ok || !isVerifiedAiResponse(data)) {
        setAnalysis(null);
        setAiError(AI_UNAVAILABLE_MESSAGE);
        setAiStatus('error');
        return;
      }

      setClientAiCache(cacheKey, data.analysis);
      setAnalysis(data.analysis);
      setAiStatus(data.source === 'cache' ? 'cached' : 'real_ai');
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== requestSeqRef.current) return;
      setAnalysis(null);
      setAiError(AI_UNAVAILABLE_MESSAGE);
      setAiStatus('error');
    } finally {
      if (seq === requestSeqRef.current) {
        aiInFlightRef.current = false;
        aiAbortRef.current = null;
        setIsAiLoading(false);
      }
    }
  };

  const handleInlineCrossQuestion = async (promptText?: string) => {
    const q = (promptText ?? crossQuestion).trim();
    if (!q || isCrossLoading || crossInFlightRef.current) return;
    crossInFlightRef.current = true;
    setCrossQuestion(q);
    setCrossError(null);
    setIsCrossLoading(true);
    try {
      const payload: Record<string, unknown> = {
        problemId,
        problemTitle,
        language,
        code,
        followUpQuestion: q,
      };
      if (hasRuntime) payload.runtimeMs = runtimeMs;
      if (hasMemory) payload.memoryMb = memoryMb;
      if (hasTestCounts) {
        payload.passedTests = passedTests;
        payload.totalTests = totalTests;
      }
      if (analysis) payload.previousAnalysis = analysis;

      const res = await fetch('/api/coding/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.answer || data.source !== 'real_ai') {
        setCrossAnswer(null);
        setCrossError(AI_UNAVAILABLE_MESSAGE);
        return;
      }
      setCrossAnswer(data.answer);
    } catch {
      setCrossAnswer(null);
      setCrossError(AI_UNAVAILABLE_MESSAGE);
    } finally {
      crossInFlightRef.current = false;
      setIsCrossLoading(false);
    }
  };

  // Only offer complexity quick prompts after real AI analysis actually returned those values
  const quickPrompts: string[] = [];
  if (isRealAi && analysis?.analyzedTime) quickPrompts.push(`Why is TC ${analysis.analyzedTime}?`);
  if (isRealAi && analysis?.analyzedSpace) quickPrompts.push(`Can SC ${analysis.analyzedSpace} be optimized?`);

  const aiHeaderActions = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
      {isRealAi && analysis?.overallRating !== undefined && (
        <span className="ai-rating-chip">
          AI Rating: {analysis.overallRating}/10{analysis.ratingLabel ? ` • ${analysis.ratingLabel}` : ''}
        </span>
      )}
      {aiStatus === 'cached' && (
        <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '4px', background: 'var(--subtle-green)', color: 'var(--primary)', border: '1px solid var(--border)' }}>
          Cached ✓
        </span>
      )}
      {aiStatus === 'real_ai' && (
        <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '4px', background: 'var(--subtle-green)', color: 'var(--primary)', border: '1px solid var(--border)' }}>
          AI Analyzed
        </span>
      )}
      <button
        type="button"
        onClick={handleRequestAiAnalysis}
        disabled={isAiLoading || !code.trim()}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          fontSize: '10.5px',
          fontWeight: 700,
          padding: '4px 10px',
          borderRadius: '6px',
          background: isRealAi ? 'var(--secondary)' : 'var(--primary)',
          color: isRealAi ? 'var(--foreground)' : 'var(--primary-foreground)',
          border: isRealAi ? '1px solid var(--border)' : 'none',
          cursor: isAiLoading || !code.trim() ? 'not-allowed' : 'pointer',
          opacity: isAiLoading || !code.trim() ? 0.65 : 1,
        }}
      >
        {isAiLoading ? <LoaderCircle size={11} className="animate-spin" /> : <Brain size={11} />}
        {isAiLoading ? 'Analyzing...' : aiStatus === 'error' ? 'Retry AI Analysis' : 'AI Analysis'}
      </button>
    </div>
  );

  const aiBodyContent = (
    <>
      {aiStatus === 'idle' && (
        <div className="ai-idle-state">
          <span className="ai-idle-icon" aria-hidden="true">
            <Brain size={20} />
          </span>
          <p className="ai-idle-title">Ready to analyze your solution with AI</p>
          <p className="ai-idle-sub">
            Click <strong>AI Analysis</strong> to review your actual {language} code for approach, time &amp; space complexity, optimizations, and potential edge cases.
          </p>
        </div>
      )}

      {aiStatus === 'loading' && <AiAnalysisLoadingView />}

      {aiStatus === 'error' && (
        <AiAnalysisErrorView
          message={aiError || AI_UNAVAILABLE_MESSAGE}
          onRetry={handleRequestAiAnalysis}
          disabled={isAiLoading || !code.trim()}
        />
      )}

      {isRealAi && analysis && <AiAnalysisResultView analysis={analysis} />}
    </>
  );

  const hasExecutionCard = hasTestCounts || hasRuntime || hasMemory;

  if (layout === 'split') {
    return (
      <div className="celebration-two-col-grid">
        {/* LEFT COLUMN: Header + XP + Factual Judge Execution Summary + Nav */}
        <div className="celebration-col-left">
          {headerSlot}

          {/* Compact XP Banner */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--subtle-green)',
            border: '1px solid var(--primary)',
            borderRadius: '10px',
            padding: '8px 12px',
            color: 'var(--foreground)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                background: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                <Zap size={15} style={{ color: 'var(--primary-foreground)', fill: 'var(--primary-foreground)' }} />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '12px', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  +{xpAwarded} XP Earned!
                  {solveTimeSeconds > 0 && (
                    <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', fontWeight: 600 }}>
                      • ⏱️ {Math.floor(solveTimeSeconds / 60)}m {solveTimeSeconds % 60}s
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--muted-foreground)' }}>
                  Credited to Debuggerzz XP &amp; Level{hasTestCounts ? ` • ${passedTests}/${totalTests} passed` : ''}
                </div>
              </div>
            </div>
            <span style={{ fontSize: '10.5px', fontWeight: 800, background: 'var(--primary)', padding: '3px 8px', borderRadius: '6px', color: 'var(--primary-foreground)', flexShrink: 0 }}>
              SOLVED ✓
            </span>
          </div>

          {/* Factual Submission Execution Summary (only real Judge0 values; never fabricated AI scores or percentiles) */}
          {hasExecutionCard && (
            <div style={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <div style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 700, letterSpacing: '0.4px' }}>
                Submission Execution Summary
              </div>
              <div className="ai-execution-grid">
                {hasTestCounts && (
                  <div className="ai-execution-stat">
                    <div className="ai-execution-stat-label">Test Cases</div>
                    <div className="ai-execution-stat-val is-primary">{passedTests} / {totalTests}</div>
                  </div>
                )}
                {hasRuntime && (
                  <div className="ai-execution-stat">
                    <div className="ai-execution-stat-label">Judge Runtime</div>
                    <div className="ai-execution-stat-val is-primary">{runtimeMs} ms</div>
                  </div>
                )}
                {hasMemory && (
                  <div className="ai-execution-stat">
                    <div className="ai-execution-stat-label">Judge Memory</div>
                    <div className="ai-execution-stat-val">{memoryMb.toFixed(1)} MB</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {footerSlot && <div style={{ marginTop: 'auto' }}>{footerSlot}</div>}
        </div>

        {/* RIGHT COLUMN: On-Demand Real AI Code Analysis + Cross Question with Agent */}
        <div className="celebration-col-right" style={{
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          padding: '14px',
        }}>
          {/* Right Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid var(--border)', paddingBottom: '8px', paddingRight: '32px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Brain size={15} style={{ color: 'var(--primary)' }} />
              <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--foreground)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                AI Code Analysis
              </span>
            </div>
            {aiHeaderActions}
          </div>

          {aiBodyContent}

          {/* RIGHT BOTTOM: Cross Question with Agent */}
          <div style={{
            marginTop: 'auto',
            background: 'var(--subtle-green)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--foreground)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <MessageSquare size={13} style={{ color: 'var(--primary)' }} /> Cross Question with Agent
              </span>
              {quickPrompts.length > 0 && (
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                  {quickPrompts.map((qp, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleInlineCrossQuestion(qp)}
                      style={{
                        fontSize: '9.5px',
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        background: 'var(--card)',
                        border: '1px solid var(--border)',
                        color: 'var(--foreground)',
                        cursor: 'pointer',
                      }}
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {crossError && (
              <div className="ai-error-card" role="alert" style={{ padding: '7px 10px' }}>
                <span className="ai-error-text" style={{ fontSize: '11px' }}>
                  <AlertTriangle size={12} aria-hidden="true" />
                  {crossError}
                </span>
              </div>
            )}

            {crossAnswer && (
              <div style={{
                background: 'var(--card)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '7px 10px',
                fontSize: '11px',
                color: 'var(--foreground)',
                lineHeight: 1.45,
                maxHeight: '110px',
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
              }}>
                {crossAnswer}
              </div>
            )}

            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="text"
                value={crossQuestion}
                onChange={(e) => setCrossQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleInlineCrossQuestion();
                  }
                }}
                placeholder="Ask AI follow-up about your solution..."
                style={{
                  flex: '1 1 160px',
                  minWidth: 0,
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: 'var(--card)',
                  border: '1px solid var(--border)',
                  color: 'var(--foreground)',
                  fontSize: '11.5px',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={() => handleInlineCrossQuestion()}
                disabled={isCrossLoading || !crossQuestion.trim()}
                style={{
                  padding: '7px 11px',
                  borderRadius: '8px',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--foreground)',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: isCrossLoading || !crossQuestion.trim() ? 'not-allowed' : 'pointer',
                  opacity: isCrossLoading || !crossQuestion.trim() ? 0.6 : 1,
                  flexShrink: 0,
                }}
              >
                {isCrossLoading ? '...' : 'Ask'}
              </button>
              <button
                type="button"
                onClick={() => onCrossQuestionAgent?.(crossQuestion, analysis)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  background: 'var(--primary)',
                  border: 'none',
                  color: 'var(--primary-foreground)',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <MessageSquare size={13} /> Cross Question with Agent <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '10px' }}>
      {/* XP Reward Banner */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        background: 'var(--subtle-green)',
        border: '1px solid var(--primary)',
        borderRadius: '10px',
        padding: '10px 14px',
        color: 'var(--foreground)',
        boxShadow: 'var(--shadow-sm)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            background: 'var(--primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Zap size={18} style={{ color: 'var(--primary-foreground)', fill: 'var(--primary-foreground)' }} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              +{xpAwarded} XP Earned!
              {solveTimeSeconds > 0 && (
                <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', fontWeight: 600 }}>
                  • ⏱️ {Math.floor(solveTimeSeconds / 60)}m {solveTimeSeconds % 60}s
                </span>
              )}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--muted-foreground)' }}>
              Problem solved! Credited to your Debuggerzz profile XP &amp; Level.
            </div>
          </div>
        </div>
        <span style={{ fontSize: '11px', fontWeight: 800, background: 'var(--primary)', padding: '4px 10px', borderRadius: '6px', color: 'var(--primary-foreground)' }}>
          SOLVED ✓
        </span>
      </div>

      {/* Factual Execution Summary + On-Demand Real AI Analysis Card */}
      <div style={{
        background: 'var(--card)',
        border: '1px solid var(--border)',
        borderRadius: '12px',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        boxShadow: 'var(--shadow-card)'
      }}>
        {hasExecutionCard && (
          <div className="ai-execution-grid">
            {hasTestCounts && (
              <div className="ai-execution-stat">
                <div className="ai-execution-stat-label">Test Cases</div>
                <div className="ai-execution-stat-val is-primary">{passedTests} / {totalTests}</div>
              </div>
            )}
            {hasRuntime && (
              <div className="ai-execution-stat">
                <div className="ai-execution-stat-label">Judge Runtime</div>
                <div className="ai-execution-stat-val is-primary">{runtimeMs} ms</div>
              </div>
            )}
            {hasMemory && (
              <div className="ai-execution-stat">
                <div className="ai-execution-stat-label">Judge Memory</div>
                <div className="ai-execution-stat-val">{memoryMb.toFixed(1)} MB</div>
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Brain size={14} style={{ color: 'var(--primary)' }} />
            <span style={{ fontSize: '11.5px', textTransform: 'uppercase', color: 'var(--foreground)', fontWeight: 800, letterSpacing: '0.4px' }}>
              AI Code Analysis
            </span>
          </div>
          {aiHeaderActions}
        </div>

        {aiBodyContent}
      </div>
    </div>
  );
}

export default function CodeEditor({
  problem,
  samples = [],
  mobileTab,
  onMobileTabChange,
}: {
  problem: ProblemData;
  samples?: { input: string; expected_output: string; sample_name?: string | null }[];
  mobileTab?: 'editor' | 'results';
  onMobileTabChange?: (tab: 'editor' | 'results') => void;
}) {
  const problemId = problem.id;
  const isLocalProblem = String(problemId || '').startsWith('local-');
  const supportedLanguages = (problem.supported_languages || ['cpp17', 'c', 'java', 'python', 'javascript']) as CodeLanguage[];

  const router = useRouter();
  const smartAgentSession = useSmartAgentLauncher();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'Saved' | 'Saving...' | 'Unsaved changes' | 'Save failed'>('Saved');
  
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const backupTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedCodeRef = useRef<string>('');
  const lastSavedLangRef = useRef<string>('');
  const lastSavedTimeRef = useRef<number>(0);
  const versionTrackerRef = useRef(new VersionTracker());

  const [language, setLanguage] = useState<CodeLanguage>(supportedLanguages[0] || 'cpp17');
  const [code, setCode] = useState(() => {
    const firstLang = supportedLanguages[0] || 'cpp17';
    if (problem.starterCode && typeof problem.starterCode === 'object') {
      const customCode = (problem.starterCode as Record<string, string>)[firstLang];
      if (customCode) return customCode;
    }
    return starters[firstLang] || starters.cpp17;
  });

  const codeRef = useRef<string>(code);
  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  const githubSync = useGitHubEditorSync({
    userId: currentUserId,
    problemId,
    problemSlug: problem.slug,
    problemTitle: problem.title,
    language,
    sheetSlug: null,
    isLocalProblem,
  });

  const [customInput, setCustomInput] = useState(samples[0]?.input || '');
  const [isFullscreen, setIsFullscreen] = useState(false); // Do not open fullscreen by default
  const [activeTab, setActiveTab] = useState<ConsoleTab>('output');
  const [activeRightTab, setActiveRightTab] = useState<'split' | 'editor' | 'results'>(mobileTab || 'split');
  const [battleAiLocked, setBattleAiLocked] = useState(false);

  // Sync with existing competitive battle lock so video explanations stay hidden during active battles.
  useEffect(() => {
    if (typeof document !== 'undefined') {
      setBattleAiLocked(document.documentElement.dataset.battleAiLocked === '1');
    }
    const handleAiLock = (ev: Event) => {
      const locked = Boolean((ev as CustomEvent)?.detail?.locked);
      setBattleAiLocked(locked);
      if (locked) {
        setActiveTab((prev) => (prev === 'video' ? 'output' : prev));
      }
    };
    window.addEventListener('bce:battle-ai-lock', handleAiLock);
    return () => window.removeEventListener('bce:battle-ai-lock', handleAiLock);
  }, []);

  useEffect(() => {
    if (mobileTab) {
      setActiveRightTab(mobileTab);
      if (mobileTab === 'editor') {
        setTimeout(() => editorRef.current?.layout(), 50);
      }
    }
  }, [mobileTab]);

  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [execResult, setExecResult] = useState<NormalizedExecutionResult | null>(null);
  const [submissionResult, setSubmissionResult] = useState<any | null>(null);
  const [showCFModal, setShowCFModal] = useState(false);
  const [showLCModal, setShowLCModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [lastSolveTime, setLastSolveTime] = useState<number>(0);
  const sessionStartTimeRef = useRef<number>(Date.now());

  const problemDifficulty = ((problem.difficulty || 'EASY') as string).toUpperCase();
  const defaultProblemXp = problemDifficulty === 'HARD' ? 20 : problemDifficulty === 'MEDIUM' ? 10 : 5;

  // Lock body scroll when celebration popup is visible to prevent window scrollbar
  useEffect(() => {
    if (showSuccessModal) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [showSuccessModal]);

  // On-demand AI Analysis state (ZERO automatic AI calls on load, typing, or submit)
  const [toolbarAiResult, setToolbarAiResult] = useState<VerifiedAiAnalysis | null>(null);
  const [toolbarAiStatus, setToolbarAiStatus] = useState<'idle' | 'loading' | 'real_ai' | 'cached' | 'error'>('idle');
  const [toolbarAiError, setToolbarAiError] = useState<string | null>(null);
  const [showToolbarAiModal, setShowToolbarAiModal] = useState(false);
  const toolbarAiAbortRef = useRef<AbortController | null>(null);
  const toolbarAiInFlightRef = useRef<boolean>(false);
  const toolbarAiSeqRef = useRef<number>(0);

  // Cancel pending on-demand AI request when code/language/problem changes
  useEffect(() => {
    toolbarAiSeqRef.current += 1;
    if (toolbarAiAbortRef.current) {
      toolbarAiAbortRef.current.abort();
      toolbarAiAbortRef.current = null;
    }
    toolbarAiInFlightRef.current = false;
    setToolbarAiResult(null);
    setToolbarAiStatus('idle');
    setToolbarAiError(null);
  }, [code, language, problemId]);

  const handleToolbarAiAnalysis = async () => {
    if (!code.trim() || toolbarAiInFlightRef.current) return;
    setShowToolbarAiModal(true);
    toolbarAiInFlightRef.current = true;
    const seq = ++toolbarAiSeqRef.current;
    setToolbarAiStatus('loading');
    setToolbarAiError(null);

    const controller = new AbortController();
    toolbarAiAbortRef.current = controller;

    try {
      const cacheKey = await computeClientAnalysisKey(String(problemId || problem.title), language, code);
      if (seq !== toolbarAiSeqRef.current) return;
      const cached = clientAiAnalysisCache.get(cacheKey);
      if (cached) {
        setToolbarAiResult(cached);
        setToolbarAiStatus('cached');
        return;
      }

      const payload: Record<string, unknown> = {
        problemId,
        problemTitle: problem.title,
        language,
        code,
      };
      const rt = submissionResult?.execution_time_ms ?? execResult?.executionTimeMs;
      if (typeof rt === 'number' && Number.isFinite(rt) && rt >= 0) payload.runtimeMs = rt;
      const mem = submissionResult?.memory_used_mb;
      if (typeof mem === 'number' && Number.isFinite(mem) && mem >= 0) payload.memoryMb = mem;
      const pt = submissionResult?.passed_tests ?? batchResult?.passedTests;
      const tt = submissionResult?.total_tests ?? batchResult?.totalTests;
      if (typeof pt === 'number' && typeof tt === 'number' && tt > 0) {
        payload.passedTests = pt;
        payload.totalTests = tt;
      }

      const res = await fetch('/api/coding/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (seq !== toolbarAiSeqRef.current) return;

      if (!res.ok || !isVerifiedAiResponse(data)) {
        setToolbarAiResult(null);
        setToolbarAiError(AI_UNAVAILABLE_MESSAGE);
        setToolbarAiStatus('error');
        return;
      }

      setClientAiCache(cacheKey, data.analysis);
      setToolbarAiResult(data.analysis);
      setToolbarAiStatus(data.source === 'cache' ? 'cached' : 'real_ai');
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== toolbarAiSeqRef.current) return;
      setToolbarAiResult(null);
      setToolbarAiError(AI_UNAVAILABLE_MESSAGE);
      setToolbarAiStatus('error');
    } finally {
      if (seq === toolbarAiSeqRef.current) {
        toolbarAiInFlightRef.current = false;
        toolbarAiAbortRef.current = null;
      }
    }
  };

  const [pastSolutionData, setPastSolutionData] = useState<any>(null);
  const [loadingPastSolution, setLoadingPastSolution] = useState(false);
  const [isViewingPastSolution, setIsViewingPastSolution] = useState(false);
  const [isReattemptMode, setIsReattemptMode] = useState(false);
  const [pastSolutionError, setPastSolutionError] = useState<string | null>(null);
  const [selectedCommitSha, setSelectedCommitSha] = useState<string | null>(null);
  const [loadingCommitSha, setLoadingCommitSha] = useState<string | null>(null);
  const [showCommitPopover, setShowCommitPopover] = useState(false);
  const [wipCommitType, setWipCommitType] = useState<'wip' | 'progress'>('wip');
  const [wipCommitNote, setWipCommitNote] = useState('');
  const [githubNotice, setGithubNotice] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [draftLoadSeq, setDraftLoadSeq] = useState(0);

  const userHasEditedRef = useRef(false);
  const draftLoadedKeyRef = useRef<string | null>(null);
  const draftWasStarterRef = useRef(false);
  const initialLoadedCodeRef = useRef('');
  const githubAutoLoadedKeysRef = useRef<Set<string>>(new Set());

  const getStarterTemplate = (lang: CodeLanguage): string =>
    (problem.starterCode && typeof problem.starterCode === 'object' && (problem.starterCode as Record<string, string>)[lang])
      ? (problem.starterCode as Record<string, string>)[lang]
      : (starters[lang] || starters.cpp17);

  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const decorationsRef = useRef<string[]>([]);
  const errorHighlightsStaleRef = useRef(false);

  // Fetch current user and load initial saved code

  useEffect(() => {
    let cancelled = false;
    async function loadUserAndCode() {
      userHasEditedRef.current = false;
      setGithubNotice(null);
      setPastSolutionError(null);
      setSelectedCommitSha(null);
      try {
        const supabaseClient = (await import('@/lib/supabase/client')).createClient();
        const { data } = await supabaseClient.auth.getUser();
        if (cancelled) return;
        const uid = data.user?.id || 'guest';
        setCurrentUserId(uid);

        // Check if opened with reattempt query parameter
        const searchParams = new URLSearchParams(window.location.search);
        const isReattempt = searchParams.get('reattempt') === 'true';
        const starterCodeForLang = getStarterTemplate(language);
        if (isReattempt) {
          setIsReattemptMode(true);
          draftLoadedKeyRef.current = `${problemId}:${language}`;
          draftWasStarterRef.current = false;
          initialLoadedCodeRef.current = starterCodeForLang;
          setCode(starterCodeForLang);
          lastSavedCodeRef.current = starterCodeForLang;
          lastSavedLangRef.current = language;
          setSaveStatus('Saved');
          return;
        }

        const backupKey = buildBackupKey(uid, 'practice', problemId, language);
        const legacyKey = `bce:code-save:${uid}:${problemId}:${language}`;
        
        const legacySaved = typeof window !== 'undefined' ? localStorage.getItem(legacyKey) : null;
        
        let initialCode = starterCodeForLang;
        let lastSavedTime = 0;

        // 1. Fetch from IndexedDB
        const draft = await getDraft(uid, problemId, language);
        if (draft) {
          initialCode = draft.code;
          lastSavedTime = draft.updatedAt || 0;
        }

        // 2. Migration from legacy key
        if (legacySaved) {
          initialCode = legacySaved;
          await saveDraft(uid, problemId, language, legacySaved);
          localStorage.removeItem(legacyKey);
          lastSavedTime = Date.now();
        }

        // 3. Deterministic Backup Recovery: restore if newer than confirmed storage timestamp
        const restoredBackup = restoreBackupIfNewer(uid, 'practice', problemId, language, lastSavedTime, backupKey);
        if (restoredBackup) {
          initialCode = restoredBackup;
          await saveDraft(uid, problemId, language, restoredBackup);
        }

        if (cancelled) return;
        draftLoadedKeyRef.current = `${problemId}:${language}`;
        draftWasStarterRef.current = !initialCode.trim() || initialCode.trim() === starterCodeForLang.trim();
        initialLoadedCodeRef.current = initialCode;

        setCode(initialCode);
        lastSavedCodeRef.current = initialCode;
        lastSavedLangRef.current = language;
        lastSavedTimeRef.current = lastSavedTime || Date.now();
        setSaveStatus('Saved');
        setDraftLoadSeq((n) => n + 1);
      } catch (err) {
        console.error('Failed to load user state or draft:', err);
      }
    }
    loadUserAndCode();
    return () => {
      cancelled = true;
    };
  }, [problemId, language]);

  // Auto-load latest committed GitHub solution ONLY when editor has no local draft/edits yet.
  useEffect(() => {
    if (isReattemptMode) return;
    if (!currentUserId || currentUserId === 'guest') return;
    if (!githubSync.connected || !githubSync.hasActiveRepo || !githubSync.online) return;

    const key = `${problemId}:${language}`;
    if (draftLoadedKeyRef.current !== key) return;
    if (!draftWasStarterRef.current || userHasEditedRef.current) return;
    if (githubAutoLoadedKeysRef.current.has(key)) return;

    githubAutoLoadedKeysRef.current.add(key);
    let cancelled = false;

    githubSync
      .fetchFromGitHub()
      .then(async (res) => {
        if (cancelled) {
          githubAutoLoadedKeysRef.current.delete(key);
          return;
        }
        if ((res.status === 'loaded' || res.status === 'not_modified') && res.data?.sourceCode) {
          // Strict guard: never overwrite if student started typing or switched code while request was in flight.
          if (userHasEditedRef.current || codeRef.current !== initialLoadedCodeRef.current) return;
          const loadedCode = res.data.sourceCode;
          setCode(loadedCode);
          lastSavedCodeRef.current = loadedCode;
          lastSavedLangRef.current = language;
          lastSavedTimeRef.current = Date.now();
          initialLoadedCodeRef.current = loadedCode;
          draftWasStarterRef.current = false;
          setSaveStatus('Saved');
          await saveDraft(currentUserId, problemId, language, loadedCode).catch(() => {});
          setGithubNotice({
            kind: 'success',
            text: `Loaded latest ${res.data.language} version from GitHub${res.data.sha ? ` (${res.data.sha.slice(0, 7)})` : ''}.`,
          });
        } else if (res.status === 'repo_deleted' || res.status === 'error') {
          if (res.status === 'error') {
            githubAutoLoadedKeysRef.current.delete(key);
          }
          setGithubNotice({
            kind: 'error',
            text: res.errorMessage || 'Could not load saved solution from GitHub.',
          });
        }
      })
      .catch(() => {
        githubAutoLoadedKeysRef.current.delete(key);
        // Silent degradation: keep starter editor intact.
      });

    return () => {
      cancelled = true;
    };
  }, [
    problemId,
    language,
    currentUserId,
    githubSync.connected,
    githubSync.hasActiveRepo,
    githubSync.online,
    isLocalProblem,
    isReattemptMode,
    draftLoadSeq,
  ]);

  const saveCode = async (newCode: string, lang: CodeLanguage) => {
    if (newCode === lastSavedCodeRef.current && lang === lastSavedLangRef.current) {
      setSaveStatus('Saved');
      return;
    }

    const version = versionTrackerRef.current.next();
    setSaveStatus('Saving...');
    const uid = currentUserId || 'guest';
    try {
      await saveDraft(uid, problemId, lang, newCode);

      // Stale Save Protection: Ignore out-of-order response if newer edit has occurred
      if (!versionTrackerRef.current.isLatest(version)) return;

      lastSavedCodeRef.current = newCode;
      lastSavedLangRef.current = lang;
      lastSavedTimeRef.current = Date.now();
      
      // Clear backup on successful save
      const backupKey = buildBackupKey(uid, 'practice', problemId, lang);
      clearLocalStorageBackup(backupKey);
      
      setSaveStatus('Saved');
    } catch (err) {
      console.error('Failed to save code draft:', err);
      if (versionTrackerRef.current.isLatest(version)) {
        setSaveStatus('Save failed');
      }
    }
  };

  const handleCodeChange = (newVal: string) => {
    userHasEditedRef.current = true;
    errorHighlightsStaleRef.current = true;
    if (editorRef.current && monacoRef.current) {
      highlightErrorInMonaco(editorRef.current, monacoRef.current, null, newVal, decorationsRef);
    }
    setCode(newVal);
    
    if (newVal === lastSavedCodeRef.current && language === lastSavedLangRef.current) {
      setSaveStatus('Saved');
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      const uid = currentUserId || 'guest';
      const backupKey = buildBackupKey(uid, 'practice', problemId, language);
      clearLocalStorageBackup(backupKey);
      return;
    }

    setSaveStatus('Unsaved changes');

    // Debounced 100ms lightweight backup to localStorage
    if (backupTimeoutRef.current) clearTimeout(backupTimeoutRef.current);
    backupTimeoutRef.current = setTimeout(() => {
      const uid = currentUserId || 'guest';
      const backupKey = buildBackupKey(uid, 'practice', problemId, language);
      saveLocalStorageBackup(backupKey, {
        userId: uid,
        workspaceId: 'practice',
        targetId: problemId,
        language,
        content: newVal,
        timestamp: Date.now()
      });
    }, 100);

    // Debounced 1500ms server/storage save
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      saveCode(newVal, language);
    }, 1500);
  };

  const handleManualSave = async () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    await saveCode(codeRef.current, language);
  };

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (codeRef.current !== lastSavedCodeRef.current) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes. Are you sure you want to leave?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (backupTimeoutRef.current) clearTimeout(backupTimeoutRef.current);
    };
  }, []);

  const handleLanguageChange = async (nextLang: CodeLanguage) => {
    // Flush current pending changes of the previous language before switching
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const uid = currentUserId || 'guest';
    if (code !== lastSavedCodeRef.current || language !== lastSavedLangRef.current) {
      await saveDraft(uid, problemId, language, code);
      const oldBackupKey = buildBackupKey(uid, 'practice', problemId, language);
      clearLocalStorageBackup(oldBackupKey);
    }

    setIsViewingPastSolution(false);
    setPastSolutionData(null);
    setPastSolutionError(null);
    setSelectedCommitSha(null);
    setShowCommitPopover(false);
    userHasEditedRef.current = false;
    setLanguage(nextLang);
    const nextBackupKey = buildBackupKey(uid, 'practice', problemId, nextLang);
    
    let initialCode = starters[nextLang] || starters.cpp17;
    let lastSavedTime = 0;

    const draft = await getDraft(uid, problemId, nextLang);
    if (draft) {
      initialCode = draft.code;
      lastSavedTime = draft.updatedAt || 0;
    }

    // Restore backup if newer than confirmed storage timestamp
    const restoredBackup = restoreBackupIfNewer(uid, 'practice', problemId, nextLang, lastSavedTime, nextBackupKey);
    if (restoredBackup) {
      initialCode = restoredBackup;
      await saveDraft(uid, problemId, nextLang, restoredBackup);
    }

    setCode(initialCode);
    errorHighlightsStaleRef.current = true;
    if (editorRef.current && monacoRef.current) {
      highlightErrorInMonaco(editorRef.current, monacoRef.current, null, initialCode, decorationsRef);
    }
    lastSavedCodeRef.current = initialCode;
    lastSavedLangRef.current = nextLang;
    lastSavedTimeRef.current = lastSavedTime || Date.now();
    setSaveStatus('Saved');
  };

  const resetCode = () => {
    if (confirm(`Reset code editor to starter template for ${language}?`)) {
      githubAutoLoadedKeysRef.current.add(`${problemId}:${language}`);
      const resetTo = getStarterTemplate(language);
      setCode(resetTo);
      errorHighlightsStaleRef.current = true;
      if (editorRef.current && monacoRef.current) {
        highlightErrorInMonaco(editorRef.current, monacoRef.current, null, resetTo, decorationsRef);
      }
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      saveCode(resetTo, language);
    }
  };

  const isLeetCodeType = problem.source_type === 'LEETCODE' || problem.external_platform === 'LEETCODE' || (samples && samples.length > 0) || Boolean(problem.constraints);

  const [testCases, setTestCases] = useState<{ input: string; expectedOutput: string; name: string }[]>(() => {
    let initial = (samples || []).map((s, idx) => ({
      input: s.input,
      expectedOutput: (s as any).output || s.expected_output || '',
      name: s.sample_name || `Case ${idx + 1}`
    }));

    // 1. Authoritative server-provided constraintTestCase with fully fed expected output
    const serverConstraint = (problem as any)?.constraintTestCase;
    if (serverConstraint && serverConstraint.input) {
      const alreadyHas = initial.some(c => c.name.toLowerCase().includes('constraint'));
      if (!alreadyHas) {
        initial.push({
          input: serverConstraint.input,
          expectedOutput: serverConstraint.expectedOutput || '',
          name: serverConstraint.name || 'Constraint (Boundary)'
        });
      }
    } else {
      // 2. Client-side fallback: extract and feed constraint boundary testcase
      const constraintCase = extractConstraintTestCase(
        problem.constraints,
        problem.metadata,
        samples || [],
        (problem as any)?.testCases || []
      );
      if (constraintCase) {
        const alreadyHas = initial.some(c => c.name.toLowerCase().includes('constraint'));
        if (!alreadyHas) {
          initial.push(constraintCase);
        }
      }
    }

    if (initial.length === 0) {
      initial.push({ input: '', expectedOutput: '', name: 'Case 1' });
    }
    return initial;
  });
  const [activeTestCaseIdx, setActiveTestCaseIdx] = useState(0);
  const [batchResult, setBatchResult] = useState<any | null>(null);
  const [activeResultCaseIdx, setActiveResultCaseIdx] = useState(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Auto-feed expected output for any testcase having input but missing expectedOutput
  useEffect(() => {
    const activeCase = testCases[activeTestCaseIdx];
    if (activeCase && activeCase.input.trim() && !activeCase.expectedOutput && problemId) {
      const controller = new AbortController();
      fetch('/api/coding/testcases/expected', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId, input: activeCase.input }),
        signal: controller.signal,
      })
        .then(res => res.json())
        .then(data => {
          if (data?.expectedOutput) {
            setTestCases(prev => {
              if (prev[activeTestCaseIdx] && !prev[activeTestCaseIdx].expectedOutput) {
                const next = [...prev];
                next[activeTestCaseIdx].expectedOutput = data.expectedOutput;
                return next;
              }
              return prev;
            });
          }
        })
        .catch(() => {});
      return () => controller.abort();
    }
  }, [activeTestCaseIdx, testCases, problemId]);

  // Vertical Resizable Splitter State (Terminal vs Result Columns in Parallel Screen)
  const [editorWidthPct, setEditorWidthPct] = useState<number>(50);
  const [isResizingVertical, setIsResizingVertical] = useState<boolean>(false);
  const workspaceSectionRef = useRef<HTMLElement>(null);
  const workspaceBodyRef = useRef<HTMLDivElement>(null);
  const editorWidthPctRef = useRef(editorWidthPct);
  useEffect(() => {
    editorWidthPctRef.current = editorWidthPct;
  }, [editorWidthPct]);

  // Expose live read-only Practice Arena context to Debuggerzz AI on demand (zero polling, zero DOM scraping)
  const arenaSnapshotRef = useRef({
    problem,
    language,
    execResult,
    batchResult,
    submissionResult,
    testCases,
    activeTestCaseIdx,
    activeResultCaseIdx,
  });
  arenaSnapshotRef.current = {
    problem,
    language,
    execResult,
    batchResult,
    submissionResult,
    testCases,
    activeTestCaseIdx,
    activeResultCaseIdx,
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const getter = () => {
      const snap = arenaSnapshotRef.current;
      let selectedCode = '';
      try {
        const editor = editorRef.current;
        const sel = editor?.getSelection?.();
        const model = editor?.getModel?.();
        if (sel && model && !sel.isEmpty()) {
          selectedCode = model.getValueInRange(sel) || '';
        }
      } catch {
        selectedCode = '';
      }

      const compilerError =
        snap.batchResult?.compilerOutput?.trim() ||
        snap.execResult?.compileStderr?.trim() ||
        snap.execResult?.stderr?.trim() ||
        snap.submissionResult?.error?.trim() ||
        undefined;

      const executionStatus =
        snap.batchResult?.status || snap.submissionResult?.status || snap.execResult?.status || undefined;

      let activeActualOutput: string | undefined;
      let activeCaseStatus: string | undefined;
      try {
        if (snap.batchResult?.runtimeOutput) {
          const parsed =
            typeof snap.batchResult.runtimeOutput === 'string'
              ? JSON.parse(snap.batchResult.runtimeOutput)
              : snap.batchResult.runtimeOutput;
          const activeEval = Array.isArray(parsed) ? parsed[snap.activeResultCaseIdx] || parsed[0] : null;
          if (activeEval) {
            activeActualOutput =
              typeof activeEval.actual === 'string'
                ? activeEval.actual
                : typeof activeEval.stdout === 'string'
                ? activeEval.stdout
                : undefined;
            activeCaseStatus = activeEval.status || (activeEval.passed ? 'PASSED' : 'FAILED');
          }
        }
      } catch {
        /* ignore non-JSON batch output */
      }

      const activeTc = snap.testCases[snap.activeTestCaseIdx];
      return {
        problemId: snap.problem.id,
        problemTitle: snap.problem.title,
        difficulty: snap.problem.difficulty,
        constraints: typeof snap.problem.constraints === 'string' ? snap.problem.constraints.slice(0, 500) : undefined,
        language: snap.language,
        code: codeRef.current,
        selectedCode: selectedCode || undefined,
        compilerError,
        runtimeOutput: snap.execResult?.stdout?.trim() || activeActualOutput || undefined,
        executionStatus,
        activeTestCase: activeTc
          ? {
              name: activeTc.name,
              input: activeTc.input,
              expectedOutput: activeTc.expectedOutput,
              actualOutput: activeActualOutput,
              status: activeCaseStatus,
            }
          : undefined,
        updatedAt: Date.now(),
      };
    };

    (window as unknown as { __debuggerzzGetArenaContext?: typeof getter }).__debuggerzzGetArenaContext = getter;
    return () => {
      const w = window as unknown as { __debuggerzzGetArenaContext?: typeof getter };
      if (w.__debuggerzzGetArenaContext === getter) {
        delete w.__debuggerzzGetArenaContext;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('bce:code-editor-parallel-width');
      const parsed = parseFloat(saved || '');
      if (!isNaN(parsed) && parsed >= 20 && parsed <= 80) {
        setEditorWidthPct(parsed);
      }
    }
  }, []);

  const handleVerticalMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingVertical(true);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingVertical || !workspaceBodyRef.current) return;
      const rect = workspaceBodyRef.current.getBoundingClientRect();
      const relativeX = e.clientX - rect.left;
      const percentage = (relativeX / rect.width) * 100;
      if (percentage >= 20 && percentage <= 80) {
        setEditorWidthPct(percentage);
        if (editorRef.current) {
          editorRef.current.layout();
        }
      }
    };

    const handleMouseUp = () => {
      if (isResizingVertical) {
        setIsResizingVertical(false);
        localStorage.setItem('bce:code-editor-parallel-width', editorWidthPctRef.current.toFixed(2));
        if (editorRef.current) {
          editorRef.current.layout();
        }
      }
    };

    if (isResizingVertical) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingVertical]);

  // Resizable Splitter State between Console Results & Testcases Panel
  const [consoleVsTestcasesSplit, setConsoleVsTestcasesSplit] = useState<number>(50);
  const [isResizingConsoleVsTestcases, setIsResizingConsoleVsTestcases] = useState<boolean>(false);
  const consoleParentContainerRef = useRef<HTMLDivElement>(null);
  const consoleVsTestcasesSplitRef = useRef(consoleVsTestcasesSplit);
  useEffect(() => {
    consoleVsTestcasesSplitRef.current = consoleVsTestcasesSplit;
  }, [consoleVsTestcasesSplit]);

  useEffect(() => {
    const saved = localStorage.getItem('bce:code-editor-console-testcase-split');
    if (saved) {
      const parsed = parseFloat(saved);
      if (!isNaN(parsed) && parsed >= 15 && parsed <= 85) {
        setConsoleVsTestcasesSplit(parsed);
      }
    }
  }, []);

  const handleConsoleVsTestcasesMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingConsoleVsTestcases(true);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingConsoleVsTestcases || !consoleParentContainerRef.current) return;
      const rect = consoleParentContainerRef.current.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;
      const percentage = (relativeY / rect.height) * 100;
      if (percentage >= 15 && percentage <= 85) {
        setConsoleVsTestcasesSplit(percentage);
      }
    };

    const handleMouseUp = () => {
      if (isResizingConsoleVsTestcases) {
        setIsResizingConsoleVsTestcases(false);
        localStorage.setItem('bce:code-editor-console-testcase-split', consoleVsTestcasesSplitRef.current.toFixed(2));
      }
    };

    if (isResizingConsoleVsTestcases) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingConsoleVsTestcases]);

  // Top toolbar "Video Solution" button activates the Console Video tab instead of the old centered modal.
  useEffect(() => {
    const handleOpenVideoSolution = () => {
      if (document.documentElement.dataset.battleAiLocked === '1') return;
      if (onMobileTabChange) {
        onMobileTabChange('results');
      } else {
        setActiveRightTab((prev) => (prev === 'editor' ? 'split' : prev));
      }
      setActiveTab('video');
      setConsoleVsTestcasesSplit((prev) => Math.max(prev, 68));
    };
    window.addEventListener('code-arena:open-video-solution', handleOpenVideoSolution);
    return () => window.removeEventListener('code-arena:open-video-solution', handleOpenVideoSolution);
  }, [onMobileTabChange]);

  useEffect(() => {
    if (!editorRef.current || !monacoRef.current) return;

    if (isViewingPastSolution || errorHighlightsStaleRef.current) {
      highlightErrorInMonaco(editorRef.current, monacoRef.current, null, code, decorationsRef);
      return;
    }

    const extractRuntimeStderr = (raw: unknown): string | null => {
      if (typeof raw !== 'string' || !raw.trim()) return null;
      const trimmed = raw.trim();
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            const errs = Array.from(
              new Set(parsed.map((item: any) => (typeof item?.stderr === 'string' ? item.stderr.trim() : '')).filter(Boolean))
            );
            return errs.length > 0 ? errs.join('\n') : null;
          }
        } catch {
          return raw;
        }
      }
      return raw;
    };

    let errText: string | null = null;
    if (batchResult && (batchResult.status === 'COMPILATION_ERROR' || batchResult.status === 'SYSTEM_ERROR' || batchResult.status === 'RUNTIME_ERROR')) {
      errText = batchResult.compilerOutput || extractRuntimeStderr(batchResult.runtimeOutput) || batchResult.status;
    } else if (execResult && (execResult.status === 'COMPILATION_ERROR' || execResult.status === 'RUNTIME_ERROR' || execResult.status === 'SYSTEM_ERROR')) {
      errText = execResult.compileStderr || execResult.stderr || execResult.message || null;
    } else if (submissionResult && (submissionResult.status === 'COMPILATION_ERROR' || submissionResult.status === 'RUNTIME_ERROR' || submissionResult.status === 'SYSTEM_ERROR' || submissionResult.error)) {
      errText =
        submissionResult.compilerOutput ||
        submissionResult.compiler_output ||
        extractRuntimeStderr(submissionResult.runtimeOutput || submissionResult.runtime_output) ||
        submissionResult.error ||
        null;
    }

    highlightErrorInMonaco(editorRef.current, monacoRef.current, errText, code, decorationsRef);
  }, [execResult, batchResult, submissionResult, isViewingPastSolution]);


  const runCode = async () => {
    if (running || submitting) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setRunning(true);
    errorHighlightsStaleRef.current = false;
    setExecResult(null);
    setBatchResult(null);
    setSubmissionResult(null);
    if (onMobileTabChange) {
      onMobileTabChange('results');
    } else if (activeRightTab === 'editor') {
      setActiveRightTab('split');
    }

    // 1. Synchronous client-side pre-flight validation (0ms, zero network/AI calls)
    const syntaxCheck = validateClientSyntax(code, language);
    if (!syntaxCheck.valid) {
      const errMsg = syntaxCheck.error || 'Syntax validation failed.';
      if (isLeetCodeType) {
        setBatchResult({
          status: 'COMPILATION_ERROR',
          compilerOutput: errMsg,
          passedTests: 0,
          totalTests: testCases.length,
          runtimeOutput: JSON.stringify(
            testCases.map((tc) => ({
              status: 'COMPILATION_ERROR',
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              actualOutput: '',
              passed: false,
              stderr: errMsg,
            }))
          ),
        });
      } else {
        setExecResult({
          status: 'COMPILATION_ERROR',
          stdout: '',
          stderr: errMsg,
          compileStdout: '',
          compileStderr: errMsg,
          exitCode: 1,
          signal: null,
          executionTimeMs: 1,
          memoryUsedMb: null,
          message: 'Client syntax check failed.',
        } as NormalizedExecutionResult);
      }
      setActiveTab('error');
      setRunning(false);
      return;
    }

    // 2. Safe isolated Web Worker execution for JavaScript sample preview (non-authoritative)
    if (canRunInClientJsWorker(language)) {
      try {
        if (isLeetCodeType) {
          const clientBatch = await runJsSampleTestsClient({
            code,
            testCases: testCases.map((tc) => ({
              input: tc.input,
              expectedOutput: tc.expectedOutput,
            })),
            signature: problem.signature || null,
            timeoutMs: 800,
          });
          setBatchResult(clientBatch);
          setActiveTab(
            clientBatch.status === 'COMPILATION_ERROR' || clientBatch.status === 'SYSTEM_ERROR'
              ? 'error'
              : 'output'
          );
        } else {
          const clientRes = await runJsInClientWorker({
            code,
            stdin: customInput,
            timeoutMs: 800,
          });
          setExecResult(clientRes);
          setActiveTab(
            clientRes.status === 'COMPILATION_ERROR' ||
              clientRes.status === 'RUNTIME_ERROR' ||
              clientRes.status === 'TIME_LIMIT_EXCEEDED' ||
              clientRes.status === 'SYSTEM_ERROR'
              ? 'error'
              : 'output'
          );
        }
      } finally {
        setRunning(false);
      }
      return;
    }

    try {
      const body: any = {
        code,
        language,
        problemId,
        signature: problem.signature || null,
      };

      if (isLeetCodeType) {
        body.testCases = testCases.map(tc => ({
          input: tc.input,
          expectedOutput: tc.expectedOutput
        }));
      } else {
        body.stdin = customInput;
      }

      const res = await fetch('/api/coding/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const data = await res.json();
      if (data.isBatch) {
        setBatchResult(data);
        if (data.status === 'COMPILATION_ERROR' || data.status === 'SYSTEM_ERROR') {
          setActiveTab('error');
        } else {
          setActiveTab('output');
        }
      } else {
        setExecResult(data);
        if (data.status === 'COMPILATION_ERROR' || data.status === 'RUNTIME_ERROR' || data.status === 'SYSTEM_ERROR') {
          setActiveTab('error');
        } else {
          setActiveTab('output');
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      const errRes = {
        status: 'SYSTEM_ERROR',
        stdout: '',
        stderr: '',
        compileStdout: '',
        compileStderr: '',
        exitCode: null,
        signal: null,
        executionTimeMs: null,
        memoryUsedMb: null,
        message: 'Execution server temporarily unavailable. Please try again.',
      };
      if (isLeetCodeType) {
        setBatchResult({
          status: 'SYSTEM_ERROR',
          compilerOutput: 'Execution server temporarily unavailable. Please try again.',
          passedTests: 0,
          totalTests: testCases.length,
          runtimeOutput: JSON.stringify(testCases.map(tc => ({
            status: 'SYSTEM_ERROR',
            input: tc.input,
            expectedOutput: tc.expectedOutput,
            actualOutput: '',
            passed: false,
            stderr: 'Execution server temporarily unavailable. Please try again.'
          })))
        });
      } else {
        setExecResult(errRes as any);
      }
      setActiveTab('error');
    } finally {
      setRunning(false);
    }
  };

  const submitCode = async () => {
    if (running || submitting) return;

    setSubmitting(true);
    errorHighlightsStaleRef.current = false;
    setBatchResult(null);
    setSubmissionResult(null);
    setExecResult(null);
    if (onMobileTabChange) {
      onMobileTabChange('results');
    } else if (activeRightTab === 'editor') {
      setActiveRightTab('split');
    }

    const isLocalProblem = problemId.startsWith('local-');
    // Capture exact snapshot sent to the server so concurrent edits during judging cannot corrupt GitHub sync.
    const submittedCode = code;
    const submittedLanguage = language;
    try {
      const submitBody: Record<string, any> = {
        problemId,
        language: submittedLanguage,
        sourceCode: submittedCode,
      };
      // Only send client testCases/signature for offline local-* problems; DB problems use server-authoritative hidden tests
      if (isLocalProblem) {
        submitBody.signature = problem.signature || null;
        submitBody.testCases = testCases.map(tc => ({
          input: tc.input,
          expectedOutput: tc.expectedOutput,
        }));
      }

      const res = await fetch('/api/coding/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(submitBody),
      });

      const payload = await res.json();
      if (!res.ok) {
        setSubmissionResult({ error: payload.error?.message || payload.error || 'Submission failed' });
        setActiveTab('error');
      } else {
        const subData = payload.data;
        setSubmissionResult(subData);
        setActiveTab('tests');

        if (subData?.status === 'ACCEPTED') {
          const durationSeconds = Math.max(5, Math.round((Date.now() - sessionStartTimeRef.current) / 1000));
          setLastSolveTime(durationSeconds);

          try {
            const problemRecord = {
              problemId: problem.id,
              title: problem.title,
              difficulty: problem.difficulty || 'Easy',
              sheetId: problem.navigation?.sheetId || null,
              nextProblemId: problem.navigation?.nextProblemId || null,
              solveTimeSeconds: durationSeconds,
              solvedAt: new Date().toISOString()
            };

            // 1. Last solved problem record
            localStorage.setItem('smartlearn_last_solved_problem', JSON.stringify(problemRecord));

            // 2. Solved problems history map
            const historyRaw = localStorage.getItem('smartlearn_solved_problem_times');
            let historyMap: Record<string, any> = {};
            if (historyRaw) {
              try { historyMap = JSON.parse(historyRaw); } catch {}
            }
            historyMap[problem.id] = {
              timeSeconds: durationSeconds,
              solvedAt: new Date().toISOString(),
              title: problem.title
            };
            localStorage.setItem('smartlearn_solved_problem_times', JSON.stringify(historyMap));

            // 3. Dispatch global event
            window.dispatchEvent(new CustomEvent('smartlearn:problem-solved', { detail: problemRecord }));
          } catch (e) {
            console.error('Failed to save solve time stats', e);
          }

          // Open the real analysis celebration popup modal!
          setShowSuccessModal(true);
          if (!isLocalProblem && typeof subData?.id === 'string' && subData.id.trim().length > 0) {
            // Queue the exact server-confirmed ACCEPTED snapshot non-blockingly.
            void githubSync.enqueueSolution({
              code: submittedCode,
              language: submittedLanguage,
              submissionId: subData.id.trim(),
            });
          } else if (isLocalProblem && githubSync.connected && githubSync.hasActiveRepo) {
            // Imported local-* problems pass sample tests without a DB submission row; commit cleanly via sync-wip.
            void githubSync.syncWip({
              code: submittedCode,
              commitType: 'progress',
              commitNote: 'passed sample tests',
            });
          }
        }
      }
    } catch {
      setSubmissionResult({ error: 'Unable to submit solution. Please check network connection.' });
      setActiveTab('error');
    } finally {
      setSubmitting(false);
    }
  };

  // Keyboard Shortcuts: Ctrl+Enter (Run Code), Ctrl+Shift+Enter (Submit Solution), Ctrl+S (Save Code)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && e.key === 'Enter') {
        e.preventDefault();
        if (!running && !submitting) {
          if (e.shiftKey) {
            submitCode();
          } else {
            runCode();
          }
        }
      } else if (isMod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSave();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [language, problemId, running, submitting, testCases, customInput]);

  const errorCount =
    (execResult && (execResult.compileStderr || execResult.stderr || execResult.status !== 'SUCCESS')) ||
    (batchResult && (batchResult.status === 'COMPILATION_ERROR' || batchResult.status === 'SYSTEM_ERROR')) ||
    (submissionResult && submissionResult.error)
      ? 1
      : 0;

  return (
    <section ref={workspaceSectionRef} className={`code-workspace-panel ${activeRightTab === 'editor' ? 'show-editor' : activeRightTab === 'results' ? 'show-results' : 'show-split'}`} aria-label="Coding Workspace">
      {/* Right panel view toggle (Desktop only) */}
      {!mobileTab && (
        <div className="right-panel-view-toggle">
          <button 
            type="button"
            className={`view-toggle-btn ${activeRightTab === 'split' ? 'active' : ''}`}
            onClick={() => {
              setActiveRightTab('split');
              setTimeout(() => editorRef.current?.layout(), 50);
            }}
            title="Parallel Screen (Terminal & Result with Vertical Slider)"
          >
            <SlidersHorizontal size={12} /> Split
          </button>
          <button 
            type="button"
            className={`view-toggle-btn ${activeRightTab === 'editor' ? 'active' : ''}`}
            onClick={() => {
              setActiveRightTab('editor');
              setTimeout(() => editorRef.current?.layout(), 50);
            }}
            title="Maximize Terminal (Code Editor)"
          >
            <Terminal size={12} /> Terminal
          </button>
          <button 
            type="button"
            className={`view-toggle-btn ${activeRightTab === 'results' ? 'active' : ''}`}
            onClick={() => setActiveRightTab('results')}
            title="Maximize Result (Console & Testcases)"
          >
            <Play size={12} /> Result
          </button>
        </div>
      )}
      {/* Parallel Screen Split Body Container */}
      <div 
        ref={workspaceBodyRef} 
        className="code-workspace-body-split"
      >
        {/* Monaco Container with Fullscreen Toggle and Event Captures */}
        <div 
          className={`code-monaco-wrapper ${isFullscreen ? 'code-editor-fullscreen' : ''}`}
          style={{
            flex: isFullscreen || mobileTab ? '1 1 100%' : activeRightTab === 'editor' ? '1 1 100%' : activeRightTab === 'results' ? '0 0 0' : `0 0 ${editorWidthPct}%`,
            width: isFullscreen || mobileTab ? '100%' : activeRightTab === 'editor' ? '100%' : activeRightTab === 'results' ? '0' : `${editorWidthPct}%`,
            height: '100%',
            minWidth: 0,
            display: (!isFullscreen && activeRightTab === 'results') ? 'none' : 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        {...practiceAndBattleClipboardProps}
      >
        {/* Editor Toolbar */}
        <div className="code-editor-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Code2 size={13} style={{ color: 'var(--neon-cyan)' }} /> Language:
            </span>
            <select
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value as CodeLanguage)}
              aria-label="Select programming language"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-main)',
                fontSize: '12px',
                padding: '4px 10px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 600,
                outline: 'none',
              }}
            >
              {supportedLanguages.map((item: CodeLanguage) => (
                <option key={item} value={item}>
                  {item === 'cpp17' ? 'C++17' : item.toUpperCase()}
                </option>
              ))}
            </select>

            {/* Explicit On-Demand AI Analysis Button (never runs automatically) */}
            <button
              type="button"
              onClick={handleToolbarAiAnalysis}
              disabled={!code.trim() || toolbarAiStatus === 'loading'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '11px',
                color: toolbarAiStatus === 'cached' || toolbarAiStatus === 'real_ai' ? 'var(--primary)' : 'var(--foreground)',
                background: 'var(--subtle-green)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                padding: '3px 9px',
                cursor: !code.trim() || toolbarAiStatus === 'loading' ? 'not-allowed' : 'pointer',
                opacity: !code.trim() ? 0.55 : 1,
                fontWeight: 650,
              }}
              title="Run AI code analysis on demand (never triggered automatically on submit)"
            >
              {toolbarAiStatus === 'loading' ? (
                <LoaderCircle size={12} className="animate-spin" style={{ color: 'var(--primary)' }} />
              ) : (
                <Brain size={12} style={{ color: 'var(--primary)' }} />
              )}
              <span>
                {toolbarAiStatus === 'loading'
                  ? 'Analyzing…'
                  : toolbarAiStatus === 'cached'
                  ? 'AI Analysis (Cached)'
                  : toolbarAiStatus === 'real_ai'
                  ? 'AI Analysis ✓'
                  : 'AI Analysis'}
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', position: 'relative' }}>
            {/* Save Status & Button */}
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              {saveStatus === 'Saved' ? 'Local Saved' : saveStatus}
            </span>
            <button
              type="button"
              onClick={handleManualSave}
              title="Save local draft (Ctrl+S). Use Sync & Commit to push in-progress code to GitHub."
              style={{
                background: 'var(--subtle-green)',
                border: '1px solid var(--border)',
                color: 'var(--primary)',
                fontSize: '11px',
                padding: '3px 8px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Save
            </button>

            {/* Optional GitHub Sync Badge, Sync & Commit, and Fetch Actions */}
            {(githubSync.badge.kind !== 'hidden' || (githubSync.connected && githubSync.hasActiveRepo)) && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', position: 'relative' }}>
                {githubSync.badge.kind !== 'hidden' && (
                  <span
                    role="status"
                    title={githubSync.lastError || (githubSync.commitSha ? `Commit ${githubSync.commitSha.slice(0, 7)}` : githubSync.badge.label)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '3px 8px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      color:
                        githubSync.badge.kind === 'synced'
                          ? '#22c55e'
                          : githubSync.badge.kind === 'failed'
                          ? '#ef4444'
                          : githubSync.badge.kind === 'offline' || githubSync.badge.kind === 'pending'
                          ? '#f59e0b'
                          : 'var(--foreground)',
                      background: 'var(--secondary)',
                    }}
                  >
                    {githubSync.badge.kind === 'offline' ? (
                      <WifiOff size={11} aria-hidden="true" />
                    ) : githubSync.badge.kind === 'syncing' ? (
                      <LoaderCircle size={11} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <GitBranch size={11} aria-hidden="true" />
                    )}
                    {githubSync.badge.kind === 'pending'
                      ? 'GitHub Sync Pending'
                      : githubSync.badge.kind === 'failed'
                      ? 'GitHub Sync Failed'
                      : githubSync.badge.kind === 'synced'
                      ? 'GitHub Synced'
                      : githubSync.badge.kind === 'syncing'
                      ? 'GitHub Syncing'
                      : githubSync.badge.label}
                  </span>
                )}

                {(githubSync.badge.kind === 'failed' || githubSync.badge.kind === 'pending') && githubSync.online && (
                  <button
                    type="button"
                    onClick={() => void githubSync.manualRetry(codeRef.current)}
                    aria-label="Retry GitHub sync"
                    title={githubSync.lastError || 'Retry syncing this solution to GitHub'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '3px 7px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      background: 'var(--secondary)',
                      color: 'var(--foreground)',
                      cursor: 'pointer',
                    }}
                  >
                    <RefreshCw size={11} aria-hidden="true" />
                    Retry
                  </button>
                )}

                {githubSync.connected && githubSync.hasActiveRepo && (
                  <>
                    <button
                      type="button"
                      disabled={githubSync.wipSyncing || !code.trim() || battleAiLocked}
                      onClick={() => setShowCommitPopover((prev) => !prev)}
                      title={
                        battleAiLocked
                          ? 'GitHub commits are locked during an active battle'
                          : 'Commit in-progress or complete code to GitHub (does not mark solved)'
                      }
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        fontWeight: 650,
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid rgba(16,185,129,0.4)',
                        background: 'rgba(16,185,129,0.14)',
                        color: 'var(--primary)',
                        cursor: githubSync.wipSyncing || !code.trim() || battleAiLocked ? 'not-allowed' : 'pointer',
                        opacity: !code.trim() || battleAiLocked ? 0.55 : 1,
                      }}
                    >
                      {githubSync.wipSyncing ? (
                        <LoaderCircle size={11} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <GitBranch size={11} aria-hidden="true" />
                      )}
                      {githubSync.wipSyncing ? 'Committing…' : 'Sync & Commit'}
                    </button>

                    {showCommitPopover && (
                      <div
                        role="dialog"
                        aria-label="Commit code to GitHub"
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setShowCommitPopover(false);
                        }}
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 6px)',
                          right: 0,
                          width: '280px',
                          maxWidth: '90vw',
                          background: 'var(--card, #141816)',
                          border: '1px solid var(--border)',
                          borderRadius: '10px',
                          padding: '10px',
                          boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
                          zIndex: 40,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--foreground)' }}>
                            Sync &amp; Commit to GitHub
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowCommitPopover(false)}
                            aria-label="Close commit dialog"
                            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
                          >
                            <X size={13} />
                          </button>
                        </div>

                        <div style={{ display: 'flex', gap: '6px' }}>
                          {(['wip', 'progress'] as const).map((kind) => (
                            <button
                              key={kind}
                              type="button"
                              onClick={() => setWipCommitType(kind)}
                              style={{
                                flex: 1,
                                fontSize: '11px',
                                fontWeight: 650,
                                padding: '4px 8px',
                                borderRadius: '6px',
                                border: wipCommitType === kind ? '1px solid var(--primary)' : '1px solid var(--border)',
                                background: wipCommitType === kind ? 'var(--subtle-green)' : 'var(--secondary)',
                                color: wipCommitType === kind ? 'var(--primary)' : 'var(--foreground)',
                                cursor: 'pointer',
                              }}
                            >
                              {kind === 'wip' ? 'wip:' : 'progress:'}
                            </button>
                          ))}
                        </div>

                        <input
                          type="text"
                          value={wipCommitNote}
                          onChange={(e) => setWipCommitNote(e.target.value)}
                          placeholder={wipCommitType === 'wip' ? 'initial approach' : 'optimized implementation'}
                          maxLength={100}
                          aria-label="Commit note"
                          style={{
                            width: '100%',
                            fontSize: '11.5px',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            background: 'var(--secondary)',
                            color: 'var(--foreground)',
                            outline: 'none',
                          }}
                        />

                        <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                          Message: <code style={{ color: 'var(--foreground)' }}>{wipCommitType}: {problem.title.slice(0, 32)} - {wipCommitNote.trim() || (wipCommitType === 'progress' ? 'updated implementation' : 'in-progress approach')}</code>
                          <br />
                          Saves progress on GitHub only — does <strong>not</strong> mark problem as solved.
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => setShowCommitPopover(false)}
                            style={{
                              fontSize: '11px',
                              padding: '4px 9px',
                              borderRadius: '6px',
                              border: '1px solid var(--border)',
                              background: 'transparent',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                            }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={githubSync.wipSyncing || !code.trim()}
                            onClick={async () => {
                              await saveCode(codeRef.current, language);
                              const res = await githubSync.syncWip({
                                code: codeRef.current,
                                commitType: wipCommitType,
                                commitNote: wipCommitNote,
                              });
                              if (res.ok && res.result) {
                                setShowCommitPopover(false);
                                setWipCommitNote('');
                                setGithubNotice({
                                  kind: 'success',
                                  text:
                                    res.result.status === 'noop'
                                      ? `Already up to date on GitHub${res.result.commitSha ? ` (${res.result.commitSha.slice(0, 7)})` : ''}.`
                                      : `Committed to GitHub (${res.result.commitSha?.slice(0, 7) || 'synced'}): ${res.result.commitMessage}`,
                                });
                              } else if (res.errorMessage) {
                                setGithubNotice({ kind: 'error', text: res.errorMessage });
                              }
                            }}
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border: 'none',
                              background: 'var(--primary)',
                              color: 'var(--primary-foreground, #052e16)',
                              cursor: githubSync.wipSyncing ? 'wait' : 'pointer',
                            }}
                          >
                            {githubSync.wipSyncing ? 'Committing…' : 'Commit Now'}
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={githubSync.fetchingSolution}
                      onClick={async () => {
                        setIsViewingPastSolution(true);
                        setPastSolutionError(null);
                        setSelectedCommitSha(null);
                        const [ghRes, histRes] = await Promise.all([
                          githubSync.fetchFromGitHub(),
                          githubSync.fetchHistory(),
                        ]);
                        if ((ghRes.status === 'loaded' || ghRes.status === 'not_modified') && ghRes.data) {
                          const latestCommit = histRes.data?.commits?.[0];
                          setSelectedCommitSha(latestCommit?.sha ?? null);
                          setPastSolutionData({
                            code: ghRes.data.sourceCode,
                            language: ghRes.data.language,
                            origin: 'github',
                            filePath: ghRes.data.filePath,
                            commitSha: latestCommit?.sha ?? null,
                            commitMessage: latestCommit?.message ?? null,
                            committedAt: latestCommit?.committedAt ?? null,
                          });
                        } else {
                          setPastSolutionData(null);
                          setPastSolutionError(
                            ghRes.status === 'missing'
                              ? 'No committed solution found on GitHub for this language yet.'
                              : ghRes.errorMessage || 'Could not fetch solution from GitHub.'
                          );
                        }
                      }}
                      title="Fetch latest committed solution and history from GitHub"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border)',
                        background: 'var(--secondary)',
                        color: 'var(--foreground)',
                        cursor: 'pointer',
                      }}
                    >
                      <GitBranch size={11} aria-hidden="true" />
                      {githubSync.fetchingSolution ? 'Fetching...' : 'GitHub'}
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Past Solution & GitHub Commit History Button */}
            <button
              type="button"
              onClick={async () => {
                if (isViewingPastSolution) {
                  setIsViewingPastSolution(false);
                  return;
                }
                setIsViewingPastSolution(true);
                setPastSolutionError(null);
                setSelectedCommitSha(null);
                setLoadingPastSolution(true);
                try {
                  if (githubSync.connected && githubSync.hasActiveRepo) {
                    const [ghRes, histRes] = await Promise.all([
                      githubSync.fetchFromGitHub(),
                      githubSync.fetchHistory(),
                    ]);
                    if ((ghRes.status === 'loaded' || ghRes.status === 'not_modified') && ghRes.data) {
                      const latestCommit = histRes.data?.commits?.[0];
                      setSelectedCommitSha(latestCommit?.sha ?? null);
                      setPastSolutionData({
                        code: ghRes.data.sourceCode,
                        language: ghRes.data.language,
                        origin: 'github',
                        filePath: ghRes.data.filePath,
                        commitSha: latestCommit?.sha ?? null,
                        commitMessage: latestCommit?.message ?? null,
                        committedAt: latestCommit?.committedAt ?? null,
                      });
                      return;
                    }
                  }

                  const res = await fetch(`/api/coding/problems/${problem.id}/last-submission`);
                  const json = await res.json();
                  if (res.ok && json.success && (json.data || json.externalInfo)) {
                    setPastSolutionData(
                      json.data
                        ? { ...json.data, origin: 'submission' }
                        : { externalInfo: json.externalInfo, origin: 'external' }
                    );
                  } else {
                    setPastSolutionData(null);
                    setPastSolutionError('No saved solution found on GitHub or past accepted submissions for this problem.');
                  }
                } catch {
                  setPastSolutionError('Failed to load past solution. Please check your connection and retry.');
                } finally {
                  setLoadingPastSolution(false);
                }
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                background: isViewingPastSolution ? 'var(--primary)' : 'var(--secondary)',
                border: '1px solid var(--border)',
                color: isViewingPastSolution ? 'var(--primary-foreground)' : 'var(--foreground)',
                fontSize: '11px',
                padding: '3px 8px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="View GitHub commit history or past accepted solution"
            >
              <Code2 size={13} /> {loadingPastSolution ? 'Loading...' : isViewingPastSolution ? 'Back to My Code' : 'Past Solution'}
              {problem.hasSolved && <CheckCircle2 size={11} style={{ color: '#4ade80' }} />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (window.confirm('Reset code to default starter template? Unsubmitted edits will be replaced.')) {
                  resetCode();
                }
              }}
              aria-label="Reset starter code"
              title="Reset starter code (Requires Confirmation)"
              className="oj-icon-btn"
              style={{ flexShrink: 0 }}
            >
              <RotateCcw size={14} />
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Maximize Editor'}
              title={isFullscreen ? 'Exit Fullscreen Mode' : 'Maximize Editor Mode'}
              className="oj-icon-btn"
              style={{ flexShrink: 0 }}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </div>
        </div>

        {/* Non-blocking GitHub sync / auto-load notice bar */}
        {githubNotice && (
          <div
            role="status"
            className="code-editor-github-notice"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '6px 12px',
              fontSize: '11px',
              lineHeight: 1.35,
              flexShrink: 0,
              borderBottom: '1px solid var(--border)',
              background:
                githubNotice.kind === 'error'
                  ? 'rgba(239,68,68,0.12)'
                  : githubNotice.kind === 'success'
                  ? 'rgba(16,185,129,0.12)'
                  : 'var(--secondary)',
              color:
                githubNotice.kind === 'error'
                  ? '#fca5a5'
                  : githubNotice.kind === 'success'
                  ? '#6ee7b7'
                  : 'var(--foreground)',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
              {githubNotice.text}
            </span>
            <button
              type="button"
              onClick={() => setGithubNotice(null)}
              aria-label="Dismiss GitHub notice"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                padding: 2,
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Monaco Editor wrapped in flex wrapper with Terminal Past Solution & Commit History Banner */}
        <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column' }}>
          {isViewingPastSolution && (
            <div className="terminal-past-solution-banner" style={{
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--subtle-green)',
              borderBottom: '1px solid var(--border)',
              padding: '8px 12px',
              fontSize: '11.5px',
              color: 'var(--foreground)',
              gap: '6px',
              zIndex: 5
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {pastSolutionData?.origin === 'github' ? (
                    <GitBranch size={14} style={{ color: 'var(--primary)' }} />
                  ) : (
                    <CheckCircle2 size={14} style={{ color: 'var(--primary)' }} />
                  )}
                  <span style={{ fontWeight: 800, color: 'var(--foreground)' }}>
                    {pastSolutionData?.origin === 'github'
                      ? 'GitHub Committed Version'
                      : 'Past Accepted Solution'}
                  </span>
                  {problem.hasSolved && (
                    <span style={{ color: '#86efac', fontSize: '10.5px', background: 'rgba(16,185,129,0.18)', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>
                      Submitted / Solved
                    </span>
                  )}
                  {pastSolutionData?.runtime !== undefined && (
                    <span style={{ color: '#86efac', fontSize: '11px', background: 'rgba(16,185,129,0.18)', padding: '2px 7px', borderRadius: '4px', fontWeight: 700 }}>
                      ⚡ {pastSolutionData.runtime} ms
                    </span>
                  )}
                  {pastSolutionData?.language && (
                    <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                      ({pastSolutionData.language})
                    </span>
                  )}
                  {pastSolutionData?.commitSha && (
                    <span style={{ color: 'var(--text-muted)', fontSize: '10.5px', fontFamily: 'monospace' }}>
                      {String(pastSolutionData.commitSha).slice(0, 7)}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {pastSolutionData?.code ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (pastSolutionData?.code) {
                            const needsConfirm = shouldConfirmEditorOverwrite({
                              currentCode: codeRef.current,
                              lastSavedCode: lastSavedCodeRef.current,
                              incomingCode: pastSolutionData.code,
                            });
                            if (
                              needsConfirm &&
                              !window.confirm('You have unsaved edits in the editor. Replace them with this saved solution?')
                            ) {
                              return;
                            }
                            userHasEditedRef.current = true;
                            setCode(pastSolutionData.code);
                            setIsViewingPastSolution(false);
                            saveCode(pastSolutionData.code, (pastSolutionData?.language as any) || language);
                          }
                        }}
                        style={{
                          background: 'var(--primary)',
                          color: 'var(--primary-foreground)',
                          border: 'none',
                          padding: '4px 10px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                        title="Load this version into active editor draft"
                      >
                        Load into Editor
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (pastSolutionData?.code) {
                            navigator.clipboard.writeText(pastSolutionData.code);
                            setGithubNotice({ kind: 'success', text: 'Solution code copied to clipboard.' });
                          }
                        }}
                        style={{
                          background: 'rgba(255,255,255,0.08)',
                          color: 'var(--text-main)',
                          border: '1px solid var(--glass-border)',
                          padding: '3px 8px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Copy
                      </button>
                    </>
                  ) : pastSolutionData?.externalInfo?.externalUrl ? (
                    <a
                      href={pastSolutionData.externalInfo.externalUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        color: 'var(--neon-cyan)',
                        fontSize: '11px',
                        textDecoration: 'underline'
                      }}
                    >
                      Open on {pastSolutionData.externalInfo.platform || 'Platform'} ↗
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setIsViewingPastSolution(false)}
                    style={{
                      background: 'rgba(255,255,255,0.04)',
                      color: 'var(--text-muted)',
                      border: '1px solid var(--glass-border)',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      cursor: 'pointer'
                    }}
                    title="Return to your working draft"
                  >
                    Back to My Code ✕
                  </button>
                </div>
              </div>

              {(loadingPastSolution || githubSync.loadingHistory) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
                  <LoaderCircle size={12} className="animate-spin" /> Loading GitHub solution &amp; commit history…
                </div>
              )}

              {pastSolutionError && !loadingPastSolution && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#fca5a5' }}>
                  <AlertTriangle size={12} /> {pastSolutionError}
                </div>
              )}

              {!loadingPastSolution && githubSync.historyError && (
                <div style={{ fontSize: '10.5px', color: '#fbbf24' }}>
                  History note: {githubSync.historyError}
                </div>
              )}

              {githubSync.history.length > 0 && (
                <div
                  aria-label="GitHub commit history"
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    gap: '6px',
                    overflowX: 'auto',
                    paddingBottom: '2px',
                  }}
                >
                  {githubSync.history.map((c) => {
                    const isSelected = selectedCommitSha === c.sha;
                    const formattedTime = c.committedAt
                      ? new Date(c.committedAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '';
                    return (
                      <button
                        key={c.sha}
                        type="button"
                        disabled={loadingCommitSha === c.sha}
                        onClick={async () => {
                          setSelectedCommitSha(c.sha);
                          setLoadingCommitSha(c.sha);
                          setPastSolutionError(null);
                          try {
                            const res = await githubSync.fetchFromGitHub({ ref: c.sha });
                            if (res.status === 'loaded' && res.data) {
                              setPastSolutionData({
                                code: res.data.sourceCode,
                                language: res.data.language,
                                origin: 'github',
                                filePath: res.data.filePath,
                                commitSha: c.sha,
                                commitMessage: c.message,
                                committedAt: c.committedAt,
                              });
                            } else {
                              setPastSolutionError(res.errorMessage || 'Could not load this commit from GitHub.');
                            }
                          } finally {
                            setLoadingCommitSha(null);
                          }
                        }}
                        style={{
                          flex: '0 0 auto',
                          textAlign: 'left',
                          padding: '4px 8px',
                          borderRadius: '6px',
                          border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border)',
                          background: isSelected ? 'rgba(16,185,129,0.2)' : 'var(--secondary)',
                          color: 'var(--foreground)',
                          fontSize: '10.5px',
                          cursor: 'pointer',
                          maxWidth: '240px',
                        }}
                        title={`${c.message} (${c.shortSha})`}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 700 }}>
                          <span style={{ fontFamily: 'monospace', color: 'var(--primary)' }}>
                            {loadingCommitSha === c.sha ? '…' : c.shortSha}
                          </span>
                          {formattedTime && (
                            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                              <Clock size={9} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 2 }} />
                              {formattedTime}
                            </span>
                          )}
                        </div>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                          {c.message}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            <Suspense fallback={<div className="code-editor-loading">Loading IDE workspace editor…</div>}>
              <Editor
                height="100%"
                language={languageMap[isViewingPastSolution && pastSolutionData?.language ? (pastSolutionData.language as CodeLanguage) : language]}
                theme="vs-dark"
                value={isViewingPastSolution ? (pastSolutionData?.code || '') : code}
                onChange={(v) => {
                  if (isViewingPastSolution) return;
                  handleCodeChange(v || '');
                }}
              beforeMount={registerMonacoIntelliSense}
              onMount={(editor, monaco) => {
                editorRef.current = editor;
                monacoRef.current = monaco;
                registerMonacoIntelliSense(monaco);
              }}
              options={{
                readOnly: isViewingPastSolution,
                minimap: { enabled: false },
                fontSize: 14,
                automaticLayout: true,
                wordWrap: 'on',
                wrappingStrategy: 'advanced',
                wrappingIndent: 'same',
                scrollBeyondLastLine: false,
                lineNumbers: 'on',
                renderLineHighlight: 'all',
                padding: { top: 10, bottom: 10 },
                contextmenu: false,
                glyphMargin: true,
                ...intelliSenseEditorOptions,
              }}
            />
          </Suspense>
        </div>
      </div>
    </div>

      {/* Vertical Resizer Drag Slider between Parallel Terminal & Result */}
        {!isFullscreen && !mobileTab && activeRightTab === 'split' && (
          <div
            className={`vertical-resizer-slider ${isResizingVertical ? 'active' : ''}`}
            onMouseDown={handleVerticalMouseDown}
            title="Drag left or right to resize Terminal & Result (Slider 2)"
          >
            <div className="slider-handle-pill" />
          </div>
        )}

        {/* Console & Testcases Split Container */}
        <div 
          ref={consoleParentContainerRef}
          className="console-testcases-container"
          style={{
            flex: isFullscreen ? '0 0 0' : (activeRightTab === 'results' || mobileTab) ? '1 1 100%' : activeRightTab === 'editor' ? '0 0 0' : `1 1 calc(${100 - editorWidthPct}% - 8px)`,
            width: isFullscreen ? '0' : (activeRightTab === 'results' || mobileTab) ? '100%' : activeRightTab === 'editor' ? '0' : `calc(${100 - editorWidthPct}% - 8px)`,
            height: '100%',
            minWidth: 0,
            display: (isFullscreen || activeRightTab === 'editor') ? 'none' : 'flex',
            flexDirection: 'column',
            gap: 0,
            overflow: 'hidden'
          }}
        >
        {/* Console & Test Results Tabbed Section */}
        <div
          className="oj-console-wrapper"
          style={{
            flex: `0 0 calc(${consoleVsTestcasesSplit}% - 5px)`,
            height: `calc(${consoleVsTestcasesSplit}% - 5px)`,
            minHeight: '100px',
            overflowY: 'auto'
          }}
        >
          <div className="oj-output-header">
            <div className="oj-title-group">
              <span className="oj-output-title">Console & Judge Results</span>
            </div>

            <div className="oj-control-btns">
              <button
                type="button"
                className="btn-run-secondary"
                disabled={running || submitting}
                onClick={runCode}
              >
                {running ? <LoaderCircle size={15} className="animate-spin" /> : <Play size={15} />}
                {running ? 'Running...' : 'Run'}
              </button>

              {problem.source_type === 'CODEFORCES' && (
                <button
                  type="button"
                  className="btn-submit-cf"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: 'var(--primary)',
                    border: '1px solid var(--primary)',
                    color: 'var(--primary-foreground)',
                    fontSize: '13px',
                    padding: '10px 20px',
                    borderRadius: 'var(--radius-md)',
                    fontWeight: 750,
                    cursor: 'pointer',
                    transition: 'opacity 0.2s ease',
                    letterSpacing: '0.25px',
                  }}
                  onClick={() => {
                    navigator.clipboard.writeText(code);
                    setShowCFModal(true);
                    const cfId = problem.external_problem_id || problem.externalId || '';
                    const match = cfId.match(/^(\d+)([A-Z]\d*)$/i);
                    let submitUrl = problem.external_url || `https://codeforces.com/problemset/problem/${cfId}`;
                    if (match) {
                      submitUrl = `https://codeforces.com/contest/${match[1]}/submit?problemIndex=${match[2].toUpperCase()}`;
                    }
                    window.open(submitUrl, '_blank');
                  }}
                >
                  <Zap size={14} /> Submit to Codeforces
                </button>
              )}

              {problem.source_type === 'LEETCODE' && (
                <button
                  type="button"
                  className="btn-submit-lc"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: 'linear-gradient(135deg, #ffa116, #f77f00)',
                    border: 'none',
                    color: 'black',
                    fontSize: '13px',
                    padding: '10px 20px',
                    borderRadius: 'var(--radius-md)',
                    fontWeight: 750,
                    cursor: 'pointer',
                    boxShadow: '0 0 16px rgba(255, 161, 22, 0.35)',
                    transition: 'all 0.2s ease',
                    letterSpacing: '0.25px',
                  }}
                  onClick={() => {
                    navigator.clipboard.writeText(code);
                    setShowLCModal(true);
                    const submitUrl = problem.external_url || problem.sourceUrl || 'https://leetcode.com/problems';
                    window.open(submitUrl, '_blank');
                  }}
                >
                  <Zap size={14} /> Submit to LeetCode
                </button>
              )}

              <button
                type="button"
                className="btn-submit-primary"
                disabled={running || submitting}
                onClick={submitCode}
              >
                {submitting ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />}
                {submitting ? 'Judging...' : 'Submit'}
              </button>
            </div>
          </div>

          {/* On-Demand AI Analysis Panel (only visible after explicit click) */}
          {showToolbarAiModal && (
            <div
              style={{
                margin: '8px 10px 0',
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'var(--card)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 800, color: 'var(--primary)' }}>
                  <Brain size={13} />
                  AI Code Analysis
                  {toolbarAiStatus === 'cached' && <span style={{ fontSize: '10px', opacity: 0.85 }}>(Cached)</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setShowToolbarAiModal(false)}
                  aria-label="Close AI analysis panel"
                  style={{ background: 'transparent', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', padding: 2, display: 'inline-flex' }}
                >
                  <X size={13} />
                </button>
              </div>
              {toolbarAiStatus === 'idle' && (
                <div className="ai-idle-state is-compact">
                  <span className="ai-idle-icon" style={{ width: '30px', height: '30px' }} aria-hidden="true">
                    <Brain size={14} />
                  </span>
                  <p className="ai-idle-title" style={{ fontSize: '12px' }}>Ready to analyze your solution with AI</p>
                </div>
              )}
              {toolbarAiStatus === 'loading' && <AiAnalysisLoadingView compact />}
              {toolbarAiStatus === 'error' && (
                <AiAnalysisErrorView
                  message={toolbarAiError || AI_UNAVAILABLE_MESSAGE}
                  onRetry={handleToolbarAiAnalysis}
                  disabled={!code.trim()}
                />
              )}
              {toolbarAiResult && (toolbarAiStatus === 'real_ai' || toolbarAiStatus === 'cached') && (
                <AiAnalysisResultView analysis={toolbarAiResult} compact />
              )}
            </div>
          )}

          {/* Tab Navigation */}
          <div className="oj-tabs-bar">
            <button
              type="button"
              className={`oj-tab ${activeTab === 'output' ? 'active' : ''}`}
              onClick={() => setActiveTab('output')}
            >
              Output
            </button>
            <button
              type="button"
              className={`oj-tab ${activeTab === 'error' ? 'active' : ''}`}
              onClick={() => setActiveTab('error')}
            >
              Error {errorCount > 0 && <span className="oj-err-badge">{errorCount}</span>}
            </button>
            <button
              type="button"
              className={`oj-tab ${activeTab === 'input' ? 'active' : ''}`}
              onClick={() => setActiveTab('input')}
            >
              Input
            </button>
            <button
              type="button"
              className={`oj-tab ${activeTab === 'tests' ? 'active' : ''}`}
              onClick={() => setActiveTab('tests')}
            >
              Tests
            </button>
            {!battleAiLocked && (
              <button
                type="button"
                className={`oj-tab ${activeTab === 'video' ? 'active' : ''}`}
                onClick={() => setActiveTab('video')}
              >
                <PlayCircle size={13} aria-hidden="true" />
                Video
              </button>
            )}
          </div>

          {/* Console Display Body */}
          <div className="oj-console-body">
            {activeTab === 'output' && (
              isLeetCodeType && batchResult ? (
                batchResult.status === 'COMPILATION_ERROR' ? (
                  <div>
                    <div className="oj-status-banner oj-status-COMPILATION_ERROR">
                      ● Compilation Error
                    </div>
                    <pre className="oj-code-block oj-code-error">
                      {batchResult.compilerOutput || 'Compilation error details not returned.'}
                    </pre>
                  </div>
                ) : (
                  <div>
                    <div className={`oj-status-banner oj-status-${batchResult.status}`}>
                      {batchResult.status === 'ACCEPTED' ? '✓ Accepted — All Cases Passed' : `● ${batchResult.status}`}
                    </div>
                    
                    {/* Results case tabs */}
                    {(() => {
                      let evaluatedCases: any[] = [];
                      try {
                        if (batchResult.runtimeOutput) {
                          evaluatedCases = typeof batchResult.runtimeOutput === 'string'
                            ? JSON.parse(batchResult.runtimeOutput)
                            : batchResult.runtimeOutput;
                        }
                      } catch (e) {}

                      if (evaluatedCases.length === 0) return <p>No case output available.</p>;
                      
                      const activeRes = evaluatedCases[activeResultCaseIdx] || evaluatedCases[0];
                      const isCasePassed = activeRes?.passed || activeRes?.status === 'PASSED';
                      
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                          <div style={{ display: 'flex', gap: '6px', borderBottom: '1px solid var(--glass-border)', paddingBottom: '6px' }}>
                            {evaluatedCases.map((tc, idx) => {
                              const passed = tc.passed || tc.status === 'PASSED';
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  style={{
                                    background: activeResultCaseIdx === idx ? 'rgba(255, 255, 255, 0.05)' : 'transparent',
                                    border: 'none',
                                    color: passed ? 'var(--neon-green)' : '#f87171',
                                    fontSize: '11px',
                                    fontWeight: 'bold',
                                    padding: '4px 10px',
                                    borderRadius: '4px',
                                    cursor: 'pointer'
                                  }}
                                  onClick={() => setActiveResultCaseIdx(idx)}
                                >
                                  {passed ? '✓' : '✗'} Case {idx + 1}
                                </button>
                              );
                            })}
                          </div>

                          {activeRes && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px' }}>
                                <div>
                                  <div style={{ fontSize: '9px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Input</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'rgba(0,0,0,0.2)', border: '1px solid var(--glass-border)', borderRadius: '4px', padding: '6px', fontSize: '11px', fontFamily: 'monospace', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                                    {activeRes.input || 'N/A'}
                                  </pre>
                                </div>
                                <div>
                                  <div style={{ fontSize: '9px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Your Output</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'rgba(0,0,0,0.2)', border: '1px solid var(--glass-border)', borderRadius: '4px', padding: '6px', fontSize: '11px', fontFamily: 'monospace', color: isCasePassed ? 'var(--neon-green)' : '#f87171', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                                    {activeRes.actualOutput || (activeRes.status === 'TIME_LIMIT_EXCEEDED' ? 'Time Limit Exceeded' : 'N/A')}
                                  </pre>
                                </div>
                                {activeRes.expectedOutput ? (
                                  <div>
                                    <div style={{ fontSize: '9px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Expected Output</div>
                                    <pre style={{ margin: '2px 0 0 0', background: 'rgba(0,0,0,0.2)', border: '1px solid var(--glass-border)', borderRadius: '4px', padding: '6px', fontSize: '11px', fontFamily: 'monospace', color: 'var(--text-main)', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                                      {activeRes.expectedOutput}
                                    </pre>
                                  </div>
                                ) : (
                                  <div>
                                    <div style={{ fontSize: '9px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Expected Output</div>
                                    <div style={{ margin: '2px 0 0 0', color: 'var(--text-muted)', fontSize: '11px', fontStyle: 'italic', padding: '4px 0' }}>
                                      (Optional / Not specified)
                                    </div>
                                  </div>
                                )}
                              </div>

                              {!isCasePassed && activeRes.mismatchInfo && Boolean(activeRes.expectedOutput && activeRes.expectedOutput.trim()) && (
                                <div style={{ color: '#f87171', fontSize: '11px', marginTop: '2px' }}>
                                  <div style={{ fontWeight: 700 }}>✗ Mismatch Details:</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '4px', padding: '6px', fontFamily: 'monospace' }}>
                                    {activeRes.mismatchInfo}
                                  </pre>
                                </div>
                              )}

                              {!isCasePassed && activeRes.stderr && (
                                <div style={{ color: '#f87171', fontSize: '11px', marginTop: '2px' }}>
                                  <div style={{ fontWeight: 700 }}>Runtime Stderr:</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '4px', padding: '6px', fontFamily: 'monospace', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                                    {activeRes.stderr}
                                  </pre>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )
              ) : !execResult && !submissionResult ? (
                <div className="oj-empty-state">
                  <div className="oj-terminal-icon-box">
                    <Terminal size={22} />
                    <span className="oj-check-badge">
                      <CheckCircle2 size={12} />
                    </span>
                  </div>
                  <p className="oj-empty-title">Console ready</p>
                  <p className="oj-empty-sub">Click “Run” or “Submit” to inspect output and judge evaluation results.</p>
                </div>
              ) : execResult ? (
                <div>
                  <div className={`oj-status-banner oj-status-${execResult.status}`}>
                    {execResult.status === 'SUCCESS' ? '✓ Program Executed Successfully' : `● ${execResult.status}`}
                  </div>
                  <pre className="oj-code-block">
                    {execResult.stdout ? (
                      execResult.stdout
                    ) : execResult.status !== 'SUCCESS' ? (
                      <span style={{ color: '#f87171' }}>
                        {execResult.stderr || execResult.compileStderr || execResult.message || 'Execution error encountered.'}
                      </span>
                    ) : (
                      <span className="text-secondary">Program executed cleanly with no stdout output.</span>
                    )}
                  </pre>
                </div>
              ) : submissionResult ? (
                <div>
                  <div className={`oj-status-banner oj-status-${submissionResult.status || 'SUCCESS'}`}>
                    {submissionResult.status === 'ACCEPTED' ? '✓ Accepted' : `● ${submissionResult.status || 'Processed'}`}
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--text-main)', margin: '4px 0' }}>
                    Submission ID: <strong style={{ fontFamily: 'monospace' }}>{submissionResult.id || 'N/A'}</strong>
                  </p>
                  <CodeAnalysisRatingSection
                    runtimeMs={typeof submissionResult.execution_time_ms === 'number' ? submissionResult.execution_time_ms : undefined}
                    memoryMb={typeof submissionResult.memory_used_mb === 'number' ? submissionResult.memory_used_mb : undefined}
                    language={language}
                    passedTests={typeof submissionResult.passed_tests === 'number' ? submissionResult.passed_tests : undefined}
                    totalTests={typeof submissionResult.total_tests === 'number' ? submissionResult.total_tests : undefined}
                    xpAwarded={submissionResult.xp_awarded || defaultProblemXp}
                    solveTimeSeconds={lastSolveTime}
                    code={code}
                    problemTitle={problem.title}
                    problemId={problem.id}
                  />
                </div>
              ) : null
            )}

            {activeTab === 'error' && (
              isLeetCodeType && batchResult ? (
                (batchResult.status === 'COMPILATION_ERROR' || batchResult.status === 'SYSTEM_ERROR' || batchResult.status === 'RUNTIME_ERROR' || (batchResult.compilerOutput && batchResult.compilerOutput.trim())) ? (
                  <div>
                    <div className={`oj-status-banner oj-status-${batchResult.status}`}>
                      {batchResult.status === 'COMPILATION_ERROR'
                        ? '● Compilation Error'
                        : batchResult.status === 'SYSTEM_ERROR'
                        ? '⚠ Execution Server Unavailable'
                        : '● Diagnostics Output'}
                    </div>
                    <pre className="oj-code-block oj-code-error">
                      {batchResult.compilerOutput || 'Compilation or runtime error occurred.'}
                    </pre>
                  </div>
                ) : (
                  <div>
                    <div className="oj-status-banner oj-status-SUCCESS">
                      ✓ Clean Build — No Errors
                    </div>
                    <pre className="oj-code-block" style={{ color: '#34d399', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                      ✓ No compilation or runtime errors detected.
                    </pre>
                  </div>
                )
              ) : execResult ? (
                (execResult.status === 'COMPILATION_ERROR' || execResult.status === 'SYSTEM_ERROR' || execResult.status === 'RUNTIME_ERROR' || execResult.compileStderr || execResult.stderr) ? (
                  <div>
                    <div className={`oj-status-banner oj-status-${execResult.status}`}>
                      {execResult.status === 'COMPILATION_ERROR'
                        ? '● Compilation Error'
                        : execResult.status === 'SYSTEM_ERROR'
                        ? '⚠ Execution Server Unavailable'
                        : '● Error Output'}
                    </div>
                    <pre className="oj-code-block oj-code-error">
                      {execResult.compileStderr || execResult.stderr || execResult.message || 'Execution error occurred.'}
                    </pre>
                  </div>
                ) : (
                  <div>
                    <div className="oj-status-banner oj-status-SUCCESS">
                      ✓ Clean Build — No Errors
                    </div>
                    <pre className="oj-code-block" style={{ color: '#34d399', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                      ✓ No compilation or runtime errors detected.
                    </pre>
                  </div>
                )
              ) : submissionResult?.error ? (
                <div>
                  <div className="oj-status-banner oj-status-SYSTEM_ERROR">
                    ● Submission Error
                  </div>
                  <pre className="oj-code-block oj-code-error">{submissionResult.error}</pre>
                </div>
              ) : (
                <div className="oj-empty-state">
                  <p className="oj-empty-sub">No errors recorded.</p>
                </div>
              )
            )}

            {activeTab === 'input' && (
              isLeetCodeType ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {testCases.map((tc, idx) => (
                    <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 'bold' }}>{tc.name}</span>
                      <pre className="oj-code-block">{tc.input || '(Empty)'}</pre>
                    </div>
                  ))}
                </div>
              ) : (
                <pre className="oj-code-block">
                  {customInput ? customInput : <span className="text-secondary">No custom stdin input provided.</span>}
                </pre>
              )
            )}

            {activeTab === 'tests' && (
              submissionResult ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className={`oj-status-banner oj-status-${submissionResult.status || 'SUCCESS'}`}>
                    {submissionResult.status === 'ACCEPTED'
                      ? '✓ Accepted — All Tests Passed'
                      : submissionResult.status === 'WRONG_ANSWER'
                      ? '● Wrong Answer'
                      : submissionResult.status === 'COMPILATION_ERROR'
                      ? '● Compilation Error'
                      : submissionResult.status === 'RUNTIME_ERROR'
                      ? '● Runtime Error'
                      : submissionResult.status === 'TIME_LIMIT_EXCEEDED'
                      ? '● Time Limit Exceeded'
                      : `● ${submissionResult.status}`}
                  </div>

                  {submissionResult.status === 'ACCEPTED' && (
                    <CodeAnalysisRatingSection
                      runtimeMs={typeof submissionResult.execution_time_ms === 'number' ? submissionResult.execution_time_ms : undefined}
                      memoryMb={typeof submissionResult.memory_used_mb === 'number' ? submissionResult.memory_used_mb : undefined}
                      language={language}
                      passedTests={typeof submissionResult.passed_tests === 'number' ? submissionResult.passed_tests : undefined}
                      totalTests={typeof submissionResult.total_tests === 'number' ? submissionResult.total_tests : undefined}
                      xpAwarded={submissionResult.xp_awarded || defaultProblemXp}
                      solveTimeSeconds={lastSolveTime}
                      code={code}
                      problemTitle={problem.title}
                      problemId={problem.id}
                    />
                  )}

                  <div className="oj-testcases-list" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div className="oj-testcases-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--glass-border)', paddingBottom: '8px' }}>
                      <span style={{ fontWeight: 650, fontSize: '13px' }}>Test Cases Evaluated</span>
                      <strong style={{ fontSize: '13px', color: submissionResult.status === 'ACCEPTED' ? 'var(--neon-green)' : '#f87171' }}>
                        {submissionResult.passed_tests || 0} / {submissionResult.total_tests || (samples ? samples.length : 1)} Passed
                      </strong>
                    </div>

                    {(() => {
                      let evaluatedCases: any[] = [];
                      try {
                        if (submissionResult.runtime_output) {
                          evaluatedCases = typeof submissionResult.runtime_output === 'string'
                            ? JSON.parse(submissionResult.runtime_output)
                            : submissionResult.runtime_output;
                        }
                      } catch (e) {
                        console.error("Failed to parse runtime_output:", e);
                      }

                      if (evaluatedCases && evaluatedCases.length > 0) {
                        return evaluatedCases.map((tc, idx) => {
                          const isPassed = tc.passed || tc.status === 'PASSED';
                          const isExtreme = idx === evaluatedCases.length - 1 && evaluatedCases.length > 2;
                          return (
                            <div 
                              key={idx} 
                              style={{ 
                                background: isExtreme ? 'rgba(245, 158, 11, 0.03)' : 'rgba(255, 255, 255, 0.01)', 
                                border: isExtreme ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid var(--glass-border)', 
                                borderRadius: '8px', 
                                padding: '12px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px'
                              }}
                            >
                              {/* Header */}
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 700, fontSize: '12px', color: isExtreme ? '#f59e0b' : 'var(--text-secondary)' }}>
                                  Test Case #{idx + 1} {isExtreme ? '⚡ (Extreme Stress Case)' : ''}
                                </span>
                                <span style={{ 
                                  fontSize: '11px', 
                                  fontWeight: 700, 
                                  color: isPassed ? 'var(--neon-green)' : '#f87171',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px'
                                }}>
                                  {isPassed ? '✓ Passed' : `✗ ${tc.status}`}
                                </span>
                              </div>

                              {/* Details Grid */}
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '8px', marginTop: '4px' }}>
                                <div>
                                  <div style={{ fontSize: '9px', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 700 }}>Input</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'var(--secondary)', border: '1px solid var(--border)', borderRadius: '4px', padding: '6px', fontSize: '11px', fontFamily: 'var(--font-code)', color: 'var(--foreground)', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                                    {tc.input || 'N/A'}
                                  </pre>
                                </div>
                                <div>
                                  <div style={{ fontSize: '9px', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 700 }}>Your Output</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'var(--secondary)', border: '1px solid var(--border)', borderRadius: '4px', padding: '6px', fontSize: '11px', fontFamily: 'var(--font-code)', color: isPassed ? 'var(--primary)' : 'var(--destructive)', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                                    {tc.actualOutput || (tc.status === 'TIME_LIMIT_EXCEEDED' ? 'Time Limit Exceeded' : 'N/A')}
                                  </pre>
                                </div>
                                <div>
                                  <div style={{ fontSize: '9px', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 700 }}>Expected Output</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'var(--secondary)', border: '1px solid var(--border)', borderRadius: '4px', padding: '6px', fontSize: '11px', fontFamily: 'var(--font-code)', color: 'var(--foreground)', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                                    {tc.expectedOutput || 'N/A'}
                                  </pre>
                                </div>
                              </div>

                              {!isPassed && tc.mismatchInfo && (
                                <div style={{ color: '#f87171', fontSize: '12px', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <div style={{ fontWeight: 700 }}>✗ Wrong Answer</div>
                                  <div style={{ background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '4px', padding: '6px', fontFamily: 'monospace', fontSize: '11px' }}>
                                    {tc.mismatchInfo}
                                  </div>
                                </div>
                              )}
                              {!isPassed && tc.stderr && (
                                <div style={{ color: '#f87171', fontSize: '12px', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <div style={{ fontWeight: 700 }}>Diagnostics / Error Output</div>
                                  <pre style={{ margin: '2px 0 0 0', background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '4px', padding: '6px', fontFamily: 'monospace', fontSize: '11px', overflowX: 'auto', whiteSpace: 'pre-wrap', color: '#f87171' }}>
                                    {tc.stderr}
                                  </pre>
                                </div>
                              )}
                            </div>
                          );
                        });
                      }

                      return samples.map((sample, idx) => (
                        <div key={idx} className="oj-testcase-row" style={{ display: 'flex', justifyContent: 'space-between', border: '1px solid var(--glass-border)', borderRadius: '6px', padding: '8px 12px' }}>
                          <span style={{ color: 'var(--text-muted)' }}>{sample.sample_name || `Sample Case #${idx + 1}`}</span>
                          <span className="oj-testcase-passed" style={{ color: 'var(--neon-green)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <CheckCircle2 size={13} /> Passed
                          </span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              ) : (
                <div className="oj-empty-state">
                  <p className="oj-empty-sub">Submit your solution to view test case pass/fail evaluations.</p>
                </div>
              )
            )}
            {activeTab === 'video' && !battleAiLocked && (
              <ConsoleVideoPanel
                key={problem.id}
                problemId={problem.id}
                problemTitle={problem.title}
                youtubeUrl={problem.youtube_url}
                sheetId={problem.navigation?.sheetId ?? null}
                onExpandContainer={() => setConsoleVsTestcasesSplit((prev) => Math.max(prev, 72))}
              />
            )}
          </div>
        </div>

        {/* Horizontal Drag Slider between Console Results & Testcases Panel */}
        <div
          className={`console-testcase-resizer-slider ${isResizingConsoleVsTestcases ? 'active' : ''}`}
          onMouseDown={handleConsoleVsTestcasesMouseDown}
          title="Drag up or down to resize Console Results & Testcases panels"
        >
          <div className="slider-handle-pill" />
        </div>

        {/* Terminal Custom Input Card / Tabbed LeetCode Testcases */}
        {isLeetCodeType ? (
          <div 
            className="oj-input-card leetcode-testcases-panel"
            style={{
              flex: `0 0 calc(${100 - consoleVsTestcasesSplit}% - 5px)`,
              height: `calc(${100 - consoleVsTestcasesSplit}% - 5px)`,
              minHeight: '140px',
              overflowY: 'auto'
            }}
          >
            <div className="oj-input-header">
              <span className="oj-input-title">
                <Terminal size={14} style={{ color: 'var(--neon-cyan)' }} /> Testcases
              </span>
              <div className="oj-icon-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '11px', padding: '2px 10px', height: '26px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', cursor: 'pointer', borderRadius: '4px', fontWeight: 'bold' }}
                  onClick={() => {
                    if (confirm('Reset all test cases to default examples?')) {
                      let reset = (samples || []).map((s, idx) => ({
                        input: s.input,
                        expectedOutput: (s as any).output || s.expected_output || '',
                        name: s.sample_name || `Case ${idx + 1}`
                      }));
                      const serverConstraint = (problem as any)?.constraintTestCase;
                      if (serverConstraint && serverConstraint.input) {
                        reset.push({
                          input: serverConstraint.input,
                          expectedOutput: serverConstraint.expectedOutput || '',
                          name: serverConstraint.name || 'Constraint (Boundary)'
                        });
                      } else {
                        const constraintCase = extractConstraintTestCase(
                          problem.constraints,
                          problem.metadata,
                          samples || [],
                          (problem as any)?.testCases || []
                        );
                        if (constraintCase && !reset.some(c => c.name.toLowerCase().includes('constraint'))) {
                          reset.push(constraintCase);
                        }
                      }
                      setTestCases(reset.length > 0 ? reset : [{ input: '', expectedOutput: '', name: 'Case 1' }]);
                      setActiveTestCaseIdx(0);
                    }
                  }}
                >
                  Reset Cases
                </button>
              </div>
            </div>
            
            {/* Tabs header for cases */}
            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', borderBottom: '1px solid var(--glass-border)', paddingBottom: '8px', marginTop: '6px' }}>
              {testCases.map((tc, idx) => (
                <div 
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: activeTestCaseIdx === idx ? 'var(--subtle-green)' : 'var(--secondary)',
                    border: activeTestCaseIdx === idx ? '1px solid var(--primary)' : '1px solid var(--border)',
                    borderRadius: '6px',
                    padding: '4px 10px'
                  }}
                >
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: activeTestCaseIdx === idx ? 'var(--primary)' : 'var(--muted-foreground)',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      outline: 'none'
                    }}
                    onClick={() => setActiveTestCaseIdx(idx)}
                  >
                    {tc.name}
                  </button>
                  {testCases.length > 1 && (
                    <button
                      type="button"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        fontSize: '12px',
                        padding: '0 2px',
                        lineHeight: 1
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        const updated = testCases.filter((_, i) => i !== idx);
                        setTestCases(updated);
                        setActiveTestCaseIdx(prev => Math.min(prev, updated.length - 1));
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                style={{
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid var(--glass-border)',
                  borderRadius: '6px',
                  color: 'var(--neon-cyan)',
                  fontSize: '12px',
                  padding: '4px 12px',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
                onClick={() => {
                  const nextIdx = testCases.length + 1;
                  setTestCases([...testCases, { input: '', expectedOutput: '', name: `Case ${nextIdx}` }]);
                  setActiveTestCaseIdx(testCases.length);
                }}
              >
                + Add Case
              </button>
            </div>

            {/* Tab content */}
            {testCases[activeTestCaseIdx] && (
              <div 
                style={{ 
                  display: 'grid', 
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', 
                  gap: '12px', 
                  flex: 1, 
                  minHeight: 0, 
                  marginTop: '8px' 
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minHeight: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      Input
                    </span>
                    <button
                      type="button"
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '10px', cursor: 'pointer', padding: '0 4px' }}
                      onClick={() => {
                        const updated = [...testCases];
                        updated[activeTestCaseIdx].input = '';
                        setTestCases(updated);
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  <textarea
                    className="oj-input-textarea"
                    style={{ flex: 1, minHeight: '75px', fontFamily: 'monospace', fontSize: '12px', lineHeight: '1.4', background: 'var(--secondary)', border: '1px solid var(--border)', color: 'var(--foreground)', borderRadius: '6px', padding: '8px' }}
                    value={testCases[activeTestCaseIdx].input}
                    onChange={(e) => {
                      const updated = [...testCases];
                      updated[activeTestCaseIdx].input = e.target.value;
                      setTestCases(updated);
                    }}
                    placeholder="LeetCode inputs (e.g. 2 or [2,7,11,15]\n9)"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minHeight: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--foreground)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      Expected Output {testCases[activeTestCaseIdx].expectedOutput ? '(Fed ✓)' : '(Optional)'}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        title="Auto-feed expected output from judge or reference solution"
                        style={{ background: 'none', border: 'none', color: 'var(--primary)', fontSize: '10px', cursor: 'pointer', padding: '0 4px', fontWeight: 700 }}
                        onClick={async () => {
                          const curCase = testCases[activeTestCaseIdx];
                          if (!curCase?.input || !problemId) return;
                          try {
                            const res = await fetch('/api/coding/testcases/expected', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ problemId, input: curCase.input })
                            });
                            const data = await res.json();
                            if (data?.expectedOutput) {
                              const updated = [...testCases];
                              updated[activeTestCaseIdx].expectedOutput = data.expectedOutput;
                              setTestCases(updated);
                            }
                          } catch {}
                        }}
                      >
                        ⚡ Auto-Feed
                      </button>
                      <button
                        type="button"
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '10px', cursor: 'pointer', padding: '0 4px' }}
                        onClick={() => {
                          const updated = [...testCases];
                          updated[activeTestCaseIdx].expectedOutput = '';
                          setTestCases(updated);
                        }}
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <textarea
                    className="oj-input-textarea"
                    style={{ flex: 1, minHeight: '75px', fontFamily: 'monospace', fontSize: '12px', lineHeight: '1.4', background: 'rgba(0, 0, 0, 0.35)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '6px', padding: '8px' }}
                    value={testCases[activeTestCaseIdx].expectedOutput}
                    onChange={(e) => {
                      const updated = [...testCases];
                      updated[activeTestCaseIdx].expectedOutput = e.target.value;
                      setTestCases(updated);
                    }}
                    placeholder="Expected output (e.g. 2 or [0,1])"
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div 
            className="oj-input-card"
            style={{
              flex: `0 0 calc(${100 - consoleVsTestcasesSplit}% - 5px)`,
              height: `calc(${100 - consoleVsTestcasesSplit}% - 5px)`,
              minHeight: '120px',
              overflowY: 'auto'
            }}
          >
            <div className="oj-input-header">
              <span className="oj-input-title">
                <Terminal size={14} style={{ color: 'var(--neon-cyan)' }} /> Custom Stdin Input
              </span>
              <div className="oj-icon-actions" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {samples && samples.length > 0 && (
                  <select
                    aria-label="Select sample input example"
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--glass-border)',
                      color: 'var(--neon-cyan)',
                      fontSize: '11px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      cursor: 'pointer',
                    }}
                    onChange={(e) => {
                      const idx = parseInt(e.target.value, 10);
                      if (!isNaN(idx) && samples[idx]) {
                        setCustomInput(samples[idx].input);
                        setActiveTab('input');
                      }
                    }}
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Use Example...
                    </option>
                    {samples.map((s, idx) => (
                      <option key={idx} value={idx}>
                        {s.sample_name || `Example ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="oj-icon-btn"
                  aria-label="Clear input content"
                  title="Clear custom input"
                  onClick={() => setCustomInput('')}
                >
                  <Trash2 size={13} />
                </button>
                <button
                  type="button"
                  className="oj-icon-btn"
                  aria-label="Copy custom input"
                  title="Copy input"
                  onClick={() => {
                    if (customInput) navigator.clipboard.writeText(customInput);
                  }}
                >
                  <Copy size={13} />
                </button>
              </div>
            </div>
            <textarea
              className="oj-input-textarea"
              value={customInput}
              placeholder="Paste or enter custom test stdin input here..."
              onChange={(e) => setCustomInput(e.target.value)}
            />
          </div>
        )}
      </div>
      </div>

      {showCFModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.82)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          backdropFilter: 'blur(8px)',
          padding: '16px'
        }}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Codeforces Submit Gateway"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setShowCFModal(false);
          }}
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            padding: '28px',
            maxWidth: '500px',
            width: '100%',
            color: 'var(--text-main)',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.6)',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            animation: 'fadeInUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
          }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--primary)' }}>
                Codeforces Submit Gateway
              </h3>
              <button
                type="button"
                onClick={() => setShowCFModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', display: 'flex' }}
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>
            
            <div style={{
              background: 'var(--subtle-green)',
              border: '1px solid var(--border)',
              padding: '14px 16px',
              borderRadius: 'var(--radius-md)',
              color: 'var(--primary)',
              fontWeight: 700,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}>
              <Zap size={15} style={{ animation: 'pulse 2s infinite' }} /> Secure Redirect Integration Active
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                BCE respects your account privacy. To keep your login credentials 100% secure, direct solution submission is executed through Codeforces' official gateway.
              </p>

              {/* Steps checklist */}
              <div style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid var(--glass-border)',
                borderRadius: '8px',
                padding: '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#10b981', fontWeight: 600 }}>
                  ✓ Source Code copied to clipboard
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  ● Selected language: <strong style={{ color: 'var(--neon-purple)', fontFamily: 'monospace' }}>{language === 'cpp17' ? 'C++17' : language.toUpperCase()}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  ● Target URL: <span style={{ color: 'var(--neon-cyan)', textDecoration: 'underline', fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '240px' }}>
                    {(() => {
                      const cfId = problem.external_problem_id || problem.externalId || '';
                      const match = cfId.match(/^(\d+)([A-Z]\d*)$/i);
                      return match ? `contest/${match[1]}/submit` : 'problemset/submit';
                    })()}
                  </span>
                </div>
              </div>
              
              <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5', fontStyle: 'italic' }}>
                Next: Paste your code (Ctrl+V) and click "Submit" on Codeforces.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '12px', marginTop: '8px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setShowCFModal(false)}
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-secondary)',
                  padding: '10px 20px',
                  borderRadius: 'var(--radius-sm)',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 600,
                  transition: 'background 0.2s'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(code);
                  setShowCFModal(false);
                  const cfId = problem.external_problem_id || problem.externalId || '';
                  const match = cfId.match(/^(\d+)([A-Z]\d*)$/i);
                  let submitUrl = problem.external_url || `https://codeforces.com/problemset/problem/${cfId}`;
                  if (match) {
                    submitUrl = `https://codeforces.com/contest/${match[1]}/submit?problemIndex=${match[2].toUpperCase()}`;
                  }
                  window.open(submitUrl, '_blank');
                }}
                style={{
                  background: 'var(--primary)',
                  border: 'none',
                  color: 'var(--primary-foreground)',
                  padding: '10px 24px',
                  borderRadius: 'var(--radius-sm)',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 700,
                  boxShadow: 'var(--shadow-sm)',
                  transition: 'transform 0.2s'
                }}
                onMouseOver={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; }}
                onMouseOut={(e) => { e.currentTarget.style.transform = 'translateY(0)'; }}
              >
                Go to Submit Portal ↗
              </button>
            </div>
          </div>
        </div>
      )}

      {showLCModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.82)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          backdropFilter: 'blur(8px)',
          padding: '16px'
        }}>
          <div style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--glass-border)',
            borderRadius: 'var(--radius-lg)',
            padding: '28px',
            maxWidth: '500px',
            width: '100%',
            color: 'var(--text-main)',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.6), 0 0 40px rgba(255, 161, 22, 0.15)',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            animation: 'fadeInUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, background: 'linear-gradient(135deg, #ffa116, #f77f00)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                LeetCode Submit Gateway
              </h3>
              <button
                type="button"
                onClick={() => setShowLCModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', display: 'flex' }}
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>
            
            <div style={{
              background: 'rgba(255, 161, 22, 0.05)',
              border: '1px solid rgba(255, 161, 22, 0.2)',
              padding: '14px 16px',
              borderRadius: 'var(--radius-md)',
              color: '#ffa116',
              fontWeight: 700,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: 'inset 0 0 10px rgba(255, 161, 22, 0.05)'
            }}>
              <Zap size={15} style={{ animation: 'pulse 2s infinite' }} /> Secure Redirect Integration Active
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                BCE respects your account privacy. To keep your login credentials 100% secure, direct solution submission is executed through LeetCode's official gateway.
              </p>

              {/* Steps checklist */}
              <div style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid var(--glass-border)',
                borderRadius: '8px',
                padding: '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#10b981', fontWeight: 600 }}>
                  ✓ Source Code copied to clipboard
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  ● Selected language: <strong style={{ color: 'var(--neon-purple)', fontFamily: 'monospace' }}>{language === 'cpp17' ? 'C++17' : language.toUpperCase()}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  ● Target URL: <span style={{ color: 'var(--neon-cyan)', textDecoration: 'underline', fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '240px' }}>
                    {problem.external_url || problem.sourceUrl || 'leetcode.com/problems'}
                  </span>
                </div>
              </div>
              
              <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5', fontStyle: 'italic' }}>
                Next: Paste your code (Ctrl+V) and click "Submit" on LeetCode.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '12px', marginTop: '8px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setShowLCModal(false)}
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-secondary)',
                  padding: '10px 20px',
                  borderRadius: 'var(--radius-sm)',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 600,
                  transition: 'background 0.2s'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(code);
                  setShowLCModal(false);
                  const submitUrl = problem.external_url || problem.sourceUrl || 'https://leetcode.com/problems';
                  window.open(submitUrl, '_blank');
                }}
                style={{
                  background: 'linear-gradient(135deg, #ffa116, #f77f00)',
                  border: 'none',
                  color: 'black',
                  padding: '10px 24px',
                  borderRadius: 'var(--radius-sm)',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 700,
                  boxShadow: '0 4px 15px rgba(255, 161, 22, 0.3)',
                  transition: 'transform 0.2s'
                }}
                onMouseOver={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; }}
                onMouseOut={(e) => { e.currentTarget.style.transform = 'translateY(0)'; }}
              >
                Go to Submit Portal ↗
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submission Success Celebration & Real Code Analysis Popup mounted directly to body */}
      {showSuccessModal && typeof document !== 'undefined' && createPortal(
        <div 
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            background: 'rgba(3, 7, 18, 0.90)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2147483647,
            padding: '20px',
            animation: 'fadeIn 0.2s ease-out',
            boxSizing: 'border-box',
            overflow: 'hidden'
          }}
          onClick={() => setShowSuccessModal(false)}
        >
          <div 
            className="code-celebration-modal-card no-scrollbar"
            style={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: '20px',
              maxWidth: 'min(1040px, 95vw)',
              width: '100%',
              maxHeight: '94vh',
              overflow: 'hidden',
              scrollbarWidth: 'none',
              msOverflowStyle: 'none',
              boxShadow: 'var(--shadow-lg)',
              padding: '18px 22px',
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close button */}
            <button 
              type="button"
              onClick={() => setShowSuccessModal(false)}
              style={{
                position: 'absolute',
                top: '14px',
                right: '14px',
                zIndex: 5,
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                borderRadius: '50%',
                width: '30px',
                height: '30px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--muted-foreground)',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--foreground)'; e.currentTarget.style.background = 'var(--border)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--muted-foreground)'; e.currentTarget.style.background = 'var(--secondary)'; }}
            >
              <X size={15} />
            </button>

            <CodeAnalysisRatingSection
              layout="split"
              runtimeMs={typeof submissionResult?.execution_time_ms === 'number' ? submissionResult.execution_time_ms : undefined}
              memoryMb={typeof submissionResult?.memory_used_mb === 'number' ? submissionResult.memory_used_mb : undefined}
              language={language}
              passedTests={typeof submissionResult?.passed_tests === 'number' ? submissionResult.passed_tests : undefined}
              totalTests={typeof submissionResult?.total_tests === 'number' ? submissionResult.total_tests : undefined}
              xpAwarded={submissionResult?.xp_awarded || defaultProblemXp}
              solveTimeSeconds={lastSolveTime}
              code={code}
              problemTitle={problem.title}
              problemId={problem.id}
              headerSlot={(
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--secondary)', border: '1px solid var(--border)', borderRadius: '12px', padding: '10px 12px' }}>
                  <div 
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '50%',
                      background: 'var(--subtle-green)',
                      border: '2px solid var(--primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Trophy size={21} style={{ color: 'var(--primary)' }} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 900, margin: 0, color: 'var(--foreground)' }}>
                        Problem Solved!
                      </h3>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'var(--subtle-green)', border: '1px solid var(--border)', borderRadius: '9999px', padding: '2px 10px', fontSize: '11px', fontWeight: 800, color: 'var(--primary)' }}>
                        <Zap size={12} style={{ color: 'var(--primary)', fill: 'var(--primary)' }} /> +{submissionResult?.xp_awarded || defaultProblemXp} XP Credited!
                      </span>
                    </div>
                    <p style={{ fontSize: '11.5px', color: 'var(--muted-foreground)', margin: '3px 0 0 0', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {problem.title}
                      {lastSolveTime > 0 && (
                        <span style={{ color: 'var(--primary)', marginLeft: '8px' }}>
                          • ⏱️ {Math.floor(lastSolveTime / 60)}m {lastSolveTime % 60}s
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              )}
              footerSlot={(
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <PlatformLinkIcons
                    links={getProblemExternalLinks(problem)}
                    size="md"
                    showProblemId
                    prefixLabel="Practice on:"
                  />
                  <div style={{ display: 'flex', gap: '10px' }}>
                    {problem.navigation?.nextProblemId && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowSuccessModal(false);
                          const sheetParam = problem.navigation?.sheetId ? `?sheet=${problem.navigation.sheetId}` : '';
                          router.push(`/code-arena/problems/${problem.navigation?.nextProblemId}${sheetParam}`);
                        }}
                        style={{
                          flex: 1,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '10px 16px',
                          borderRadius: '10px',
                          background: 'var(--primary)',
                          color: 'var(--primary-foreground)',
                          fontSize: '12.5px',
                          fontWeight: 800,
                          border: 'none',
                          cursor: 'pointer',
                          boxShadow: 'var(--shadow-sm)',
                          transition: 'all 0.2s ease',
                        }}
                      >
                        Next Problem <ArrowRight size={14} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowSuccessModal(false)}
                      style={{
                        flex: problem.navigation?.nextProblemId ? '0 0 auto' : '1',
                        padding: '10px 16px',
                        borderRadius: '10px',
                        background: 'var(--secondary)',
                        border: '1px solid var(--border)',
                        color: 'var(--foreground)',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                      }}
                    >
                      Close &amp; Continue
                    </button>
                  </div>
                </div>
              )}
              onCrossQuestionAgent={(typedQ, analysis) => {
                setShowSuccessModal(false);
                const metaParts: string[] = [language];
                if (analysis?.overallRating !== undefined) metaParts.push(`Score ${analysis.overallRating}/10`);
                if (analysis?.analyzedTime) metaParts.push(`TC: ${analysis.analyzedTime}`);
                if (analysis?.analyzedSpace) metaParts.push(`SC: ${analysis.analyzedSpace}`);
                const metaSummary = metaParts.join(', ');
                const contextPrompt = typedQ?.trim()
                  ? `Problem: "${problem.title}" (${metaSummary}). Follow-up question: ${typedQ.trim()}`
                  : `I just solved "${problem.title}" (${metaSummary}).${analysis?.optimizationTip ? ` AI suggestion: "${analysis.optimizationTip}".` : ''} Let's review my approach, potential edge cases, and better alternatives.`;
                if (smartAgentSession?.openDrawer) {
                  smartAgentSession.openDrawer(contextPrompt);
                } else {
                  window.dispatchEvent(new CustomEvent('code-arena:open-ai-drawer'));
                }
              }}
            />
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
