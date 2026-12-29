'use client';

import React, { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Button from '@/components/ui/Button';
import Link from 'next/link';
import { useSmartAgentSession, type SmartAgentMessage } from '../context/SmartAgentSessionContext';
import DualAudioVisualizer from './DualAudioVisualizer';
import MarkdownRenderer from '@/components/ui/MarkdownRenderer';
import ProgressBarMascot from '@/components/shared/ProgressBarMascot';
import {
  X, Send, Mic, MicOff, Bot, User, ArrowRight, RefreshCw,
  ExternalLink, AlertTriangle, Terminal, HelpCircle, Loader2, Volume2, VolumeX, Square, Trash2, CheckCircle2, AlertCircle, Maximize2, Minimize2, Database, ChevronDown, ChevronUp
} from 'lucide-react';

const QUICK_COMMANDS = [
  '• What is the error?',
  '• Fix my code',
  '• Time & space complexity',
  '• Open my DSA sheet',
  '• Open problem 4',
  '• Search this problem on YouTube',
];

function AgentActivityCard({ msg }: { msg: any }) {
  const [showDevDetails, setShowDevDetails] = useState(false);

  const rawContent = msg.content || '';
  const toolName = msg.toolExecuted || 'action';

  let targetName = msg.expectedEntity?.title || 'Page Element';
  if (!msg.expectedEntity?.title) {
    const cleanStr = rawContent
      .replace(/^Executed:\s*/i, '')
      .replace(/^Executing\s*/i, '')
      .replace(/^Opening\s*/i, '')
      .replace(/agent-el-[a-zA-Z0-9_-]+/g, '')
      .replace(/["']/g, '')
      .trim();
    if (cleanStr.length > 0) {
      const firstLine = cleanStr.split('\n')[0].trim();
      targetName = firstLine.length > 42 ? `${firstLine.slice(0, 42)}...` : firstLine;
    }
  }

  return (
    <div style={{
      background: 'var(--subtle-green)',
      border: '1px solid var(--subtle-green-border, var(--border))',
      borderRadius: '6px',
      padding: '6px 10px',
      fontSize: '11px',
      color: 'var(--foreground)',
      width: '100%',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: 'var(--primary)', marginBottom: '3px', fontSize: '11px' }}>
        <Bot size={13} /> Debuggerzz AI Activity
      </div>
      <div style={{ fontSize: '11.5px', lineHeight: 1.4 }}>{targetName}</div>

      <button
        type="button"
        onClick={() => setShowDevDetails((v) => !v)}
        style={{
          marginTop: '6px',
          background: 'transparent',
          border: '1px solid var(--border)',
          borderRadius: '4px',
          padding: '2px 7px',
          color: 'var(--muted-foreground)',
          fontSize: '10px',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
        }}
      >
        {showDevDetails ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        <span>Details</span>
      </button>

      {showDevDetails && (
        <div style={{
          marginTop: '5px',
          padding: '6px 8px',
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: '4px',
          fontSize: '10px',
          fontFamily: 'monospace',
          color: 'var(--muted-foreground)',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
        }}>
          <div>Tool: {toolName}</div>
          {msg.expectedEntity?.type && <div>Entity: {msg.expectedEntity.type}</div>}
          {msg.navigationState && <div>Status: {msg.navigationState}</div>}
        </div>
      )}
    </div>
  );
}

function AgentActionPlanCard({ plan }: { plan: any }) {
  const completedSteps = plan.steps.filter((s: any) => s.status === 'success').length;
  const totalSteps = plan.steps.length;
  const progressPct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;

  return (
    <div style={{
      background: 'var(--card)',
      border: '1px solid var(--border)',
      borderRadius: '10px',
      padding: '10px 12px',
      fontSize: '12px',
      color: 'var(--foreground)',
      width: '100%',
      marginBottom: '6px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: 'var(--primary)', marginBottom: '6px' }}>
        <Terminal size={13} /> Autonomous Action Plan
      </div>
      <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', marginBottom: '6px' }}>{plan.goal}</div>
      <div style={{ position: 'relative', width: '100%', height: '4px', background: 'var(--secondary)', borderRadius: '2px', marginBottom: '8px' }}>
        <div style={{
          width: `${progressPct}%`,
          height: '100%',
          background: plan.status === 'failed' ? 'var(--destructive)' : 'var(--primary)',
          borderRadius: '2px',
          transition: 'width 0.3s ease-out',
        }} />
        <ProgressBarMascot percent={progressPct} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
        {plan.steps.map((step: any) => (
          <div key={step.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px' }}>
            <span style={{ flex: 1, color: step.status === 'failed' ? 'var(--destructive)' : step.status === 'success' ? 'var(--primary)' : 'var(--muted-foreground)' }}>
              {step.label || step.action}
            </span>
            {step.status === 'executing' && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite', color: 'var(--primary)' }} />}
          </div>
        ))}
      </div>
    </div>
  );
}

const ChatMessageRow = memo(function ChatMessageRow({
  msg,
  onConfirm,
  onNavigateLink,
}: {
  msg: SmartAgentMessage;
  onConfirm: (toolName: string, args: any) => void;
  onNavigateLink: () => void;
}) {
  const isUser = msg.role === 'user';
  const showActivityCard = !isUser && Boolean(msg.toolExecuted);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: isUser ? 'flex-end' : 'flex-start', gap: '2px', minWidth: 0 }}>
      <div
        style={{
          display: 'flex',
          gap: '6px',
          maxWidth: '94%',
          minWidth: 0,
          alignItems: 'flex-start',
          flexDirection: isUser ? 'row-reverse' : 'row',
        }}
      >
        <div
          style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            background: isUser ? 'var(--primary)' : 'var(--subtle-green)',
            color: isUser ? 'var(--primary-foreground)' : 'var(--primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            border: isUser ? 'none' : '1px solid var(--border)',
          }}
        >
          {isUser ? <User size={13} /> : <Bot size={14} />}
        </div>

        <div
          style={{
            background: isUser ? 'var(--subtle-green)' : 'var(--card)',
            border: isUser ? '1px solid var(--primary)' : '1px solid var(--border)',
            borderRadius: '8px',
            padding: '7px 10px',
            color: 'var(--foreground)',
            fontSize: '12.5px',
            lineHeight: 1.45,
            minWidth: 0,
            overflowWrap: 'anywhere',
            minHeight: msg.isStreaming && !msg.content ? '30px' : undefined,
          }}
        >
          {showActivityCard ? (
            <AgentActivityCard msg={msg} />
          ) : (
            <>
              {msg.navigationState === 'VERIFIED' && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px', color: 'var(--primary)', background: 'var(--subtle-green)', padding: '1px 6px', borderRadius: '4px', marginBottom: '4px' }}>
                  <CheckCircle2 size={10} /> Verified
                </div>
              )}
              {msg.navigationState === 'FAILED' && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px', color: '#f87171', background: 'rgba(239, 68, 68, 0.1)', padding: '1px 6px', borderRadius: '4px', marginBottom: '4px' }}>
                  <AlertCircle size={10} /> Failed
                </div>
              )}
              {msg.navigationState === 'NOT_FOUND' && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px', color: 'var(--muted-foreground)', background: 'var(--secondary)', padding: '1px 6px', borderRadius: '4px', marginBottom: '4px' }}>
                  <AlertTriangle size={10} /> Not Found
                </div>
              )}
              {msg.content ? (
                <MarkdownRenderer content={msg.content} compact />
              ) : msg.isStreaming ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--muted-foreground)', fontSize: '11.5px' }}>
                  <Loader2 size={12} style={{ animation: 'spin 1s linear infinite', color: 'var(--primary)' }} />
                  Thinking...
                </span>
              ) : null}
              {msg.isStreaming && msg.content && (
                <span className="agent-stream-caret" aria-hidden="true" />
              )}
            </>
          )}

          {msg.actions && msg.actions.length > 0 && (
            <div style={{ marginTop: '8px', display: 'flex', gap: '6px', flexWrap: 'wrap', paddingTop: '6px', borderTop: '1px solid var(--border)' }}>
              {msg.actions.map((act, aIdx) =>
                act.isExternal ? (
                  <a key={aIdx} href={act.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                    <Button variant="secondary" size="sm" style={{ fontSize: '11px', padding: '4px 10px', height: 'auto', gap: '4px' }}>
                      {act.label} <ExternalLink size={12} />
                    </Button>
                  </a>
                ) : (
                  <Link key={aIdx} href={act.url} style={{ textDecoration: 'none' }} onClick={onNavigateLink}>
                    <Button variant="primary" size="sm" style={{ fontSize: '11px', padding: '4px 10px', height: 'auto', gap: '4px' }}>
                      {act.label} <ArrowRight size={12} />
                    </Button>
                  </Link>
                )
              )}
            </div>
          )}

          {msg.requiresConfirmation && (
            <div style={{ marginTop: '8px', padding: '8px', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px' }}>
              <p style={{ margin: 0, fontSize: '11.5px', color: '#f87171', fontWeight: 700, marginBottom: '6px' }}>
                {msg.requiresConfirmation.promptMessage}
              </p>
              <Button
                variant="danger"
                size="sm"
                style={{ fontSize: '11px', padding: '4px 10px' }}
                onClick={() => onConfirm(msg.requiresConfirmation!.toolName, msg.requiresConfirmation!.args)}
              >
                Confirm
              </Button>
            </div>
          )}
        </div>
      </div>

      {msg.timestamp && (
        <span style={{ fontSize: '9.5px', color: 'var(--muted-foreground)', padding: '0 4px' }}>
          {msg.timestamp}
        </span>
      )}
    </div>
  );
});

export default function SmartAgentDrawer() {
  const [mounted, setMounted] = useState(false);
  const [battleAiLocked, setBattleAiLocked] = useState(false);
  const {
    isOpen,
    isMaximized,
    setIsMaximized,
    isWrapped,
    toggleWrap,
    closeDrawer,
    messages,
    executionState,
    realtimeVoiceState,
    connectionState,
    inputVal,
    setInputVal,
    isLoading,
    isListening,
    isTranscribing,
    isSpeaking,
    isVoiceMode,
    setIsVoiceMode,
    interimTranscript,
    voiceNotice,
    setVoiceNotice,
    handleSendPrompt,
    stopSpeech,
    stopVoiceSession,
    toggleVoiceRecording,
    memorySummary,
    clearMemory,
    clearConversation,
    getDynamicLoadingText,
    activeProvider,
    activeActionPlan,
  } = useSmartAgentSession();

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const prevMsgCountRef = useRef<number>(messages.length);

  useEffect(() => {
    setMounted(true);
    if (typeof document !== 'undefined') {
      setBattleAiLocked(document.documentElement.dataset.battleAiLocked === '1');
    }
    const handleAiLock = (ev: Event) => {
      const locked = Boolean((ev as CustomEvent)?.detail?.locked);
      setBattleAiLocked(locked);
    };
    window.addEventListener('bce:battle-ai-lock', handleAiLock);
    return () => window.removeEventListener('bce:battle-ai-lock', handleAiLock);
  }, []);

  useEffect(() => {
    if (battleAiLocked && isOpen) {
      closeDrawer();
      stopVoiceSession();
    }
  }, [battleAiLocked, isOpen, closeDrawer, stopVoiceSession]);

  useEffect(() => {
    if (isOpen && !isMaximized && !isWrapped) {
      document.body.classList.remove('sidebar-is-collapsed');
      document.body.classList.add('agent-drawer-open');
    } else {
      document.body.classList.remove('agent-drawer-open');
      if (!isOpen && typeof document !== 'undefined') {
        const sidebarElem = document.querySelector('.sidebar');
        const sidebarIsCollapsed = sidebarElem?.classList.contains('is-collapsed');
        if (sidebarIsCollapsed) {
          document.body.classList.add('sidebar-is-collapsed');
        }
      }
    }
    return () => {
      document.body.classList.remove('agent-drawer-open');
    };
  }, [isOpen, isMaximized, isWrapped]);

  // Smooth scroll only when a new message is added; instant auto scroll during token streaming to prevent layout jank
  useEffect(() => {
    if (!isOpen) return;
    const isNewMessage = messages.length !== prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;
    const lastStreaming = Boolean(messages[messages.length - 1]?.isStreaming);
    messagesEndRef.current?.scrollIntoView({ behavior: lastStreaming || !isNewMessage ? 'auto' : 'smooth', block: 'end' });
  }, [isOpen, messages, isLoading]);

  useEffect(() => {
    return () => {
      stopVoiceSession();
    };
  }, []);

  if (!mounted || battleAiLocked) return null;
  if (!isOpen && !isWrapped) return null;

  const isStreamingLast = Boolean(messages[messages.length - 1]?.isStreaming);

  if (isWrapped && mounted) {
    const wrappedBarContent = (
      <div
        className="smart-agent-wrapped-bar"
        style={{
          position: 'fixed',
          bottom: '20px',
          right: '20px',
          zIndex: 1000000,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '8px',
        }}
      >
        {interimTranscript && (
          <div style={{ background: 'var(--card)', border: '1px solid var(--primary)', borderRadius: '10px', padding: '6px 12px', fontSize: '12px', color: 'var(--foreground)', maxWidth: '300px', fontStyle: 'italic' }}>
            &ldquo;{interimTranscript}...&rdquo;
          </div>
        )}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'var(--card)',
            border: '1px solid var(--primary)',
            boxShadow: 'var(--shadow-lg)',
            borderRadius: '24px',
            padding: '6px 14px',
            cursor: 'pointer',
            userSelect: 'none',
          }}
          onClick={toggleWrap}
          title="Expand Debuggerzz AI"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleWrap();
            }}
            style={{ background: 'var(--subtle-green)', color: 'var(--primary)', border: '1px solid var(--border)', borderRadius: '50%', width: '26px', height: '26px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            title="Expand Debuggerzz AI"
          >
            <ChevronUp size={15} />
          </button>
          <Bot size={15} style={{ color: 'var(--primary)' }} />
          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--foreground)' }}>
            Debuggerzz AI
          </span>
          <span style={{ fontSize: '10.5px', color: 'var(--primary)', fontWeight: 600 }}>
            {isListening ? 'Listening...' : isSpeaking ? 'Speaking...' : isLoading ? 'Thinking...' : 'Ready'}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleVoiceRecording();
            }}
            style={{ background: isListening ? 'var(--subtle-green)' : 'var(--secondary)', border: '1px solid var(--border)', color: isListening ? 'var(--primary)' : 'var(--muted-foreground)', borderRadius: '50%', width: '26px', height: '26px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            title={isListening ? 'Stop Voice' : 'Start Voice'}
          >
            {isListening ? <Square size={11} /> : <Mic size={13} />}
          </button>
        </div>
      </div>
    );

    return createPortal(wrappedBarContent, document.body);
  }

  const drawerContent = (
    <>
      <style>{`
        .agent-stream-caret {
          display: inline-block;
          width: 6px;
          height: 12px;
          margin-left: 2px;
          vertical-align: text-bottom;
          background: var(--primary);
          border-radius: 1px;
          animation: agentCaretBlink 0.9s steps(1) infinite;
        }
        @keyframes agentCaretBlink {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0; }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .agent-stream-caret { animation: none; opacity: 0.7; }
        }
        @media (max-width: 768px) {
          .smart-agent-container.in-sidebar {
            top: 0 !important;
            bottom: 0 !important;
            left: 0 !important;
            right: 0 !important;
            width: 100vw !important;
            max-width: 100vw !important;
            border-left: none !important;
            box-shadow: none !important;
          }
          .smart-agent-wrapped-bar {
            right: 10px !important;
            bottom: 15px !important;
            max-width: calc(100vw - 20px) !important;
          }
          .smart-agent-container input[type="text"] {
            font-size: 16px !important;
          }
        }
      `}</style>
      <div
        className={`smart-agent-container ${isMaximized ? 'is-maximized' : 'in-sidebar'}`}
        style={
          isMaximized
            ? {
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(0, 0, 0, 0.72)',
                zIndex: 1000000,
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
              }
            : {
                position: 'fixed',
                right: 0,
                top: '64px',
                bottom: 0,
                width: '400px',
                maxWidth: '92vw',
                display: 'flex',
                flexDirection: 'column',
                background: 'var(--background)',
                borderLeft: '1px solid var(--border)',
                boxShadow: 'var(--shadow-lg)',
                boxSizing: 'border-box',
                zIndex: 1000000,
              }
        }
      >
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--background)', position: 'relative' }}>
          {/* HEADER */}
          <div style={{ padding: '8px 10px', background: 'var(--card)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minWidth: 0 }}>
            <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--foreground)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Debuggerzz Agent
                </h3>
                {activeProvider ? (
                  <span style={{ fontSize: '10px', color: 'var(--primary)', background: 'var(--subtle-green)', border: '1px solid var(--border)', padding: '1px 6px', borderRadius: '10px', fontWeight: 700 }}>
                    ✓ {activeProvider === 'gemini' ? 'Gemini' : activeProvider === 'groq' ? 'Groq' : 'Grok'}
                  </span>
                ) : (
                  <Link href="/settings/ai-agent" style={{ textDecoration: 'none' }} onClick={closeDrawer}>
                    <span style={{ fontSize: '10px', color: 'var(--primary)', background: 'var(--subtle-green)', border: '1px solid var(--primary)', padding: '2px 7px', borderRadius: '10px', fontWeight: 700 }}>
                      Connect AI
                    </span>
                  </Link>
                )}
              </div>
              <p style={{ margin: 0, fontSize: '10px', color: 'var(--muted-foreground)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {isMaximized ? 'Full-Screen AI Workspace' : activeProvider ? `Fast mode • Audio ${isVoiceMode ? 'ON' : 'OFF'}` : 'Connect Gemini, Groq, or Grok'}
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              {/* Stop active TTS speech cleanly */}
              {isSpeaking && (
                <button
                  type="button"
                  onClick={stopSpeech}
                  title="Stop Audio Playback"
                  aria-label="Stop audio playback"
                  style={{ padding: '5px 7px', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.12)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.35)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10px', fontWeight: 700 }}
                >
                  <Square size={11} />
                </button>
              )}

              {/* AUDIO / SPEAKER TOGGLE (OFF BY DEFAULT) */}
              <button
                type="button"
                onClick={() => {
                  const nextMode = !isVoiceMode;
                  setIsVoiceMode(nextMode);
                  if (!nextMode) stopSpeech();
                }}
                aria-label={isVoiceMode ? 'Disable AI voice responses' : 'Enable AI voice responses'}
                aria-pressed={isVoiceMode}
                style={{
                  padding: '6px 7px',
                  borderRadius: '7px',
                  background: isVoiceMode ? 'var(--subtle-green)' : 'var(--secondary)',
                  color: isVoiceMode ? 'var(--primary)' : 'var(--muted-foreground)',
                  border: isVoiceMode ? '1px solid var(--primary)' : '1px solid var(--border)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title={isVoiceMode ? 'Audio ON — AI replies may speak aloud (Click to mute)' : 'Audio OFF — Silent text replies (Click to enable)'}
              >
                {isVoiceMode ? <Volume2 size={15} /> : <VolumeX size={15} />}
              </button>

              <button
                type="button"
                onClick={() => setIsMaximized((prev) => !prev)}
                aria-label={isMaximized ? 'Restore drawer size' : 'Maximize AI panel'}
                style={{ padding: '6px 7px', borderRadius: '7px', background: isMaximized ? 'var(--subtle-green)' : 'var(--secondary)', color: isMaximized ? 'var(--primary)' : 'var(--muted-foreground)', border: '1px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                title={isMaximized ? 'Restore Drawer Size' : 'Full Screen'}
              >
                {isMaximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>

              <button
                type="button"
                onClick={clearMemory}
                aria-label="Clear stored AI memory"
                style={{ background: 'transparent', border: 'none', color: memorySummary ? 'var(--primary)' : 'var(--muted-foreground)', cursor: 'pointer', padding: '5px', display: 'flex', alignItems: 'center' }}
                title={memorySummary ? 'Clear Stored AI Memory' : 'No Stored AI Memory'}
              >
                <Database size={15} />
              </button>

              <button
                type="button"
                onClick={clearConversation}
                aria-label="Reset conversation"
                style={{ background: 'transparent', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', padding: '5px', display: 'flex', alignItems: 'center' }}
                title="Reset Conversation"
              >
                <Trash2 size={15} />
              </button>

              <button
                type="button"
                onClick={toggleWrap}
                aria-label="Minimize AI panel"
                style={{ background: 'transparent', border: 'none', color: 'var(--primary)', cursor: 'pointer', padding: '5px', display: 'flex', alignItems: 'center' }}
                title="Minimize Panel"
              >
                <ChevronDown size={17} />
              </button>

              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close AI panel"
                style={{ background: 'transparent', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', padding: '5px', display: 'flex', alignItems: 'center' }}
                title="Close Assistant Panel"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {voiceNotice && (
            <div style={{ padding: '6px 12px', background: 'var(--secondary)', borderBottom: '1px solid var(--border)', color: 'var(--foreground)', fontSize: '11.5px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangle size={13} style={{ color: 'var(--primary)' }} /> {voiceNotice}
              </span>
              <button type="button" onClick={() => setVoiceNotice(null)} style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer' }}>×</button>
            </div>
          )}

          {/* MESSAGES LIST */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 }}>
            {activeActionPlan && <AgentActionPlanCard plan={activeActionPlan} />}

            {messages.map((msg, idx) => (
              <ChatMessageRow
                key={(msg as any).id || idx}
                msg={msg}
                onConfirm={(toolName, args) => handleSendPrompt(undefined, { toolName, args })}
                onNavigateLink={() => setIsMaximized(false)}
              />
            ))}

            {isLoading && !isStreamingLast && (
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', color: 'var(--primary)', fontSize: '11.5px', padding: '6px 10px', background: 'var(--subtle-green)', border: '1px solid var(--border)', borderRadius: '6px', width: 'fit-content' }}>
                <RefreshCw size={12} style={{ animation: 'spin 1s linear infinite' }} />
                <span>{getDynamicLoadingText()}</span>
              </div>
            )}

            {executionState === 'VERIFYING' && (
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', color: 'var(--primary)', fontSize: '11.5px', padding: '6px 10px', background: 'var(--subtle-green)', border: '1px solid var(--border)', borderRadius: '6px', width: 'fit-content' }}>
                <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} />
                <span>Verifying page...</span>
              </div>
            )}

            {interimTranscript && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <div style={{ background: 'var(--subtle-green)', border: '1px dashed var(--primary)', borderRadius: '10px', padding: '6px 12px', fontSize: '12px', fontStyle: 'italic', color: 'var(--foreground)' }}>
                  &ldquo;{interimTranscript}...&rdquo;
                </div>
              </div>
            )}

            {isListening && <DualAudioVisualizer />}

            {realtimeVoiceState !== 'STOPPED' && realtimeVoiceState !== 'IDLE' && realtimeVoiceState !== 'SPEAKING_AI' && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 10px', background: connectionState === 'error' ? 'rgba(239, 68, 68, 0.08)' : 'var(--secondary)', border: '1px solid var(--border)', borderRadius: '8px', fontSize: '11px' }}>
                <span style={{ fontWeight: 600, color: connectionState === 'error' ? '#f87171' : 'var(--primary)' }}>
                  {connectionState === 'error' ? 'Voice error' : `Voice: ${realtimeVoiceState}`}
                </span>
                <button
                  type="button"
                  onClick={stopVoiceSession}
                  style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#f87171', borderRadius: '6px', padding: '2px 8px', fontSize: '10px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <Square size={9} /> Stop
                </button>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* QUICK SUGGESTIONS */}
          <div style={{ padding: '5px 8px', background: 'var(--card)', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ fontSize: '9.5px', color: 'var(--muted-foreground)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <HelpCircle size={10} /> Quick suggestions
            </div>
            <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', paddingBottom: '2px' }}>
              {QUICK_COMMANDS.map((cmdText, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendPrompt(cmdText.replace(/^•\s*/, ''))}
                  disabled={isListening || isTranscribing}
                  style={{
                    fontSize: '10px',
                    background: 'var(--secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--foreground)',
                    padding: '3px 8px',
                    borderRadius: '10px',
                    whiteSpace: 'nowrap',
                    cursor: isListening || isTranscribing ? 'not-allowed' : 'pointer',
                  }}
                >
                  {cmdText}
                </button>
              ))}
            </div>
          </div>

          {/* INPUT FORM */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendPrompt();
            }}
            style={{ padding: '7px 10px', background: 'var(--card)', borderTop: '1px solid var(--border)', display: 'flex', gap: '6px' }}
          >
            <input
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder="Ask Debuggerzz AI..."
              disabled={isListening || isTranscribing}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '6px 10px',
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                color: 'var(--foreground)',
                fontSize: '12px',
                outline: 'none',
              }}
            />

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleVoiceRecording}
              disabled={isLoading}
              title={isListening ? 'Stop Voice Listening' : 'Start Live Voice Input'}
              style={{
                padding: '0 10px',
                height: '32px',
                color: isListening ? 'var(--primary)' : 'var(--muted-foreground)',
                borderColor: isListening ? 'var(--primary)' : 'var(--border)',
                background: isListening ? 'var(--subtle-green)' : undefined,
              }}
            >
              {isListening ? <Square size={14} /> : isVoiceMode ? <Mic size={14} /> : <MicOff size={14} />}
            </Button>

            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!inputVal.trim() || isListening || isTranscribing}
              title="Send message"
              style={{ padding: '0 12px', height: '32px' }}
            >
              <Send size={14} />
            </Button>
          </form>
        </div>
      </div>
    </>
  );

  return createPortal(drawerContent, document.body);
}
