'use client';

import React, { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    SwaggerUIBundle?: any;
  }
}

export default function StandaloneSwaggerDocsPage() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [title, setTitle] = useState('FastAPI Docs');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let spec: Record<string, any> | null = null;
    try {
      const raw = localStorage.getItem('debuggerzz:swagger-spec');
      if (raw) spec = JSON.parse(raw);
    } catch {
      spec = null;
    }

    if (!spec) {
      setError('No active OpenAPI schema found. Click "Open /docs" from a running FastAPI course workspace.');
      return;
    }

    setTitle(String(spec?.info?.title || 'FastAPI Docs'));

    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('debuggerzz-swagger-bridge') : null;
    const pending = new Map<string, { resolve: (msg: any) => void }>();

    const handleReply = (msg: any) => {
      if (msg && msg.type === 'swagger-response' && msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id)!;
        pending.delete(msg.id);
        entry.resolve(msg);
      }
    };

    const onWindowMessage = (ev: MessageEvent) => handleReply(ev.data);
    window.addEventListener('message', onWindowMessage);
    if (channel) {
      channel.onmessage = (ev) => handleReply(ev.data);
    }

    const origFetch = window.fetch.bind(window);
    window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url || '';
      if (rawUrl.startsWith('http://pyodide.local') || (rawUrl.startsWith('/') && !rawUrl.startsWith('//') && !rawUrl.startsWith('/_next'))) {
        const hasOpener = Boolean(window.opener && !window.opener.closed);
        if (!hasOpener && !channel) {
          return new Response(JSON.stringify({ detail: 'Debuggerzz IDE tab is closed. Keep the course tab open.' }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          });
        }
        const parsed = new URL(rawUrl, 'http://pyodide.local');
        const targetPath = parsed.pathname + parsed.search;
        const method = ((init?.method) || (typeof input !== 'string' && !(input instanceof URL) && input.method) || 'GET').toUpperCase();

        const hdrs: Record<string, string> = {};
        const rawHeaders = init?.headers || (typeof input !== 'string' && !(input instanceof URL) ? input.headers : undefined);
        if (rawHeaders instanceof Headers) {
          rawHeaders.forEach((v, k) => { hdrs[k] = v; });
        } else if (Array.isArray(rawHeaders)) {
          for (const pair of rawHeaders) {
            if (pair && pair.length >= 2) hdrs[pair[0]] = pair[1];
          }
        } else if (rawHeaders && typeof rawHeaders === 'object') {
          Object.assign(hdrs, rawHeaders);
        }

        let bodyText: string | undefined = undefined;
        if (init?.body != null) {
          bodyText = typeof init.body === 'string' ? init.body : String(init.body);
        } else if (typeof Request !== 'undefined' && input instanceof Request && method !== 'GET' && method !== 'HEAD') {
          try {
            bodyText = await input.clone().text();
          } catch {
            // ignore
          }
        }

        const id = `sw-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const reply = await new Promise<any>((resolve) => {
          const timer = window.setTimeout(() => {
            pending.delete(id);
            resolve({
              statusCode: 504,
              reasonPhrase: 'Gateway Timeout',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ detail: 'Debuggerzz IDE tab did not respond. Keep the course tab open with FastAPI server running.' }),
            });
          }, 8000);
          pending.set(id, {
            resolve: (msg) => {
              window.clearTimeout(timer);
              resolve(msg);
            },
          });
          const payload = { type: 'swagger-request', id, method, url: targetPath, headers: hdrs, rawBody: bodyText };
          if (channel) channel.postMessage(payload);
          if (hasOpener) window.opener.postMessage(payload, window.location.origin);
        });

        return new Response(reply.body || '', {
          status: reply.statusCode || 500,
          statusText: reply.reasonPhrase || '',
          headers: reply.headers || {},
        });
      }
      return origFetch(input, init);
    };

    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css';
    document.head.appendChild(css);

    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js';
    script.async = true;
    script.onload = () => {
      if (!window.SwaggerUIBundle || !containerRef.current || !spec) return;
      const specWithServer = {
        ...spec,
        servers: [{ url: 'http://pyodide.local', description: 'In-Browser Pyodide FastAPI ASGI' }],
      };
      window.SwaggerUIBundle({
        spec: specWithServer,
        domNode: containerRef.current,
        presets: [window.SwaggerUIBundle.presets.apis],
        layout: 'BaseLayout',
      });
    };
    script.onerror = () => setError('Failed to load Swagger UI assets from CDN.');
    document.body.appendChild(script);

    return () => {
      window.fetch = origFetch;
      window.removeEventListener('message', onWindowMessage);
      if (channel) channel.close();
      css.remove();
      script.remove();
    };
  }, []);

  return (
    <div style={{ minHeight: '100vh', background: '#fafafa', color: '#0f172a' }}>
      <div
        style={{
          background: '#0f172a',
          color: '#e2e8f0',
          padding: '10px 20px',
          fontSize: '13px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <span>
          <strong>{title}</strong> · Real Swagger UI
        </span>
        <span style={{ color: '#34d399', fontWeight: 600 }}>
          ● Live Try-It-Out connected to Debuggerzz Pyodide FastAPI
        </span>
      </div>

      {error ? (
        <div style={{ maxWidth: '720px', margin: '48px auto', padding: '20px', background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <strong>Swagger UI Unavailable</strong>
          <p style={{ margin: '8px 0 0', color: '#475569' }}>{error}</p>
        </div>
      ) : (
        <div ref={containerRef} />
      )}
    </div>
  );
}

