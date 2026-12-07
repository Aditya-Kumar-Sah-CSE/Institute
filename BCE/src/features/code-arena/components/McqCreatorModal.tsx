'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import MarkdownRenderer from '@/components/ui/MarkdownRenderer';
import { Check, CheckSquare, CircleDot, Code2, Eye, ListChecks, Plus, Sparkles, X } from 'lucide-react';
import {
  buildMcqQuestionWithCode,
  formatMcqCodeFence,
  MCQ_CODE_LANGUAGES,
  MCQ_OPTION_LABELS,
  type McqSelectionMode,
} from '../lib/mcq';

interface McqCreatorModalProps {
  onClose: () => void;
  onCreated: (problem: any, defaultPoints: number) => void;
}

export default function McqCreatorModal({ onClose, onCreated }: McqCreatorModalProps) {
  const [selectionMode, setSelectionMode] = useState<McqSelectionMode>('single');
  const [title, setTitle] = useState('');
  const [question, setQuestion] = useState('');
  const [codeLanguage, setCodeLanguage] = useState<string>('c');
  const [codeSnippet, setCodeSnippet] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [difficulty, setDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD'>('EASY');
  const [points, setPoints] = useState<number>(50);
  const [options, setOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [correctIndices, setCorrectIndices] = useState<number[]>([0]);
  const [explanation, setExplanation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleModeChange = (nextMode: McqSelectionMode) => {
    setSelectionMode(nextMode);
    if (nextMode === 'single' && correctIndices.length > 1) {
      setCorrectIndices([correctIndices[0]]);
    } else if (correctIndices.length === 0) {
      setCorrectIndices([0]);
    }
  };

  const toggleCorrectIndex = (idx: number) => {
    if (selectionMode === 'single') {
      setCorrectIndices([idx]);
      return;
    }
    setCorrectIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const handleOptionChange = (idx: number, val: string) => {
    setOptions((prev) => {
      const next: [string, string, string, string] = [...prev] as [string, string, string, string];
      next[idx] = val;
      return next;
    });
  };

  const handleInsertCodeBlock = () => {
    const fenced = formatMcqCodeFence(codeLanguage, codeSnippet);
    if (!fenced) return;
    setQuestion((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n\n${fenced}` : fenced));
    setCodeSnippet('');
    setShowPreview(true);
  };

  const handleCodeKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const nextValue = `${codeSnippet.slice(0, start)}  ${codeSnippet.slice(end)}`;
      setCodeSnippet(nextValue);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const composedQuestionPreview = buildMcqQuestionWithCode(question, codeLanguage, codeSnippet);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedQuestion = buildMcqQuestionWithCode(question, codeLanguage, codeSnippet).trim();
    if (!trimmedQuestion) {
      setError('Please enter the MCQ question or code snippet.');
      return;
    }
    const trimmedOptions = options.map((opt) => opt.trim());
    if (trimmedOptions.some((opt) => !opt)) {
      setError('All 4 options (A, B, C, D) are required.');
      return;
    }
    if (correctIndices.length === 0) {
      setError('Mark at least 1 correct answer.');
      return;
    }
    if (selectionMode === 'single' && correctIndices.length !== 1) {
      setError('Single-choice MCQ requires exactly 1 correct answer.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/coding/problems/mcq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || undefined,
          description: trimmedQuestion,
          difficulty,
          selectionMode,
          options: trimmedOptions,
          correctIndices,
          explanation: explanation.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Failed to create MCQ.');
      }

      const created = {
        ...json.data.problem,
        mcqConfig: json.data.mcqConfig,
      };
      onCreated(created, Math.max(1, Number(points) || 50));
    } catch (err: any) {
      setError(err.message || 'Could not save MCQ question.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.85)',
        zIndex: 2000100,
        display: 'grid',
        placeItems: 'center',
        padding: '12px',
        backdropFilter: 'blur(6px)',
      }}
    >
      <Card
        variant="glass"
        style={{
          maxWidth: '620px',
          width: '100%',
          maxHeight: 'calc(100dvh - 24px)',
          overflowY: 'auto',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--glass-border)',
          padding: '18px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ListChecks size={20} style={{ color: 'var(--neon-cyan)', flexShrink: 0 }} />
            <div>
              <h3 style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 800 }} className="text-gradient">
                Create MCQ Question (4 Options)
              </h3>
              <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)' }}>
                Supports single or multiple correct answers for battles
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MCQ creator"
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Answer Type Toggle */}
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
              Answer Mode
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
              <button
                type="button"
                onClick={() => handleModeChange('single')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '9px 10px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: selectionMode === 'single' ? 'rgba(6, 182, 212, 0.16)' : 'var(--bg-card)',
                  border: selectionMode === 'single' ? '1px solid var(--neon-cyan)' : '1px solid var(--glass-border)',
                  color: selectionMode === 'single' ? 'var(--neon-cyan)' : 'var(--text-secondary)',
                }}
              >
                <CircleDot size={14} /> Single Correct
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('multiple')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '9px 10px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: selectionMode === 'multiple' ? 'rgba(168, 85, 247, 0.18)' : 'var(--bg-card)',
                  border: selectionMode === 'multiple' ? '1px solid #c084fc' : '1px solid var(--glass-border)',
                  color: selectionMode === 'multiple' ? '#e9d5ff' : 'var(--text-secondary)',
                }}
              >
                <CheckSquare size={14} /> Multiple Correct
              </button>
            </div>
          </div>

          {/* Title + Difficulty + Points */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
                Short Title (Optional — auto-fills from question)
              </label>
              <input
                type="text"
                placeholder="e.g. Time Complexity of Merge Sort"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: 'var(--text-sm)',
                  outline: 'none',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
                Difficulty
              </label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'EASY' | 'MEDIUM' | 'HARD')}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: 'var(--text-sm)',
                  outline: 'none',
                }}
              >
                <option value="EASY">EASY</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HARD">HARD</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
                Battle Points
              </label>
              <input
                type="number"
                min={1}
                max={1000}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: 'var(--text-sm)',
                  outline: 'none',
                }}
              />
            </div>
          </div>

          {/* Question Prompt */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
              <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                Question Prompt <span style={{ color: '#f87171' }}>*</span>
              </label>
              <button
                type="button"
                onClick={() => setShowPreview((prev) => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: showPreview ? 'rgba(6, 182, 212, 0.16)' : 'rgba(255,255,255,0.04)',
                  border: showPreview ? '1px solid rgba(6, 182, 212, 0.5)' : '1px solid var(--glass-border)',
                  color: showPreview ? 'var(--neon-cyan)' : 'var(--text-secondary)',
                }}
              >
                <Eye size={12} /> {showPreview ? 'Hide Preview' : 'Preview Formatted UI'}
              </button>
            </div>
            <textarea
              rows={3}
              required={!codeSnippet.trim()}
              placeholder="Write the MCQ question prompt (e.g. What is the output of the following C code?)..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-card)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-main)',
                fontSize: 'var(--text-sm)',
                outline: 'none',
                resize: 'vertical',
              }}
            />
          </div>

          {/* Formatted Code Snippet Builder (C / C++ / Java / Python / Other) */}
          <div
            style={{
              padding: '12px',
              borderRadius: '10px',
              background: 'rgba(15, 23, 42, 0.45)',
              border: '1px solid var(--glass-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--neon-cyan)' }}>
                <Code2 size={14} /> Optional Code Block (C / C++ / Java / Other)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <select
                  aria-label="Code snippet language"
                  value={codeLanguage}
                  onChange={(e) => setCodeLanguage(e.target.value)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '6px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--glass-border)',
                    color: 'var(--text-main)',
                    fontSize: '12px',
                    fontWeight: 600,
                    outline: 'none',
                  }}
                >
                  {MCQ_CODE_LANGUAGES.map((lang) => (
                    <option key={lang.value} value={lang.value}>
                      {lang.label}
                    </option>
                  ))}
                </select>
                {codeSnippet.trim() && (
                  <button
                    type="button"
                    onClick={handleInsertCodeBlock}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 10px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: 'rgba(16, 185, 129, 0.14)',
                      border: '1px solid rgba(16, 185, 129, 0.45)',
                      color: '#34d399',
                    }}
                  >
                    <Plus size={12} /> Insert into Prompt
                  </button>
                )}
              </div>
            </div>
            <textarea
              rows={5}
              value={codeSnippet}
              onChange={(e) => setCodeSnippet(e.target.value)}
              onKeyDown={handleCodeKeyDown}
              spellCheck={false}
              placeholder={`#include <stdio.h>\nint main() {\n  int a = 0, b = 5;\n  if (a && ++b) b += 10;\n  printf("%d", b);\n  return 0;\n}`}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                background: '#0b0f19',
                border: '1px solid rgba(148, 163, 184, 0.22)',
                color: '#e2e8f0',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontSize: '12.5px',
                lineHeight: 1.55,
                outline: 'none',
                resize: 'vertical',
              }}
            />
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Syntax-highlighted automatically in battles. Code entered here is attached to your question on save (or click &quot;Insert into Prompt&quot; to add multiple snippets).
            </span>
          </div>

          {showPreview && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'var(--bg-card)',
                border: '1px solid rgba(6, 182, 212, 0.35)',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--neon-cyan)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>
                Formatted Student Preview
              </div>
              {composedQuestionPreview ? (
                <MarkdownRenderer content={composedQuestionPreview} compact={false} />
              ) : (
                <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  Enter a question or code snippet above to preview formatting.
                </span>
              )}
            </div>
          )}

          {/* 4 Options */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
              <label style={{ fontSize: 'var(--text-xs)', fontWeight: 700 }}>
                4 Options — Tap {selectionMode === 'single' ? 'the correct option' : 'all correct options'}
              </label>
              <span style={{ fontSize: '11px', color: 'var(--neon-emerald)', fontWeight: 700 }}>
                Selected: {correctIndices.map((i) => MCQ_OPTION_LABELS[i]).join(', ') || 'None'}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {MCQ_OPTION_LABELS.map((label, idx) => {
                const isSelected = correctIndices.includes(idx);
                return (
                  <div
                    key={label}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 8px',
                      borderRadius: '10px',
                      background: isSelected ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-card)',
                      border: isSelected ? '1px solid rgba(16, 185, 129, 0.5)' : '1px solid var(--glass-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleCorrectIndex(idx)}
                      aria-label={`Mark Option ${label} as correct`}
                      title={isSelected ? `Option ${label} marked correct` : `Mark Option ${label} correct`}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: selectionMode === 'single' ? '9999px' : '8px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        cursor: 'pointer',
                        fontWeight: 800,
                        fontSize: '12px',
                        background: isSelected ? '#10b981' : 'rgba(255,255,255,0.05)',
                        color: isSelected ? '#042f2e' : 'var(--text-secondary)',
                        border: isSelected ? '1px solid #34d399' : '1px solid var(--glass-border)',
                      }}
                    >
                      {isSelected ? <Check size={15} /> : label}
                    </button>

                    <input
                      type="text"
                      required
                      placeholder={`Option ${label}...`}
                      value={options[idx]}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: '8px 10px',
                        borderRadius: '6px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-main)',
                        fontSize: 'var(--text-sm)',
                        outline: 'none',
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Optional Explanation */}
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
              Answer Explanation (Optional)
            </label>
            <input
              type="text"
              placeholder="Explain why the answer is correct..."
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-card)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-main)',
                fontSize: 'var(--text-sm)',
                outline: 'none',
              }}
            />
          </div>

          {error && (
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', fontSize: '12px', fontWeight: 600 }}>
              {error}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saving}>
              <Sparkles size={14} /> {saving ? 'Saving MCQ...' : 'Save & Add to Battle'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

