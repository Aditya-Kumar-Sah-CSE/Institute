/* Isolated JavaScript Execution & Syntax Validation Worker (Non-Authoritative)
 * Runs user JS off the main thread with dangerous browser APIs disabled.
 * The host always enforces a strict wall-clock timeout via worker.terminate()
 * and terminates this worker immediately after each execution.
 */
(function () {
  'use strict';

  var _post = self.postMessage.bind(self);
  var MAX_STDOUT_BYTES = 100000;

  // Best-effort neutralization of network, storage, import, and worker-control globals
  var blockedGlobals = [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'EventSource',
    'importScripts',
    'indexedDB',
    'caches',
    'BroadcastChannel',
    'Notification',
    'SharedArrayBuffer',
    'WebAssembly',
  ];
  for (var i = 0; i < blockedGlobals.length; i++) {
    var name = blockedGlobals[i];
    try {
      Object.defineProperty(self, name, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch (_e) {
      try {
        self[name] = undefined;
      } catch (_e2) {
        // Non-configurable host global; leave isolated in worker realm
      }
    }
  }

  function safeStringify(val) {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (typeof val === 'bigint') return val.toString() + 'n';
    if (typeof val === 'symbol') return val.toString();
    if (typeof val === 'function') return '[Function: ' + (val.name || 'anonymous') + ']';
    if (typeof val !== 'object') return String(val);
    try {
      var seen = new WeakSet();
      return JSON.stringify(val, function (_k, v) {
        if (typeof v === 'bigint') return v.toString() + 'n';
        if (typeof v === 'symbol') return v.toString();
        if (typeof v === 'function') return '[Function: ' + (v.name || 'anonymous') + ']';
        if (v && typeof v === 'object') {
          if (seen.has(v)) return '[Circular]';
          seen.add(v);
        }
        return v;
      });
    } catch (_e) {
      return String(val);
    }
  }

  self.onmessage = function (ev) {
    var payload = ev && ev.data ? ev.data : {};
    var code = typeof payload.code === 'string' ? payload.code : '';
    var stdinStr = typeof payload.stdin === 'string' ? payload.stdin : String(payload.stdin || '');
    var validateOnly = Boolean(payload.validateOnly);
    var startMs = Date.now();

    var logs = [];
    var totalBytes = 0;
    var truncated = false;

    function appendLog(prefix, args) {
      if (totalBytes >= MAX_STDOUT_BYTES) {
        truncated = true;
        return;
      }
      var parts = [];
      for (var j = 0; j < args.length; j++) {
        parts.push(safeStringify(args[j]));
      }
      var line = (prefix ? prefix + ' ' : '') + parts.join(' ');
      totalBytes += line.length;
      if (totalBytes > MAX_STDOUT_BYTES) {
        logs.push(line.slice(0, Math.max(0, MAX_STDOUT_BYTES - (totalBytes - line.length))));
        truncated = true;
      } else {
        logs.push(line);
      }
    }

    var safeConsole = Object.freeze(
      Object.assign(Object.create(null), {
        log: function () { appendLog('', arguments); },
        info: function () { appendLog('', arguments); },
        debug: function () { appendLog('', arguments); },
        warn: function () { appendLog('[warn]', arguments); },
        error: function () { appendLog('[error]', arguments); },
        dir: function (obj) { appendLog('', [obj]); },
        assert: function (cond) {
          if (!cond) appendLog('Assertion failed:', Array.prototype.slice.call(arguments, 1));
        },
        clear: function () {
          logs.length = 0;
          totalBytes = 0;
          truncated = false;
        },
      })
    );

    // Read-only stdin shim exclusively for harness.ts's `const fs = require('fs'); fs.readFileSync(0, 'utf8')`
    var safeFs = Object.freeze(
      Object.assign(Object.create(null), {
        readFileSync: function (fd) {
          if (fd === 0 || fd === '/dev/stdin') return stdinStr;
          throw new Error('Filesystem access is disabled in the browser sandbox.');
        },
      })
    );
    var safeRequire = Object.freeze(function (modName) {
      if (modName === 'fs') return safeFs;
      throw new Error('Module "' + String(modName) + '" is not available in the browser sandbox.');
    });

    try {
      // Syntax validation compile step (always executes safely before running)
      var fn = new Function(
        'console',
        'require',
        'stdin',
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'EventSource',
        'importScripts',
        'postMessage',
        'self',
        'globalThis',
        'window',
        'document',
        'localStorage',
        'sessionStorage',
        'indexedDB',
        'caches',
        'process',
        '"use strict";\n' + code
      );

      if (validateOnly) {
        _post({
          status: 'SUCCESS',
          stdout: '',
          stderr: '',
          compileStderr: '',
          exitCode: 0,
          executionTimeMs: Math.max(1, Date.now() - startMs),
          message: 'Syntax check passed.',
        });
        return;
      }

      fn(
        safeConsole,
        safeRequire,
        stdinStr,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined
      );

      var out = logs.join('\n') + (logs.length > 0 ? '\n' : '');
      if (truncated) {
        out += '\n[Output truncated at 100 KB limit]';
      }

      _post({
        status: 'SUCCESS',
        stdout: out,
        stderr: '',
        compileStderr: '',
        exitCode: 0,
        executionTimeMs: Math.max(1, Date.now() - startMs),
        message: 'Executed in isolated browser Web Worker (non-authoritative preview).',
      });
    } catch (err) {
      var isSyntax = err && err.name === 'SyntaxError';
      _post({
        status: isSyntax ? 'COMPILATION_ERROR' : 'RUNTIME_ERROR',
        stdout: logs.join('\n') + (logs.length > 0 ? '\n' : ''),
        stderr: (err && err.message) ? String(err.name ? err.name + ': ' + err.message : err.message) : 'Execution error',
        compileStderr: isSyntax && err && err.message ? String(err.message) : '',
        exitCode: 1,
        executionTimeMs: Math.max(1, Date.now() - startMs),
        message: isSyntax ? 'JavaScript syntax error.' : 'Runtime error in browser sandbox.',
      });
    }
  };
})();

