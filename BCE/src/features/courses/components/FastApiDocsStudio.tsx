'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  ExternalLink,
  FileJson,
  KeyRound,
  Lock,
  LockOpen,
  Play,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  fastApiRuntime,
  type FastApiHttpResponse,
  type SqliteDbSnapshot,
} from '../lib/pyodideFastApiRuntime';
import './FastApiDocsStudio.css';

type DocsViewMode = 'swagger' | 'redoc' | 'openapi' | 'sqlite';

interface FastApiDocsStudioProps {
  openapi: Record<string, any> | null;
  dbTables: SqliteDbSnapshot[];
  serverRunning: boolean;
  isBootingOrStarting: boolean;
  statusMessage: string;
  jwtSecret: string;
  onJwtSecretChange: (val: string) => void;
  onRestartServer: (resetDb?: boolean) => void;
  onLogRequest?: (line: string) => void;
  onRunCurlInTerminal?: (curlCmd: string) => void;
}

interface ParsedOp {
  method: string;
  path: string;
  tag: string;
  op: Record<string, any>;
}

const HTTP_METHOD_ORDER = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

function resolveRef(spec: Record<string, any>, schema: any): any {
  if (!schema || typeof schema !== 'object') return schema;
  if (schema.$ref && typeof schema.$ref === 'string') {
    const refName = schema.$ref.split('/').pop() || '';
    const target = spec?.components?.schemas?.[refName];
    return target ? resolveRef(spec, target) : schema;
  }
  if (Array.isArray(schema.anyOf)) {
    const nonNull = schema.anyOf.find((s: any) => s?.type !== 'null');
    return nonNull ? resolveRef(spec, nonNull) : schema;
  }
  return schema;
}

function buildSampleValue(spec: Record<string, any>, rawSchema: any, propName = ''): any {
  const schema = resolveRef(spec, rawSchema);
  if (!schema) return '';
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  if (schema.format === 'email' || /email/i.test(propName)) return 'student@example.com';
  if (schema.format === 'uri' || /url/i.test(propName)) return 'https://fastapi.tiangolo.com';
  if (schema.format === 'date-time') return new Date(Date.now() + 86400_000).toISOString();
  if (schema.type === 'boolean') return true;
  if (schema.type === 'integer') return schema.minimum ?? 1;
  if (schema.type === 'number') return schema.minimum ?? 1.0;
  if (schema.type === 'array') return [buildSampleValue(spec, schema.items, propName)];
  if (schema.type === 'object') {
    const out: Record<string, any> = {};
    const props = schema.properties || {};
    for (const [k, v] of Object.entries<any>(props)) {
      out[k] = buildSampleValue(spec, v, k);
    }
    return out;
  }
  if (/password/i.test(propName)) return 'strongpass1';
  if (/username/i.test(propName)) return 'ravi';
  if (/title/i.test(propName)) return 'Learn FastAPI';
  if (/body|content/i.test(propName)) return 'Hello Swagger UI';
  const minLen = Number(schema.minLength || 0);
  if (minLen > 4) return 'sample_value';
  return 'string';
}

function buildStandaloneSwaggerHtml(spec: Record<string, any>): string {
  const safeTitle = String(spec?.info?.title || 'FastAPI Docs').replace(/</g, '&lt;');
  const specJson = JSON.stringify(spec).replace(/<\/script>/gi, '<\\/script>');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle} — Swagger UI</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    body { margin: 0; background: #fafafa; font-family: system-ui, sans-serif; }
    .topbar-banner { background: #0f172a; color: #e2e8f0; padding: 10px 20px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; }
    .topbar-banner code { color: #38bdf8; }
  </style>
</head>
<body>
  <div class="topbar-banner">
    <span><strong>${safeTitle}</strong> · Interactive OpenAPI Schema Preview</span>
    <span>Live endpoint calls run inside your SmartLearn IDE Workspace</span>
  </div>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      spec: ${specJson},
      dom_id: '#swagger-ui',
      presets: [SwaggerUIBundle.presets.apis],
      layout: 'BaseLayout'
    });
  </script>
</body>
</html>`;
}

export default function FastApiDocsStudio({
  openapi,
  dbTables,
  serverRunning,
  isBootingOrStarting,
  statusMessage,
  jwtSecret,
  onJwtSecretChange,
  onRestartServer,
  onLogRequest,
  onRunCurlInTerminal,
}: FastApiDocsStudioProps) {
  const [viewMode, setViewMode] = useState<DocsViewMode>('swagger');
  const [expandedOps, setExpandedOps] = useState<Record<string, boolean>>({});
  const [paramValues, setParamValues] = useState<Record<string, Record<string, string>>>({});
  const [bodyValues, setBodyValues] = useState<Record<string, string>>({});
  const [formValues, setFormValues] = useState<Record<string, Record<string, string>>>({});
  const [followRedirectsByOp, setFollowRedirectsByOp] = useState<Record<string, boolean>>({});
  const [responsesByOp, setResponsesByOp] = useState<Record<string, FastApiHttpResponse>>({});
  const [runningOpKey, setRunningOpKey] = useState<string | null>(null);
  const [showSchemas, setShowSchemas] = useState(false);

  // OAuth2 / Bearer Token Auth State
  const [bearerToken, setBearerToken] = useState<string>('');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [copiedSpec, setCopiedSpec] = useState(false);

  const oauthTokenUrl = useMemo(() => {
    const schemes = openapi?.components?.securitySchemes || {};
    for (const s of Object.values<any>(schemes)) {
      const tokenUrl = s?.flows?.password?.tokenUrl;
      if (tokenUrl) return tokenUrl.startsWith('/') ? tokenUrl : `/${tokenUrl}`;
    }
    return '/login';
  }, [openapi]);

  const operations = useMemo(() => {
    const paths = openapi?.paths || {};
    const list: ParsedOp[] = [];
    for (const [path, pathItem] of Object.entries<any>(paths)) {
      for (const method of HTTP_METHOD_ORDER) {
        if (pathItem?.[method]) {
          const op = pathItem[method];
          const tag = Array.isArray(op.tags) && op.tags.length > 0 ? op.tags[0] : 'default';
          list.push({ method, path, tag, op });
        }
      }
    }
    return list;
  }, [openapi]);

  const groupedByTag = useMemo(() => {
    const map = new Map<string, ParsedOp[]>();
    for (const item of operations) {
      if (!map.has(item.tag)) map.set(item.tag, []);
      map.get(item.tag)!.push(item);
    }
    return Array.from(map.entries());
  }, [operations]);

  const schemas = useMemo(() => Object.entries<any>(openapi?.components?.schemas || {}), [openapi]);

  const opKey = (m: string, p: string) => `${m.toUpperCase()} ${p}`;

  const getDefaultJsonBody = (op: Record<string, any>): string => {
    if (!openapi) return '{}';
    const jsonMedia = op?.requestBody?.content?.['application/json'];
    if (!jsonMedia?.schema) return '';
    return JSON.stringify(buildSampleValue(openapi, jsonMedia.schema), null, 2);
  };

  const getFormSchemaFields = (op: Record<string, any>): { name: string; required: boolean }[] => {
    if (!openapi) return [];
    const media =
      op?.requestBody?.content?.['application/x-www-form-urlencoded'] ||
      op?.requestBody?.content?.['multipart/form-data'];
    if (!media?.schema) return [];
    const resolved = resolveRef(openapi, media.schema);
    const props = resolved?.properties || {};
    const reqSet = new Set<string>(resolved?.required || []);
    return Object.keys(props).map((name) => ({ name, required: reqSet.has(name) }));
  };

  const handleToggleOp = (item: ParsedOp) => {
    const k = opKey(item.method, item.path);
    setExpandedOps((prev) => {
      const nextOpen = !prev[k];
      if (nextOpen) {
        setBodyValues((bPrev) => (bPrev[k] === undefined ? { ...bPrev, [k]: getDefaultJsonBody(item.op) } : bPrev));
      }
      return { ...prev, [k]: nextOpen };
    });
  };

  const buildCurlPreview = (item: ParsedOp): string => {
    const k = opKey(item.method, item.path);
    const params = paramValues[k] || {};
    let resolvedPath = item.path;
    const queryParts: string[] = [];
    const customHeaders: string[] = [];

    for (const p of item.op.parameters || []) {
      const val = params[p.name] ?? (p.required ? String(buildSampleValue(openapi || {}, p.schema, p.name)) : '');
      if (!val && !p.required) continue;
      if (p.in === 'path') {
        resolvedPath = resolvedPath.replace(`{${p.name}}`, encodeURIComponent(val));
      } else if (p.in === 'query') {
        queryParts.push(`${encodeURIComponent(p.name)}=${encodeURIComponent(val)}`);
      } else if (p.in === 'header') {
        customHeaders.push(`-H '${p.name}: ${val}'`);
      }
    }
    const qs = queryParts.length ? `?${queryParts.join('&')}` : '';
    const m = item.method.toUpperCase();
    const parts = ['curl', followRedirectsByOp[k] ? '-i -L' : '-i'];
    if (m !== 'GET') parts.push(`-X ${m}`);
    if (bearerToken) parts.push(`-H "Authorization: Bearer ${bearerToken.slice(0, 18)}..."`);
    parts.push(...customHeaders);

    const formFields = getFormSchemaFields(item.op);
    if (formFields.length > 0) {
      const fMap = formValues[k] || {};
      const bodyStr = formFields.map((f) => `${f.name}=${fMap[f.name] || ''}`).join('&');
      parts.push(`-d '${bodyStr}'`);
    } else if (item.op?.requestBody?.content?.['application/json']) {
      const raw = (bodyValues[k] ?? getDefaultJsonBody(item.op)).replace(/\s+/g, ' ').trim();
      parts.push(`-H 'Content-Type: application/json' -d '${raw}'`);
    }
    parts.push(`'http://127.0.0.1:8000${resolvedPath}${qs}'`);
    return parts.join(' ');
  };

  const handleExecuteOp = async (item: ParsedOp) => {
    const k = opKey(item.method, item.path);
    setRunningOpKey(k);
    try {
      const params = paramValues[k] || {};
      let resolvedPath = item.path;
      const queryParts: string[] = [];
      const headers: Record<string, string> = {};

      for (const p of item.op.parameters || []) {
        const val = params[p.name];
        if (p.in === 'path') {
          resolvedPath = resolvedPath.replace(
            `{${p.name}}`,
            encodeURIComponent(val !== undefined && val !== '' ? val : String(buildSampleValue(openapi || {}, p.schema, p.name)))
          );
        } else if (p.in === 'query' && val !== undefined && val !== '') {
          queryParts.push(`${encodeURIComponent(p.name)}=${encodeURIComponent(val)}`);
        } else if (p.in === 'header' && val !== undefined && val !== '') {
          headers[p.name] = val;
        }
      }

      if (bearerToken) {
        headers.Authorization = `Bearer ${bearerToken}`;
      }

      const finalUrl = `${resolvedPath}${queryParts.length ? `?${queryParts.join('&')}` : ''}`;
      const formFields = getFormSchemaFields(item.op);
      let jsonBody: unknown = undefined;
      let rawBody: string | undefined = undefined;
      let formBody: Record<string, string> | undefined = undefined;

      if (formFields.length > 0) {
        const fMap = formValues[k] || {};
        formBody = {};
        for (const f of formFields) {
          formBody[f.name] = fMap[f.name] ?? '';
        }
      } else if (item.op?.requestBody?.content?.['application/json']) {
        const txt = bodyValues[k] ?? getDefaultJsonBody(item.op);
        try {
          jsonBody = JSON.parse(txt);
        } catch {
          rawBody = txt;
          headers['Content-Type'] = 'application/json';
        }
      }

      const res = await fastApiRuntime.request({
        method: item.method.toUpperCase(),
        url: finalUrl,
        headers,
        jsonBody,
        rawBody,
        formBody,
        followRedirects: Boolean(followRedirectsByOp[k]),
      });

      setResponsesByOp((prev) => ({ ...prev, [k]: res }));
      if (onLogRequest && res.statusCode) {
        onLogRequest(`INFO:     127.0.0.1 - "${item.method.toUpperCase()} ${finalUrl} HTTP/1.1" ${res.statusCode} ${res.reasonPhrase || ''} (${res.elapsedMs}ms)`);
      }
    } finally {
      setRunningOpKey(null);
    }
  };

  const handleOAuthLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fastApiRuntime.request({
        method: 'POST',
        url: oauthTokenUrl,
        formBody: { username: loginUser.trim(), password: loginPass },
      });
      if (res.statusCode === 200 && res.json && typeof (res.json as any).access_token === 'string') {
        const token = (res.json as any).access_token;
        setBearerToken(token);
        setShowAuthModal(false);
        onLogRequest?.(`INFO:     127.0.0.1 - "POST ${oauthTokenUrl}" 200 OK (Swagger OAuth2 Authorized)`);
      } else {
        setAuthError((res.json as any)?.detail || `Login failed (HTTP ${res.statusCode})`);
      }
    } catch (err: any) {
      setAuthError(err?.message || 'OAuth login request failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleOpenStandaloneDocs = () => {
    if (!openapi) return;
    const html = buildStandaloneSwaggerHtml(openapi);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  if (!serverRunning || !openapi) {
    return (
      <div className="fapi-studio">
        <div className="fapi-api-header">
          <strong style={{ fontSize: '13px', color: 'var(--accent-primary)' }}>
            Interactive Swagger UI (/docs) &amp; FastAPI Studio
          </strong>
          <p style={{ margin: '4px 0 8px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {isBootingOrStarting
              ? statusMessage
              : 'Click Run Server / Docs (or Run Code ▶) to start the live ASGI FastAPI server in your browser and inspect /docs, /redoc, /openapi.json & SQLite tables.'}
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="gcw-icon-btn is-accent"
              disabled={isBootingOrStarting}
              onClick={() => onRestartServer(false)}
            >
              <Play size={12} /> {isBootingOrStarting ? 'Starting Server…' : 'Start FastAPI & Open /docs'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fapi-studio">
      {/* Top Server & Docs Switcher */}
      <div className="fapi-topbar">
        <div className="fapi-subtabs">
          <button
            type="button"
            className={`fapi-subtab ${viewMode === 'swagger' ? 'is-active' : ''}`}
            onClick={() => setViewMode('swagger')}
          >
            Swagger /docs
          </button>
          <button
            type="button"
            className={`fapi-subtab ${viewMode === 'redoc' ? 'is-active' : ''}`}
            onClick={() => setViewMode('redoc')}
          >
            ReDoc /redoc
          </button>
          <button
            type="button"
            className={`fapi-subtab ${viewMode === 'openapi' ? 'is-active' : ''}`}
            onClick={() => setViewMode('openapi')}
          >
            <FileJson size={11} /> /openapi.json
          </button>
          <button
            type="button"
            className={`fapi-subtab ${viewMode === 'sqlite' ? 'is-active' : ''}`}
            onClick={() => setViewMode('sqlite')}
          >
            <Database size={11} /> SQLite ({dbTables.reduce((a, d) => a + d.tables.length, 0)})
          </button>
        </div>

        <div className="fapi-actions">
          <span className="fapi-live-pill">● :8000 LIVE</span>
          <button
            type="button"
            className={`fapi-auth-btn ${bearerToken ? 'is-authed' : ''}`}
            onClick={() => setShowAuthModal((v) => !v)}
            title="Authorize Swagger UI with JWT Bearer token"
          >
            {bearerToken ? <Lock size={11} /> : <LockOpen size={11} />}
            {bearerToken ? 'Authorized' : 'Authorize'}
          </button>
          <button
            type="button"
            className="gcw-icon-btn"
            style={{ padding: '4px 8px', fontSize: '11px' }}
            onClick={() => onRestartServer(false)}
            disabled={isBootingOrStarting}
            title="Reload main.py into uvicorn"
          >
            <RefreshCw size={11} /> Reload
          </button>
          <button
            type="button"
            className="gcw-icon-btn"
            style={{ padding: '4px 8px', fontSize: '11px' }}
            onClick={() => onRestartServer(true)}
            disabled={isBootingOrStarting}
            title="Reset virtual SQLite DBs & reload server"
          >
            <Trash2 size={11} /> Reset DB
          </button>
          <button
            type="button"
            className="gcw-icon-btn is-accent"
            style={{ padding: '4px 8px', fontSize: '11px' }}
            onClick={handleOpenStandaloneDocs}
            title="Open official Swagger UI in a browser tab"
          >
            <ExternalLink size={11} /> Swagger Tab
          </button>
        </div>
      </div>

      {/* Authorize & JWT_SECRET Bar */}
      {showAuthModal && (
        <div className="fapi-auth-modal">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--accent-primary)' }}>
              <KeyRound size={13} /> OAuth2 / Bearer JWT Authorization
            </strong>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>JWT_SECRET:</label>
              <input
                type="text"
                value={jwtSecret}
                onChange={(e) => onJwtSecretChange(e.target.value)}
                className="fapi-input"
                style={{ width: '190px' }}
                title="Active JWT_SECRET environment variable"
              />
            </div>
          </div>

          <form onSubmit={handleOAuthLogin} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              placeholder={`username / email -> POST ${oauthTokenUrl}`}
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              className="fapi-input"
              style={{ flex: 1, minWidth: '140px' }}
            />
            <input
              type="password"
              placeholder="password"
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
              className="fapi-input"
              style={{ flex: 1, minWidth: '120px' }}
            />
            <button type="submit" className="gcw-icon-btn is-accent" disabled={authLoading}>
              {authLoading ? 'Logging in…' : `Authorize via ${oauthTokenUrl}`}
            </button>
          </form>

          {authError && <div style={{ color: '#f87171', fontWeight: 600 }}>{authError}</div>}

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              placeholder="Or paste raw Bearer token directly (leave empty for unauthenticated 401 test)..."
              value={bearerToken}
              onChange={(e) => setBearerToken(e.target.value.trim())}
              className="fapi-input"
              style={{ flex: 1, minWidth: '180px' }}
            />
            {bearerToken && (
              <button type="button" className="gcw-icon-btn" onClick={() => setBearerToken('')}>
                Logout
              </button>
            )}
          </div>
        </div>
      )}

      {/* Content Views */}
      <div className="fapi-docs-scroll">
        {viewMode === 'swagger' && (
          <>
            <div className="fapi-api-header">
              <div className="fapi-api-title-row">
                <strong style={{ fontSize: '14px' }}>{openapi.info?.title || 'FastAPI'}</strong>
                <span className="fapi-oas-badge">{openapi.info?.version || '0.1.0'}</span>
                <span className="fapi-oas-badge">OAS {openapi.openapi || '3.1.0'}</span>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {operations.length} Endpoints · {schemas.length} Schemas
                </span>
              </div>
              {openapi.info?.description && (
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{openapi.info.description}</span>
              )}
            </div>

            {groupedByTag.map(([tag, ops]) => (
              <div key={tag} className="fapi-tag-group">
                <div className="fapi-tag-title">{tag}</div>
                {ops.map((item) => {
                  const k = opKey(item.method, item.path);
                  const isOpen = !!expandedOps[k];
                  const params = item.op.parameters || [];
                  const hasJsonBody = Boolean(item.op?.requestBody?.content?.['application/json']);
                  const formFields = getFormSchemaFields(item.op);
                  const requiresAuth = Array.isArray(item.op.security) && item.op.security.length > 0;
                  const resp = responsesByOp[k];
                  const statusGroup = resp?.statusCode
                    ? resp.statusCode < 300
                      ? 'is-2xx'
                      : resp.statusCode < 400
                        ? 'is-3xx'
                        : resp.statusCode < 500
                          ? 'is-4xx'
                          : 'is-5xx'
                    : 'is-2xx';
                  const curlCmd = buildCurlPreview(item);

                  return (
                    <div key={k} className={`fapi-op-card method-${item.method}`}>
                      <button type="button" className="fapi-op-head" onClick={() => handleToggleOp(item)}>
                        <div className="fapi-op-left">
                          <span className={`fapi-method-badge method-${item.method}`}>{item.method}</span>
                          <span className="fapi-op-path">{item.path}</span>
                          <span className="fapi-op-summary">{item.op.summary || item.op.operationId}</span>
                        </div>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {requiresAuth && (
                            <span
                              title={bearerToken ? 'Authorized Bearer ready' : 'Protected route (OAuth2 Bearer)'}
                              style={{ display: 'inline-flex', alignItems: 'center' }}
                            >
                              <Lock
                                size={12}
                                style={{ color: bearerToken ? '#10b981' : '#f59e0b' }}
                              />
                            </span>
                          )}
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="fapi-op-body">
                          {params.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <strong style={{ fontSize: '11px', color: 'var(--accent-primary)', textTransform: 'uppercase' }}>
                                Parameters
                              </strong>
                              {params.map((p: any) => {
                                const resolved = resolveRef(openapi, p.schema);
                                const enumVals = resolved?.enum;
                                const isBool = resolved?.type === 'boolean';
                                return (
                                  <div key={`${p.in}:${p.name}`} className="fapi-param-row">
                                    <span style={{ fontFamily: 'var(--font-code)', fontSize: '11.5px' }}>
                                      <strong>{p.name}</strong>
                                      {p.required && <span style={{ color: '#f87171' }}>*</span>}{' '}
                                      <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>({p.in})</span>
                                    </span>
                                    {Array.isArray(enumVals) ? (
                                      <select
                                        className="fapi-input"
                                        value={paramValues[k]?.[p.name] ?? ''}
                                        onChange={(e) =>
                                          setParamValues((prev) => ({
                                            ...prev,
                                            [k]: { ...(prev[k] || {}), [p.name]: e.target.value },
                                          }))
                                        }
                                      >
                                        <option value="">-- select {p.name} --</option>
                                        {enumVals.map((ev: string) => (
                                          <option key={ev} value={ev}>{ev}</option>
                                        ))}
                                      </select>
                                    ) : isBool ? (
                                      <select
                                        className="fapi-input"
                                        value={paramValues[k]?.[p.name] ?? ''}
                                        onChange={(e) =>
                                          setParamValues((prev) => ({
                                            ...prev,
                                            [k]: { ...(prev[k] || {}), [p.name]: e.target.value },
                                          }))
                                        }
                                      >
                                        <option value="">-- optional boolean --</option>
                                        <option value="true">true</option>
                                        <option value="false">false</option>
                                      </select>
                                    ) : (
                                      <input
                                        type="text"
                                        className="fapi-input"
                                        placeholder={`${resolved?.type || 'string'}${p.required ? ' (required)' : ' (optional)'}`}
                                        value={paramValues[k]?.[p.name] ?? ''}
                                        onChange={(e) =>
                                          setParamValues((prev) => ({
                                            ...prev,
                                            [k]: { ...(prev[k] || {}), [p.name]: e.target.value },
                                          }))
                                        }
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {formFields.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <strong style={{ fontSize: '11px', color: 'var(--accent-primary)', textTransform: 'uppercase' }}>
                                Request Form Data (OAuth2 / Form)
                              </strong>
                              {formFields.map((ff) => (
                                <div key={ff.name} className="fapi-param-row">
                                  <span style={{ fontFamily: 'var(--font-code)', fontSize: '11.5px' }}>
                                    <strong>{ff.name}</strong>
                                    {ff.required && <span style={{ color: '#f87171' }}>*</span>}
                                  </span>
                                  <input
                                    type={/password/i.test(ff.name) ? 'password' : 'text'}
                                    className="fapi-input"
                                    placeholder={ff.name}
                                    value={formValues[k]?.[ff.name] ?? ''}
                                    onChange={(e) =>
                                      setFormValues((prev) => ({
                                        ...prev,
                                        [k]: { ...(prev[k] || {}), [ff.name]: e.target.value },
                                      }))
                                    }
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          {hasJsonBody && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <strong style={{ fontSize: '11px', color: 'var(--accent-primary)', textTransform: 'uppercase' }}>
                                Request Body (application/json)
                              </strong>
                              <textarea
                                className="fapi-textarea"
                                value={bodyValues[k] ?? getDefaultJsonBody(item.op)}
                                onChange={(e) => setBodyValues((prev) => ({ ...prev, [k]: e.target.value }))}
                              />
                            </div>
                          )}

                          <div className="fapi-execute-bar">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="gcw-icon-btn is-accent"
                                style={{ padding: '5px 12px', fontWeight: 800 }}
                                disabled={runningOpKey === k}
                                onClick={() => handleExecuteOp(item)}
                              >
                                <Play size={11} /> {runningOpKey === k ? 'Executing…' : 'Execute'}
                              </button>
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(followRedirectsByOp[k])}
                                  onChange={(e) => setFollowRedirectsByOp((prev) => ({ ...prev, [k]: e.target.checked }))}
                                />
                                Follow Redirects (-L)
                              </label>
                            </div>

                            {onRunCurlInTerminal && (
                              <button
                                type="button"
                                className="gcw-icon-btn"
                                style={{ padding: '4px 8px', fontSize: '11px' }}
                                onClick={() => onRunCurlInTerminal(curlCmd)}
                                title="Run exact curl command in Smart Terminal"
                              >
                                <Terminal size={11} /> Run curl in Terminal
                              </button>
                            )}
                          </div>

                          {/* Generated curl snippet */}
                          <div style={{ fontSize: '11px', fontFamily: 'var(--font-code)', color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '6px 8px', borderRadius: '5px', wordBreak: 'break-all' }}>
                            {curlCmd}
                          </div>

                          {/* Server Response */}
                          {resp && (
                            <div className="fapi-response-box">
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <span className={`fapi-status-badge ${statusGroup}`}>
                                    {resp.statusCode} {resp.reasonPhrase}
                                  </span>
                                  <span style={{ color: '#94a3b8', fontSize: '11px' }}>{resp.elapsedMs}ms</span>
                                </div>
                                {resp.isJson && typeof (resp.json as any)?.access_token === 'string' && (
                                  <button
                                    type="button"
                                    className="gcw-icon-btn is-accent"
                                    style={{ padding: '3px 8px', fontSize: '11px' }}
                                    onClick={() => setBearerToken((resp.json as any).access_token)}
                                  >
                                    <CheckCircle2 size={11} /> Use Token in Authorize 🔒
                                  </button>
                                )}
                              </div>

                              {resp.redirectLocation && (
                                <div style={{ color: '#38bdf8', fontSize: '11.5px' }}>
                                  Location: <strong>{resp.redirectLocation}</strong>
                                </div>
                              )}

                              {resp.headers && Object.keys(resp.headers).length > 0 && (
                                <details>
                                  <summary style={{ cursor: 'pointer', color: '#94a3b8', fontSize: '11px' }}>
                                    Response Headers ({Object.keys(resp.headers).length})
                                  </summary>
                                  <pre style={{ margin: '4px 0 0', fontSize: '11px', whiteSpace: 'pre-wrap' }}>
                                    {Object.entries(resp.headers).map(([hk, hv]) => `${hk}: ${hv}`).join('\n')}
                                  </pre>
                                </details>
                              )}

                              {resp.body !== '' && (
                                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '220px', overflowY: 'auto' }}>
                                  {resp.isJson ? JSON.stringify(resp.json, null, 2) : resp.body}
                                </pre>
                              )}
                              {resp.error && <pre style={{ margin: 0, color: '#f87171' }}>{resp.error}</pre>}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Pydantic Schemas Drawer */}
            {schemas.length > 0 && (
              <div className="fapi-schema-card">
                <button
                  type="button"
                  onClick={() => setShowSchemas((v) => !v)}
                  style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-primary)', fontWeight: 800, fontSize: '12px', padding: 0 }}
                >
                  <span>Schemas ({schemas.length}) — Pydantic v2 Models</span>
                  {showSchemas ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {showSchemas && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                    {schemas.map(([name, def]: [string, any]) => (
                      <div key={name} style={{ padding: '7px 9px', borderRadius: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                          <strong style={{ color: 'var(--accent-primary)' }}>{name}</strong>
                          {def.additionalProperties === false && (
                            <span style={{ fontSize: '10px', color: '#f59e0b', fontWeight: 700 }}>extra=&quot;forbid&quot;</span>
                          )}
                        </div>
                        <pre style={{ margin: 0, fontFamily: 'var(--font-code)', fontSize: '11px', whiteSpace: 'pre-wrap' }}>
                          {JSON.stringify(def.properties || def, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {viewMode === 'redoc' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div className="fapi-api-header">
              <strong>{openapi.info?.title} ({openapi.info?.version}) — ReDoc API Reference</strong>
              <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                Structured endpoint specification generated live from FastAPI /openapi.json.
              </span>
            </div>
            {operations.map((item) => (
              <div key={opKey(item.method, item.path)} className="fapi-schema-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                  <span className={`fapi-method-badge method-${item.method}`}>{item.method}</span>
                  <code className="fapi-op-path">{item.path}</code>
                  <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>Tag: {item.tag}</span>
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                  Operation ID: <code>{item.op.operationId}</code> · Responses:{' '}
                  {Object.keys(item.op.responses || {}).join(', ')}
                </div>
              </div>
            ))}
          </div>
        )}

        {viewMode === 'openapi' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '12px' }}>GET /openapi.json — Live Generated Schema</strong>
              <button
                type="button"
                className="gcw-icon-btn"
                onClick={() => {
                  navigator.clipboard.writeText(JSON.stringify(openapi, null, 2));
                  setCopiedSpec(true);
                  setTimeout(() => setCopiedSpec(false), 1800);
                }}
              >
                <Copy size={11} /> {copiedSpec ? 'Copied JSON' : 'Copy Schema'}
              </button>
            </div>
            <pre className="gcw-console-pre" style={{ maxHeight: '360px', overflowY: 'auto', margin: 0 }}>
              {JSON.stringify(openapi, null, 2)}
            </pre>
          </div>
        )}

        {viewMode === 'sqlite' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {dbTables.length === 0 ? (
              <div className="fapi-schema-card">
                No SQLite <code>.db</code> file exists yet in <code>/workspace</code>. Start Project 2 (Todo API with SQLite) or run a script calling <code>sqlite3.connect(&apos;todos.db&apos;)</code> to inspect live tables here!
              </div>
            ) : (
              dbTables.map((db) => (
                <div key={db.db} className="fapi-schema-card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <strong>Database: {db.db}</strong>
                  {db.tables.map((tbl) => (
                    <div key={tbl.table} style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--accent-primary)' }}>
                        Table: {tbl.table} ({tbl.count} rows)
                      </div>
                      <pre style={{ margin: 0, fontSize: '10.5px', color: 'var(--text-muted)', whiteSpace: 'pre-wrap' }}>
                        {tbl.schema};
                      </pre>
                      {tbl.rows.length > 0 && (
                        <div style={{ overflowX: 'auto' }}>
                          <table className="fapi-sqlite-table">
                            <thead>
                              <tr>
                                {tbl.columns.map((c) => <th key={c}>{c}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {tbl.rows.map((row, idx) => (
                                <tr key={idx}>
                                  {tbl.columns.map((c) => <td key={c}>{String(row[c] ?? 'NULL')}</td>)}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

