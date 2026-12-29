'use client';

import dynamic from 'next/dynamic';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso } from 'react-virtuoso';
import Button from '@/components/ui/Button';
import {
  AlertTriangle,
  BarChart2,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Edit3,
  Eraser,
  FileCode,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  Loader2,
  Maximize2,
  Minimize2,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { CodeLanguage, NormalizedExecutionResult } from '../types';
import {
  buildBackupKey,
  clearLocalStorageBackup,
  restoreBackupIfNewer,
  saveLocalStorageBackup,
  VersionTracker,
} from '../lib/saveManager';
import { highlightErrorInMonaco } from '../lib/errorHighlighter';
import {
  evaluateTestcaseOutcome,
  getExecutionErrorMessage,
  isExecutionErrorResult,
  summarizeTestcaseRuns,
  type TestcaseItem,
  type TestcaseVerdict,
} from '../lib/testcaseVerification';
import './PersonalCompiler.css';

const CompilerMonacoEditor = dynamic(() => import('./CompilerMonacoEditor'), {
  ssr: false,
  loading: () => <div className="code-editor-loading">Loading personal workspace…</div>,
});

const TerminalWorkspace = dynamic(() => import('./TerminalWorkspace'), {
  ssr: false,
  loading: () => <div className="code-editor-loading">Loading Terminal Engine…</div>,
});

const ImportProblemModal = dynamic(() => import('./ImportProblemModal'), { ssr: false });
const ShareSnippetModal = dynamic(() => import('./ShareSnippetModal'), { ssr: false });
const Modal = dynamic(() => import('@/components/ui/Modal'), { ssr: false });

type SaveStatus = 'Saved' | 'Saving...' | 'Local save unavailable' | 'Saved locally' | 'Unsaved changes';
type TabType = 'output' | 'error' | 'input' | 'details' | 'preview' | 'terminal';

export interface FileItem {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  handle?: FileSystemHandle;
  children?: FileItem[];
  content?: string;
  isDirty?: boolean;
}

type Snippet = {
  id: string;
  title: string;
  language: CodeLanguage;
  source_code: string;
  stdin: string;
  updated_at: string;
};

interface FlatTreeRow {
  item: FileItem;
  depth: number;
}

const starters: Record<CodeLanguage, string> = {
  cpp17: '#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello, BCE Code Arena!" << endl;\n    return 0;\n}',
  c: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello, BCE Code Arena!\\n");\n    return 0;\n}',
  java: 'class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, BCE Code Arena!");\n    }\n}',
  python: 'def solve():\n    print("Hello, BCE Code Arena!")\n\nsolve()\n',
  javascript: "'use strict';\n\nfunction solve(input) {\n    console.log('Hello, BCE Code Arena!');\n}\n\nsolve();\n",
  html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>React & HTML Sandbox</title>
  <script src="https://unpkg.com/react@18/umd/react.development.js" crossorigin></script>
  <script src="https://unpkg.com/react-dom@18/umd/react-dom.development.js" crossorigin></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #090909; color: #f4f4f5; padding: 20px; display: grid; place-items: center; min-height: 80vh; }
    .card { background: #151515; border: 1px solid #292929; padding: 24px; border-radius: 12px; text-align: center; }
    button { background: #22c55e; color: #052e16; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; font-weight: bold; margin-top: 12px; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script type="text/babel">
    function App() {
      const [count, setCount] = React.useState(0);
      return (
        <div className="card">
          <h1>Hello, React & HTML Sandbox!</h1>
          <p>This is compiled locally in your browser.</p>
          <button onClick={() => setCount(count + 1)}>Count: {count}</button>
        </div>
      );
    }
    ReactDOM.createRoot(document.getElementById('root')).render(<App />);
  </script>
</body>
</html>`,
};

const monacoLangMap: Record<CodeLanguage, string> = {
  cpp17: 'cpp',
  c: 'c',
  java: 'java',
  python: 'python',
  javascript: 'javascript',
  html: 'html',
};

const EXCLUDED_FOLDERS = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'out']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'bmp', 'avif']);

const SS_ACTIVE_FILE = 'bce:arena:activeFilePath';
const SS_DIRTY_CONTENT = 'bce:arena:dirtyContent';
const SS_EXPANDED = 'bce:arena:expandedPaths';

function ssGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function ssSet(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* noop */
  }
}
function ssRemove(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* noop */
  }
}

function detectLanguageFromName(name: string): CodeLanguage {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'cpp' || ext === 'cc' || ext === 'cxx' || ext === 'h' || ext === 'hpp') return 'cpp17';
  if (ext === 'c') return 'c';
  if (ext === 'java') return 'java';
  if (ext === 'py' || ext === 'py3') return 'python';
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return 'javascript';
  if (ext === 'html' || ext === 'htm') return 'html';
  return 'cpp17';
}

function openLocalDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') return reject(new Error('Window undefined'));
    const request = indexedDB.open('BCELocalFolderDB', 1);
    request.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains('handles')) {
        db.createObjectStore('handles');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveLocalDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openLocalDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('handles', 'readwrite');
      const req = tx.objectStore('handles').put(handle, 'root');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.error('Failed to save directory handle to IndexedDB:', err);
  }
}

async function loadLocalDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openLocalDB();
    return await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction('handles', 'readonly');
      const req = tx.objectStore('handles').get('root');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.error('Failed to load directory handle from IndexedDB:', err);
    return null;
  }
}

function findFileInTree(nodes: FileItem[], targetPath: string): FileItem | null {
  for (const n of nodes) {
    if (n.path === targetPath && n.kind === 'file') return n;
    if (n.children) {
      const found = findFileInTree(n.children, targetPath);
      if (found) return found;
    }
  }
  return null;
}

function findFirstFile(tree: FileItem[]): FileItem | null {
  for (const item of tree) {
    if (item.kind === 'file') return item;
    if (item.children) {
      const found = findFirstFile(item.children);
      if (found) return found;
    }
  }
  return null;
}

function flattenVisibleTree(nodes: FileItem[], expandedPaths: Set<string>, depth = 0, out: FlatTreeRow[] = []): FlatTreeRow[] {
  for (const item of nodes) {
    out.push({ item, depth });
    if (item.kind === 'directory' && expandedPaths.has(item.path) && item.children?.length) {
      flattenVisibleTree(item.children, expandedPaths, depth + 1, out);
    }
  }
  return out;
}

async function buildLocalFileTree(dirHandle: FileSystemDirectoryHandle, relativePath = ''): Promise<FileItem[]> {
  const items: FileItem[] = [];
  for await (const entry of (dirHandle as any).values()) {
    const entryPath = relativePath ? `${relativePath}/${entry.name}` : entry.name;
    if (entry.kind === 'file') {
      items.push({ name: entry.name, path: entryPath, kind: 'file', handle: entry });
    } else if (entry.kind === 'directory' && !EXCLUDED_FOLDERS.has(entry.name)) {
      const children = await buildLocalFileTree(entry, entryPath);
      items.push({ name: entry.name, path: entryPath, kind: 'directory', handle: entry, children });
    }
  }
  return items.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

async function findLocalDirectoryHandle(root: FileSystemDirectoryHandle, targetPath: string): Promise<FileSystemDirectoryHandle | null> {
  if (!targetPath) return root;
  let current = root;
  for (const part of targetPath.split('/')) {
    current = await current.getDirectoryHandle(part);
  }
  return current;
}

const ExplorerActionsMenu = memo(function ExplorerActionsMenu({
  onNewFile,
  onNewFolder,
  onOpenFolder,
  onCloseFolder,
  isLocalMode,
}: {
  onNewFile: () => void;
  onNewFolder: () => void;
  onOpenFolder: () => void;
  onCloseFolder: () => void;
  isLocalMode: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const runAction = (e: React.MouseEvent, fn: () => void) => {
    e.stopPropagation();
    fn();
    setOpen(false);
  };

  return (
    <div ref={menuRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="More Explorer Actions"
        aria-label="More Explorer Actions"
        aria-expanded={open}
        className="oj-icon-btn"
        style={{ width: '28px', height: '28px', minWidth: '28px', minHeight: '28px', background: 'transparent', borderColor: 'transparent' }}
      >
        <MoreVertical size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: '4px',
            background: 'var(--card)',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            padding: '4px',
            zIndex: 50,
            minWidth: '170px',
            boxShadow: 'var(--shadow-md)',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {isLocalMode && (
            <button
              type="button"
              role="menuitem"
              onClick={(e) => runAction(e, onOpenFolder)}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 8px', background: 'none', border: 'none', color: 'var(--foreground)', cursor: 'pointer', textAlign: 'left', borderRadius: '4px', fontSize: '12px' }}
            >
              <Folder size={14} aria-hidden="true" /> Open Local Folder
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={(e) => runAction(e, onNewFile)}
            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 8px', background: 'none', border: 'none', color: 'var(--foreground)', cursor: 'pointer', textAlign: 'left', borderRadius: '4px', fontSize: '12px' }}
          >
            <FileCode size={14} aria-hidden="true" /> Create New File
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={(e) => runAction(e, onNewFolder)}
            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 8px', background: 'none', border: 'none', color: 'var(--foreground)', cursor: 'pointer', textAlign: 'left', borderRadius: '4px', fontSize: '12px' }}
          >
            <FolderPlus size={14} aria-hidden="true" /> Create New Folder
          </button>
          {isLocalMode && (
            <button
              type="button"
              role="menuitem"
              onClick={(e) => runAction(e, onCloseFolder)}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 8px', background: 'none', border: 'none', borderTop: '1px solid var(--border)', color: 'var(--destructive)', cursor: 'pointer', textAlign: 'left', borderRadius: '0 0 4px 4px', fontSize: '12px', marginTop: '2px' }}
            >
              <X size={14} aria-hidden="true" /> Close Folder
            </button>
          )}
        </div>
      )}
    </div>
  );
});

const FileExplorerRow = memo(function FileExplorerRow({
  item,
  depth,
  isActive,
  isExpanded,
  isDirty,
  onSelect,
  onToggle,
  onCreateFile,
  onCreateFolder,
  onRename,
  onDelete,
}: {
  item: FileItem;
  depth: number;
  isActive: boolean;
  isExpanded: boolean;
  isDirty: boolean;
  onSelect: (item: FileItem) => void;
  onToggle: (path: string) => void;
  onCreateFile: (parentPath: string) => void;
  onCreateFolder: (parentPath: string) => void;
  onRename: (item: FileItem) => void;
  onDelete: (item: FileItem) => void;
}) {
  const iconColor = item.name.endsWith('.html')
    ? '#fb923c'
    : item.name.endsWith('.java')
    ? '#f59e0b'
    : item.name.endsWith('.py')
    ? '#3b82f6'
    : item.name.endsWith('.js')
    ? '#eab308'
    : 'var(--primary)';

  return (
    <div
      className={`compiler-tree-row ${isActive ? 'is-active' : ''}`}
      style={{ paddingLeft: `${depth * 12 + 8}px` }}
      role="treeitem"
      aria-selected={isActive}
      aria-expanded={item.kind === 'directory' ? isExpanded : undefined}
      tabIndex={0}
      onClick={() => (item.kind === 'directory' ? onToggle(item.path) : onSelect(item))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (item.kind === 'directory') onToggle(item.path);
          else onSelect(item);
        }
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
        {item.kind === 'directory' ? (
          <span style={{ color: 'var(--primary)', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            {isExpanded ? <FolderOpen size={14} aria-hidden="true" /> : <Folder size={14} aria-hidden="true" />}
          </span>
        ) : (
          <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <FileCode size={14} style={{ color: iconColor }} aria-hidden="true" />
          </span>
        )}
        <span
          style={{
            fontSize: '12.5px',
            color: isActive ? 'var(--foreground)' : 'var(--muted-foreground)',
            fontWeight: isActive ? 700 : 500,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {item.name}
          {isDirty && (
            <span style={{ marginLeft: '4px', color: 'var(--warning)', fontSize: '10px' }} aria-label="unsaved">
              ●
            </span>
          )}
        </span>
      </div>

      <div className="compiler-tree-row-actions" onClick={(e) => e.stopPropagation()}>
        {item.kind === 'directory' && (
          <>
            <button
              type="button"
              onClick={() => onCreateFile(item.path)}
              title="Create File"
              aria-label={`Create file inside ${item.name}`}
              style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', display: 'flex', padding: '4px' }}
            >
              <Plus size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onCreateFolder(item.path)}
              title="Create Folder"
              aria-label={`Create folder inside ${item.name}`}
              style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', display: 'flex', padding: '4px' }}
            >
              <FolderPlus size={12} aria-hidden="true" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => onRename(item)}
          title="Rename"
          aria-label={`Rename ${item.name}`}
          style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', display: 'flex', padding: '4px' }}
        >
          <Edit3 size={12} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(item)}
          title="Delete"
          aria-label={`Delete ${item.name}`}
          style={{ background: 'none', border: 'none', color: 'var(--destructive)', cursor: 'pointer', display: 'flex', padding: '4px' }}
        >
          <Trash2 size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});

export interface PersonalCompilerProps {
  initialSnippets?: Snippet[];
  currentUserId?: string;
  initialCloudFiles?: FileItem[];
  initialActiveFile?: FileItem | null;
  initialActiveContent?: string | null;
}

export default function PersonalCompiler({
  currentUserId: initialUserId,
  initialCloudFiles,
  initialActiveFile = null,
  initialActiveContent = null,
}: PersonalCompilerProps) {
  const hasServerCloudData = Array.isArray(initialCloudFiles) && initialCloudFiles.length > 0;
  const initialLang = initialActiveFile ? detectLanguageFromName(initialActiveFile.name) : 'cpp17';
  const initialCodeValue =
    initialActiveFile && typeof initialActiveContent === 'string'
      ? initialActiveContent
      : starters[initialLang];

  const [explorerWidth, setExplorerWidth] = useState(20);
  const [isResizing, setIsResizing] = useState(false);
  const workspaceContainerRef = useRef<HTMLDivElement>(null);
  const explorerWidthRef = useRef(20);
  const initCalledRef = useRef(false);

  const [files, setFiles] = useState<FileItem[]>(() => initialCloudFiles || []);
  const [activeFile, setActiveFile] = useState<FileItem | null>(() =>
    initialActiveFile ? { ...initialActiveFile, content: initialCodeValue } : null
  );
  const [dirtyPaths, setDirtyPaths] = useState<Set<string>>(() => new Set());
  const dirtyPathsRef = useRef<Set<string>>(new Set());
  const [activeFileImageUrl, setActiveFileImageUrl] = useState<string | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const [rootDirectoryHandle, setRootDirectoryHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<'cloud' | 'local'>('cloud');
  const [localPermissionNeeded, setLocalPermissionNeeded] = useState(false);

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const [title, setTitle] = useState(() => initialActiveFile?.name || 'Untitled snippet');
  const [language, setLanguage] = useState<CodeLanguage>(initialLang);
  const [code, setCode] = useState(initialCodeValue);
  const [running, setRunning] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isConsoleFullscreen, setIsConsoleFullscreen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('input');
  const [isConsoleCollapsed, setIsConsoleCollapsed] = useState(true);

  const [testcases, setTestcases] = useState<TestcaseItem[]>([{ id: 1, stdin: '', expectedOutput: '' }]);
  const [activeTestcaseIdx, setActiveTestcaseIdx] = useState(0);
  const [testcaseResults, setTestcaseResults] = useState<Record<number, NormalizedExecutionResult | null>>({});
  const [runningTestcaseId, setRunningTestcaseId] = useState<number | null>(null);
  const runningRef = useRef(false);
  const runAbortRef = useRef<AbortController | null>(null);
  const testcasesRef = useRef<TestcaseItem[]>(testcases);

  const [result, setResult] = useState<NormalizedExecutionResult | null>(null);
  const [iframeKey, setIframeKey] = useState(0);

  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState(!hasServerCloudData);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('Saved locally');
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [promptDialog, setPromptDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    defaultValue: string;
    placeholder: string;
    onConfirm: (val: string) => void;
  }>({
    isOpen: false,
    title: '',
    description: '',
    defaultValue: '',
    placeholder: '',
    onConfirm: () => {},
  });

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backupTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedCodeRef = useRef<string>(initialCodeValue);
  const lastSavedPathRef = useRef<string>(initialActiveFile?.path || '');
  const codeRef = useRef<string>(initialCodeValue);
  const activeFileRef = useRef<FileItem | null>(activeFile);
  const filesRef = useRef<FileItem[]>(files);
  const versionTrackerRef = useRef(new VersionTracker());
  const userIdRef = useRef<string>(initialUserId || 'guest');
  const workspaceModeRef = useRef<'cloud' | 'local'>('cloud');

  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const decorationsRef = useRef<string[]>([]);
  const hasErrorMarkersRef = useRef(false);

  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  useEffect(() => {
    workspaceModeRef.current = workspaceMode;
  }, [workspaceMode]);

  useEffect(() => {
    testcasesRef.current = testcases;
  }, [testcases]);

  useEffect(() => {
    return () => {
      if (runAbortRef.current) {
        runAbortRef.current.abort();
        runAbortRef.current = null;
      }
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (backupTimeoutRef.current) clearTimeout(backupTimeoutRef.current);
    };
  }, []);

  const markPathDirty = useCallback((path: string, dirty: boolean) => {
    const has = dirtyPathsRef.current.has(path);
    if (has === dirty) return;
    const next = new Set(dirtyPathsRef.current);
    if (dirty) next.add(path);
    else next.delete(path);
    dirtyPathsRef.current = next;
    setDirtyPaths(next);
  }, []);

  // Update Monaco error markers only when execution result changes
  useEffect(() => {
    if (!editorRef.current || !monacoRef.current) return;
    let errText: string | null = null;
    if (result && (result.status === 'COMPILATION_ERROR' || result.status === 'RUNTIME_ERROR' || result.status === 'SYSTEM_ERROR')) {
      errText = result.compileStderr || result.stderr || result.message || null;
    }
    if (errText || hasErrorMarkersRef.current) {
      highlightErrorInMonaco(editorRef.current, monacoRef.current, errText, codeRef.current, decorationsRef);
      hasErrorMarkersRef.current = Boolean(errText);
    }
  }, [result]);

  const setImagePreviewUrl = useCallback((nextUrl: string | null, isBlob: boolean) => {
    if (activeBlobUrlRef.current && activeBlobUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
    if (isBlob && nextUrl) {
      activeBlobUrlRef.current = nextUrl;
    }
    setActiveFileImageUrl(nextUrl);
  }, []);

  const saveFileContent = useCallback(
    async (targetPath: string, contentToSave: string, targetItem?: FileItem) => {
      if (!targetPath) return;
      if (contentToSave === lastSavedCodeRef.current && targetPath === lastSavedPathRef.current) {
        markPathDirty(targetPath, false);
        setSaveStatus('Saved locally');
        return;
      }

      const version = versionTrackerRef.current.next();
      setSaveStatus('Saving...');

      try {
        const item = targetItem || findFileInTree(filesRef.current, targetPath);
        if (item?.handle && item.handle.kind === 'file') {
          const writable = await (item.handle as any).createWritable();
          await writable.write(contentToSave);
          await writable.close();
        } else {
          const res = await fetch('/api/code-arena/files/write', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: targetPath, content: contentToSave }),
          });
          if (!res.ok) {
            throw new Error((await res.json()).error || 'Failed to save file');
          }
        }

        if (!versionTrackerRef.current.isLatest(version)) return;

        lastSavedCodeRef.current = contentToSave;
        lastSavedPathRef.current = targetPath;
        markPathDirty(targetPath, false);

        const backupKey = buildBackupKey(userIdRef.current, workspaceModeRef.current, targetPath);
        clearLocalStorageBackup(backupKey);
        ssRemove(SS_DIRTY_CONTENT);
        setSaveStatus('Saved locally');
      } catch (err: any) {
        console.error('Failed to save file content:', err);
        if (versionTrackerRef.current.isLatest(version)) {
          setSaveStatus('Local save unavailable');
        }
      }
    },
    [markPathDirty]
  );

  const selectFile = useCallback(
    async (item: FileItem) => {
      if (item.kind !== 'file') return;

      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }

      const prevActive = activeFileRef.current;
      if (
        prevActive &&
        prevActive.path !== item.path &&
        (dirtyPathsRef.current.has(prevActive.path) || codeRef.current !== lastSavedCodeRef.current)
      ) {
        await saveFileContent(prevActive.path, codeRef.current, prevActive);
      }

      try {
        const ext = item.name.split('.').pop()?.toLowerCase() || '';
        const isImg = IMAGE_EXTENSIONS.has(ext);
        let content = '';
        let lastMod = Date.now();
        let imgUrl: string | null = null;
        let isBlob = false;

        if (item.handle && item.handle.kind === 'file') {
          const file = await (item.handle as FileSystemFileHandle).getFile();
          lastMod = file.lastModified || Date.now();
          if (isImg) {
            imgUrl = URL.createObjectURL(file);
            isBlob = true;
            content = `[Image file: ${item.name}]`;
          } else {
            content = await file.text();
          }
        } else {
          const res = await fetch(`/api/code-arena/files/read?path=${encodeURIComponent(item.path)}`);
          if (!res.ok) {
            throw new Error((await res.json()).error || 'Failed to read file');
          }
          const data = await res.json();
          const rawContent = data.content || '';
          if (isImg) {
            if (ext === 'svg') {
              imgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rawContent)}`;
            } else if (rawContent.startsWith('data:image/')) {
              imgUrl = rawContent;
            } else {
              imgUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${btoa(rawContent)}`;
            }
            content = `[Image file: ${item.name}]`;
          } else {
            content = rawContent;
          }
        }

        const detectedLang = detectLanguageFromName(item.name);
        const backupKey = buildBackupKey(userIdRef.current, workspaceModeRef.current, item.path);
        const restored = restoreBackupIfNewer(userIdRef.current, workspaceModeRef.current, item.path, undefined, lastMod, backupKey);

        const finalContent = restored && !isImg ? restored : content;
        const isDirty = Boolean(restored && !isImg);

        setActiveFile({ ...item, content: finalContent, isDirty });
        setImagePreviewUrl(imgUrl, isBlob);
        setCode(finalContent);
        codeRef.current = finalContent;
        lastSavedCodeRef.current = content;
        lastSavedPathRef.current = item.path;
        markPathDirty(item.path, isDirty);
        setLanguage(detectedLang);
        setTitle(item.name);
        setSaveStatus(isDirty ? 'Unsaved changes' : 'Saved locally');

        ssSet(SS_ACTIVE_FILE, item.path);
        if (!isDirty) ssRemove(SS_DIRTY_CONTENT);
      } catch (e: any) {
        alert('Error reading file contents: ' + e.message);
      }
    },
    [markPathDirty, saveFileContent, setImagePreviewUrl]
  );

  // Restore persisted UI preferences + local/cloud workspace without redundant waterfall when SSR hydrated
  useEffect(() => {
    if (initCalledRef.current) return;
    initCalledRef.current = true;

    const savedExpandedRaw = ssGet(SS_EXPANDED);
    if (savedExpandedRaw) {
      try {
        setExpandedPaths(new Set(JSON.parse(savedExpandedRaw)));
      } catch {
        /* noop */
      }
    }

    const storedMode = (typeof window !== 'undefined' ? localStorage.getItem('bce:arena:workspaceMode') : null) as
      | 'cloud'
      | 'local'
      | null;
    const savedPath = ssGet(SS_ACTIVE_FILE);
    const savedDirtyRaw = ssGet(SS_DIRTY_CONTENT);

    async function initWorkspace() {
      try {
        if (storedMode === 'local') {
          setWorkspaceMode('local');
          workspaceModeRef.current = 'local';
          setIsWorkspaceLoading(true);
          const handle = await loadLocalDirectoryHandle();
          if (handle) {
            setRootDirectoryHandle(handle);
            const permission = await (handle as any).queryPermission({ mode: 'readwrite' });
            if (permission === 'granted') {
              const tree = await buildLocalFileTree(handle);
              setFiles(tree);
              const target = (savedPath && findFileInTree(tree, savedPath)) || findFileInTree(tree, 'main.cpp') || findFirstFile(tree);
              if (target) {
                await selectFile(target);
                if (savedDirtyRaw && savedPath === target.path) {
                  try {
                    const parsed = JSON.parse(savedDirtyRaw);
                    if (parsed.path === target.path && typeof parsed.content === 'string') {
                      setCode(parsed.content);
                      codeRef.current = parsed.content;
                      markPathDirty(target.path, true);
                      setSaveStatus('Unsaved changes');
                    }
                  } catch {
                    /* ignore */
                  }
                }
              }
              return;
            }
            setLocalPermissionNeeded(true);
            return;
          }
          // Fallback cleanly to cloud mode when no local folder handle exists
          setWorkspaceMode('cloud');
          workspaceModeRef.current = 'cloud';
          localStorage.setItem('bce:arena:workspaceMode', 'cloud');
        }

        // Cloud mode: already SSR-hydrated if initialCloudFiles was supplied!
        if (hasServerCloudData) {
          if (savedPath && initialActiveFile && savedPath !== initialActiveFile.path) {
            const target = findFileInTree(initialCloudFiles!, savedPath);
            if (target) await selectFile(target);
          } else if (savedDirtyRaw && initialActiveFile) {
            try {
              const parsed = JSON.parse(savedDirtyRaw);
              if (parsed.path === initialActiveFile.path && typeof parsed.content === 'string' && parsed.content !== initialCodeValue) {
                setCode(parsed.content);
                codeRef.current = parsed.content;
                markPathDirty(initialActiveFile.path, true);
                setSaveStatus('Unsaved changes');
              }
            } catch {
              /* ignore */
            }
          }
          setIsWorkspaceLoading(false);
          return;
        }

        setIsWorkspaceLoading(true);
        const res = await fetch('/api/code-arena/files/tree?meta=1');
        if (!res.ok) throw new Error('Failed to load workspace files');
        const data = await res.json();
        const treeFiles: FileItem[] = data.files || [];
        setFiles(treeFiles);
        const target = (savedPath && findFileInTree(treeFiles, savedPath)) || findFileInTree(treeFiles, 'main.cpp') || findFirstFile(treeFiles);
        if (target) {
          await selectFile(target);
        }
      } catch (e) {
        console.warn('Workspace initialization error:', e);
      } finally {
        setIsWorkspaceLoading(false);
      }
    }

    void initWorkspace();
  }, [hasServerCloudData, initialActiveFile, initialCloudFiles, initialCodeValue, markPathDirty, selectFile]);

  const handleCodeChange = useCallback(
    (newCode: string) => {
      setCode(newCode);
      codeRef.current = newCode;

      if (hasErrorMarkersRef.current && editorRef.current && monacoRef.current) {
        highlightErrorInMonaco(editorRef.current, monacoRef.current, null, newCode, decorationsRef);
        hasErrorMarkersRef.current = false;
      }

      const currentActive = activeFileRef.current;
      if (!currentActive) return;

      if (newCode === lastSavedCodeRef.current && currentActive.path === lastSavedPathRef.current) {
        markPathDirty(currentActive.path, false);
        setSaveStatus('Saved locally');
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
        }
        if (backupTimeoutRef.current) {
          clearTimeout(backupTimeoutRef.current);
          backupTimeoutRef.current = null;
        }
        clearLocalStorageBackup(buildBackupKey(userIdRef.current, workspaceModeRef.current, currentActive.path));
        ssRemove(SS_DIRTY_CONTENT);
        return;
      }

      markPathDirty(currentActive.path, true);
      setSaveStatus('Unsaved changes');

      // Debounced 120ms lightweight backup (localStorage + sessionStorage)
      if (backupTimeoutRef.current) clearTimeout(backupTimeoutRef.current);
      backupTimeoutRef.current = setTimeout(() => {
        const active = activeFileRef.current;
        if (!active) return;
        ssSet(SS_DIRTY_CONTENT, JSON.stringify({ path: active.path, content: newCode }));
        saveLocalStorageBackup(buildBackupKey(userIdRef.current, workspaceModeRef.current, active.path), {
          userId: userIdRef.current,
          workspaceId: workspaceModeRef.current,
          targetId: active.path,
          language,
          content: newCode,
          timestamp: Date.now(),
        });
      }, 120);

      // Debounced 1500ms auto-save
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        const active = activeFileRef.current;
        if (active) void saveFileContent(active.path, newCode, active);
      }, 1500);
    },
    [language, markPathDirty, saveFileContent]
  );

  const handleSaveActiveFile = useCallback(async () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    if (activeFileRef.current) {
      await saveFileContent(activeFileRef.current.path, codeRef.current, activeFileRef.current);
    }
  }, [saveFileContent]);

  const handleProjectSave = useCallback(async () => {
    try {
      const res = await fetch('/api/coding/snippets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title || activeFileRef.current?.name || 'Untitled project',
          language,
          sourceCode: codeRef.current,
          stdin: testcases[activeTestcaseIdx]?.stdin || '',
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Request failed');
      setSaveStatus('Saved');
    } catch (e: any) {
      alert('Could not persist project on server: ' + e.message);
    }
  }, [activeTestcaseIdx, language, testcases, title]);

  const refreshExplorer = useCallback(async () => {
    try {
      if (workspaceModeRef.current === 'local' && rootDirectoryHandle) {
        setFiles(await buildLocalFileTree(rootDirectoryHandle));
      } else {
        const res = await fetch('/api/code-arena/files/tree?meta=1');
        if (res.ok) {
          const data = await res.json();
          setFiles(data.files || []);
        }
      }
    } catch (e) {
      console.error('Failed to refresh explorer:', e);
    }
  }, [rootDirectoryHandle]);

  const closeWorkspaceFolder = useCallback(async (): Promise<boolean> => {
    if (dirtyPathsRef.current.size > 0) {
      const choice = confirm('Workspace has unsaved changes. Save before closing folder?\n\nOK = Save changes & Close\nCancel = Discard changes & Close');
      if (choice && activeFileRef.current) {
        await saveFileContent(activeFileRef.current.path, codeRef.current, activeFileRef.current);
      }
    }

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    if (backupTimeoutRef.current) clearTimeout(backupTimeoutRef.current);

    setActiveFile(null);
    setImagePreviewUrl(null, false);
    setCode('');
    codeRef.current = '';
    setFiles([]);
    dirtyPathsRef.current = new Set();
    setDirtyPaths(new Set());
    setRootDirectoryHandle(null);
    ssRemove(SS_ACTIVE_FILE);
    ssRemove(SS_DIRTY_CONTENT);
    return true;
  }, [saveFileContent, setImagePreviewUrl]);

  const switchWorkspaceMode = useCallback(
    async (mode: 'cloud' | 'local') => {
      if (mode === workspaceModeRef.current) return;
      await closeWorkspaceFolder();
      localStorage.setItem('bce:arena:workspaceMode', mode);
      setWorkspaceMode(mode);
      workspaceModeRef.current = mode;
      setLocalPermissionNeeded(false);
      setIsWorkspaceLoading(true);

      try {
        if (mode === 'cloud') {
          const res = await fetch('/api/code-arena/files/tree?meta=1');
          if (res.ok) {
            const data = await res.json();
            const treeFiles: FileItem[] = data.files || [];
            setFiles(treeFiles);
            const target = findFileInTree(treeFiles, 'main.cpp') || findFirstFile(treeFiles);
            if (target) await selectFile(target);
          }
        } else {
          const handle = await loadLocalDirectoryHandle();
          if (handle) {
            setRootDirectoryHandle(handle);
            const permission = await (handle as any).queryPermission({ mode: 'readwrite' });
            if (permission === 'granted') {
              const tree = await buildLocalFileTree(handle);
              setFiles(tree);
              const first = findFirstFile(tree);
              if (first) await selectFile(first);
            } else {
              setLocalPermissionNeeded(true);
            }
          }
        }
      } catch (e) {
        console.error('Error switching workspace mode:', e);
      } finally {
        setIsWorkspaceLoading(false);
      }
    },
    [closeWorkspaceFolder, selectFile]
  );

  const requestLocalPermission = useCallback(async () => {
    if (!rootDirectoryHandle) return;
    try {
      const permission = await (rootDirectoryHandle as any).requestPermission({ mode: 'readwrite' });
      if (permission === 'granted') {
        setLocalPermissionNeeded(false);
        const tree = await buildLocalFileTree(rootDirectoryHandle);
        setFiles(tree);
        const first = findFirstFile(tree);
        if (first) await selectFile(first);
      }
    } catch (err: any) {
      alert('Permission denied or failed: ' + err.message);
    }
  }, [rootDirectoryHandle, selectFile]);

  const openLocalFolderPicker = useCallback(async () => {
    if (typeof window === 'undefined' || !('showDirectoryPicker' in window)) {
      alert('Local Folder access is only supported on Chromium-based desktop browsers like Google Chrome, Microsoft Edge, and Brave.');
      return;
    }

    try {
      if (activeFileRef.current && dirtyPathsRef.current.has(activeFileRef.current.path)) {
        if (confirm(`You have unsaved changes in "${activeFileRef.current.name}". Save now?`)) {
          await handleSaveActiveFile();
        }
      }
      const dirHandle = await (window as any).showDirectoryPicker();
      setRootDirectoryHandle(dirHandle);
      await saveLocalDirectoryHandle(dirHandle);
      setLocalPermissionNeeded(false);
      setIsWorkspaceLoading(true);
      const tree = await buildLocalFileTree(dirHandle);
      setFiles(tree);
      const first = findFirstFile(tree);
      if (first) await selectFile(first);
      else {
        setActiveFile(null);
        setCode('');
      }
    } catch (e: any) {
      if (e.name !== 'AbortError') {
        alert('Could not open directory: ' + e.message);
      }
    } finally {
      setIsWorkspaceLoading(false);
    }
  }, [handleSaveActiveFile, selectFile]);

  const handleResetWorkspace = useCallback(async () => {
    try {
      setIsWorkspaceLoading(true);
      const res = await fetch('/api/code-arena/files/reset', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json()).error || 'Failed to reset workspace');
      const filesRes = await fetch('/api/code-arena/files/tree?meta=1');
      if (filesRes.ok) {
        const filesData = await filesRes.json();
        const treeFiles: FileItem[] = filesData.files || [];
        setFiles(treeFiles);
        const mainFile = findFileInTree(treeFiles, 'main.cpp') || findFirstFile(treeFiles);
        if (mainFile) await selectFile(mainFile);
      }
    } catch (e: any) {
      alert('Reset failed: ' + e.message);
    } finally {
      setIsWorkspaceLoading(false);
      setResetModalOpen(false);
    }
  }, [selectFile]);

  const triggerCreateFile = useCallback(
    (parentPath: string) => {
      setPromptDialog({
        isOpen: true,
        title: 'Create New File',
        description: 'Enter new filename (e.g. hello.cpp):',
        defaultValue: '',
        placeholder: 'hello.cpp',
        onConfirm: async (filename) => {
          if (!filename) return;
          if (workspaceModeRef.current === 'local' && rootDirectoryHandle) {
            try {
              const parentHandle = await findLocalDirectoryHandle(rootDirectoryHandle, parentPath);
              if (parentHandle) {
                await parentHandle.getFileHandle(filename, { create: true });
                await refreshExplorer();
              }
            } catch (e: any) {
              alert('Failed to create local file: ' + e.message);
            }
            return;
          }
          const fullPath = parentPath ? `${parentPath}/${filename}` : filename;
          try {
            const res = await fetch('/api/code-arena/files/create', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ path: fullPath, kind: 'file' }),
            });
            if (!res.ok) throw new Error((await res.json()).error || 'Failed to create file');
            await refreshExplorer();
          } catch (e: any) {
            alert('Create failed: ' + e.message);
          }
        },
      });
    },
    [refreshExplorer, rootDirectoryHandle]
  );

  const triggerCreateFolder = useCallback(
    (parentPath: string) => {
      setPromptDialog({
        isOpen: true,
        title: 'Create New Folder',
        description: 'Enter new folder name:',
        defaultValue: '',
        placeholder: 'New Folder',
        onConfirm: async (foldername) => {
          if (!foldername) return;
          if (workspaceModeRef.current === 'local' && rootDirectoryHandle) {
            try {
              const parentHandle = await findLocalDirectoryHandle(rootDirectoryHandle, parentPath);
              if (parentHandle) {
                await parentHandle.getDirectoryHandle(foldername, { create: true });
                await refreshExplorer();
              }
            } catch (e: any) {
              alert('Failed to create local folder: ' + e.message);
            }
            return;
          }
          const fullPath = parentPath ? `${parentPath}/${foldername}` : foldername;
          try {
            const res = await fetch('/api/code-arena/files/create', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ path: fullPath, kind: 'directory' }),
            });
            if (!res.ok) throw new Error((await res.json()).error || 'Failed to create folder');
            await refreshExplorer();
          } catch (e: any) {
            alert('Create failed: ' + e.message);
          }
        },
      });
    },
    [refreshExplorer, rootDirectoryHandle]
  );

  const triggerRename = useCallback(
    (item: FileItem) => {
      setPromptDialog({
        isOpen: true,
        title: 'Rename File/Folder',
        description: `Enter new name for "${item.name}":`,
        defaultValue: item.name,
        placeholder: item.name,
        onConfirm: async (newName) => {
          if (!newName || newName === item.name) return;
          if (workspaceModeRef.current === 'local' && rootDirectoryHandle && item.handle) {
            try {
              if (typeof (item.handle as any).move === 'function') {
                await (item.handle as any).move(newName);
              } else if (item.kind === 'file') {
                const text = await (await (item.handle as FileSystemFileHandle).getFile()).text();
                const parentPath = item.path.split('/').slice(0, -1).join('/');
                const parentHandle = await findLocalDirectoryHandle(rootDirectoryHandle, parentPath);
                if (parentHandle) {
                  const newHandle = await parentHandle.getFileHandle(newName, { create: true });
                  const wr = await newHandle.createWritable();
                  await wr.write(text);
                  await wr.close();
                  await parentHandle.removeEntry(item.name);
                }
              } else {
                throw new Error('Renaming folders is not supported natively in this browser fallback.');
              }
              await refreshExplorer();
              if (activeFileRef.current?.path === item.path) {
                const parts = item.path.split('/');
                parts[parts.length - 1] = newName;
                const newPath = parts.join('/');
                setActiveFile((prev) => (prev ? { ...prev, name: newName, path: newPath } : null));
                setTitle(newName);
              }
            } catch (e: any) {
              alert('Rename failed: ' + e.message);
            }
            return;
          }
          const parts = item.path.split('/');
          parts[parts.length - 1] = newName;
          const newPath = parts.join('/');
          try {
            const res = await fetch('/api/code-arena/files/rename', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ oldPath: item.path, newPath }),
            });
            if (!res.ok) throw new Error((await res.json()).error || 'Failed to rename');
            await refreshExplorer();
            if (activeFileRef.current?.path === item.path) {
              setActiveFile((prev) => (prev ? { ...prev, name: newName, path: newPath } : null));
              setTitle(newName);
            }
          } catch (e: any) {
            alert('Rename failed: ' + e.message);
          }
        },
      });
    },
    [refreshExplorer, rootDirectoryHandle]
  );

  const triggerDelete = useCallback(
    async (item: FileItem) => {
      if (!confirm(`Are you sure you want to delete "${item.name}"?`)) return;
      if (workspaceModeRef.current === 'local' && rootDirectoryHandle) {
        try {
          const parentPath = item.path.split('/').slice(0, -1).join('/');
          const parentHandle = await findLocalDirectoryHandle(rootDirectoryHandle, parentPath);
          if (parentHandle) {
            await parentHandle.removeEntry(item.name, { recursive: true });
            await refreshExplorer();
            if (activeFileRef.current?.path === item.path) {
              setActiveFile(null);
              setCode('');
            }
          }
        } catch (e: any) {
          alert('Deletion failed: ' + e.message);
        }
        return;
      }
      try {
        const res = await fetch('/api/code-arena/files/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: item.path }),
        });
        if (!res.ok) throw new Error((await res.json()).error || 'Failed to delete');
        await refreshExplorer();
        if (activeFileRef.current?.path === item.path) {
          setActiveFile(null);
          setCode('');
        }
      } catch (e: any) {
        alert('Deletion failed: ' + e.message);
      }
    },
    [refreshExplorer, rootDirectoryHandle]
  );

  const executeTestcases = useCallback(
    async (casesToRun: TestcaseItem[], options?: { switchToOutput?: boolean }) => {
      if (runningRef.current) return;
      setIsConsoleCollapsed(false);

      if (language === 'html') {
        setIframeKey((k) => k + 1);
        setActiveTab('preview');
        return;
      }

      if (casesToRun.length === 0) {
        return;
      }

      runningRef.current = true;
      setRunning(true);
      const isFullRun = casesToRun.length === testcasesRef.current.length;
      if (isFullRun) {
        setResult(null);
        setTestcaseResults({});
      } else {
        setTestcaseResults((prev) => {
          const next = { ...prev };
          for (const tc of casesToRun) delete next[tc.id];
          return next;
        });
      }

      if (options?.switchToOutput !== false) {
        setActiveTab('output');
      }

      const controller = new AbortController();
      runAbortRef.current = controller;
      const latestResults: Record<number, NormalizedExecutionResult> = {};
      let firstErrorResult: NormalizedExecutionResult | null = null;
      let compileErrorResult: NormalizedExecutionResult | null = null;

      try {
        for (let i = 0; i < casesToRun.length; i++) {
          if (controller.signal.aborted) break;
          const tc = casesToRun[i];

          if (compileErrorResult) {
            latestResults[tc.id] = compileErrorResult;
            setTestcaseResults((prev) => ({ ...prev, [tc.id]: compileErrorResult }));
            continue;
          }

          setRunningTestcaseId(tc.id);
          let timeoutId: ReturnType<typeof setTimeout> | null = null;
          const caseController = new AbortController();
          const onParentAbort = () => caseController.abort();
          controller.signal.addEventListener('abort', onParentAbort, { once: true });
          let timedOut = false;

          try {
            timeoutId = setTimeout(() => {
              timedOut = true;
              caseController.abort();
            }, 25_000);

            const res = await fetch('/api/coding/execute', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: caseController.signal,
              body: JSON.stringify({ code: codeRef.current, language, stdin: tc.stdin }),
            });

            const data: NormalizedExecutionResult = await res.json();
            const normalized: NormalizedExecutionResult =
              data && typeof data.status === 'string'
                ? data
                : {
                    status: 'SYSTEM_ERROR',
                    stdout: '',
                    stderr: '',
                    compileStdout: '',
                    compileStderr: '',
                    exitCode: null,
                    signal: null,
                    executionTimeMs: null,
                    memoryUsedMb: null,
                    message: 'Unexpected response from execution server.',
                  };

            latestResults[tc.id] = normalized;
            if (!controller.signal.aborted) {
              setTestcaseResults((prev) => ({ ...prev, [tc.id]: normalized }));
            }

            if (normalized.status === 'COMPILATION_ERROR') {
              compileErrorResult = normalized;
            }
            if (!firstErrorResult && isExecutionErrorResult(normalized)) {
              firstErrorResult = normalized;
            }
          } catch {
            if (controller.signal.aborted && !timedOut) break;
            const errResult: NormalizedExecutionResult = {
              status: timedOut ? 'TIME_LIMIT_EXCEEDED' : 'SYSTEM_ERROR',
              stdout: '',
              stderr: '',
              compileStdout: '',
              compileStderr: '',
              exitCode: null,
              signal: null,
              executionTimeMs: null,
              memoryUsedMb: null,
              message: timedOut
                ? 'Execution timed out after 25s.'
                : 'Unable to reach execution server. Please try again.',
            };
            latestResults[tc.id] = errResult;
            if (!controller.signal.aborted) {
              setTestcaseResults((prev) => ({ ...prev, [tc.id]: errResult }));
            }
            if (!firstErrorResult) firstErrorResult = errResult;
          } finally {
            if (timeoutId) clearTimeout(timeoutId);
            controller.signal.removeEventListener('abort', onParentAbort);
          }
        }

        if (!controller.signal.aborted) {
          const primaryRes = firstErrorResult || latestResults[casesToRun[0].id] || null;
          setResult(primaryRes);
          if (compileErrorResult) {
            setActiveTab('error');
          } else if (options?.switchToOutput !== false) {
            setActiveTab('output');
          }
        }
      } catch (e) {
        console.error(e);
        if (!controller.signal.aborted) {
          setActiveTab('error');
        }
      } finally {
        if (runAbortRef.current === controller) {
          runAbortRef.current = null;
        }
        runningRef.current = false;
        setRunningTestcaseId(null);
        setRunning(false);
      }
    },
    [language]
  );

  const runCode = useCallback(async () => {
    await executeTestcases(testcasesRef.current, { switchToOutput: true });
  }, [executeTestcases]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const cmdKey = navigator.platform.toUpperCase().includes('MAC') ? e.metaKey : e.ctrlKey;
      if (cmdKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.shiftKey) void handleProjectSave();
        else void handleSaveActiveFile();
      } else if (cmdKey && e.key === 'Enter') {
        e.preventDefault();
        void runCode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleProjectSave, handleSaveActiveFile, runCode]);

  // Persist dirty UI state & warn before unload
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const active = activeFileRef.current;
      if (active && codeRef.current) {
        ssSet(SS_ACTIVE_FILE, active.path);
        if (dirtyPathsRef.current.has(active.path)) {
          ssSet(SS_DIRTY_CONTENT, JSON.stringify({ path: active.path, content: codeRef.current }));
        }
      }
      ssSet(SS_EXPANDED, JSON.stringify([...expandedPaths]));
      if (dirtyPathsRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes. Are you sure you want to leave?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [expandedPaths]);

  // rAF-throttled explorer resize drag (updates CSS vars directly without React re-renders)
  useEffect(() => {
    if (!isResizing) return;
    let rafId: number | null = null;
    const handleMouseMove = (e: MouseEvent) => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!workspaceContainerRef.current) return;
        const rect = workspaceContainerRef.current.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = ((e.clientX - rect.left) / rect.width) * 100;
        if (pct >= 12 && pct <= 48) {
          explorerWidthRef.current = pct;
          workspaceContainerRef.current.style.setProperty('--compiler-explorer-width', `${pct}%`);
          workspaceContainerRef.current.style.setProperty('--compiler-main-width', `${100 - pct}%`);
        }
      });
    };
    const handleMouseUp = () => {
      setIsResizing(false);
      setExplorerWidth(explorerWidthRef.current);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  const handleToggleFolder = useCallback((path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      ssSet(SS_EXPANDED, JSON.stringify([...next]));
      return next;
    });
  }, []);

  const flatRows = useMemo(() => flattenVisibleTree(files, expandedPaths), [files, expandedPaths]);
  const isActiveDirty = Boolean(activeFile && dirtyPaths.has(activeFile.path));
  const testcaseSummary = useMemo(
    () => summarizeTestcaseRuns(testcases, testcaseResults, runningTestcaseId, running),
    [testcases, testcaseResults, runningTestcaseId, running]
  );
  const errorEntries = useMemo(
    () =>
      testcases
        .map((tc, idx) => ({ tc, idx, res: testcaseResults[tc.id] ?? null }))
        .filter((entry): entry is { tc: TestcaseItem; idx: number; res: NormalizedExecutionResult } =>
          isExecutionErrorResult(entry.res)
        ),
    [testcases, testcaseResults]
  );
  const errorCount = errorEntries.length;

  const toggleTab = (tab: TabType) => {
    if (activeTab === tab && !isConsoleCollapsed) {
      setIsConsoleCollapsed(true);
    } else {
      setActiveTab(tab);
      setIsConsoleCollapsed(false);
    }
  };

  const handleAddTestcase = () => {
    const nextId = testcases.length > 0 ? Math.max(...testcases.map((tc) => tc.id)) + 1 : 1;
    setTestcases((prev) => [...prev, { id: nextId, stdin: '', expectedOutput: '' }]);
    setActiveTestcaseIdx(testcases.length);
  };

  const handleDeleteTestcase = (idxToDelete: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (testcases.length <= 1 || running) return;
    const removedId = testcases[idxToDelete]?.id;
    setTestcases((prev) => prev.filter((_, idx) => idx !== idxToDelete));
    if (removedId !== undefined) {
      setTestcaseResults((prev) => {
        const next = { ...prev };
        delete next[removedId];
        return next;
      });
    }
    setActiveTestcaseIdx((prev) => {
      if (idxToDelete < prev) return prev - 1;
      if (idxToDelete === prev) return Math.max(0, prev - 1);
      return prev;
    });
  };

  const verdictDotClass = (verdict: TestcaseVerdict) =>
    verdict === 'PASS'
      ? 'is-pass'
      : verdict === 'FAIL'
      ? 'is-fail'
      : verdict === 'ERROR'
      ? 'is-error'
      : verdict === 'RUNNING'
      ? 'is-running'
      : verdict === 'EXECUTED'
      ? 'is-executed'
      : '';

  const verdictLabel = (verdict: TestcaseVerdict) =>
    verdict === 'PASS'
      ? 'PASS'
      : verdict === 'FAIL'
      ? 'FAIL'
      : verdict === 'ERROR'
      ? 'ERROR'
      : verdict === 'RUNNING'
      ? 'RUNNING'
      : verdict === 'EXECUTED'
      ? 'NO EXPECTED'
      : 'PENDING';

  return (
    <div
      ref={workspaceContainerRef}
      className={`compiler-layout ${isFullscreen ? 'compiler-layout--fullscreen' : ''}`}
      style={{
        ['--compiler-explorer-width' as any]: `${explorerWidth}%`,
        ['--compiler-main-width' as any]: `${100 - explorerWidth}%`,
      }}
    >
      {/* Explorer Sidebar (single deduplicated header) */}
      <aside className="snippet-panel compiler-explorer-aside" aria-label="Workspace Explorer">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground)' }}>
            {workspaceMode === 'local' ? 'PC Filesystem' : 'Cloud Workspace'}
          </strong>
          {!localPermissionNeeded && (workspaceMode === 'cloud' || rootDirectoryHandle) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                onClick={() => void refreshExplorer()}
                title="Refresh Explorer"
                aria-label="Refresh Explorer"
                className="oj-icon-btn"
                style={{ width: '28px', height: '28px', minWidth: '28px', minHeight: '28px', background: 'transparent', borderColor: 'transparent' }}
              >
                <RefreshCw size={13} aria-hidden="true" />
              </button>
              <ExplorerActionsMenu
                onNewFile={() => triggerCreateFile('')}
                onNewFolder={() => triggerCreateFolder('')}
                onOpenFolder={
                  workspaceMode === 'local'
                    ? openLocalFolderPicker
                    : () => {
                        void switchWorkspaceMode('local');
                        setTimeout(() => void openLocalFolderPicker(), 100);
                      }
                }
                onCloseFolder={() => void closeWorkspaceFolder()}
                isLocalMode={workspaceMode === 'local'}
              />
            </div>
          )}
        </div>

        {/* Workspace Mode Switcher */}
        <div
          role="tablist"
          aria-label="Workspace Mode"
          style={{
            display: 'flex',
            gap: '4px',
            background: 'var(--secondary)',
            padding: '3px',
            borderRadius: '6px',
            border: '1px solid var(--border)',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'cloud'}
            onClick={() => void switchWorkspaceMode('cloud')}
            style={{
              flex: 1,
              padding: '6px',
              minHeight: '30px',
              fontSize: '11px',
              fontWeight: 700,
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              background: workspaceMode === 'cloud' ? 'var(--subtle-green)' : 'transparent',
              color: workspaceMode === 'cloud' ? 'var(--primary)' : 'var(--muted-foreground)',
            }}
          >
            <Globe size={12} aria-hidden="true" /> Cloud Sandbox
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'local'}
            onClick={() => void switchWorkspaceMode('local')}
            style={{
              flex: 1,
              padding: '6px',
              minHeight: '30px',
              fontSize: '11px',
              fontWeight: 700,
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              background: workspaceMode === 'local' ? 'var(--subtle-green)' : 'transparent',
              color: workspaceMode === 'local' ? 'var(--primary)' : 'var(--muted-foreground)',
            }}
          >
            <FolderOpen size={12} aria-hidden="true" /> Local PC Folder
          </button>
        </div>

        {/* Workspace Root Badge */}
        {workspaceMode === 'cloud' ? (
          <div
            style={{
              width: '100%',
              height: '2.1rem',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              borderRadius: '4px',
              border: '1px solid var(--border)',
              background: 'var(--subtle-green)',
              color: 'var(--primary)',
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            <Globe size={13} aria-hidden="true" /> ~/workspace
          </div>
        ) : rootDirectoryHandle ? (
          <div
            style={{
              width: '100%',
              height: '2.1rem',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              borderRadius: '4px',
              border: '1px solid var(--border)',
              background: 'var(--subtle-green)',
              color: 'var(--primary)',
              fontWeight: 600,
              flexShrink: 0,
              padding: '0 8px',
            }}
            title={`Local Folder: ${rootDirectoryHandle.name}`}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
              <FolderOpen size={13} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {rootDirectoryHandle.name}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void closeWorkspaceFolder()}
              title="Close Folder"
              aria-label="Close local folder"
              style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', display: 'flex', padding: '4px' }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {workspaceMode === 'local' && !rootDirectoryHandle && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center', justifyContent: 'center', padding: '20px 8px', border: '1px dashed var(--border)', borderRadius: '6px' }}>
            <strong style={{ fontSize: '12px', color: 'var(--foreground)', textAlign: 'center' }}>No folder opened</strong>
            <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', textAlign: 'center' }}>
              Open a folder on your PC to edit local files directly in the browser.
            </span>
            <Button type="button" size="sm" variant="primary" onClick={() => void openLocalFolderPicker()}>
              <FolderOpen size={13} aria-hidden="true" /> Open Folder
            </Button>
          </div>
        )}

        {workspaceMode === 'local' && rootDirectoryHandle && localPermissionNeeded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center', justifyContent: 'center', padding: '20px 8px', border: '1px dashed var(--primary)', borderRadius: '6px', background: 'var(--subtle-green)' }}>
            <span style={{ fontSize: '11px', color: 'var(--foreground)', textAlign: 'center', lineHeight: 1.4 }}>
              Permission needed for:
              <br />
              <strong style={{ color: 'var(--primary)' }}>{rootDirectoryHandle.name}</strong>
            </span>
            <Button type="button" size="sm" variant="primary" onClick={() => void requestLocalPermission()}>
              <Check size={13} aria-hidden="true" /> Grant Access
            </Button>
            <button
              type="button"
              onClick={() => void openLocalFolderPicker()}
              style={{ fontSize: '11px', color: 'var(--muted-foreground)', background: 'none', border: 'none', cursor: 'pointer' }}
            >
              Select different folder
            </button>
          </div>
        )}

        {/* File Tree (auto-virtualized for large workspaces > 60 visible entries) */}
        {!localPermissionNeeded && (workspaceMode === 'cloud' || rootDirectoryHandle) && (
          <div role="tree" aria-label="Workspace files" style={{ flex: 1, minHeight: 0, overflowY: flatRows.length > 60 ? 'hidden' : 'auto' }}>
            {isWorkspaceLoading ? (
              <div style={{ padding: '12px', fontSize: '12px', color: 'var(--muted-foreground)' }}>Loading workspace…</div>
            ) : flatRows.length > 60 ? (
              <Virtuoso
                style={{ height: '100%' }}
                data={flatRows}
                itemContent={(_, row) => (
                  <FileExplorerRow
                    key={row.item.path}
                    item={row.item}
                    depth={row.depth}
                    isActive={activeFile?.path === row.item.path}
                    isExpanded={expandedPaths.has(row.item.path)}
                    isDirty={dirtyPaths.has(row.item.path)}
                    onSelect={(it) => void selectFile(it)}
                    onToggle={handleToggleFolder}
                    onCreateFile={triggerCreateFile}
                    onCreateFolder={triggerCreateFolder}
                    onRename={triggerRename}
                    onDelete={(it) => void triggerDelete(it)}
                  />
                )}
              />
            ) : (
              flatRows.map((row) => (
                <FileExplorerRow
                  key={row.item.path}
                  item={row.item}
                  depth={row.depth}
                  isActive={activeFile?.path === row.item.path}
                  isExpanded={expandedPaths.has(row.item.path)}
                  isDirty={dirtyPaths.has(row.item.path)}
                  onSelect={(it) => void selectFile(it)}
                  onToggle={handleToggleFolder}
                  onCreateFile={triggerCreateFile}
                  onCreateFolder={triggerCreateFolder}
                  onRename={triggerRename}
                  onDelete={(it) => void triggerDelete(it)}
                />
              ))
            )}
          </div>
        )}
      </aside>

      {/* Resize bar */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Explorer Panel"
        className={`compiler-resize-handle ${isResizing ? 'is-resizing' : ''}`}
        onMouseDown={(e) => {
          e.preventDefault();
          setIsResizing(true);
        }}
      />

      {/* Main Editor + Console Area */}
      <section className="compiler-main compiler-main-section">
        <header className="code-editor-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 auto', minWidth: 0, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--foreground)', whiteSpace: 'nowrap' }}>
              {activeFile?.name || 'No file selected'}
            </span>
            {isActiveDirty && (
              <span style={{ color: 'var(--warning)', fontSize: '10px', whiteSpace: 'nowrap' }}>● Unsaved</span>
            )}
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              title="Import and practice problems on demand with local device storage"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                minHeight: '30px',
                borderRadius: 'var(--radius-sm)',
                fontSize: '11px',
                fontWeight: 600,
                background: 'var(--primary)',
                color: 'var(--primary-foreground)',
                border: '1px solid var(--primary)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Download size={12} aria-hidden="true" />
              <span>Import &amp; Solve &rarr;</span>
            </button>
          </div>

          <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }} role="tablist" aria-label="Compiler Output Panels">
            <button type="button" role="tab" aria-selected={activeTab === 'input' && !isConsoleCollapsed} className={`oj-tab ${activeTab === 'input' && !isConsoleCollapsed ? 'active' : ''}`} onClick={() => toggleTab('input')}>
              <FileText size={13} aria-hidden="true" /> Testcase
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'output' && !isConsoleCollapsed} className={`oj-tab ${activeTab === 'output' && !isConsoleCollapsed ? 'active' : ''}`} onClick={() => toggleTab('output')}>
              <BarChart2 size={13} aria-hidden="true" /> Output
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'error' && !isConsoleCollapsed} className={`oj-tab oj-tab--error ${activeTab === 'error' && !isConsoleCollapsed ? 'active' : ''}`} onClick={() => toggleTab('error')}>
              <AlertTriangle size={13} aria-hidden="true" /> Error {errorCount > 0 && <span className="oj-err-badge">{errorCount}</span>}
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'terminal' && !isConsoleCollapsed} className={`oj-tab ${activeTab === 'terminal' && !isConsoleCollapsed ? 'active' : ''}`} onClick={() => toggleTab('terminal')}>
              <Terminal size={13} aria-hidden="true" /> Browser Shell
            </button>
            {language === 'html' && (
              <button type="button" role="tab" aria-selected={activeTab === 'preview' && !isConsoleCollapsed} className={`oj-tab ${activeTab === 'preview' && !isConsoleCollapsed ? 'active' : ''}`} onClick={() => toggleTab('preview')}>
                <Globe size={13} aria-hidden="true" /> UI Preview
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <select
              value={language}
              aria-label="Language Mode"
              onChange={(e) => {
                const l = e.target.value as CodeLanguage;
                setLanguage(l);
                setCode(starters[l]);
                codeRef.current = starters[l];
                setResult(null);
                setTestcaseResults({});
                setRunningTestcaseId(null);
                if (activeFileRef.current) {
                  markPathDirty(activeFileRef.current.path, true);
                  setSaveStatus('Unsaved changes');
                }
              }}
            >
              {(Object.keys(starters) as CodeLanguage[]).map((l) => (
                <option key={l} value={l}>
                  {l === 'cpp17' ? 'C++17' : l.toUpperCase()}
                </option>
              ))}
            </select>

            <span
              style={{
                fontSize: '11px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                color: saveStatus === 'Saved locally' || saveStatus === 'Saved' ? 'var(--primary)' : 'var(--warning)',
                fontWeight: 600,
                padding: '4px 8px',
                borderRadius: '4px',
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
              }}
              title="Local Persistence Status"
            >
              {saveStatus === 'Saving...' ? (
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              ) : saveStatus === 'Saved locally' || saveStatus === 'Saved' ? (
                <CheckCircle2 size={12} aria-hidden="true" />
              ) : (
                <AlertTriangle size={12} aria-hidden="true" />
              )}
              <span>{saveStatus}</span>
            </span>

            <button type="button" onClick={() => setResetModalOpen(true)} title="Reset Local Workspace" aria-label="Reset Local Workspace" className="oj-icon-btn">
              <RotateCcw size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void runCode()}
              disabled={running}
              title="Run Code (Ctrl+Enter)"
              aria-label={running ? 'Running code' : 'Run code'}
              className="oj-icon-btn"
              style={{ color: 'var(--primary)', borderColor: 'var(--primary)', background: 'var(--subtle-green)', padding: '4px 10px', gap: '4px' }}
            >
              {running ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} fill="currentColor" aria-hidden="true" />}
            </button>
            <button type="button" onClick={() => void handleSaveActiveFile()} title="Save File (Ctrl+S)" aria-label="Save active file" className="oj-icon-btn" style={{ color: 'var(--primary)' }}>
              <Save size={14} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setShareOpen(true)} title="Share Workspace" aria-label="Share workspace" className="oj-icon-btn">
              <Share2 size={14} aria-hidden="true" />
            </button>
            {activeFile && (
              <button type="button" onClick={() => void triggerDelete(activeFile)} title="Delete Active File" aria-label="Delete active file" className="oj-icon-btn" style={{ color: 'var(--destructive)' }}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={() => setIsFullscreen((v) => !v)} title="Toggle Fullscreen" aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} className="oj-icon-btn">
              {isFullscreen ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
            </button>
          </div>
        </header>

        {/* Editor Stage */}
        <div className="compiler-editor-stage" style={{ flex: 1, minHeight: '260px', position: 'relative', overflow: 'hidden' }}>
          {activeFileImageUrl ? (
            <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'var(--secondary)', padding: '24px', gap: '16px' }}>
              <div style={{ maxWidth: '100%', maxHeight: 'calc(100% - 40px)', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px', border: '1px solid var(--border)', padding: '16px', background: 'var(--card)' }}>
                <img src={activeFileImageUrl} alt={activeFile?.name || 'Image preview'} style={{ maxWidth: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: '4px' }} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px', color: 'var(--muted-foreground)', background: 'var(--card)', padding: '6px 16px', borderRadius: '20px', border: '1px solid var(--border)' }}>
                <FileText size={14} aria-hidden="true" />
                <span>{activeFile?.name}</span>
                <span>|</span>
                <a href={activeFileImageUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                  Open Image In New Tab
                </a>
              </div>
            </div>
          ) : (
            <CompilerMonacoEditor
              language={monacoLangMap[language]}
              value={code}
              onChange={handleCodeChange}
              onEditorReady={(editor, monaco) => {
                editorRef.current = editor;
                monacoRef.current = monaco;
              }}
            />
          )}
        </div>

        {/* Bottom Console Panel */}
        {!isConsoleCollapsed && (
          <section
            className="oj-console-wrapper"
            aria-label="Compiler Console Output"
            style={{
              height: isConsoleFullscreen ? '100%' : '360px',
              minHeight: '240px',
              position: isConsoleFullscreen ? 'fixed' : 'relative',
              inset: isConsoleFullscreen ? 0 : 'auto',
              zIndex: isConsoleFullscreen ? 9999 : 'auto',
            }}
          >
            <div className="oj-top-header">
              <div className="oj-title-group">
                <h3>Console &amp; Output</h3>
                <span className="oj-pill oj-pill-ready">
                  <span className={`oj-dot${running ? ' tc-status-dot is-running' : ''}`} aria-hidden="true" />
                  {testcaseSummary.executionStatus}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsConsoleCollapsed(true)}
                title="Collapse Console"
                aria-label="Collapse Console"
                className="oj-icon-btn"
                style={{ width: '28px', height: '28px', minWidth: '28px', minHeight: '28px' }}
              >
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
              {activeTab === 'preview' && language === 'html' && (
                <div style={{ width: '100%', height: '100%', minHeight: '200px', background: '#ffffff', borderRadius: '4px', border: '1px solid var(--border)', overflow: 'hidden' }}>
                  <iframe key={iframeKey} srcDoc={code} sandbox="allow-scripts" style={{ width: '100%', height: '100%', border: 'none' }} title="UI Preview" />
                </div>
              )}

              {activeTab === 'terminal' && (
                <div style={{ width: '100%', height: '100%', minHeight: '200px', borderRadius: '4px', overflow: 'hidden' }}>
                  <TerminalWorkspace onCommandComplete={() => void refreshExplorer()} />
                </div>
              )}

              {activeTab === 'input' && (
                <div className="tc-panel">
                  <div className="tc-header-bar">
                    <div className="tc-case-tabs" role="tablist" aria-label="Custom test cases">
                      {testcases.map((tc, idx) => {
                        const outcome = evaluateTestcaseOutcome(
                          tc.expectedOutput,
                          testcaseResults[tc.id] ?? null,
                          runningTestcaseId === tc.id
                        );
                        return (
                          <div
                            key={tc.id}
                            role="tab"
                            aria-selected={idx === activeTestcaseIdx}
                            tabIndex={0}
                            onClick={() => setActiveTestcaseIdx(idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveTestcaseIdx(idx);
                              }
                            }}
                            className={`tc-case-chip${idx === activeTestcaseIdx ? ' is-active' : ''}${outcome.verdict === 'PASS' ? ' is-pass' : outcome.verdict === 'FAIL' ? ' is-fail' : outcome.verdict === 'ERROR' ? ' is-error' : ''}`}
                          >
                            <span className={`tc-status-dot ${verdictDotClass(outcome.verdict)}`} aria-hidden="true" />
                            <span>Case {idx + 1}</span>
                            {testcases.length > 1 && (
                              <button
                                type="button"
                                className="tc-case-delete"
                                disabled={running}
                                onClick={(e) => handleDeleteTestcase(idx, e)}
                                aria-label={`Delete test case ${idx + 1}`}
                                title={`Delete Case ${idx + 1}`}
                              >
                                <X size={11} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        className="tc-add-btn"
                        disabled={running}
                        onClick={handleAddTestcase}
                      >
                        <Plus size={12} aria-hidden="true" /> Add Case
                      </button>
                    </div>

                    <div className="tc-actions-group">
                      {testcases[activeTestcaseIdx] && language !== 'html' && (
                        <button
                          type="button"
                          className="tc-run-secondary"
                          disabled={running}
                          onClick={() => void executeTestcases([testcases[activeTestcaseIdx]], { switchToOutput: true })}
                          title={`Run only Test Case ${activeTestcaseIdx + 1}`}
                        >
                          <Play size={11} aria-hidden="true" /> Run Case {activeTestcaseIdx + 1}
                        </button>
                      )}
                      <button
                        type="button"
                        className="tc-run-btn"
                        disabled={running || language === 'html' || testcases.length === 0}
                        onClick={() => void runCode()}
                        title="Execute code against all test cases"
                      >
                        {running ? (
                          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Play size={12} fill="currentColor" aria-hidden="true" />
                        )}
                        {running ? testcaseSummary.executionStatus : 'Run All Testcases'}
                      </button>
                    </div>
                  </div>

                  {language === 'html' && (
                    <div className="tc-html-note">
                      HTML / React files render directly in <strong>UI Preview</strong> instead of stdin/stdout test cases.
                    </div>
                  )}

                  <div className="oj-input-card">
                    <div style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label htmlFor="compiler-stdin-input" style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted-foreground)' }}>
                          Input (stdin) — Test Case {activeTestcaseIdx + 1}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const activeId = testcases[activeTestcaseIdx]?.id;
                            setTestcases((prev) => prev.map((tc, i) => (i === activeTestcaseIdx ? { ...tc, stdin: '' } : tc)));
                            if (activeId !== undefined) {
                              setTestcaseResults((prev) => {
                                const next = { ...prev };
                                delete next[activeId];
                                return next;
                              });
                            }
                          }}
                          style={{ fontSize: '11px', color: 'var(--muted-foreground)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
                        >
                          Clear
                        </button>
                      </div>
                      <textarea
                        id="compiler-stdin-input"
                        className="oj-input-textarea"
                        value={testcases[activeTestcaseIdx]?.stdin || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const activeId = testcases[activeTestcaseIdx]?.id;
                          setTestcases((prev) => prev.map((tc, i) => (i === activeTestcaseIdx ? { ...tc, stdin: val } : tc)));
                          if (activeId !== undefined) {
                            setTestcaseResults((prev) => {
                              if (!(activeId in prev)) return prev;
                              const next = { ...prev };
                              delete next[activeId];
                              return next;
                            });
                          }
                        }}
                        placeholder="Enter standard input (stdin) for this test case..."
                      />
                    </div>
                    <div style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label htmlFor="compiler-expected-output" style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted-foreground)' }}>
                          Expected Output — Test Case {activeTestcaseIdx + 1}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setTestcases((prev) => prev.map((tc, i) => (i === activeTestcaseIdx ? { ...tc, expectedOutput: '' } : tc)))
                          }
                          style={{ fontSize: '11px', color: 'var(--muted-foreground)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
                        >
                          Clear
                        </button>
                      </div>
                      <textarea
                        id="compiler-expected-output"
                        className="oj-input-textarea"
                        value={testcases[activeTestcaseIdx]?.expectedOutput || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTestcases((prev) => prev.map((tc, i) => (i === activeTestcaseIdx ? { ...tc, expectedOutput: val } : tc)));
                        }}
                        placeholder="Enter expected output to verify PASS / FAIL..."
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'output' &&
                (!running && Object.keys(testcaseResults).length === 0 ? (
                  <div className="oj-empty-state">
                    <Play size={22} aria-hidden="true" />
                    <p style={{ margin: 0 }}>Click Run (Ctrl+Enter) or Run All Testcases to verify output here.</p>
                  </div>
                ) : (
                  <div className="tc-panel">
                    {/* Summary Metrics */}
                    <div className="tc-summary-bar" role="status" aria-live="polite">
                      <div className="tc-summary-stat">
                        <span className="tc-summary-label">Total Test Cases</span>
                        <span className="tc-summary-value">{testcaseSummary.total}</span>
                      </div>
                      <div className={`tc-summary-stat${testcaseSummary.passed > 0 ? ' is-pass' : ''}`}>
                        <span className="tc-summary-label">Passed</span>
                        <span className={`tc-summary-value${testcaseSummary.passed > 0 ? ' is-pass' : ''}`}>
                          {testcaseSummary.passed}
                        </span>
                      </div>
                      <div className={`tc-summary-stat${testcaseSummary.failed > 0 ? ' is-fail' : ''}`}>
                        <span className="tc-summary-label">Failed</span>
                        <span className={`tc-summary-value${testcaseSummary.failed > 0 ? ' is-fail' : ''}`}>
                          {testcaseSummary.failed}
                        </span>
                      </div>
                      {testcaseSummary.errors > 0 && (
                        <div className="tc-summary-stat is-error">
                          <span className="tc-summary-label">Errors</span>
                          <span className="tc-summary-value is-error">{testcaseSummary.errors}</span>
                        </div>
                      )}
                      <div
                        className={`tc-summary-stat${
                          testcaseSummary.executionStatus === 'All Passed'
                            ? ' is-pass'
                            : testcaseSummary.errors > 0 || testcaseSummary.failed > 0
                            ? ' is-fail'
                            : ''
                        }`}
                      >
                        <span className="tc-summary-label">Execution Status</span>
                        <span
                          className={`tc-summary-value${
                            testcaseSummary.executionStatus === 'All Passed'
                              ? ' is-pass'
                              : testcaseSummary.errors > 0 || testcaseSummary.failed > 0
                              ? ' is-fail'
                              : ''
                          }`}
                        >
                          {testcaseSummary.executionStatus}
                        </span>
                      </div>
                    </div>

                    {/* Verification Results Table */}
                    <div className="tc-results-table-wrap">
                      <table className="tc-results-table">
                        <thead>
                          <tr>
                            <th>Test Case</th>
                            <th>Input</th>
                            <th>Expected Output</th>
                            <th>Actual Output</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {testcases.map((tc, idx) => {
                            const tcRes = testcaseResults[tc.id] ?? null;
                            const outcome = evaluateTestcaseOutcome(
                              tc.expectedOutput,
                              tcRes,
                              runningTestcaseId === tc.id
                            );
                            return (
                              <tr
                                key={tc.id}
                                className={idx === activeTestcaseIdx ? 'is-selected' : undefined}
                                onClick={() => setActiveTestcaseIdx(idx)}
                                title="Click to select this test case"
                              >
                                <td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                                  Test Case {idx + 1}
                                  {typeof tcRes?.executionTimeMs === 'number' && tcRes.executionTimeMs >= 0 && (
                                    <div style={{ fontSize: '10px', fontWeight: 500, color: 'var(--muted-foreground)' }}>
                                      {tcRes.executionTimeMs} ms
                                    </div>
                                  )}
                                </td>
                                <td>
                                  {tc.stdin ? (
                                    <pre className="tc-cell-pre">{tc.stdin}</pre>
                                  ) : (
                                    <span className="tc-cell-muted">(empty)</span>
                                  )}
                                </td>
                                <td>
                                  {tc.expectedOutput.trim() ? (
                                    <pre className="tc-cell-pre">{tc.expectedOutput}</pre>
                                  ) : (
                                    <span className="tc-cell-muted">(empty)</span>
                                  )}
                                </td>
                                <td>
                                  {outcome.verdict === 'RUNNING' ? (
                                    <span className="tc-cell-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                      <Loader2 size={11} className="animate-spin" aria-hidden="true" /> Executing…
                                    </span>
                                  ) : outcome.verdict === 'ERROR' ? (
                                    <pre className="tc-cell-pre tc-cell-error">
                                      {outcome.errorMessage || 'Execution error'}
                                    </pre>
                                  ) : outcome.verdict === 'IDLE' ? (
                                    <span className="tc-cell-muted">Not run</span>
                                  ) : outcome.actualOutput ? (
                                    <pre className={`tc-cell-pre${outcome.verdict === 'FAIL' ? ' tc-cell-error' : ''}`}>
                                      {outcome.actualOutput}
                                    </pre>
                                  ) : (
                                    <span className="tc-cell-muted">(empty)</span>
                                  )}
                                </td>
                                <td>
                                  <span className={`tc-status-pill ${verdictDotClass(outcome.verdict)}`}>
                                    {outcome.verdict === 'RUNNING' && (
                                      <Loader2 size={10} className="animate-spin" aria-hidden="true" />
                                    )}
                                    {outcome.verdict === 'PASS' && <Check size={10} aria-hidden="true" />}
                                    {(outcome.verdict === 'FAIL' || outcome.verdict === 'ERROR') && (
                                      <X size={10} aria-hidden="true" />
                                    )}
                                    {verdictLabel(outcome.verdict)}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}

              {activeTab === 'error' &&
                (errorEntries.length === 0 ? (
                  !result && Object.keys(testcaseResults).length === 0 ? (
                    <div className="oj-empty-state">Compiler stderr errors and diagnostics will appear here.</div>
                  ) : (
                    <div>
                      <div className="oj-status-banner oj-status-SUCCESS">✓ Clean Build — No Errors</div>
                      <pre className="oj-code-block">✓ No compilation or runtime errors detected.</pre>
                    </div>
                  )
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {errorEntries.map(({ tc, idx, res }) => (
                      <div key={tc.id}>
                        <div className="oj-status-banner oj-status-COMPILATION_ERROR">
                          ● Test Case {idx + 1} — {res.status.replace(/_/g, ' ')}
                        </div>
                        <pre className="oj-code-block oj-code-error">{getExecutionErrorMessage(res)}</pre>
                      </div>
                    ))}
                  </div>
                ))}

              {activeTab === 'details' && (
                <div className="oj-details-grid">
                  <div className="oj-detail-item">
                    <span className="oj-detail-label">Status</span>
                    <span className="oj-detail-val">{result?.status || 'Ready'}</span>
                  </div>
                  <div className="oj-detail-item">
                    <span className="oj-detail-label">Language Mode</span>
                    <span className="oj-detail-val">{language.toUpperCase()}</span>
                  </div>
                  <div className="oj-detail-item">
                    <span className="oj-detail-label">Exit Code</span>
                    <span className="oj-detail-val">{result?.exitCode !== null && result?.exitCode !== undefined ? result.exitCode : '—'}</span>
                  </div>
                  <div className="oj-detail-item">
                    <span className="oj-detail-label">Signal</span>
                    <span className="oj-detail-val">{result?.signal || '—'}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="oj-bottom-meta-bar">
              <div className="oj-meta-left">
                <span>Time Limit: <strong>1.0s</strong></span>
                <span>Memory Limit: <strong>256MB</strong></span>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="oj-btn-clear"
                  onClick={() => {
                    setResult(null);
                    setTestcaseResults({});
                    setRunningTestcaseId(null);
                    setActiveTab('output');
                  }}
                >
                  <Eraser size={12} aria-hidden="true" /> Clear
                </button>
                <button
                  type="button"
                  className="oj-btn-clear"
                  onClick={() => {
                    const activeTc = testcases[activeTestcaseIdx];
                    const activeOut = (activeTc ? testcaseResults[activeTc.id]?.stdout : null) ?? result?.stdout;
                    if (activeOut) void navigator.clipboard.writeText(activeOut);
                  }}
                >
                  <Copy size={12} aria-hidden="true" /> Copy
                </button>
                <button type="button" className="oj-btn-clear" onClick={() => setIsConsoleFullscreen((v) => !v)}>
                  {isConsoleFullscreen ? <Minimize2 size={12} aria-hidden="true" /> : <Maximize2 size={12} aria-hidden="true" />}
                  {isConsoleFullscreen ? 'Collapse' : 'Expand'}
                </button>
              </div>
            </div>
          </section>
        )}
      </section>

      {isImportOpen && <ImportProblemModal isOpen={isImportOpen} onClose={() => setIsImportOpen(false)} />}
      {shareOpen && <ShareSnippetModal isOpen={shareOpen} onClose={() => setShareOpen(false)} code={code} language={language} title={title} />}

      {resetModalOpen && (
        <Modal isOpen={resetModalOpen} onClose={() => setResetModalOpen(false)} title="Reset Local Workspace">
          <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted-foreground)', lineHeight: 1.5 }}>
              Are you sure you want to reset your Code Arena workspace? This restores the default template files (
              <code>main.cpp</code>, <code>Main.java</code>, <code>solve.py</code>, <code>index.html</code>, <code>script.js</code>).
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="ghost" size="sm" onClick={() => setResetModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={() => void handleResetWorkspace()}>
                Reset Workspace
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {promptDialog.isOpen && (
        <PromptModal
          title={promptDialog.title}
          description={promptDialog.description}
          defaultValue={promptDialog.defaultValue}
          placeholder={promptDialog.placeholder}
          onClose={() => setPromptDialog((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={(val) => {
            promptDialog.onConfirm(val);
            setPromptDialog((prev) => ({ ...prev, isOpen: false }));
          }}
        />
      )}
    </div>
  );
}

function PromptModal({
  title,
  description,
  defaultValue,
  placeholder,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  defaultValue: string;
  placeholder: string;
  onClose: () => void;
  onConfirm: (val: string) => void;
}) {
  const [value, setValue] = useState(defaultValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Modal isOpen={true} onClose={onClose} title={title} size="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(value.trim());
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}
      >
        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--muted-foreground)', margin: 0 }}>{description}</p>
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          style={{
            width: '100%',
            padding: '10px 14px',
            background: 'var(--input)',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            color: 'var(--foreground)',
            fontSize: 'var(--text-sm)',
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-sm)' }}>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={!value.trim()}>
            OK
          </Button>
        </div>
      </form>
    </Modal>
  );
}
