// Web Worker running Pyodide (CPython WASM) with FastAPI, Pydantic v2, Starlette,
// PyJWT, Passlib + bcrypt, SQLite3, HTTPX TestClient, and pytest right inside the browser.

const PYODIDE_BASE = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';

let pyodide = null;
let initPromise = null;

function emitStatus(stage, message) {
  self.postMessage({ type: 'status', stage, message });
}

async function ensurePyodideReady() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    emitStatus('loading_runtime', 'Loading Python 3 WebAssembly runtime...');
    importScripts(PYODIDE_BASE + 'pyodide.js');
    pyodide = await loadPyodide({ indexURL: PYODIDE_BASE });

    emitStatus('loading_packages', 'Loading FastAPI, Pydantic v2, bcrypt, HTTPX & SQLite3...');
    await pyodide.loadPackage([
      'fastapi',
      'pydantic',
      'starlette',
      'httpx',
      'bcrypt',
      'sqlite3',
      'anyio',
      'micropip',
    ]);

    emitStatus('installing_wheels', 'Installing PyJWT, passlib, python-multipart & email-validator...');
    await pyodide.runPythonAsync(`
import micropip
await micropip.install(['pyjwt', 'python-multipart', 'email-validator', 'passlib'])
`);

    emitStatus('configuring', 'Configuring virtual /workspace, JWT env & threadless ASGI bridge...');
    await pyodide.runPythonAsync(`
import asyncio
import contextlib
import io
import json
import os
import sqlite3
import sys
import time
import traceback
from pathlib import Path
from urllib.parse import urlparse

import bcrypt as _bcrypt
if not hasattr(_bcrypt, "__about__"):
    _bcrypt.__about__ = type("About", (), {"__version__": getattr(_bcrypt, "__version__", "4.3.0")})()
_orig_hashpw = _bcrypt.hashpw
_orig_checkpw = _bcrypt.checkpw
def _safe_hashpw(password, salt):
    if isinstance(password, (bytes, bytearray)) and len(password) > 72:
        password = password[:72]
    return _orig_hashpw(password, salt)
def _safe_checkpw(password, hashed):
    if isinstance(password, (bytes, bytearray)) and len(password) > 72:
        password = password[:72]
    return _orig_checkpw(password, hashed)
_bcrypt.hashpw = _safe_hashpw
_bcrypt.checkpw = _safe_checkpw

# Allow top-level asyncio.run(...) inside Pyodide event loop cleanly (Chapter 1 async examples)
_orig_asyncio_run = asyncio.run
def _smartlearn_asyncio_run(coro, **kwargs):
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return _orig_asyncio_run(coro, **kwargs)
    import inspect
    if not inspect.iscoroutine(coro):
        return coro
    # Execute await chain synchronously cleanly if called inside running pyodide loop
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()

asyncio.run = _smartlearn_asyncio_run

# Patch Starlette/AnyIO threadpool helpers so sync FastAPI routes (def root():) run inline in Pyodide without threads
import anyio.to_thread as _anyio_to_thread
import starlette.concurrency as _starlette_concurrency

async def _pyodide_run_sync(func, *args, limiter=None, abandon_on_cancel=False, cancellable=False):
    return func(*args)

async def _pyodide_run_in_threadpool(func, *args, **kwargs):
    return func(*args, **kwargs)

async def _pyodide_iterate_in_threadpool(iterator):
    for item in iterator:
        yield item

_anyio_to_thread.run_sync = _pyodide_run_sync
_starlette_concurrency.run_in_threadpool = _pyodide_run_in_threadpool
_starlette_concurrency.iterate_in_threadpool = _pyodide_iterate_in_threadpool

# Threadless TestClient shim for Pyodide so TestClient(app) works in Verify Tests
import functools as _functools
import httpx as _httpx
import fastapi.testclient as _fastapi_tc
import starlette.testclient as _starlette_tc

class _PyodideTestClient:
    def __init__(self, app, base_url='http://testserver', raise_server_exceptions=True, root_path='', **kwargs):
        self.app = app
        self.base_url = base_url
        self.raise_server_exceptions = raise_server_exceptions
        self.headers = {}
        self.cookies = _httpx.Cookies()
        self._lifespan_cm = None

    def __enter__(self):
        lifespan_ctx = getattr(getattr(self.app, 'router', None), 'lifespan_context', None)
        if lifespan_ctx is not None:
            self._lifespan_cm = lifespan_ctx(self.app)
            _smartlearn_asyncio_run(self._lifespan_cm.__aenter__())
        return self

    def __exit__(self, *args):
        if self._lifespan_cm is not None:
            try:
                _smartlearn_asyncio_run(self._lifespan_cm.__aexit__(*args))
            finally:
                self._lifespan_cm = None

    def request(self, method, url, **kwargs):
        async def _do():
            transport = _httpx.ASGITransport(
                app=self.app,
                raise_app_exceptions=self.raise_server_exceptions,
            )
            async with _httpx.AsyncClient(
                transport=transport,
                base_url=self.base_url,
                headers=self.headers,
                cookies=self.cookies,
            ) as client:
                res = await client.request(method, url, **kwargs)
                self.cookies.update(client.cookies)
                return res
        return _smartlearn_asyncio_run(_do())

    def get(self, url, **kwargs): return self.request('GET', url, **kwargs)
    def post(self, url, **kwargs): return self.request('POST', url, **kwargs)
    def put(self, url, **kwargs): return self.request('PUT', url, **kwargs)
    def patch(self, url, **kwargs): return self.request('PATCH', url, **kwargs)
    def delete(self, url, **kwargs): return self.request('DELETE', url, **kwargs)
    def options(self, url, **kwargs): return self.request('OPTIONS', url, **kwargs)
    def head(self, url, **kwargs): return self.request('HEAD', url, **kwargs)

_fastapi_tc.TestClient = _PyodideTestClient
_starlette_tc.TestClient = _PyodideTestClient

os.makedirs('/workspace', exist_ok=True)
os.chdir('/workspace')
if '/workspace' not in sys.path:
    sys.path.insert(0, '/workspace')

os.environ.setdefault('JWT_SECRET', 'smartlearn-dev-jwt-secret-change-me-32b')

_ACTIVE_SERVER = {
    'client': None,
    'lifespan': None,
    'app': None,
    'code_hash': None,
    'file': 'main.py',
}

def _apply_env(env_vars):
    if isinstance(env_vars, dict):
        for k, v in env_vars.items():
            if v is None:
                os.environ.pop(str(k), None)
            else:
                os.environ[str(k)] = str(v)

async def _close_active_client():
    client = _ACTIVE_SERVER.get('client')
    if client is not None:
        try:
            await client.aclose()
        except Exception:
            pass
    lifespan = _ACTIVE_SERVER.get('lifespan')
    if lifespan is not None:
        try:
            await lifespan.__aexit__(None, None, None)
        except Exception:
            pass
    _ACTIVE_SERVER['client'] = None
    _ACTIVE_SERVER['lifespan'] = None
    _ACTIVE_SERVER['app'] = None

def _find_fastapi_app(ns):
    from fastapi import FastAPI
    if 'app' in ns and isinstance(ns['app'], FastAPI):
        return ns['app']
    for val in ns.values():
        if isinstance(val, FastAPI):
            return val
    return None

def _snapshot_sqlite_dbs():
    db_files = sorted(Path('/workspace').glob('*.db'))
    if not db_files:
        return []
    tables_info = []
    for p in db_files:
        db_name = p.name
        conn = None
        try:
            conn = sqlite3.connect(str(p))
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
            db_tables = []
            for r in rows:
                tname = r['name']
                data_rows = conn.execute(f'SELECT * FROM "{tname}" LIMIT 100').fetchall()
                db_tables.append({
                    'table': tname,
                    'schema': r['sql'],
                    'columns': list(data_rows[0].keys()) if data_rows else [],
                    'rows': [dict(dr) for dr in data_rows],
                    'count': conn.execute(f'SELECT COUNT(*) FROM "{tname}"').fetchone()[0],
                })
            tables_info.append({'db': db_name, 'tables': db_tables})
        except Exception as exc:
            tables_info.append({'db': db_name, 'error': str(exc), 'tables': []})
        finally:
            if conn:
                conn.close()
    return tables_info

def _exec_main_module(code, filename='main.py'):
    import types
    fpath = f'/workspace/{filename}'
    Path(fpath).write_text(code, encoding='utf-8')
    mod = types.ModuleType('main')
    mod.__file__ = fpath
    mod.__package__ = ''
    sys.modules['main'] = mod
    exec(compile(code, fpath, 'exec'), mod.__dict__)
    return mod.__dict__

def _sl_run_script(code, env_vars=None):
    _apply_env(env_vars)
    out = io.StringIO()
    err = io.StringIO()
    t0 = time.perf_counter()
    has_fastapi = False
    ok = True
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            ns = _exec_main_module(code, 'main.py')
        has_fastapi = _find_fastapi_app(ns) is not None
    except Exception:
        ok = False
        traceback.print_exc(file=err)
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return json.dumps({
        'ok': ok,
        'stdout': out.getvalue(),
        'stderr': err.getvalue(),
        'hasFastApiApp': has_fastapi,
        'elapsedMs': elapsed_ms,
        'dbTables': _snapshot_sqlite_dbs(),
    })

async def _sl_start_server(code, filename='main.py', env_vars=None, reset_db=False):
    import httpx
    _apply_env(env_vars)
    if reset_db:
        for p in Path('/workspace').glob('*.db'):
            try:
                p.unlink()
            except Exception:
                pass
    await _close_active_client()
    out = io.StringIO()
    err = io.StringIO()
    t0 = time.perf_counter()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            ns = _exec_main_module(code, filename)
            app = _find_fastapi_app(ns)
            if app is None:
                return json.dumps({
                    'ok': False,
                    'stdout': out.getvalue(),
                    'stderr': err.getvalue() + '\\nNo FastAPI instance (e.g. app = FastAPI()) found in code.',
                    'elapsedMs': round((time.perf_counter() - t0) * 1000, 2),
                })
            lifespan_cm = None
            lifespan_ctx = getattr(getattr(app, 'router', None), 'lifespan_context', None)
            if lifespan_ctx is not None:
                lifespan_cm = lifespan_ctx(app)
                await lifespan_cm.__aenter__()
            client = httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url='http://testserver',
            )
            _ACTIVE_SERVER['client'] = client
            _ACTIVE_SERVER['lifespan'] = lifespan_cm
            _ACTIVE_SERVER['app'] = app
            _ACTIVE_SERVER['file'] = filename
            spec_res = await client.get('/openapi.json')
            openapi_spec = spec_res.json() if spec_res.status_code == 200 else app.openapi()
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return json.dumps({
            'ok': True,
            'stdout': out.getvalue(),
            'stderr': err.getvalue(),
            'appTitle': openapi_spec.get('info', {}).get('title', 'FastAPI'),
            'appVersion': openapi_spec.get('info', {}).get('version', '0.1.0'),
            'openapi': openapi_spec,
            'dbTables': _snapshot_sqlite_dbs(),
            'elapsedMs': elapsed_ms,
        })
    except Exception:
        await _close_active_client()
        traceback.print_exc(file=err)
        return json.dumps({
            'ok': False,
            'stdout': out.getvalue(),
            'stderr': err.getvalue(),
            'elapsedMs': round((time.perf_counter() - t0) * 1000, 2),
        })

async def _sl_request(req_json):
    req = json.loads(req_json)
    client = _ACTIVE_SERVER.get('client')
    if client is None:
        return json.dumps({'ok': False, 'error': 'No active FastAPI server. Click Run Server / Docs first.'})

    method = str(req.get('method', 'GET')).upper()
    url = str(req.get('url', '/'))
    headers = dict(req.get('headers') or {})
    json_body = req.get('jsonBody', None)
    raw_body = req.get('rawBody', None)
    form_body = req.get('formBody', None)
    follow_redirects = bool(req.get('followRedirects', False))

    kwargs = {'headers': headers, 'follow_redirects': follow_redirects}
    if form_body is not None:
        kwargs['data'] = form_body
    elif json_body is not None:
        kwargs['json'] = json_body
    elif raw_body is not None and raw_body != '':
        kwargs['content'] = str(raw_body)

    t0 = time.perf_counter()
    try:
        res = await client.request(method, url, **kwargs)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        resp_headers = {k: v for k, v in res.headers.items()}
        body_text = res.text
        parsed_json = None
        is_json = False
        if 'application/json' in resp_headers.get('content-type', '').lower():
            try:
                parsed_json = res.json()
                is_json = True
            except Exception:
                pass
        return json.dumps({
            'ok': True,
            'statusCode': res.status_code,
            'reasonPhrase': res.reason_phrase,
            'headers': resp_headers,
            'body': body_text,
            'isJson': is_json,
            'json': parsed_json,
            'redirectLocation': resp_headers.get('location'),
            'url': str(res.url),
            'elapsedMs': elapsed_ms,
            'dbTables': _snapshot_sqlite_dbs() if method in ('POST', 'PUT', 'PATCH', 'DELETE') else [],
        })
    except Exception as exc:
        return json.dumps({
            'ok': False,
            'error': str(exc),
            'traceback': traceback.format_exc(),
            'elapsedMs': round((time.perf_counter() - t0) * 1000, 2),
        })

def _sl_verify_tests(code, test_script, env_vars=None):
    _apply_env(env_vars)
    out = io.StringIO()
    err = io.StringIO()
    t0 = time.perf_counter()
    ns = {}
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            ns = _exec_main_module(code, 'main.py')
            ns['app'] = _find_fastapi_app(ns)
            exec(compile(test_script, '/workspace/test_suite.py', 'exec'), ns, ns)
        results = ns.get('__test_results__', [])
        passed = sum(1 for r in results if r.get('passed'))
        return json.dumps({
            'ok': True,
            'passed': passed,
            'total': len(results),
            'results': results,
            'stdout': out.getvalue(),
            'stderr': err.getvalue(),
            'elapsedMs': round((time.perf_counter() - t0) * 1000, 2),
        })
    except Exception:
        traceback.print_exc(file=err)
        results = ns.get('__test_results__', [])
        return json.dumps({
            'ok': False,
            'passed': sum(1 for r in results if r.get('passed')),
            'total': len(results),
            'results': results,
            'stdout': out.getvalue(),
            'stderr': err.getvalue(),
            'elapsedMs': round((time.perf_counter() - t0) * 1000, 2),
        })

def _sl_sqlite_query(db_name, query):
    db_path = f'/workspace/{db_name}'
    if not os.path.exists(db_path):
        return json.dumps({'ok': False, 'stderr': f'sqlite3: database {db_name} does not exist yet. Start the FastAPI server first.'})
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        q = query.strip()
        if q == '.schema':
            rows = conn.execute("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL").fetchall()
            return json.dumps({'ok': True, 'stdout': '\\n'.join(r['sql'] + ';' for r in rows) + '\\n', 'stderr': ''})
        if q == '.tables':
            rows = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            return json.dumps({'ok': True, 'stdout': '  '.join(r['name'] for r in rows) + '\\n', 'stderr': ''})
        cur = conn.execute(q)
        if q.upper().startswith('SELECT') or q.upper().startswith('PRAGMA'):
            rows = cur.fetchall()
            lines = ['|'.join(str(r[k]) for k in r.keys()) for r in rows]
            return json.dumps({'ok': True, 'stdout': '\\n'.join(lines) + ('\\n' if lines else ''), 'stderr': ''})
        conn.commit()
        return json.dumps({'ok': True, 'stdout': f'Query executed ({cur.rowcount} rows affected).\\n', 'stderr': ''})
    except Exception as exc:
        return json.dumps({'ok': False, 'stdout': '', 'stderr': f'Error: {exc}\\n'})
    finally:
        conn.close()
`);

    emitStatus('ready', 'FastAPI + Pydantic v2 + SQLite Runtime Ready!');
    return pyodide;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    pyodide = null;
    throw err;
  }
}

self.onmessage = async (event) => {
  const { id, action, payload } = event.data || {};
  try {
    const py = await ensurePyodideReady();
    let resultJson = '{}';

    if (action === 'warmup') {
      self.postMessage({ id, ok: true, result: { ready: true } });
      return;
    }

    if (action === 'runScript') {
      const fn = py.globals.get('_sl_run_script');
      resultJson = fn(payload.code || '', payload.envVars ? py.toPy(payload.envVars) : null);
      self.postMessage({ id, ok: true, result: JSON.parse(resultJson) });
      return;
    }

    if (action === 'startServer') {
      const fn = py.globals.get('_sl_start_server');
      resultJson = await fn(
        payload.code || '',
        payload.filename || 'main.py',
        payload.envVars ? py.toPy(payload.envVars) : null,
        Boolean(payload.resetDb)
      );
      self.postMessage({ id, ok: true, result: JSON.parse(resultJson) });
      return;
    }

    if (action === 'request') {
      const fn = py.globals.get('_sl_request');
      resultJson = await fn(JSON.stringify(payload || {}));
      self.postMessage({ id, ok: true, result: JSON.parse(resultJson) });
      return;
    }

    if (action === 'verifyTests') {
      await py.loadPackage(['pytest']);
      const fn = py.globals.get('_sl_verify_tests');
      resultJson = fn(
        payload.code || '',
        payload.testScript || '',
        payload.envVars ? py.toPy(payload.envVars) : null
      );
      self.postMessage({ id, ok: true, result: JSON.parse(resultJson) });
      return;
    }

    if (action === 'sqliteQuery') {
      const fn = py.globals.get('_sl_sqlite_query');
      resultJson = fn(payload.dbName || 'todos.db', payload.query || '.schema');
      self.postMessage({ id, ok: true, result: JSON.parse(resultJson) });
      return;
    }

    self.postMessage({ id, ok: false, error: `Unknown worker action: ${action}` });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
};
