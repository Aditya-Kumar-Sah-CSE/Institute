'use client';

import dynamic from 'next/dynamic';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  Eye,
  FileText,
  FlaskConical,
  FolderGit2,
  Globe,
  HelpCircle,
  Lightbulb,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RefreshCw,
  RotateCcw,
  Terminal,
  UploadCloud,
  Zap,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import ProgressBarMascot from '@/components/shared/ProgressBarMascot';
import { CodeBlockWrapper } from '@/components/ui/CodeBlockWrapper';
const LessonView = dynamic(() => import('@/features/courses/components/LessonView'), { ssr: false });
const AssignmentCard = dynamic(() => import('@/features/courses/components/AssignmentCard'), { ssr: false });
const LessonDoubts = dynamic(() => import('@/app/(dashboard)/courses/[courseId]/[lessonId]/components/LessonDoubts'), { ssr: false });
const FastApiDocsStudio = dynamic(() => import('@/features/courses/components/FastApiDocsStudio'), { ssr: false });
import { registerMonacoIntelliSense, intelliSenseEditorOptions } from '@/features/code-arena/lib/monacoIntelliSense';
import { useSmartAgentLauncher } from '@/features/analytics/context/SmartAgentShellContext';
import { recordLastCourseActivity } from '@/features/courses/lib/courseProgressTracker';
import {
  detectFastApiCode,
  fastApiRuntime,
  type PyodideBootStatus,
  type SqliteDbSnapshot,
  type VerifyTestsResult,
} from '@/features/courses/lib/pyodideFastApiRuntime';
import {
  executeFastApiWorkspaceCommand,
  getOfficialFastApiDoc,
  isPythonCourseContext,
  isRunnableTerminalCommand,
} from '@/features/courses/lib/courseRuntimeHelpers';
import type { Assignment, Lesson, Submission } from '@/types';
import type { GuidedLessonStep, SidebarLessonSummary } from '../types/guided';
import './GuidedCourseWorkspace.css';

const Editor = dynamic(
  () => import('@/lib/monacoInit').then(() => import('@monaco-editor/react')),
  {
    ssr: false,
    loading: () => <div style={{ padding: '20px', color: 'var(--text-muted)', fontSize: '13px' }}>Loading Code Editor…</div>,
  }
);

const TerminalWorkspace = dynamic(() => import('@/features/code-arena/components/TerminalWorkspace'), {
  ssr: false,
  loading: () => <div style={{ padding: '20px', color: 'var(--text-muted)', fontSize: '13px' }}>Starting Debuggerzz Terminal…</div>,
});

interface GuidedCourseWorkspaceProps {
  courseId: string;
  courseTitle: string;
  lesson: Lesson;
  allLessons: SidebarLessonSummary[];
  completedLessonIds: string[];
  isCompleted: boolean;
  onComplete: () => Promise<void>;
  assignments?: Assignment[];
  submissions?: Submission[];
  allSubmissions?: any[];
  submitAssignment?: (assignmentId: string, formData: FormData) => Promise<void>;
  doubts?: any[];
  showDoubts?: boolean;
}

type RightTab = 'console' | 'preview' | 'docs' | 'terminal' | 'analysis';
type MobilePane = 'curriculum' | 'lesson' | 'editor' | 'output';
type WorkspaceFocusMode = 'full' | 'learning' | 'coding' | 'output';

function formatCompactLessonTitle(index: number, rawTitle: string): string {
  const cleaned = String(rawTitle || '')
    .replace(/^\d+[\.\)\-:]\s*/, '')
    .trim();
  return `L${index + 1} · ${cleaned || rawTitle}`;
}
type EditorRuntimeMode = 'javascript' | 'browser_js' | 'html' | 'python' | 'fastapi';

function getOfficialJsDoc(lessonTitle: string, stepTitle: string, stepSummary: string): { label: string; url: string } {
  const combined = `${lessonTitle} ${stepTitle} ${stepSummary}`.toLowerCase();

  if (/\?\?|nullish/.test(combined)) {
    return { label: 'MDN: Nullish ?? & ?.', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Nullish_coalescing' };
  }
  if (/optional chaining|\?\./.test(combined)) {
    return { label: 'MDN: Optional ?.', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Optional_chaining' };
  }
  if (/== vs ===|coercion|truthy|falsy/.test(combined)) {
    return { label: 'MDN: Equality & Coercion', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Equality_comparisons_and_sameness' };
  }
  if (/closure|once\(|memoize|debounce/.test(combined)) {
    return { label: 'MDN: Closures', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Closures' };
  }
  if (/hoist|tdz/.test(combined)) {
    return { label: 'MDN: Hoisting & TDZ', url: 'https://developer.mozilla.org/en-US/docs/Glossary/Hoisting' };
  }
  if (/regex|regexp/.test(combined)) {
    return { label: 'MDN: RegExp Guide', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions' };
  }
  if (/event delegation|addeventlistener|bubbling|capturing|custom event/.test(combined)) {
    return { label: 'MDN: Events & Listeners', url: 'https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener' };
  }
  if (/queryselector|dom|dark mode|accordion|table rows/.test(combined)) {
    return { label: 'MDN: DOM API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model' };
  }
  if (/promise|async\/await|retry|polyfill/.test(combined)) {
    return { label: 'MDN: Promises & Async', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise' };
  }
  if (/fetch|abortcontroller/.test(combined)) {
    return { label: 'MDN: Fetch API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch' };
  }
  if (/event loop|settimeout|microtask/.test(combined)) {
    return { label: 'MDN: Event Loop', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Execution_model' };
  }
  if (/localstorage/.test(combined)) {
    return { label: 'MDN: localStorage', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage' };
  }
  if (/structuredclone|deep clone/.test(combined)) {
    return { label: 'MDN: structuredClone', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Window/structuredClone' };
  }
  if (/generator|function\*/.test(combined)) {
    return { label: 'MDN: Generators', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Iterators_and_generators' };
  }
  if (/prototype chain|__proto__/.test(combined)) {
    return { label: 'MDN: Prototypes', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Inheritance_and_the_prototype_chain' };
  }
  if (/express|rest api/.test(combined)) {
    return { label: 'Express 5 Docs', url: 'https://expressjs.com/en/5x/api.html' };
  }
  if (/node\.js|fs\.promises|npm|http server/.test(combined)) {
    return { label: 'Node.js API Docs', url: 'https://nodejs.org/docs/latest/api/' };
  }
  if (/error|try\/catch|validationerror|finally/.test(combined)) {
    return { label: 'MDN: Error Handling', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/try...catch' };
  }

  const tM = lessonTitle.match(/^(\d{1,2})\.\s/);
  const topicId = tM ? Number(tM[1]) : null;
  const topicDocs: Record<number, { label: string; url: string }> = {
    0: { label: 'MDN: JS Introduction', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Introduction' },
    1: { label: 'MDN: Grammar & Variables', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Grammar_and_types' },
    2: { label: 'MDN: Data Types & Operators', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Data_structures' },
    3: { label: 'MDN: Control Flow & Loops', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Loops_and_iteration' },
    4: { label: 'MDN: Functions', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Functions' },
    5: { label: 'MDN: Scope & Closures', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Closures' },
    6: { label: 'MDN: Array Reference', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array' },
    7: { label: 'MDN: String & RegExp', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String' },
    8: { label: 'MDN: Objects & this', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Working_with_objects' },
    9: { label: 'MDN: ES Modules & ES6+', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules' },
    10: { label: 'MDN: Classes & OOP', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes' },
    11: { label: 'MDN: DOM Manipulation', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model' },
    12: { label: 'MDN: DOM Events', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Event' },
    13: { label: 'MDN: Async JS & Promises', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise' },
    14: { label: 'MDN: Errors & Debugging', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/try...catch' },
    15: { label: 'Node.js API Docs', url: 'https://nodejs.org/docs/latest/api/' },
    16: { label: 'MDN: JS Data Structures', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map' },
  };
  if (topicId !== null && topicDocs[topicId]) return topicDocs[topicId];

  if (/array/.test(combined)) return { label: 'MDN: Arrays', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array' };
  if (/string/.test(combined)) return { label: 'MDN: Strings', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String' };
  if (/object/.test(combined)) return { label: 'MDN: Objects', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object' };
  if (/function|this/.test(combined)) return { label: 'MDN: Functions', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Functions' };

  return { label: 'MDN: JS Reference', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference' };
}

function isHtmlMarkup(code: string): boolean {
  return /<!doctype|<html|<head|<body|<div|<main|<section|<h[1-6]|<button|<form|<ul|<p\b/i.test(code);
}

function stripCommentsForDetection(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function hasBlockingModalCalls(code: string): boolean {
  const active = stripCommentsForDetection(code);
  return /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(active);
}

function hasDomCode(code: string, lang: EditorRuntimeMode): boolean {
  if (lang === 'html' || lang === 'browser_js' || isHtmlMarkup(code)) return true;
  const active = stripCommentsForDetection(code);
  return (
    /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(active) ||
    /\bdocument\.(?:querySelector|querySelectorAll|getElementById|getElementsByClassName|createElement|write|body|documentElement|addEventListener|title)\b/.test(active) ||
    /\bwindow\.(?:open|location|history|localStorage|sessionStorage|matchMedia|requestAnimationFrame|addEventListener|scrollTo)\b/.test(active) ||
    /\b(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem|clear)\b/.test(active) ||
    /\bnavigator\.(?:clipboard|geolocation|userAgent)\b/.test(active)
  );
}

function wrapJsIntoHtmlTemplate(rawJs: string, title = 'HTML Playground'): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title.replace(/</g, '&lt;')}</title>
  <style>
    body { font-family: system-ui, sans-serif; padding: 20px; background: #090909; color: #f4f4f5; margin: 0; }
    .card { max-width: 520px; background: #151515; border: 1px solid #292929; border-radius: 10px; padding: 16px; }
    button { background: #22c55e; color: #052e16; border: none; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-weight: 700; }
  </style>
</head>
<body>
  <div id="app" class="card">
    <h2 style="margin-top:0">${title.replace(/</g, '&lt;')}</h2>
    <p id="status">Edit HTML, CSS, and JavaScript to preview live UI updates.</p>
  </div>
  <script>
${rawJs}
  </script>
</body>
</html>`;
}

function buildBrowserRuntimeBridgeScript(mode: 'iframe' | 'standalone'): string {
  return `<script>
(function() {
  try {
    var testKey = '__sl_test__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);
  } catch (err) {
    var memStore = {};
    var safeStorage = {
      getItem: function(k) { return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null; },
      setItem: function(k, v) { memStore[String(k)] = String(v); },
      removeItem: function(k) { delete memStore[String(k)]; },
      clear: function() { memStore = {}; }
    };
    try { Object.defineProperty(window, 'localStorage', { value: safeStorage, configurable: true }); } catch (e) {}
  }

  var fmtVal = function(a) {
    if (a === undefined) return 'undefined';
    if (a === null) return 'null';
    if (a instanceof Error) return a.name + ': ' + a.message;
    if (a instanceof Map) { try { return 'Map(' + a.size + ') ' + JSON.stringify(Array.from(a.entries())); } catch (e) {} }
    if (a instanceof Set) { try { return 'Set(' + a.size + ') ' + JSON.stringify(Array.from(a.values())); } catch (e) {} }
    if (typeof a === 'object') { try { return JSON.stringify(a); } catch (e) { return String(a); } }
    return String(a);
  };

  var appendDomConsole = function(type, text) {
    try {
      var box = document.getElementById('__sl_console__');
      if (!box) return;
      if (type === 'clear') { box.textContent = ''; return; }
      var line = document.createElement('div');
      line.className = 'sl-line ' + (type === 'error' ? 'sl-err' : type === 'warn' ? 'sl-warn' : type === 'dialog' ? 'sl-dlg' : '');
      line.textContent = text;
      box.appendChild(line);
    } catch (e) {}
  };

  var emit = function(type, text) {
    appendDomConsole(type, text);
    if (${JSON.stringify(mode)} === 'iframe') {
      try {
        window.parent.postMessage({ source: 'smartlearn-preview', type: type === 'dialog' ? 'log' : type, text: text }, '*');
      } catch (e) {}
    }
  };

  var origLog = console.log, origInfo = console.info, origWarn = console.warn, origErr = console.error;
  var origAssert = console.assert, origTable = console.table, origClear = console.clear;
  var origTime = console.time, origTimeEnd = console.timeEnd, origTimeLog = console.timeLog;
  var timers = {};

  console.log = function() {
    var txt = Array.prototype.slice.call(arguments).map(fmtVal).join(' ');
    emit('log', txt);
    origLog && origLog.apply(console, arguments);
  };
  console.info = function() {
    var txt = Array.prototype.slice.call(arguments).map(fmtVal).join(' ');
    emit('log', txt);
    origInfo && origInfo.apply(console, arguments);
  };
  console.warn = function() {
    var txt = '[warn] ' + Array.prototype.slice.call(arguments).map(fmtVal).join(' ');
    emit('warn', txt);
    origWarn && origWarn.apply(console, arguments);
  };
  console.error = function() {
    var txt = '[error] ' + Array.prototype.slice.call(arguments).map(fmtVal).join(' ');
    emit('error', txt);
    origErr && origErr.apply(console, arguments);
  };
  console.assert = function(cond) {
    if (!cond) {
      var extra = Array.prototype.slice.call(arguments, 1).map(fmtVal).join(' ');
      emit('error', 'Assertion failed' + (extra ? ': ' + extra : ''));
    }
    origAssert && origAssert.apply(console, arguments);
  };
  console.time = function(label) {
    var key = label === undefined ? 'default' : String(label);
    timers[key] = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    origTime && origTime.apply(console, arguments);
  };
  console.timeLog = function(label) {
    var key = label === undefined ? 'default' : String(label);
    if (Object.prototype.hasOwnProperty.call(timers, key)) {
      var ms = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - timers[key]).toFixed(2);
      var extra = Array.prototype.slice.call(arguments, 1).map(fmtVal).join(' ');
      emit('log', key + ': ' + ms + 'ms' + (extra ? ' ' + extra : ''));
    }
    origTimeLog && origTimeLog.apply(console, arguments);
  };
  console.timeEnd = function(label) {
    var key = label === undefined ? 'default' : String(label);
    if (Object.prototype.hasOwnProperty.call(timers, key)) {
      var ms = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - timers[key]).toFixed(2);
      delete timers[key];
      emit('log', key + ': ' + ms + 'ms');
    } else {
      emit('warn', 'Timer "' + key + '" does not exist');
    }
    origTimeEnd && origTimeEnd.apply(console, arguments);
  };
  console.table = function(data) {
    try {
      if (Array.isArray(data)) {
        emit('log', '[table]\\n' + data.map(function(row, idx) { return '  [' + idx + '] ' + fmtVal(row); }).join('\\n'));
      } else if (data && typeof data === 'object') {
        emit('log', '[table]\\n' + Object.keys(data).map(function(k) { return '  ' + k + ': ' + fmtVal(data[k]); }).join('\\n'));
      } else {
        emit('log', fmtVal(data));
      }
    } catch (e) { emit('log', String(data)); }
    origTable && origTable.apply(console, arguments);
  };
  console.clear = function() {
    emit('clear', '');
    origClear && origClear.apply(console, arguments);
  };

  var origAlert = window.alert, origConfirm = window.confirm, origPrompt = window.prompt;
  window.alert = function(msg) {
    var res = origAlert ? origAlert.call(window, msg) : undefined;
    emit('dialog', '[alert] ' + fmtVal(msg));
    return res;
  };
  window.confirm = function(msg) {
    var res = origConfirm ? origConfirm.call(window, msg) : false;
    emit('dialog', '[confirm] ' + fmtVal(msg) + ' -> ' + String(res));
    return res;
  };
  window.prompt = function(msg, defVal) {
    var res = origPrompt ? origPrompt.call(window, msg, defVal) : null;
    emit('dialog', '[prompt] ' + fmtVal(msg) + ' -> ' + (res === null ? 'null (cancelled)' : JSON.stringify(res)));
    return res;
  };

  window.addEventListener('error', function(e) {
    emit('error', (e && e.message ? e.message : String(e)) + (e && e.lineno ? ' (line ' + e.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function(e) {
    var r = e && e.reason ? fmtVal(e.reason) : 'Unhandled Promise Rejection';
    emit('error', r);
  });
})();
</script>`;
}

function buildLiveHtmlDocument(rawCode: string, lang: EditorRuntimeMode = 'html'): string {
  const bridge = buildBrowserRuntimeBridgeScript('iframe');
  const trimmed = rawCode.trim();

  if (/<!doctype|<html|<body/i.test(trimmed)) {
    if (/<head[^>]*>/i.test(trimmed)) return trimmed.replace(/<head[^>]*>/i, match => `${match}\n${bridge}`);
    if (/<body[^>]*>/i.test(trimmed)) return trimmed.replace(/<body[^>]*>/i, match => `${bridge}\n${match}`);
    return `${bridge}\n${trimmed}`;
  }

  if (lang === 'html' || isHtmlMarkup(trimmed)) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: system-ui, sans-serif; padding: 16px; background: #090909; color: #f4f4f5; margin: 0; }
    button { background: #22c55e; color: #052e16; border: none; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-weight: 700; }
  </style>
  ${bridge}
</head>
<body>
${trimmed}
</body>
</html>`;
  }

  const safeJs = trimmed.replace(/<\/script>/gi, '<\\/script>');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: system-ui, sans-serif; padding: 14px; background: #090909; color: #f4f4f5; margin: 0; }
    .sl-badge { font-size: 11px; color: #4ade80; font-weight: 700; letter-spacing: 0.03em; margin-bottom: 8px; }
    #__sl_console__ { background: #141414; border: 1px solid #292929; border-radius: 8px; padding: 10px 12px; font-family: ui-monospace, monospace; font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; min-height: 52px; }
    .sl-line { padding: 1px 0; }
    .sl-err { color: #f87171; }
    .sl-warn { color: #fbbf24; }
    .sl-dlg { color: #34d399; }
    button { background: #22c55e; color: #052e16; border: none; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-weight: 700; }
  </style>
  ${bridge}
</head>
<body>
  <div class="sl-badge">Browser Runtime Active — alert(), confirm(), prompt(), console &amp; DOM</div>
  <div id="app" style="margin-bottom:8px"></div>
  <pre id="__sl_console__"></pre>
  <script>
${safeJs}
  </script>
</body>
</html>`;
}

function buildStandaloneBrowserHtml(rawCode: string, title: string, lang: EditorRuntimeMode): string {
  const trimmed = rawCode.trim();
  if (lang === 'html' || /<!doctype|<html|<body/i.test(trimmed)) {
    return trimmed;
  }
  if (isHtmlMarkup(trimmed)) {
    return `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="UTF-8" /><title>${title.replace(/</g, '&lt;')}</title></head>\n<body style="font-family:system-ui,sans-serif;padding:24px;background:#090909;color:#f4f4f5">\n${trimmed}\n</body>\n</html>`;
  }
  const safeJs = trimmed.replace(/<\/script>/gi, '<\\/script>');
  const bridge = buildBrowserRuntimeBridgeScript('standalone');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title.replace(/</g, '&lt;')} — Browser Runner</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #090909; color: #f4f4f5; padding: 24px; max-width: 820px; margin: 0 auto; }
    h1 { font-size: 18px; color: #4ade80; margin-bottom: 6px; }
    p { font-size: 13px; color: #a1a1aa; margin-top: 0; }
    #__sl_console__ { background: #141414; border: 1px solid #292929; border-radius: 10px; padding: 14px; font-family: ui-monospace, monospace; font-size: 13px; white-space: pre-wrap; min-height: 80px; }
    .sl-err { color: #f87171; }
    .sl-warn { color: #fbbf24; }
    .sl-dlg { color: #34d399; }
  </style>
  ${bridge}
</head>
<body>
  <h1>${title.replace(/</g, '&lt;')}</h1>
  <p>Running natively in your browser tab — supports alert(), confirm(), prompt(), console &amp; F12 DevTools.</p>
  <div id="app" style="margin-bottom:14px"></div>
  <pre id="__sl_console__"></pre>
  <script>
${safeJs}
  </script>
</body>
</html>`;
}

function renderInlineFormatted(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="gcw-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function StructuredArrowPoint({ text }: { text: string }) {
  const arrowMatch = /^([^→]{2,36})\s*→\s*(.+)$/.exec(text.trim());
  const colonMatch = !arrowMatch ? /^([^:]{2,30}):\s+(.+)$/.exec(text.trim()) : null;

  return (
    <div className="gcw-arrow-row">
      <span className="gcw-arrow-icon" aria-hidden="true">→</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        {arrowMatch ? (
          <>
            <span className="gcw-point-heading">{arrowMatch[1].trim()}</span>{' '}
            <span style={{ color: 'var(--accent-primary)', fontWeight: 700 }}>→</span>{' '}
            <span>{renderInlineFormatted(arrowMatch[2].trim())}</span>
          </>
        ) : colonMatch ? (
          <>
            <span className="gcw-point-heading">{colonMatch[1].trim()}</span>{' '}
            <span style={{ color: 'var(--accent-primary)', fontWeight: 700 }}>→</span>{' '}
            <span>{renderInlineFormatted(colonMatch[2].trim())}</span>
          </>
        ) : (
          renderInlineFormatted(text.trim())
        )}
      </div>
    </div>
  );
}

export default function GuidedCourseWorkspace({
  courseId,
  courseTitle,
  lesson,
  allLessons,
  completedLessonIds,
  isCompleted,
  onComplete,
  assignments = [],
  submissions = [],
  allSubmissions = [],
  submitAssignment,
  doubts = [],
  showDoubts = false,
}: GuidedCourseWorkspaceProps) {
  const router = useRouter();
  const smartAgentSession = useSmartAgentLauncher();

  const steps: GuidedLessonStep[] = useMemo(() => {
    const raw = (lesson as any)?.interactive_steps;
    return Array.isArray(raw) ? (raw as GuidedLessonStep[]) : [];
  }, [lesson]);

  const [viewMode, setViewMode] = useState<'guided' | 'classic'>('guided');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [sidebarCompact, setSidebarCompact] = useState<boolean>(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>('lesson');
  const [editorReady, setEditorReady] = useState<boolean>(false);
  const [showDoubtsDrawer, setShowDoubtsDrawer] = useState<boolean>(false);
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(true);
  const [focusMode, setFocusMode] = useState<WorkspaceFocusMode>('full');

  useEffect(() => {
    if (editorReady) return;
    const isCompactViewport = typeof window !== 'undefined' && window.matchMedia('(max-width: 1080px)').matches;
    if (isCompactViewport) {
      if (mobilePane === 'editor' || mobilePane === 'output') {
        setEditorReady(true);
      }
      return;
    }

    let rafId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    rafId = window.requestAnimationFrame(() => {
      timerId = setTimeout(() => setEditorReady(true), 0);
    });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
    };
  }, [editorReady, mobilePane]);

  useEffect(() => {
    if (courseId && lesson.id) {
      recordLastCourseActivity({
        courseId,
        courseTitle,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        weekNumber: lesson.week_number ?? null,
      });
    }
  }, [courseId, courseTitle, lesson.id, lesson.title, lesson.week_number]);

  // 4-Panel Architecture with 3 Vertical Draggable Resizers:
  // p1: Curriculum <-> Learning | p2: Learning <-> Editor | p3: Editor <-> Output
  const bodyGridRef = useRef<HTMLDivElement>(null);
  const [leftSidebarPx, setLeftSidebarPx] = useState<number>(190);
  const [editorPanePct, setEditorPanePct] = useState<number>(30);
  const [outputPanePct, setOutputPanePct] = useState<number>(26);
  const [activeResizer, setActiveResizer] = useState<'p1' | 'p2' | 'p3' | null>(null);

  const leftSidebarPxRef = useRef(leftSidebarPx);
  const editorPanePctRef = useRef(editorPanePct);
  const outputPanePctRef = useRef(outputPanePct);

  useEffect(() => {
    leftSidebarPxRef.current = leftSidebarPx;
    editorPanePctRef.current = editorPanePct;
    outputPanePctRef.current = outputPanePct;
  }, [leftSidebarPx, editorPanePct, outputPanePct]);

  useEffect(() => {
    try {
      const savedLeft = parseFloat(localStorage.getItem('bce:gcw-p1-px') || '');
      if (savedLeft >= 140 && savedLeft <= 360) setLeftSidebarPx(savedLeft);
      const savedEd = parseFloat(localStorage.getItem('bce:gcw-p3-pct') || '');
      if (savedEd >= 18 && savedEd <= 58) setEditorPanePct(savedEd);
      const savedOut = parseFloat(localStorage.getItem('bce:gcw-p4-pct') || '');
      if (savedOut >= 18 && savedOut <= 58) setOutputPanePct(savedOut);
    } catch {}
  }, []);

  const resetWorkspaceLayout = useCallback(() => {
    setSidebarOpen(true);
    setSidebarCompact(false);
    setFocusMode('full');
    setLeftSidebarPx(190);
    setEditorPanePct(30);
    setOutputPanePct(26);
    try {
      localStorage.setItem('bce:gcw-p1-px', '190');
      localStorage.setItem('bce:gcw-p3-pct', '30');
      localStorage.setItem('bce:gcw-p4-pct', '26');
    } catch {}
  }, []);

  // Keyboard shortcuts for focus modes (Alt+1 Learning, Alt+2 Coding, Alt+3 Output, Alt+0 Full)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === '1') { e.preventDefault(); setFocusMode('learning'); }
      else if (e.key === '2') { e.preventDefault(); setFocusMode('coding'); }
      else if (e.key === '3') { e.preventDefault(); setFocusMode('output'); }
      else if (e.key === '0') { e.preventDefault(); setFocusMode('full'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!activeResizer) return;
    const handleMove = (clientX: number) => {
      if (!bodyGridRef.current) return;
      const rect = bodyGridRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;

      if (activeResizer === 'p1') {
        const nextPx = Math.round(Math.min(360, Math.max(140, clientX - rect.left)));
        setLeftSidebarPx(nextPx);
      } else if (activeResizer === 'p3') {
        const fromRight = rect.right - clientX;
        const pct = Math.min(58, Math.max(18, (fromRight / rect.width) * 100));
        setOutputPanePct(Number(pct.toFixed(2)));
      } else if (activeResizer === 'p2') {
        const fromRightTotal = rect.right - clientX;
        const totalRightPct = (fromRightTotal / rect.width) * 100;
        const nextEditorPct = Math.min(58, Math.max(18, totalRightPct - outputPanePctRef.current));
        setEditorPanePct(Number(nextEditorPct.toFixed(2)));
      }
    };

    const onPointerMove = (e: PointerEvent) => handleMove(e.clientX);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) handleMove(e.touches[0].clientX);
    };
    const onEnd = () => {
      setActiveResizer(null);
      try {
        localStorage.setItem('bce:gcw-p1-px', String(leftSidebarPxRef.current));
        localStorage.setItem('bce:gcw-p3-pct', String(editorPanePctRef.current));
        localStorage.setItem('bce:gcw-p4-pct', String(outputPanePctRef.current));
      } catch {}
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
    };
  }, [activeResizer]);

  useEffect(() => {
    const syncTheme = () => {
      const t = document.documentElement.getAttribute('data-theme');
      setIsDarkTheme(t !== 'light');
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  const [expandedWeeks, setExpandedWeeks] = useState<Record<number, boolean>>(() => ({
    [lesson.week_number || 1]: true,
  }));

  const storageKey = `bce:guided-steps:${courseId}:${lesson.id}`;
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);
  const [completedStepIds, setCompletedStepIds] = useState<Set<string>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) return new Set(JSON.parse(saved));
      } catch {}
    }
    return isCompleted ? new Set(steps.map(s => s.id)) : new Set<string>();
  });

  useEffect(() => {
    if (isCompleted && steps.length > 0) {
      setCompletedStepIds(new Set(steps.map(s => s.id)));
    }
  }, [isCompleted, steps]);

  const markStepDoneLocal = (stepId: string) => {
    setCompletedStepIds(prev => {
      const next = new Set(prev);
      next.add(stepId);
      try {
        localStorage.setItem(storageKey, JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  };

  const [revealedHintsCount, setRevealedHintsCount] = useState<Record<string, number>>({});
  const [revealedSolutions, setRevealedSolutions] = useState<Record<string, boolean>>({});

  const activeStep: GuidedLessonStep = steps[Math.min(activeStepIdx, Math.max(0, steps.length - 1))] || {
    id: 'fallback',
    stepNumber: 1,
    kind: 'overview',
    badge: 'Lesson',
    title: lesson.title,
    summary: '',
    runMode: 'none',
  };

  const [codeByStep, setCodeByStep] = useState<Record<string, string>>({});
  const codeByStepRef = useRef(codeByStep);
  useEffect(() => {
    codeByStepRef.current = codeByStep;
  }, [codeByStep]);

  const [editorLang, setEditorLang] = useState<EditorRuntimeMode>('javascript');
  const [rightTab, setRightTab] = useState<RightTab>('console');
  const [isRunning, setIsRunning] = useState(false);
  const [consoleOut, setConsoleOut] = useState<string>('');
  const [consoleErr, setConsoleErr] = useState<string>('');
  const [execTimeMs, setExecTimeMs] = useState<number | null>(null);
  const [previewSrcDoc, setPreviewSrcDoc] = useState<string>('');
  const [previewKey, setPreviewKey] = useState<number>(0);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // FastAPI + Pyodide Studio state
  const [pyStatus, setPyStatus] = useState<PyodideBootStatus>({ stage: 'idle', message: 'Python WASM runtime standing by' });
  const [fastApiOpenApi, setFastApiOpenApi] = useState<Record<string, any> | null>(null);
  const [fastApiDbTables, setFastApiDbTables] = useState<SqliteDbSnapshot[]>([]);
  const [fastApiServerRunning, setFastApiServerRunning] = useState(false);
  const [jwtSecret, setJwtSecret] = useState('smartlearn-dev-jwt-secret-change-me-32b');
  const [verifyResult, setVerifyResult] = useState<VerifyTestsResult | null>(null);
  const [isVerifyingTests, setIsVerifyingTests] = useState(false);
  const [terminalCmdQueue, setTerminalCmdQueue] = useState<{ id: number; command: string } | null>(null);
  const cmdSeqRef = useRef(0);

  const [aiAnalysis, setAiAnalysis] = useState<Record<string, any>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiFollowupReply, setAiFollowupReply] = useState<string | null>(null);
  const [aiFollowupLoading, setAiFollowupLoading] = useState(false);
  const [completingLesson, setCompletingLesson] = useState(false);

  const isPythonCourse = isPythonCourseContext(courseTitle, activeStep.runMode);

  useEffect(() => {
    if (!isPythonCourse) return;
    return fastApiRuntime.subscribeStatus(setPyStatus);
  }, [isPythonCourse]);

  const handleJwtSecretChange = useCallback((val: string) => {
    setJwtSecret(val);
    fastApiRuntime.setEnvVar('JWT_SECRET', val || null);
  }, []);

  const defaultCodeForStep =
    activeStep.starterCode ||
    activeStep.codeSnippet ||
    activeStep.examples?.[0]?.code ||
    (isPythonCourse
      ? `# ${activeStep.title}\nprint("FastAPI Workspace Ready!")`
      : `// ${activeStep.title}\nconsole.log('Ready!');`);

  const editorCode = codeByStep[activeStep.id] ?? defaultCodeForStep;
  const isPythonOrFastApiMode = editorLang === 'python' || editorLang === 'fastapi' || isPythonCourse;
  const canRenderWebPreview = !isPythonOrFastApiMode && hasDomCode(editorCode, editorLang);

  // Pre-warm Pyodide FastAPI runtime in the background for Python/FastAPI lessons
  useEffect(() => {
    if (!isPythonOrFastApiMode) return;
    const timer = window.setTimeout(() => {
      fastApiRuntime.warmup();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isPythonOrFastApiMode]);

  // Keep /swagger-docs new-tab bridge alive whenever the FastAPI server is running
  useEffect(() => {
    if (!fastApiServerRunning) return;
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('debuggerzz-swagger-bridge') : null;
    const handledIds = new Set<string>();

    const handleBridgeRequest = async (msg: any, replyTarget?: Window | null) => {
      if (!msg || msg.type !== 'swagger-request' || !msg.id) return;
      if (handledIds.has(msg.id)) return;
      handledIds.add(msg.id);
      if (handledIds.size > 200) handledIds.clear();

      const sendReply = (payload: Record<string, unknown>) => {
        if (channel) channel.postMessage(payload);
        if (replyTarget && typeof replyTarget.postMessage === 'function') {
          replyTarget.postMessage(payload, window.location.origin);
        }
      };

      try {
        const res = await fastApiRuntime.request({
          method: String(msg.method || 'GET'),
          url: String(msg.url || '/'),
          headers: (msg.headers && typeof msg.headers === 'object') ? msg.headers : {},
          rawBody: typeof msg.rawBody === 'string' ? msg.rawBody : undefined,
        });
        sendReply({
          type: 'swagger-response',
          id: msg.id,
          statusCode: res.statusCode ?? (res.ok ? 200 : 500),
          reasonPhrase: res.reasonPhrase || '',
          headers: res.headers || { 'content-type': 'application/json' },
          body: res.ok ? (res.body ?? '') : JSON.stringify({ detail: res.error || 'Request failed' }),
        });
        if (res.statusCode) {
          setConsoleOut((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}INFO:     127.0.0.1 - "${String(msg.method || 'GET').toUpperCase()} ${msg.url} HTTP/1.1" ${res.statusCode} ${res.reasonPhrase || ''} (${res.elapsedMs}ms) [Swagger Tab]\n`);
        }
      } catch (err: any) {
        sendReply({
          type: 'swagger-response',
          id: msg.id,
          statusCode: 500,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ detail: err?.message || 'Bridge execution error' }),
        });
      }
    };

    const onWindowMessage = (ev: MessageEvent) => {
      if (ev.origin === window.location.origin && ev.data?.type === 'swagger-request') {
        void handleBridgeRequest(ev.data, ev.source as Window | null);
      }
    };
    window.addEventListener('message', onWindowMessage);
    if (channel) {
      channel.onmessage = (ev) => {
        void handleBridgeRequest(ev.data, null);
      };
    }
    return () => {
      window.removeEventListener('message', onWindowMessage);
      if (channel) channel.close();
    };
  }, [fastApiServerRunning]);

  // Sync editor mode cleanly on step transition
  useEffect(() => {
    if (steps.length === 0) return;
    const step = steps.find(s => s.id === activeStep.id);
    const stepIsPy = isPythonCourseContext(courseTitle, step?.runMode);
    const code = codeByStepRef.current[activeStep.id] ?? (step?.starterCode || step?.codeSnippet || step?.examples?.[0]?.code || '');

    if (stepIsPy) {
      const isFastApi = step?.runMode === 'fastapi' || detectFastApiCode(code);
      setEditorLang(isFastApi ? 'fastapi' : 'python');
      setRightTab(isFastApi ? 'docs' : 'console');
      setFastApiServerRunning(false);
      setFastApiOpenApi(null);
      setFastApiDbTables([]);
      setVerifyResult(null);
      setConsoleOut('');
      setConsoleErr('');
      setExecTimeMs(null);
      setAiFollowupReply(null);
      return;
    }

    const isHtml = step?.runMode === 'html_preview' || isHtmlMarkup(code);
    const nextMode: EditorRuntimeMode = isHtml
      ? 'html'
      : hasDomCode(code, 'javascript')
        ? 'browser_js'
        : 'javascript';
    setEditorLang(nextMode);
    if (isHtml) {
      setRightTab('preview');
      setPreviewSrcDoc(hasBlockingModalCalls(code) ? '' : buildLiveHtmlDocument(code, nextMode));
      setPreviewKey(k => k + 1);
    } else {
      setRightTab(prev => (prev === 'preview' || prev === 'docs' ? 'console' : prev));
      setPreviewSrcDoc('');
    }
    setVerifyResult(null);
    setConsoleOut('');
    setConsoleErr('');
    setExecTimeMs(null);
    setAiFollowupReply(null);
  }, [activeStep.id, steps, courseTitle]);

  useEffect(() => {
    if (rightTab !== 'preview' || !canRenderWebPreview || hasBlockingModalCalls(editorCode)) return;
    const timer = setTimeout(() => {
      setPreviewSrcDoc(buildLiveHtmlDocument(editorCode, editorLang));
    }, 240);
    return () => clearTimeout(timer);
  }, [editorCode, editorLang, rightTab, canRenderWebPreview]);

  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (ev.data?.source !== 'smartlearn-preview') return;
      if (ev.data.type === 'clear') {
        setConsoleOut('');
        setConsoleErr('');
        return;
      }
      const line = String(ev.data.text ?? '');
      if (ev.data.type === 'error') {
        setConsoleErr(prev => (prev ? `${prev}\n${line}` : line));
      } else {
        setConsoleOut(prev => (prev ? `${prev}\n${line}` : line));
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const weeks = useMemo(() => {
    const grouped = new Map<number, SidebarLessonSummary[]>();
    allLessons.forEach(l => {
      const w = l.week_number || 1;
      if (!grouped.has(w)) grouped.set(w, []);
      grouped.get(w)!.push(l);
    });
    return Array.from(grouped.entries()).sort((a, b) => a[0] - b[0]);
  }, [allLessons]);

  const handleOpenInBrowser = useCallback(() => {
    try {
      const html = buildStandaloneBrowserHtml(editorCode, activeStep.title, editorLang);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const win = window.open(blobUrl, '_blank');
      if (!win) {
        setSyncMessage('Popup blocked — please allow popups to open full Browser Preview.');
        setTimeout(() => setSyncMessage(null), 4000);
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err: any) {
      setConsoleErr(err?.message || 'Could not open preview in new tab.');
    }
  }, [editorCode, activeStep.title, editorLang]);

  const handleSwitchToHtmlMode = () => {
    const wrapped = isHtmlMarkup(editorCode)
      ? editorCode
      : wrapJsIntoHtmlTemplate(editorCode, activeStep.title);
    setCodeByStep(prev => ({ ...prev, [activeStep.id]: wrapped }));
    setEditorLang('html');
    setRightTab('preview');
    setPreviewSrcDoc(buildLiveHtmlDocument(wrapped));
    setPreviewKey(k => k + 1);
  };

  if (steps.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
        <div>
          <Link href={`/courses/${courseId}`} style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '6px', marginBottom: 'var(--space-md)', fontSize: 'var(--text-sm)', textDecoration: 'none' }}>
            ← Back to Course
          </Link>
          <LessonView
            lesson={lesson}
            isCompleted={isCompleted}
            onComplete={onComplete}
            assignments={assignments}
            submissions={submissions}
            allSubmissions={allSubmissions}
            submitAssignment={submitAssignment}
            doubts={doubts}
            courseId={courseId}
            lessonId={lesson.id}
            showDoubts={showDoubts}
          />
        </div>
      </div>
    );
  }

  const handleLoadCodeToWorkspace = (codeToLoad: string, forceHtml = false) => {
    if (isPythonCourse && !forceHtml) {
      const isFastApi = activeStep.runMode === 'fastapi' || detectFastApiCode(codeToLoad);
      setCodeByStep(prev => ({ ...prev, [activeStep.id]: codeToLoad }));
      setEditorLang(isFastApi ? 'fastapi' : 'python');
      setConsoleOut('');
      setConsoleErr('');
      setExecTimeMs(null);
      setVerifyResult(null);
      setRightTab(isFastApi ? 'docs' : 'console');
      setFastApiServerRunning(false);
      setMobilePane('editor');
      return;
    }

    const isHtml = forceHtml || isHtmlMarkup(codeToLoad);
    const nextMode: EditorRuntimeMode = isHtml
      ? 'html'
      : hasDomCode(codeToLoad, 'javascript')
        ? 'browser_js'
        : 'javascript';
    setCodeByStep(prev => ({ ...prev, [activeStep.id]: codeToLoad }));
    setEditorLang(nextMode);
    setConsoleOut('');
    setConsoleErr('');
    setExecTimeMs(null);
    if (isHtml) {
      setRightTab('preview');
      setPreviewSrcDoc(hasBlockingModalCalls(codeToLoad) ? '' : buildLiveHtmlDocument(codeToLoad, nextMode));
      setPreviewKey(k => k + 1);
    } else {
      setRightTab('console');
      setPreviewSrcDoc('');
    }
    setMobilePane('editor');
  };

  const handleStartFastApiServer = async (resetDb = false) => {
    setIsRunning(true);
    setConsoleErr('');
    setVerifyResult(null);
    setRightTab('docs');
    try {
      const res = await fastApiRuntime.startServer(editorCode, { filename: 'main.py', resetDb });
      setExecTimeMs(Math.round(res.elapsedMs));
      if (res.ok && res.openapi) {
        setFastApiOpenApi(res.openapi);
        setFastApiDbTables(res.dbTables || []);
        setFastApiServerRunning(true);
        const opCount = Object.keys(res.openapi.paths || {}).length;
        const bootLog =
          (res.stdout ? res.stdout + '\n' : '') +
          `INFO:     Uvicorn ASGI FastAPI server ready (${res.elapsedMs}ms)\n` +
          `INFO:     Swagger UI mounted at /docs · ReDoc at /redoc · ${opCount} paths indexed`;
        setConsoleOut(bootLog);
      } else {
        setFastApiServerRunning(false);
        setConsoleErr(res.stderr || 'Failed to start FastAPI application.');
        setRightTab('console');
      }
    } catch (err: any) {
      setFastApiServerRunning(false);
      setConsoleErr(err?.message || 'Failed to start FastAPI runtime');
      setRightTab('console');
    } finally {
      setIsRunning(false);
    }
  };

  const handleVerifyStepTests = async () => {
    if (!activeStep.testScript) return;
    setIsVerifyingTests(true);
    setConsoleErr('');
    try {
      const res = await fastApiRuntime.verifyTests(editorCode, activeStep.testScript);
      setVerifyResult(res);
      if (res.stdout) setConsoleOut(res.stdout);
      if (res.stderr) setConsoleErr(res.stderr);
      if (res.total > 0 && res.passed === res.total) {
        markStepDoneLocal(activeStep.id);
      }
      if (!res.ok && res.stderr) {
        setRightTab('console');
      }
    } catch (err: any) {
      setConsoleErr(err?.message || 'Test verification failed');
      setRightTab('console');
    } finally {
      setIsVerifyingTests(false);
    }
  };

  const handleRunCommandInTerminal = (cmd: string) => {
    setRightTab('terminal');
    setMobilePane('output');
    const id = ++cmdSeqRef.current;
    setTimeout(() => {
      setTerminalCmdQueue({ id, command: cmd });
    }, 60);
  };

  const handleRunCode = async () => {
    if (isPythonOrFastApiMode) {
      const shouldStartFastApi = editorLang === 'fastapi' || detectFastApiCode(editorCode);
      if (shouldStartFastApi) {
        await handleStartFastApiServer(false);
        return;
      }
      setIsRunning(true);
      setConsoleOut('');
      setConsoleErr('');
      setExecTimeMs(null);
      setVerifyResult(null);
      setRightTab('console');
      try {
        const pyRes = await fastApiRuntime.runScript(editorCode);
        setConsoleOut(pyRes.stdout || '');
        setConsoleErr(pyRes.stderr || '');
        setFastApiDbTables(pyRes.dbTables || []);
        setExecTimeMs(Math.round(pyRes.elapsedMs));
      } catch (err: any) {
        setConsoleErr(err?.message || 'Python execution failed');
      } finally {
        setIsRunning(false);
      }
      return;
    }

    setIsRunning(true);
    setConsoleOut('');
    setConsoleErr('');
    setExecTimeMs(null);

    if (hasDomCode(editorCode, editorLang)) {
      if (!isHtmlMarkup(editorCode) && editorLang === 'javascript') {
        setEditorLang('browser_js');
      }
      setRightTab('preview');
      setPreviewSrcDoc(buildLiveHtmlDocument(editorCode, editorLang === 'html' || isHtmlMarkup(editorCode) ? 'html' : 'browser_js'));
      setPreviewKey(k => k + 1);
      setExecTimeMs(1);
      setIsRunning(false);
      return;
    }

    setRightTab('console');
    try {
      const res = await fetch('/api/coding/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: 'javascript',
          code: editorCode,
          stdin: '',
          raw: true,
        }),
      });
      const data = await res.json();
      setConsoleOut(data.stdout || '');
      setConsoleErr(data.stderr || data.compileStderr || (data.status === 'SYSTEM_ERROR' ? data.message : '') || '');
      if (typeof data.executionTimeMs === 'number') setExecTimeMs(data.executionTimeMs);
    } catch (err: any) {
      setConsoleErr(err?.message || 'Execution failed');
    } finally {
      setIsRunning(false);
    }
  };

  const handleSyncToTerminal = async () => {
    setSyncMessage('Syncing...');
    try {
      const targetFile = editorLang === 'html' ? 'index.html' : isPythonOrFastApiMode ? 'main.py' : 'lesson.js';
      const res = await fetch('/api/code-arena/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: targetFile, content: editorCode }),
      });
      if (res.ok) {
        setSyncMessage(`Saved to ~/workspace/${targetFile}`);
        setRightTab('terminal');
      } else {
        setSyncMessage('Sync failed (login required)');
      }
    } catch {
      setSyncMessage('Sync failed');
    } finally {
      setTimeout(() => setSyncMessage(null), 4000);
    }
  };

  const handleAnalyzeTopic = async () => {
    setRightTab('analysis');
    setAiLoading(true);
    setAiError(null);
    const analyzeLanguage = editorLang === 'html' ? 'html' : isPythonOrFastApiMode ? 'python' : 'javascript';
    try {
      const res = await fetch('/api/coding/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problemTitle: `${lesson.title} — ${activeStep.title}`,
          language: analyzeLanguage,
          code: editorCode || `# Concept: ${activeStep.title}\n# ${activeStep.definition || activeStep.summary}`,
          constraints: activeStep.analysisFocus || activeStep.definition || activeStep.summary,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.analysis?.isRealAi === true && (data.source === 'real_ai' || data.source === 'cache')) {
        setAiAnalysis(prev => ({ ...prev, [activeStep.id]: data.analysis }));
      } else {
        setAiError('AI analysis temporarily unavailable');
      }
    } catch {
      setAiError('AI analysis temporarily unavailable');
    } finally {
      setAiLoading(false);
    }
  };

  const handleFollowupQuestion = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = aiQuestion.trim();
    if (!q || aiFollowupLoading) return;
    setAiFollowupLoading(true);
    const analyzeLanguage = editorLang === 'html' ? 'html' : isPythonOrFastApiMode ? 'python' : 'javascript';
    try {
      const res = await fetch('/api/coding/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problemTitle: `${lesson.title} — ${activeStep.title}`,
          language: analyzeLanguage,
          code: editorCode || `# Concept: ${activeStep.definition || activeStep.summary}`,
          constraints: activeStep.analysisFocus || activeStep.definition || activeStep.summary,
          followUpQuestion: q,
          previousAnalysis: aiAnalysis[activeStep.id],
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.answer && data.source === 'real_ai') {
        setAiFollowupReply(data.answer);
        setAiQuestion('');
      } else {
        setAiFollowupReply('AI analysis temporarily unavailable');
      }
    } catch {
      setAiFollowupReply('AI analysis temporarily unavailable');
    } finally {
      setAiFollowupLoading(false);
    }
  };

  const currentLessonIdx = allLessons.findIndex(l => l.id === lesson.id);
  const prevLesson = currentLessonIdx > 0 ? allLessons[currentLessonIdx - 1] : null;
  const nextLesson =
    currentLessonIdx >= 0 && currentLessonIdx < allLessons.length - 1
      ? allLessons[currentLessonIdx + 1]
      : null;

  const completedSet = new Set(completedLessonIds);
  const coursePct = allLessons.length > 0 ? Math.round((completedSet.size / allLessons.length) * 100) : 0;
  const stepPct = Math.round(((activeStepIdx + 1) / steps.length) * 100);

  const handleMarkLessonComplete = async (goToNext = false) => {
    setCompletingLesson(true);
    try {
      await onComplete();
      steps.forEach(s => markStepDoneLocal(s.id));
      if (goToNext && nextLesson) {
        router.push(`/courses/${courseId}/${nextLesson.id}`);
      }
    } finally {
      setCompletingLesson(false);
    }
  };

  const handleNextStep = () => {
    markStepDoneLocal(activeStep.id);
    if (activeStepIdx < steps.length - 1) {
      setActiveStepIdx(activeStepIdx + 1);
    } else {
      handleMarkLessonComplete(true);
    }
  };

  if (viewMode === 'classic') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <Link href={`/courses/${courseId}`} className="gcw-icon-btn">
            <ArrowLeft size={14} /> Back to Course
          </Link>
          <Button variant="primary" size="sm" onClick={() => setViewMode('guided')}>
            <Play size={14} /> Switch to Interactive Guided Mode
          </Button>
        </div>
        <LessonView
          lesson={lesson}
          isCompleted={isCompleted}
          onComplete={onComplete}
          assignments={assignments}
          submissions={submissions}
          allSubmissions={allSubmissions}
          submitAssignment={submitAssignment}
          doubts={doubts}
          courseId={courseId}
          lessonId={lesson.id}
          showDoubts={showDoubts}
        />
      </div>
    );
  }

  const currentAnalysis = aiAnalysis[activeStep.id];
  const officialDoc = isPythonCourse
    ? getOfficialFastApiDoc(lesson.title, activeStep.title, activeStep.definition || activeStep.summary)
    : getOfficialJsDoc(lesson.title, activeStep.title, activeStep.definition || activeStep.summary);
  const defaultCodeLanguage = isPythonCourse ? 'python' : 'javascript';
  const definitionText = activeStep.definition || activeStep.summary;
  const keywords = activeStep.keywords && activeStep.keywords.length > 0 ? activeStep.keywords : [];
  const resizerStateClass = activeResizer ? 'is-resizing' : '';

  return (
    <div className={`gcw-shell ${resizerStateClass}`} data-mobile-pane={mobilePane} data-focus-mode={focusMode}>
      {/* ── TOP PROGRESS & STATUS BAR ── */}
      <header className="gcw-topbar">
        <div className="gcw-topbar-left">
          <Link href={`/courses/${courseId}`} className="gcw-icon-btn" title="Back to Course Overview">
            <ArrowLeft size={14} /> Course
          </Link>
          <button
            type="button"
            className="gcw-icon-btn"
            onClick={() => setSidebarOpen(o => !o)}
            title="Toggle Curriculum Panel"
          >
            {sidebarOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
            <span>Curriculum</span>
          </button>
          <div className="gcw-course-crumb">
            <span className="gcw-course-crumb-sub">
              W{lesson.week_number || 1} • L{currentLessonIdx + 1}/{allLessons.length}
            </span>
            <span className="gcw-course-crumb-title" title={lesson.title}>
              {lesson.title}
            </span>
          </div>
        </div>

        <div className="gcw-progress-cluster">
          <div className="gcw-progress-item">
            <div className="gcw-progress-meta">
              <span>Course</span>
              <span>{completedSet.size}/{allLessons.length} ({coursePct}%)</span>
            </div>
            <div className="gcw-progress-track">
              <div className="gcw-progress-fill" style={{ width: `${coursePct}%` }} />
              <ProgressBarMascot percent={coursePct} />
            </div>
          </div>

          <div className="gcw-progress-item">
            <div className="gcw-progress-meta">
              <span>Lesson</span>
              <span>{activeStepIdx + 1}/{steps.length} ({stepPct}%)</span>
            </div>
            <div className="gcw-progress-track">
              <div className="gcw-progress-fill step-fill" style={{ width: `${stepPct}%` }} />
              <ProgressBarMascot percent={stepPct} />
            </div>
          </div>
        </div>

        <div className="gcw-topbar-right">
          <a
            href={officialDoc.url}
            target="_blank"
            rel="noopener noreferrer"
            className="gcw-icon-btn is-accent"
            title={`Official Docs (${officialDoc.url})`}
          >
            <BookOpen size={13} />
            <span>{officialDoc.label}</span>
            <ExternalLink size={11} />
          </a>
          <span className="gcw-xp-pill">+{lesson.xp_reward} XP</span>
          {showDoubts && (
            <button
              type="button"
              className="gcw-icon-btn"
              onClick={() => setShowDoubtsDrawer(v => !v)}
            >
              <MessageCircle size={14} /> Doubts ({doubts.length})
            </button>
          )}
          <button
            type="button"
            className={`gcw-status-pill ${isCompleted ? 'is-done' : ''}`}
            disabled={completingLesson || isCompleted}
            onClick={() => handleMarkLessonComplete(false)}
          >
            <CheckCircle2 size={14} />
            {isCompleted ? 'Completed' : completingLesson ? 'Saving…' : 'Mark Done'}
          </button>
          <button
            type="button"
            className="gcw-icon-btn"
            onClick={() => setViewMode('classic')}
            title="Switch to full reading view"
          >
            <FileText size={14} /> Book View
          </button>
        </div>
      </header>

      {/* ── UNIFIED TOP WORKSPACE TOOLBAR (Tools + Focus Modes + Reset) ── */}
      <div className="gcw-workspace-toolbar" role="toolbar" aria-label="Workspace Tools and Focus Modes">
        <div className="gcw-toolbar-group">
          <button
            type="button"
            className={`gcw-tool-tab ${focusMode === 'coding' ? 'is-active' : ''}`}
            onClick={() => {
              if (focusMode === 'learning' || focusMode === 'output') setFocusMode('full');
              setMobilePane('editor');
            }}
            title="Focus Code Editor"
          >
            <Code2 size={13} /> Code Editor
          </button>
          {isPythonOrFastApiMode ? (
            <>
              <button
                type="button"
                className={`gcw-tool-tab ${rightTab === 'docs' ? 'is-active' : ''}`}
                onClick={() => {
                  setRightTab('docs');
                  if (focusMode === 'learning' || focusMode === 'coding') setFocusMode('full');
                  setMobilePane('output');
                }}
              >
                <Globe size={13} /> Swagger /docs
                {fastApiServerRunning && <span style={{ fontSize: '10px', color: '#10b981' }}>●</span>}
              </button>
              {fastApiServerRunning && fastApiOpenApi && (
                <button
                  type="button"
                  className="gcw-tool-tab"
                  title="Open real Swagger UI in a new tab"
                  onClick={async () => {
                    const { openStandaloneSwaggerTab } = await import('./FastApiDocsStudio');
                    openStandaloneSwaggerTab(fastApiOpenApi);
                  }}
                >
                  <ExternalLink size={12} /> Open /docs
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              className={`gcw-tool-tab ${rightTab === 'preview' ? 'is-active' : ''}`}
              onClick={() => {
                setRightTab('preview');
                if (focusMode === 'learning' || focusMode === 'coding') setFocusMode('full');
                setMobilePane('output');
                if (hasDomCode(editorCode, editorLang) && !hasBlockingModalCalls(editorCode)) {
                  setPreviewSrcDoc(buildLiveHtmlDocument(editorCode, editorLang));
                  setPreviewKey(k => k + 1);
                }
              }}
            >
              <Globe size={13} /> Web Preview
            </button>
          )}
          <button
            type="button"
            className={`gcw-tool-tab ${rightTab === 'console' ? 'is-active' : ''}`}
            onClick={() => {
              setRightTab('console');
              if (focusMode === 'learning' || focusMode === 'coding') setFocusMode('full');
              setMobilePane('output');
            }}
          >
            <Terminal size={13} /> Console
            {execTimeMs !== null && (
              <span style={{ fontSize: '10px', color: 'var(--accent-success)' }}>({execTimeMs}ms)</span>
            )}
          </button>
          <button
            type="button"
            className={`gcw-tool-tab ${rightTab === 'terminal' ? 'is-active' : ''}`}
            onClick={() => {
              setRightTab('terminal');
              if (focusMode === 'learning' || focusMode === 'coding') setFocusMode('full');
              setMobilePane('output');
            }}
          >
            <Terminal size={13} /> Smart Terminal
          </button>
          <button
            type="button"
            className={`gcw-tool-tab ${rightTab === 'analysis' ? 'is-active' : ''}`}
            onClick={() => {
              if (focusMode === 'learning' || focusMode === 'coding') setFocusMode('full');
              setMobilePane('output');
              if (!aiAnalysis[activeStep.id] && !aiLoading) handleAnalyzeTopic();
              else setRightTab('analysis');
            }}
          >
            <Bot size={13} /> AI Analysis
          </button>
        </div>

        <div className="gcw-toolbar-group gcw-focus-group">
          <button
            type="button"
            className={`gcw-focus-btn ${focusMode === 'learning' ? 'is-active' : ''}`}
            onClick={() => setFocusMode(m => (m === 'learning' ? 'full' : 'learning'))}
            title="Learning Focus (Alt+1)"
          >
            Learning Focus
          </button>
          <button
            type="button"
            className={`gcw-focus-btn ${focusMode === 'coding' ? 'is-active' : ''}`}
            onClick={() => setFocusMode(m => (m === 'coding' ? 'full' : 'coding'))}
            title="Coding Focus (Alt+2)"
          >
            Coding Focus
          </button>
          <button
            type="button"
            className={`gcw-focus-btn ${focusMode === 'output' ? 'is-active' : ''}`}
            onClick={() => setFocusMode(m => (m === 'output' ? 'full' : 'output'))}
            title="Output Focus (Alt+3)"
          >
            Output Focus
          </button>
          <button
            type="button"
            className={`gcw-focus-btn ${focusMode === 'full' ? 'is-active' : ''}`}
            onClick={() => setFocusMode('full')}
            title="Full 4-Panel Workspace (Alt+0)"
          >
            Full
          </button>
          <button
            type="button"
            className="gcw-focus-btn"
            onClick={resetWorkspaceLayout}
            title="Reset all panel widths and focus"
          >
            <RotateCcw size={11} /> Reset Layout
          </button>
        </div>
      </div>

      {/* Mobile Pane Switcher */}
      <div className="gcw-mobile-switcher">
        <button
          type="button"
          className={`gcw-icon-btn ${mobilePane === 'curriculum' ? 'is-accent' : ''}`}
          style={{ justifyContent: 'center' }}
          onClick={() => setMobilePane('curriculum')}
        >
          Curriculum
        </button>
        <button
          type="button"
          className={`gcw-icon-btn ${mobilePane === 'lesson' ? 'is-accent' : ''}`}
          style={{ justifyContent: 'center' }}
          onClick={() => setMobilePane('lesson')}
        >
          Learning
        </button>
        <button
          type="button"
          className={`gcw-icon-btn ${mobilePane === 'editor' ? 'is-accent' : ''}`}
          style={{ justifyContent: 'center' }}
          onClick={() => setMobilePane('editor')}
        >
          Editor
        </button>
        <button
          type="button"
          className={`gcw-icon-btn ${mobilePane === 'output' ? 'is-accent' : ''}`}
          style={{ justifyContent: 'center' }}
          onClick={() => setMobilePane('output')}
        >
          Output
        </button>
      </div>

      {showDoubtsDrawer && showDoubts && (
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-default)', background: 'var(--bg-secondary)', maxHeight: '320px', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <strong style={{ fontSize: '13px' }}>Lesson Doubts &amp; Discussion</strong>
            <button type="button" className="gcw-icon-btn" onClick={() => setShowDoubtsDrawer(false)}>Close</button>
          </div>
          <LessonDoubts courseId={courseId} lessonId={lesson.id} doubts={doubts} />
        </div>
      )}

      {/* ── MAIN 4-PANEL WORKSPACE WITH 3 DRAGGABLE DIVIDERS ── */}
      <div ref={bodyGridRef} className={`gcw-body-grid ${sidebarOpen ? '' : 'sidebar-collapsed'}`}>
        {/* PANEL 1: COURSE CURRICULUM */}
        {sidebarOpen && (
          <>
            <aside
              className={`gcw-left-sidebar ${sidebarCompact ? 'is-compact' : ''}`}
              style={{ width: `${sidebarCompact ? 54 : leftSidebarPx}px` }}
            >
              <div className="gcw-sidebar-header-row">
                {!sidebarCompact && <span className="gcw-sidebar-heading">Curriculum</span>}
                <button
                  type="button"
                  className="gcw-compact-toggle"
                  onClick={() => setSidebarCompact(c => !c)}
                  title={sidebarCompact ? 'Expand curriculum labels' : 'Compact icon mode'}
                >
                  {sidebarCompact ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
                </button>
              </div>
              {weeks.map(([weekNum, weekLessons]) => {
                const isOpen = !!expandedWeeks[weekNum];
                const doneInWeek = weekLessons.filter(l => completedSet.has(l.id)).length;
                return (
                  <div key={weekNum} className="gcw-week-card">
                    <button
                      type="button"
                      className="gcw-week-header"
                      title={`Week ${weekNum} (${doneInWeek}/${weekLessons.length} completed)`}
                      onClick={() => {
                        if (sidebarCompact) setSidebarCompact(false);
                        setExpandedWeeks(prev => ({ ...prev, [weekNum]: !prev[weekNum] }));
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        {!sidebarCompact && (isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
                        <strong>W{weekNum}</strong>
                      </span>
                      {!sidebarCompact && (
                        <span style={{ fontSize: '10.5px', color: doneInWeek === weekLessons.length ? 'var(--accent-success)' : 'var(--text-muted)' }}>
                          {doneInWeek}/{weekLessons.length}
                        </span>
                      )}
                    </button>

                    {!sidebarCompact && isOpen && (
                      <div className="gcw-week-lessons">
                        {weekLessons.map((wl, wIdx) => {
                          const isCur = wl.id === lesson.id;
                          const isWLCompleted = completedSet.has(wl.id);
                          const compactTitle = formatCompactLessonTitle(wIdx, wl.title);
                          return (
                            <div key={wl.id}>
                              <Link
                                href={`/courses/${courseId}/${wl.id}`}
                                className={`gcw-lesson-link ${isCur ? 'is-active' : ''}`}
                                title={wl.title}
                              >
                                <span style={{ flex: 1, minWidth: 0 }}>{compactTitle}</span>
                                {isWLCompleted && (
                                  <CheckCircle2 size={12} style={{ color: 'var(--accent-success)', flexShrink: 0, marginTop: '2px' }} />
                                )}
                              </Link>

                              {isCur && (
                                <div className="gcw-substeps-list">
                                  {steps.map((st, idx) => {
                                    const isStActive = idx === activeStepIdx;
                                    const isStDone = completedStepIds.has(st.id);
                                    return (
                                      <button
                                        key={st.id}
                                        type="button"
                                        className={`gcw-substep-btn ${isStActive ? 'is-active' : ''}`}
                                        title={st.badge}
                                        onClick={() => {
                                          setActiveStepIdx(idx);
                                          setMobilePane('lesson');
                                        }}
                                      >
                                        <span className="gcw-substep-label">
                                          {st.kind === 'task' ? (
                                            <Code2 size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
                                          ) : st.kind === 'assignment' ? (
                                            <FolderGit2 size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
                                          ) : st.kind.startsWith('interview') ? (
                                            <HelpCircle size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
                                          ) : (
                                            <BookOpen size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
                                          )}
                                          <span>{idx + 1}. {st.badge}</span>
                                        </span>
                                        {isStDone && (
                                          <CheckCircle2 size={10} style={{ color: 'var(--accent-success)', flexShrink: 0, marginTop: '2px' }} />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </aside>
            {/* DIVIDER 1: Curriculum <-> Learning Content */}
            <div
              role="separator"
              aria-orientation="vertical"
              title="Drag to resize Curriculum width (double-click to reset)"
              className={`gcw-resizer ${activeResizer === 'p1' ? 'is-active' : ''}`}
              onPointerDown={(e) => { e.preventDefault(); setActiveResizer('p1'); }}
              onTouchStart={() => setActiveResizer('p1')}
              onDoubleClick={() => {
                setSidebarCompact(false);
                setLeftSidebarPx(190);
                try { localStorage.setItem('bce:gcw-p1-px', '190'); } catch {}
              }}
            />
          </>
        )}

        {/* PANEL 2: LEARNING CONTENT */}
        <section className="gcw-center-pane">
          <div className="gcw-center-scroll">
            <div className="gcw-step-badge-row">
              <span className="gcw-step-badge">
                {activeStep.badge} • Step {activeStepIdx + 1} of {steps.length}
              </span>
              {completedStepIds.has(activeStep.id) && (
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--accent-success)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <CheckCircle2 size={13} /> Step Completed
                </span>
              )}
            </div>

            {/* 1. Heading */}
            <h2 className="gcw-step-title">{activeStep.title}</h2>

            {/* 2. Curated Keywords */}
            {keywords.length > 0 && (
              <div className="gcw-kw-strip">
                <span className="gcw-kw-label">Keywords:</span>
                {keywords.map((kw, i) => (
                  <span key={i} className="gcw-kw-pill">{kw}</span>
                ))}
              </div>
            )}

            {/* 3. Definition */}
            {definitionText && (
              <div className="gcw-definition-card">
                <div className="gcw-box-title">
                  <span>{activeStep.kind === 'task' ? 'Problem Statement' : 'Definition'}</span>
                </div>
                <p className="gcw-definition-text">{renderInlineFormatted(definitionText)}</p>
              </div>
            )}

            {/* 4. Syntax Block */}
            {activeStep.syntax && (
              <div className="gcw-box">
                <div className="gcw-box-title">
                  <span>Syntax</span>
                </div>
                <CodeBlockWrapper
                  language={isHtmlMarkup(activeStep.syntax) ? 'html' : defaultCodeLanguage}
                  code={activeStep.syntax}
                  margin="0"
                />
              </div>
            )}

            {/* 5. Multiple Runnable Examples */}
            {activeStep.examples && activeStep.examples.length > 0 ? (
              <div className="gcw-example-stack">
                {activeStep.examples.map((ex, idx) => (
                  <div key={idx} className="gcw-box">
                    <div className="gcw-box-title">
                      <span>{ex.title}</span>
                    </div>
                    <CodeBlockWrapper
                      language={ex.language || (isHtmlMarkup(ex.code) ? 'html' : defaultCodeLanguage)}
                      code={ex.code}
                      margin="0"
                      extraActions={
                        ex.language !== 'bash' && ex.language !== 'json' && ex.language !== 'sql' ? (
                          <button
                            type="button"
                            className="gcw-icon-btn is-accent"
                            style={{ padding: '3px 9px', fontSize: '11px' }}
                            onClick={() => handleLoadCodeToWorkspace(ex.code, ex.language === 'html')}
                          >
                            <Play size={11} /> Load in IDE →
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="gcw-icon-btn is-accent"
                            style={{ padding: '3px 9px', fontSize: '11px' }}
                            onClick={() => handleRunCommandInTerminal(ex.code.split('\n')[0])}
                          >
                            <Terminal size={11} /> Run Terminal →
                          </button>
                        )
                      }
                    />
                    {ex.explanation && (
                      <div className="gcw-example-explanation">
                        <span className="gcw-example-why-tag">Why →</span>
                        <span style={{ flex: 1, minWidth: 0 }}>{renderInlineFormatted(ex.explanation)}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : activeStep.codeSnippet ? (
              <CodeBlockWrapper
                language={isHtmlMarkup(activeStep.codeSnippet) ? 'html' : defaultCodeLanguage}
                code={activeStep.codeSnippet}
                margin="0"
                extraActions={
                  <button
                    type="button"
                    className="gcw-icon-btn is-accent"
                    style={{ padding: '3px 9px', fontSize: '11px' }}
                    onClick={() => handleLoadCodeToWorkspace(activeStep.codeSnippet!)}
                  >
                    <Play size={11} /> Load in IDE →
                  </button>
                }
              />
            ) : null}

            {/* 6. Key Rules / Sections (excluding filler) */}
            {activeStep.sections && activeStep.sections.length > 0 ? (
              activeStep.sections.map((sec, sIdx) => (
                <div key={sIdx} className="gcw-box">
                  <div className="gcw-box-title">
                    <span>{sec.heading}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {sec.points.map((pt, pIdx) => (
                      <StructuredArrowPoint key={pIdx} text={pt} />
                    ))}
                  </div>
                </div>
              ))
            ) : activeStep.keyPoints && activeStep.keyPoints.length > 0 ? (
              <div className="gcw-box">
                <div className="gcw-box-title">
                  <span>Key Points</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {activeStep.keyPoints.map((pt, i) => (
                    <StructuredArrowPoint key={i} text={pt} />
                  ))}
                </div>
              </div>
            ) : null}

            {/* 7. Verification Test Cases & Live Test Suite */}
            {(activeStep.testCases && activeStep.testCases.length > 0 || activeStep.testScript) && (
              <div className="gcw-box">
                <div className="gcw-box-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <FlaskConical size={13} /> Test Cases &amp; Verification
                  </span>
                  {activeStep.testScript && (
                    <button
                      type="button"
                      className="gcw-icon-btn is-accent"
                      style={{ padding: '3px 10px', fontSize: '11px' }}
                      disabled={isVerifyingTests}
                      onClick={handleVerifyStepTests}
                    >
                      <CheckCircle2 size={12} /> {isVerifyingTests ? 'Verifying…' : 'Verify API Tests ✓'}
                    </button>
                  )}
                </div>
                {verifyResult && (
                  <div style={{ padding: '8px 10px', borderRadius: '6px', background: verifyResult.passed === verifyResult.total && verifyResult.total > 0 ? 'rgba(16, 185, 129, 0.12)' : 'rgba(248, 113, 113, 0.12)', border: `1px solid ${verifyResult.passed === verifyResult.total && verifyResult.total > 0 ? '#10b981' : '#f87171'}`, fontSize: '12px' }}>
                    <strong>Tests Passed: {verifyResult.passed}/{verifyResult.total}</strong> ({verifyResult.elapsedMs}ms)
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '5px' }}>
                      {verifyResult.results.map((tr, rIdx) => (
                        <div key={rIdx} style={{ color: tr.passed ? '#10b981' : '#f87171', fontFamily: 'var(--font-code)', fontSize: '11.5px' }}>
                          {tr.passed ? '✓' : '✗'} {tr.label}{tr.detail ? ` — ${tr.detail}` : ''}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {activeStep.testCases && activeStep.testCases.length > 0 && (
                  <div className="gcw-testcase-list">
                    {activeStep.testCases.map((tc, i) => (
                      <div key={i} className="gcw-testcase-row">
                        <span className="gcw-testcase-label">{tc.label}</span>
                        <div className="gcw-testcase-io">
                          <span>Input: {renderInlineFormatted(tc.input)}</span>
                          <span style={{ color: 'var(--accent-primary)', fontWeight: 700 }}>→</span>
                          <span className="gcw-testcase-expected">Expected: {tc.expected}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Progressive Guided Hints */}
            {activeStep.hints && activeStep.hints.length > 0 && (
              <div className="gcw-box">
                <div className="gcw-box-title">
                  <span>Step-by-Step Hints</span>
                  {(revealedHintsCount[activeStep.id] || 0) < activeStep.hints.length && (
                    <button
                      type="button"
                      className="gcw-icon-btn"
                      onClick={() =>
                        setRevealedHintsCount(prev => ({
                          ...prev,
                          [activeStep.id]: Math.min((prev[activeStep.id] || 0) + 1, activeStep.hints!.length),
                        }))
                      }
                    >
                      <Lightbulb size={12} /> Reveal Step {(revealedHintsCount[activeStep.id] || 0) + 1} Hint
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {activeStep.hints.slice(0, revealedHintsCount[activeStep.id] || 1).map(h => (
                    <div key={h.step} className="gcw-hint-card">
                      <StructuredArrowPoint text={`Step ${h.step} → ${h.text}`} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Reference Solution Checkpoint */}
            {activeStep.solutionCode && (
              <div className="gcw-box">
                <div className="gcw-box-title">
                  <span>{activeStep.kind === 'project_milestone' ? 'Milestone Reference Checkpoint' : 'Verified Reference Solution'}</span>
                  <button
                    type="button"
                    className="gcw-icon-btn"
                    onClick={() =>
                      setRevealedSolutions(prev => ({ ...prev, [activeStep.id]: !prev[activeStep.id] }))
                    }
                  >
                    <Eye size={12} /> {revealedSolutions[activeStep.id] ? 'Hide Solution' : 'Reveal Solution'}
                  </button>
                </div>
                {revealedSolutions[activeStep.id] ? (
                  <CodeBlockWrapper
                    language={isHtmlMarkup(activeStep.solutionCode) ? 'html' : defaultCodeLanguage}
                    code={activeStep.solutionCode}
                    margin="0"
                    extraActions={
                      <button
                        type="button"
                        className="gcw-icon-btn is-accent"
                        style={{ padding: '3px 9px', fontSize: '11px' }}
                        onClick={() => handleLoadCodeToWorkspace(activeStep.solutionCode!)}
                      >
                        <Play size={11} /> Load Solution →
                      </button>
                    }
                  />
                ) : (
                  <StructuredArrowPoint text='Solve & test in the Right IDE first, then click "Reveal Solution" to verify.' />
                )}
              </div>
            )}

            {/* Structured Table */}
            {activeStep.tableRows && activeStep.tableRows.length > 0 && (
              <div className="gcw-box" style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-surface)', textAlign: 'left' }}>
                      <th style={{ padding: '7px 10px', border: '1px solid var(--border-default)' }}>Item / Command</th>
                      <th style={{ padding: '7px 10px', border: '1px solid var(--border-default)' }}>Focus / Action</th>
                      <th style={{ padding: '7px 10px', border: '1px solid var(--border-default)' }}>Target / Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeStep.tableRows.map((r, i) => {
                      const canRunCli = isPythonCourse && isRunnableTerminalCommand(r.col1);
                      return (
                        <tr key={i}>
                          <td style={{ padding: '6px 10px', border: '1px solid var(--border-default)', fontWeight: 700, fontFamily: canRunCli ? 'var(--font-code)' : undefined }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                              <span style={{ wordBreak: 'break-word' }}>{r.col1}</span>
                              {canRunCli && (
                                <button
                                  type="button"
                                  className="gcw-icon-btn is-accent"
                                  style={{ padding: '2px 7px', fontSize: '10.5px', flexShrink: 0 }}
                                  onClick={() => handleRunCommandInTerminal(r.col1)}
                                  title="Run command in Smart Terminal"
                                >
                                  <Terminal size={10} /> Run
                                </button>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '6px 10px', border: '1px solid var(--border-default)' }}>{r.col2}</td>
                          <td style={{ padding: '6px 10px', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>{r.col3 || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Interview Q&A Decks */}
            {activeStep.qaItems && activeStep.qaItems.length > 0 && (
              <div className="gcw-qa-deck">
                {activeStep.qaItems.map(qa => {
                  const isOpen = !!revealedSolutions[qa.id];
                  return (
                    <div key={qa.id} className="gcw-qa-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                        <strong style={{ fontSize: '13.5px', color: 'var(--text-primary)', lineHeight: 1.45 }}>
                          {qa.id}. {qa.question}
                        </strong>
                        <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                          {qa.code && (
                            <button
                              type="button"
                              className="gcw-icon-btn is-accent"
                              onClick={() => handleLoadCodeToWorkspace(qa.code!)}
                            >
                              <Play size={11} /> Load IDE
                            </button>
                          )}
                          <button
                            type="button"
                            className="gcw-icon-btn"
                            onClick={() => setRevealedSolutions(prev => ({ ...prev, [qa.id]: !prev[qa.id] }))}
                          >
                            {isOpen ? 'Hide' : 'Answer'}
                          </button>
                        </div>
                      </div>

                      {activeStep.kind === 'interview_output' && qa.code && (
                        <CodeBlockWrapper language={qa.language || defaultCodeLanguage} code={qa.code} margin="0" />
                      )}

                      {isOpen && (
                        <div style={{ borderTop: '1px solid var(--border-divider)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {qa.answer && <StructuredArrowPoint text={`Answer → ${qa.answer}`} />}
                          {qa.explanation && <StructuredArrowPoint text={`Reason → ${qa.explanation}`} />}
                          {activeStep.kind === 'interview_coding' && qa.code && (
                            <CodeBlockWrapper language={qa.language || defaultCodeLanguage} code={qa.code} margin="0" />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Inline Assignment Submission */}
            {activeStep.kind === 'assignment' && assignments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {assignments.map(assign => {
                  const sub = submissions.find(s => s.assignment_id === assign.id);
                  const communitySubs = allSubmissions.filter(s => s.assignment_id === assign.id);
                  const submitAction = submitAssignment ? submitAssignment.bind(null, assign.id) : async () => {};
                  return (
                    <AssignmentCard
                      key={assign.id}
                      assignment={assign}
                      submission={sub}
                      communitySubmissions={communitySubs}
                      onSubmit={submitAction}
                    />
                  );
                })}
              </div>
            )}
          </div>

          <div className="gcw-center-footer">
            <div>
              {activeStepIdx > 0 ? (
                <button
                  type="button"
                  className="gcw-icon-btn"
                  onClick={() => setActiveStepIdx(i => Math.max(0, i - 1))}
                >
                  ← Prev Step
                </button>
              ) : prevLesson ? (
                <Link href={`/courses/${courseId}/${prevLesson.id}`} className="gcw-icon-btn">
                  ← Prev Lesson
                </Link>
              ) : <div />}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                className="gcw-icon-btn"
                onClick={() => markStepDoneLocal(activeStep.id)}
              >
                <CheckCircle2 size={13} style={{ color: completedStepIds.has(activeStep.id) ? 'var(--accent-success)' : undefined }} />
                {completedStepIds.has(activeStep.id) ? 'Step Saved' : 'Mark Step Done'}
              </button>

              <Button
                variant="primary"
                size="sm"
                onClick={handleNextStep}
                isLoading={completingLesson}
                style={{ fontWeight: 700, padding: '8px 16px' }}
              >
                {activeStepIdx < steps.length - 1
                  ? 'Next Step →'
                  : nextLesson
                    ? 'Finish Lesson & Next →'
                    : 'Complete Course Lesson ✓'}
              </Button>
            </div>
          </div>
        </section>

        {/* DIVIDER 2: Learning Content <-> Code Editor */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize Learning / Editor width (double-click to reset)"
          className={`gcw-resizer gcw-resizer-p2 ${activeResizer === 'p2' ? 'is-active' : ''}`}
          onPointerDown={(e) => { e.preventDefault(); setActiveResizer('p2'); }}
          onTouchStart={() => setActiveResizer('p2')}
          onDoubleClick={() => {
            setEditorPanePct(30);
            try { localStorage.setItem('bce:gcw-p3-pct', '30'); } catch {}
          }}
        />

        {/* PANEL 3: CODE EDITOR */}
        <section className="gcw-editor-pane" style={{ width: `${editorPanePct}%` }}>
          <div className="gcw-editor-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-primary)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Code2 size={14} /> {editorLang === 'html' ? 'index.html' : isPythonOrFastApiMode ? 'main.py' : 'practice.js'}
              </span>
              <select
                value={editorLang}
                onChange={(e) => {
                  const nextLang = e.target.value as EditorRuntimeMode;
                  if (nextLang === 'html') {
                    handleSwitchToHtmlMode();
                  } else if (nextLang === 'browser_js') {
                    setEditorLang('browser_js');
                    setRightTab('preview');
                    if (!hasBlockingModalCalls(editorCode)) {
                      setPreviewSrcDoc(buildLiveHtmlDocument(editorCode, 'browser_js'));
                      setPreviewKey(k => k + 1);
                    }
                  } else if (nextLang === 'fastapi') {
                    setEditorLang('fastapi');
                    setRightTab('docs');
                  } else if (nextLang === 'python') {
                    setEditorLang('python');
                    setRightTab('console');
                  } else {
                    setEditorLang('javascript');
                  }
                }}
                style={{ fontSize: '11.5px', padding: '3px 8px', borderRadius: '6px', background: 'var(--bg-secondary)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
              >
                {isPythonOrFastApiMode ? (
                  <>
                    <option value="fastapi">FastAPI Server (ASGI + /docs)</option>
                    <option value="python">Python 3 Script</option>
                  </>
                ) : (
                  <>
                    <option value="javascript">Node / JavaScript</option>
                    <option value="browser_js">Browser JS (Alerts &amp; DOM)</option>
                    <option value="html">HTML / Web Preview</option>
                  </>
                )}
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="gcw-icon-btn"
                onClick={() => handleLoadCodeToWorkspace(defaultCodeForStep)}
                title="Reset editor to starter code"
              >
                <RotateCcw size={12} /> Reset
              </button>
              <button
                type="button"
                className="gcw-icon-btn"
                onClick={handleSyncToTerminal}
                title="Save file to ~/workspace for Smart Terminal"
              >
                <UploadCloud size={12} /> Terminal Sync
              </button>
              {activeStep.testScript && (
                <button
                  type="button"
                  className="gcw-icon-btn is-accent"
                  disabled={isVerifyingTests}
                  onClick={handleVerifyStepTests}
                  title="Run automated pytest / TestClient API checks"
                >
                  <CheckCircle2 size={12} /> {isVerifyingTests ? 'Testing…' : 'Verify Tests'}
                </button>
              )}
              <button
                type="button"
                className="gcw-icon-btn"
                style={{ borderColor: 'var(--accent-secondary)', color: 'var(--accent-secondary)' }}
                onClick={handleAnalyzeTopic}
              >
                <Terminal size={12} /> AI Analyze
              </button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleRunCode}
                isLoading={isRunning}
                style={{ padding: '5px 12px', fontSize: '12px', fontWeight: 700 }}
              >
                <Play size={12} /> {editorLang === 'fastapi' || (isPythonOrFastApiMode && detectFastApiCode(editorCode)) ? 'Run Server / Docs' : 'Run Code'}
              </Button>
            </div>
          </div>

          <div className="gcw-editor-wrap">
            {editorReady ? (
              <Editor
                height="100%"
                language={editorLang === 'html' ? 'html' : isPythonOrFastApiMode ? 'python' : 'javascript'}
                theme={isDarkTheme ? 'vs-dark' : 'vs'}
                value={editorCode}
                onChange={(val) => setCodeByStep(prev => ({ ...prev, [activeStep.id]: val ?? '' }))}
                beforeMount={registerMonacoIntelliSense}
                options={{
                  ...intelliSenseEditorOptions,
                  fontSize: 13,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                  padding: { top: 10 },
                }}
              />
            ) : (
              <div style={{ padding: '20px', color: 'var(--text-muted)', fontSize: '13px' }}>
                Preparing Code Editor…
              </div>
            )}
          </div>
        </section>

        {/* DIVIDER 3: Code Editor <-> Execution & Output */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize Editor / Output width (double-click to reset)"
          className={`gcw-resizer gcw-resizer-p3 ${activeResizer === 'p3' ? 'is-active' : ''}`}
          onPointerDown={(e) => { e.preventDefault(); setActiveResizer('p3'); }}
          onTouchStart={() => setActiveResizer('p3')}
          onDoubleClick={() => {
            setOutputPanePct(26);
            try { localStorage.setItem('bce:gcw-p4-pct', '26'); } catch {}
          }}
        />

        {/* PANEL 4: EXECUTION & OUTPUT */}
        <section className="gcw-output-pane" style={{ width: `${outputPanePct}%` }}>
          <div className="gcw-output-body">
              {syncMessage && (
                <div style={{ fontSize: '11.5px', padding: '5px 8px', background: 'var(--interactive-selected)', color: 'var(--accent-primary)', borderRadius: '6px', fontWeight: 600 }}>
                  {syncMessage}
                </div>
              )}

              {rightTab === 'docs' && isPythonOrFastApiMode && (
                <FastApiDocsStudio
                  openapi={fastApiOpenApi}
                  dbTables={fastApiDbTables}
                  serverRunning={fastApiServerRunning}
                  isBootingOrStarting={isRunning || (pyStatus.stage !== 'idle' && pyStatus.stage !== 'ready' && pyStatus.stage !== 'error')}
                  statusMessage={pyStatus.message}
                  jwtSecret={jwtSecret}
                  onJwtSecretChange={handleJwtSecretChange}
                  onRestartServer={handleStartFastApiServer}
                  onLogRequest={(line) => {
                    setConsoleOut(prev => (prev ? `${prev}\n${line}` : line));
                    fastApiRuntime.querySqlite('todos.db', '.tables').catch(() => null);
                  }}
                  onRunCurlInTerminal={handleRunCommandInTerminal}
                />
              )}

              {rightTab === 'console' && (
                <>
                  {!consoleOut && !consoleErr && !isRunning && (
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {isPythonOrFastApiMode ? (
                        <>Click <strong>Run Server / Docs ▶</strong> or <strong>Run Code ▶</strong> to run Python / FastAPI ({pyStatus.message}).</>
                      ) : (
                        <>Click <strong>Run Code ▶</strong> above to execute JavaScript and inspect output here.</>
                      )}
                    </span>
                  )}
                  {isRunning && (
                    <span style={{ fontSize: '12px', color: 'var(--accent-primary)' }}>
                      {isPythonOrFastApiMode ? pyStatus.message : 'Executing code…'}
                    </span>
                  )}
                  {consoleOut && <pre className="gcw-console-pre">{consoleOut}</pre>}
                  {consoleErr && (
                    <pre className="gcw-console-pre" style={{ color: '#f87171', borderTop: consoleOut ? '1px solid var(--border-default)' : 'none', paddingTop: consoleOut ? '6px' : 0 }}>
                      {consoleErr}
                    </pre>
                  )}
                </>
              )}

              {rightTab === 'preview' && (
                <>
                  <div className="gcw-preview-toolbar">
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Globe size={12} style={{ color: 'var(--accent-primary)' }} />
                      {editorLang === 'html' || isHtmlMarkup(editorCode)
                        ? 'index.html — Live Interactive Preview'
                        : canRenderWebPreview
                          ? 'browser.js — Browser Sandbox (Dialogs & Web APIs)'
                          : 'practice.js — Console Script'}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {canRenderWebPreview && (
                        <button
                          type="button"
                          className="gcw-icon-btn"
                          style={{ padding: '4px 8px', fontSize: '11px' }}
                          onClick={() => {
                            setConsoleOut('');
                            setConsoleErr('');
                            setPreviewSrcDoc(buildLiveHtmlDocument(editorCode, editorLang));
                            setPreviewKey(k => k + 1);
                          }}
                          title="Run / reload live browser sandbox"
                        >
                          <RefreshCw size={11} /> Refresh
                        </button>
                      )}
                      <button
                        type="button"
                        className="gcw-icon-btn is-accent"
                        style={{ padding: '4px 9px', fontSize: '11px' }}
                        onClick={handleOpenInBrowser}
                        title="Open real preview in a new full browser tab"
                      >
                        <ExternalLink size={11} /> Open in Browser
                      </button>
                    </div>
                  </div>

                  {canRenderWebPreview ? (
                    hasBlockingModalCalls(editorCode) && !previewSrcDoc ? (
                      <div className="gcw-preview-empty">
                        <strong style={{ fontSize: '13px', color: 'var(--accent-primary)' }}>
                          Browser Dialog Mode Ready (`alert()` / `confirm()` / `prompt()`)
                        </strong>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <StructuredArrowPoint text="Native Popups → Runs inside the browser sandbox with real OS/browser modals" />
                          <StructuredArrowPoint text="Safe Editing → Dialogs trigger only when you click Run Code or launch below" />
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                          <button type="button" className="gcw-icon-btn is-accent" onClick={handleRunCode}>
                            <Play size={12} /> Run in Browser Sandbox
                          </button>
                          <button type="button" className="gcw-icon-btn" onClick={handleOpenInBrowser}>
                            <ExternalLink size={12} /> Open in Browser Tab
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <iframe
                          key={previewKey}
                          title="Debuggerzz Live Web Preview"
                          className="gcw-preview-iframe"
                          sandbox="allow-scripts allow-modals allow-forms"
                          srcDoc={previewSrcDoc || buildLiveHtmlDocument(editorCode, editorLang)}
                        />
                        {(consoleOut || consoleErr) && (
                          <div style={{ background: '#141414', color: '#f4f4f5', border: '1px solid #292929', borderRadius: '6px', padding: '6px 10px', fontSize: '11.5px', fontFamily: 'var(--font-code)', maxHeight: '72px', overflowY: 'auto' }}>
                            {consoleOut && <div>{consoleOut}</div>}
                            {consoleErr && <div style={{ color: '#f87171' }}>{consoleErr}</div>}
                          </div>
                        )}
                      </>
                    )
                  ) : (
                    <div className="gcw-preview-empty">
                      <strong style={{ fontSize: '13px', color: 'var(--accent-primary)' }}>
                        Console JavaScript Mode (Node.js)
                      </strong>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        <StructuredArrowPoint text="Node Console → Run Code executes on Node.js with stdout output" />
                        <StructuredArrowPoint text="Browser JS → Run in Browser Sandbox for alert(), confirm(), prompt(), console.table() & timers" />
                        <StructuredArrowPoint text="HTML UI → Switch to HTML Playground to build DOM elements" />
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                        <button type="button" className="gcw-icon-btn" onClick={handleRunCode}>
                          <Play size={12} /> Run in Console Output
                        </button>
                        <button
                          type="button"
                          className="gcw-icon-btn is-accent"
                          onClick={() => {
                            setConsoleOut('');
                            setConsoleErr('');
                            setEditorLang('browser_js');
                            setRightTab('preview');
                            setPreviewSrcDoc(buildLiveHtmlDocument(editorCode, 'browser_js'));
                            setPreviewKey(k => k + 1);
                          }}
                        >
                          <Globe size={12} /> Run in Browser Sandbox
                        </button>
                        <button type="button" className="gcw-icon-btn" onClick={handleSwitchToHtmlMode}>
                          <Code2 size={12} /> Switch to HTML Playground
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {rightTab === 'terminal' && (
                <div style={{ flex: 1, minHeight: '100px', height: '100%', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ flex: 1, minHeight: '95px', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-default)' }}>
                    <TerminalWorkspace
                      welcomeMode={isPythonCourse ? 'fastapi' : 'default'}
                      externalCommandQueue={terminalCmdQueue}
                      onLocalCommand={
                        isPythonCourse
                          ? (cmdLine, ctx) =>
                              executeFastApiWorkspaceCommand(
                                cmdLine,
                                ctx,
                                editorCode,
                                (startRes) => {
                                  if (startRes.ok && startRes.openapi) {
                                    setFastApiOpenApi(startRes.openapi);
                                    setFastApiDbTables(startRes.dbTables || []);
                                    setFastApiServerRunning(true);
                                  }
                                },
                                (line) => setConsoleOut(prev => (prev ? `${prev}\n${line}` : line))
                              )
                          : undefined
                      }
                    />
                  </div>
                </div>
              )}

              {rightTab === 'analysis' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-primary)' }}>
                      Topic &amp; Code AI Tutor — {activeStep.badge}
                    </span>
                    <button type="button" className="gcw-icon-btn" onClick={handleAnalyzeTopic}>
                      <Zap size={12} /> {aiLoading ? 'Analyzing…' : 'Refresh AI Review'}
                    </button>
                  </div>

                  {aiLoading && !currentAnalysis && (
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Analyzing code structure…</div>
                  )}

                  {!aiLoading && aiError && !currentAnalysis && (
                    <div style={{ fontSize: '12px', color: '#f87171', padding: '8px 10px', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.25)' }}>
                      {aiError}
                    </div>
                  )}

                  {currentAnalysis && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                      {(currentAnalysis.overallRating !== undefined || currentAnalysis.analyzedTime || currentAnalysis.analyzedSpace) && (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          {currentAnalysis.overallRating !== undefined && (
                            <span className="gcw-step-badge">
                              Rating: {currentAnalysis.overallRating}/10{currentAnalysis.ratingLabel ? ` (${currentAnalysis.ratingLabel})` : ''}
                            </span>
                          )}
                          {currentAnalysis.analyzedTime && (
                            <span className="gcw-step-badge">TC: {currentAnalysis.analyzedTime}</span>
                          )}
                          {currentAnalysis.analyzedSpace && (
                            <span className="gcw-step-badge">SC: {currentAnalysis.analyzedSpace}</span>
                          )}
                        </div>
                      )}
                      {Array.isArray(currentAnalysis.keyLogic) && currentAnalysis.keyLogic.length > 0 && (
                        <div className="gcw-box" style={{ padding: '8px 10px' }}>
                          {currentAnalysis.keyLogic.map((k: string, idx: number) => (
                            <StructuredArrowPoint key={idx} text={k} />
                          ))}
                        </div>
                      )}
                      {currentAnalysis.optimizationTip && (
                        <div style={{ padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-secondary)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                          <strong style={{ color: 'var(--accent-secondary)' }}>Mentor Tip:</strong> {currentAnalysis.optimizationTip}
                        </div>
                      )}
                    </div>
                  )}

                  <form onSubmit={handleFollowupQuestion} style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                    <input
                      type="text"
                      value={aiQuestion}
                      onChange={(e) => setAiQuestion(e.target.value)}
                      placeholder={`Ask AI about "${activeStep.title.slice(0, 32)}"...`}
                      style={{ flex: 1, minWidth: 0, padding: '6px 10px', borderRadius: '6px', fontSize: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
                    />
                    <Button type="submit" size="sm" variant="primary" isLoading={aiFollowupLoading}>Ask</Button>
                    <button
                      type="button"
                      className="gcw-icon-btn"
                      onClick={() =>
                        smartAgentSession?.openDrawer?.(
                          `Help me understand "${lesson.title} -> ${activeStep.title}". Context: ${definitionText}. My current code:\n${editorCode}`
                        )
                      }
                      title="Open in full Debuggerzz AI Drawer"
                    >
                      <Bot size={12} /> Full Agent →
                    </button>
                  </form>

                  {aiFollowupReply && (
                    <div style={{ padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-secondary)', borderLeft: '3px solid var(--accent-primary)', fontSize: '12px', color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                      {aiFollowupReply}
                    </div>
                  )}
                </div>
              )}
          </div>
        </section>
      </div>
    </div>
  );
}
