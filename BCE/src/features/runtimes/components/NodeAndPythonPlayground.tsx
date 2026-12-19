'use client';

import '@/lib/monacoInit';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { FileSystemTree, WebContainer } from '@webcontainer/api';
import {
  Terminal as TerminalIcon,
  Play,
  Package,
  Server,
  ShieldCheck,
  RefreshCw,
  FileCode,
  Sparkles,
  Loader2,
  FolderGit2,
} from 'lucide-react';
import { ModuleErrorBoundary } from '@/components/shared/ModuleErrorBoundary';
import {
  fastApiRuntime,
  type FastApiStartResult,
  type PyodideBootStatus,
} from '@/features/courses/lib/pyodideFastApiRuntime';

const FastApiDocsStudio = dynamic(() => import('@/features/courses/components/FastApiDocsStudio'), {
  ssr: false,
  loading: () => <div style={{ padding: '20px', color: 'var(--muted-foreground)' }}>Loading FastAPI Docs Studio...</div>,
});

const Editor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: () => <div style={{ padding: '20px', color: '#94a3b8' }}>Loading Monaco Editor...</div>,
});

interface NodeTemplate {
  id: string;
  label: string;
  files: Record<string, string>;
  startArgs: string[];
}

const NODE_TEMPLATES: NodeTemplate[] = [
  {
    id: 'http-json',
    label: 'Node HTTP API Server',
    startArgs: ['index.mjs'],
    files: {
      'package.json': JSON.stringify(
        {
          name: 'debuggerzz-node-playground',
          type: 'module',
          scripts: { start: 'node index.mjs' },
        },
        null,
        2
      ),
      'index.mjs': `import http from 'node:http';

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    service: 'Debuggerzz Node Playground',
    path: req.url,
    node: process.version,
    timestamp: new Date().toISOString(),
  }, null, 2));
});

server.listen(3000, () => {
  console.log('Node HTTP server running inside WebContainer on port 3000');
});
`,
    },
  },
  {
    id: 'express-api',
    label: 'Express v4 + npm install',
    startArgs: ['index.mjs'],
    files: {
      'package.json': JSON.stringify(
        {
          name: 'debuggerzz-express-playground',
          type: 'module',
          scripts: { start: 'node index.mjs' },
          dependencies: { express: '^4.21.2' },
        },
        null,
        2
      ),
      'index.mjs': `import express from 'express';

const app = express();
app.use(express.json());

app.get('/', (_req, res) => {
  res.json({ ok: true, framework: 'Express + WebContainer' });
});

app.get('/api/ping', (_req, res) => {
  res.json({ pong: true, uptimeSec: Math.round(process.uptime()) });
});

app.listen(3000, () => {
  console.log('Express server listening on port 3000');
});
`,
    },
  },
];

const DEFAULT_PYTHON_FASTAPI = `from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="Debuggerzz Python & .venv Hub", version="1.0.0")

class EchoIn(BaseModel):
    message: str

@app.get("/health", tags=["system"])
def health():
    return {"status": "ready", "runtime": "Pyodide WASM / .venv"}

@app.post("/echo", tags=["playground"])
def echo(payload: EchoIn):
    return {"echo": payload.message}
`;

function toFileSystemTree(files: Record<string, string>): FileSystemTree {
  const tree: FileSystemTree = {};
  for (const [name, contents] of Object.entries(files)) {
    tree[name] = { file: { contents } };
  }
  return tree;
}

export default function NodeAndPythonPlayground() {
  const [runtimeTab, setRuntimeTab] = useState<'node' | 'python'>('node');

  // Node WebContainer state
  const [templateId, setTemplateId] = useState<string>(NODE_TEMPLATES[0].id);
  const [files, setFiles] = useState<Record<string, string>>(NODE_TEMPLATES[0].files);
  const [activeFile, setActiveFile] = useState<string>('index.mjs');
  const [wcStatus, setWcStatus] = useState<'idle' | 'booting' | 'ready' | 'running' | 'error'>('idle');
  const [logs, setLogs] = useState<string[]>([
    '[Playground] Ready. Click "Boot Node + Run" to start WebContainer in your browser.',
  ]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [crossOriginOk, setCrossOriginOk] = useState<boolean>(true);
  const wcRef = useRef<WebContainer | null>(null);
  const activeProcRef = useRef<{ kill: () => void } | null>(null);

  // Python + FastAPI state
  const [pythonCode, setPythonCode] = useState<string>(DEFAULT_PYTHON_FASTAPI);
  const [pyStatus, setPyStatus] = useState<PyodideBootStatus>({
    stage: 'idle',
    message: 'Python WASM runtime standing by',
  });
  const [pyBootResult, setPyBootResult] = useState<FastApiStartResult | null>(null);
  const [pyBooting, setPyBooting] = useState(false);
  const [jwtSecret, setJwtSecret] = useState('smartlearn-node-python-sandbox-secret');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setCrossOriginOk(Boolean(window.crossOriginIsolated));
    }
    const unsub = fastApiRuntime.subscribeStatus((st) => setPyStatus(st));
    return () => {
      unsub();
      activeProcRef.current?.kill();
    };
  }, []);

  const appendLog = useCallback((chunk: string) => {
    const clean = chunk.replace(/\r/g, '');
    if (!clean) return;
    setLogs((prev) => [...prev.slice(-180), ...clean.split('\n').filter(Boolean)]);
  }, []);

  const ensureWebContainer = async (): Promise<WebContainer> => {
    if (wcRef.current) return wcRef.current;
    setWcStatus('booting');
    appendLog('[WebContainer] Booting Node.js WASM container...');
    const { WebContainer } = await import('@webcontainer/api');
    const instance = await WebContainer.boot({ coep: 'credentialless' });
    instance.on('server-ready', (_port, url) => {
      setPreviewUrl(url);
      appendLog(`[WebContainer] Server ready at ${url}`);
    });
    instance.on('error', (err) => {
      appendLog(`[WebContainer Error] ${err.message}`);
      setWcStatus('error');
    });
    wcRef.current = instance;
    setWcStatus('ready');
    return instance;
  };

  const pipeStreamToLogs = async (stream: ReadableStream<string>) => {
    const reader = stream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) appendLog(value);
      }
    } finally {
      reader.releaseLock();
    }
  };

  const handleInstallDeps = async () => {
    try {
      const wc = await ensureWebContainer();
      await wc.mount(toFileSystemTree(files));
      setWcStatus('running');
      appendLog('$ npm install');
      const proc = await wc.spawn('npm', ['install']);
      void pipeStreamToLogs(proc.output);
      const exitCode = await proc.exit;
      appendLog(`[npm install] exited with code ${exitCode}`);
      setWcStatus('ready');
    } catch (err: any) {
      appendLog(`[Error] ${err?.message || 'Failed to run npm install (check crossOriginIsolated headers)'}`);
      setWcStatus('error');
    }
  };

  const handleBootAndRunNode = async () => {
    try {
      activeProcRef.current?.kill();
      setPreviewUrl(null);
      const wc = await ensureWebContainer();
      await wc.mount(toFileSystemTree(files));

      const pkg = JSON.parse(files['package.json'] || '{}');
      const hasDeps = pkg?.dependencies && Object.keys(pkg.dependencies).length > 0;
      if (hasDeps) {
        appendLog('$ npm install (detected dependencies in package.json)...');
        const installProc = await wc.spawn('npm', ['install']);
        void pipeStreamToLogs(installProc.output);
        await installProc.exit;
      }

      setWcStatus('running');
      appendLog('$ node index.mjs');
      const runProc = await wc.spawn('node', ['index.mjs']);
      activeProcRef.current = runProc;
      void pipeStreamToLogs(runProc.output);
    } catch (err: any) {
      appendLog(`[Error] ${err?.message || 'WebContainer requires Cross-Origin Isolation (COEP/COOP headers).'}`);
      setWcStatus('error');
    }
  };

  const handleBootFastApi = async (resetDb = false) => {
    setPyBooting(true);
    try {
      fastApiRuntime.setEnvVar('JWT_SECRET', jwtSecret);
      const res = await fastApiRuntime.startServer(pythonCode, { resetDb });
      setPyBootResult(res);
    } catch (err: any) {
      setPyStatus({ stage: 'error', message: err?.message || 'Failed to boot FastAPI runtime' });
    } finally {
      setPyBooting(false);
    }
  };

  return (
    <ModuleErrorBoundary title="Node.js & Python Runtime Hub">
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
            background: 'var(--secondary)',
            border: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setRuntimeTab('node')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 14px',
                borderRadius: '8px',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                border: runtimeTab === 'node' ? '1px solid rgba(16, 185, 129, 0.6)' : '1px solid transparent',
                background: runtimeTab === 'node' ? 'rgba(16, 185, 129, 0.16)' : 'transparent',
                color: runtimeTab === 'node' ? '#34d399' : '#94a3b8',
              }}
            >
              <Server size={15} /> Node.js Playground (WebContainer)
            </button>
            <button
              type="button"
              onClick={() => setRuntimeTab('python')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 14px',
                borderRadius: '8px',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                border: runtimeTab === 'python' ? '1px solid var(--primary)' : '1px solid transparent',
                background: runtimeTab === 'python' ? 'var(--subtle-green)' : 'transparent',
                color: runtimeTab === 'python' ? 'var(--primary)' : 'var(--muted-foreground)',
              }}
            >
              <Sparkles size={15} /> Python + FastAPI .venv Hub
            </button>
          </div>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              color: crossOriginOk ? '#34d399' : '#fbbf24',
            }}
          >
            <ShieldCheck size={14} />
            {crossOriginOk
              ? 'Browser Sandbox Isolated (Client-Side WASM)'
              : 'Reload /node over HTTPS or localhost for SharedArrayBuffer WebContainer isolation'}
          </span>
        </div>

        {runtimeTab === 'node' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '12px', minHeight: '620px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', borderRadius: '12px', overflow: 'hidden', border: '1px solid rgba(148,163,184,0.2)', background: '#0b1120' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderBottom: '1px solid rgba(148,163,184,0.16)', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {Object.keys(files).map((fname) => (
                    <button
                      key={fname}
                      type="button"
                      onClick={() => setActiveFile(fname)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '4px 10px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        cursor: 'pointer',
                        background: activeFile === fname ? 'var(--subtle-green)' : 'transparent',
                        color: activeFile === fname ? 'var(--foreground)' : 'var(--muted-foreground)',
                        border: activeFile === fname ? '1px solid var(--primary)' : '1px solid var(--border)',
                      }}
                    >
                      <FileCode size={13} /> {fname}
                    </button>
                  ))}
                  <select
                    aria-label="Node Template"
                    value={templateId}
                    onChange={(e) => {
                      const tpl = NODE_TEMPLATES.find((t) => t.id === e.target.value) || NODE_TEMPLATES[0];
                      setTemplateId(tpl.id);
                      setFiles(tpl.files);
                      setActiveFile('index.mjs');
                    }}
                    style={{
                      background: 'var(--secondary)',
                      color: 'var(--foreground)',
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      fontSize: '12px',
                    }}
                  >
                    {NODE_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={handleInstallDeps}
                    disabled={wcStatus === 'booting'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 10px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      cursor: 'pointer',
                      background: 'rgba(148,163,184,0.14)',
                      color: '#e2e8f0',
                      border: '1px solid rgba(148,163,184,0.25)',
                    }}
                  >
                    <Package size={13} /> npm install
                  </button>
                  <button
                    type="button"
                    onClick={handleBootAndRunNode}
                    disabled={wcStatus === 'booting'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: '#10b981',
                      color: '#022c22',
                      border: 'none',
                    }}
                  >
                    {wcStatus === 'booting' ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                    Boot Node + Run
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, minHeight: '520px' }}>
                <Editor
                  height="520px"
                  theme="vs-dark"
                  language={activeFile.endsWith('.json') ? 'json' : 'javascript'}
                  value={files[activeFile] || ''}
                  onChange={(val) => setFiles((prev) => ({ ...prev, [activeFile]: val ?? '' }))}
                  options={{ fontSize: 13, minimap: { enabled: false }, automaticLayout: true }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ flex: 1, borderRadius: '12px', border: '1px solid rgba(148,163,184,0.2)', background: '#020617', padding: '12px', display: 'flex', flexDirection: 'column', minHeight: '260px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', color: '#94a3b8', fontSize: '12px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                    <TerminalIcon size={14} /> WebContainer Terminal ({wcStatus})
                  </span>
                  <button
                    type="button"
                    onClick={() => setLogs([])}
                    style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: '11px' }}
                  >
                    Clear
                  </button>
                </div>
                <pre style={{ flex: 1, margin: 0, overflowY: 'auto', fontSize: '12px', lineHeight: 1.5, color: '#cbd5e1', whiteSpace: 'pre-wrap' }}>
                  {logs.join('\n')}
                </pre>
              </div>

              <div style={{ flex: 1, borderRadius: '12px', border: '1px solid rgba(148,163,184,0.2)', background: '#0b1120', padding: '10px', display: 'flex', flexDirection: 'column', minHeight: '260px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: '#94a3b8', marginBottom: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <FolderGit2 size={14} /> Live Server Preview {previewUrl ? `(${previewUrl})` : ''}
                  </span>
                  {previewUrl && (
                    <a href={previewUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)' }}>
                      Open
                    </a>
                  )}
                </div>
                {previewUrl ? (
                  <iframe
                    src={previewUrl}
                    title="Node Playground Live Preview"
                    style={{ flex: 1, width: '100%', borderRadius: '8px', border: '1px solid rgba(148,163,184,0.18)', background: '#fff' }}
                  />
                ) : (
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: '12px' }}>
                    Start an HTTP server on port 3000 to see live WebContainer preview.
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '12px', minHeight: '620px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', borderRadius: '12px', overflow: 'hidden', border: '1px solid rgba(148,163,184,0.2)', background: '#0b1120' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderBottom: '1px solid rgba(148,163,184,0.16)' }}>
                <span style={{ fontSize: '12px', color: '#4ade80', fontWeight: 600 }}>main.py (.venv / Pyodide WASM)</span>
                <button
                  type="button"
                  onClick={() => void handleBootFastApi(false)}
                  disabled={pyBooting}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: 'var(--primary)',
                    color: 'var(--primary-foreground)',
                    border: 'none',
                  }}
                >
                  {pyBooting ? <RefreshCw size={13} className="animate-spin" /> : <Play size={13} />}
                  Run FastAPI + Swagger /docs
                </button>
              </div>
              <Editor
                height="550px"
                theme="vs-dark"
                language="python"
                value={pythonCode}
                onChange={(val) => setPythonCode(val ?? '')}
                options={{ fontSize: 13, minimap: { enabled: false }, automaticLayout: true }}
              />
            </div>

            <div style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid rgba(148,163,184,0.2)', background: '#0b1120', minHeight: '590px' }}>
              <FastApiDocsStudio
                openapi={pyBootResult?.openapi ?? null}
                dbTables={pyBootResult?.dbTables ?? []}
                serverRunning={Boolean(pyBootResult?.ok)}
                isBootingOrStarting={pyBooting}
                statusMessage={pyBootResult?.stderr || pyStatus.message}
                jwtSecret={jwtSecret}
                onJwtSecretChange={(v) => {
                  setJwtSecret(v);
                  fastApiRuntime.setEnvVar('JWT_SECRET', v);
                }}
                onRestartServer={(resetDb) => void handleBootFastApi(resetDb)}
                onLogRequest={(line) => appendLog(line)}
              />
            </div>
          </div>
        )}
      </div>
    </ModuleErrorBoundary>
  );
}
