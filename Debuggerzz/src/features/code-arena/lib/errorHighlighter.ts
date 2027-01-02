/**
 * Utility to parse compilation / runtime errors and highlight exact error locations in Monaco Editor.
 */

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface CompilerDiagnostic {
  filename: string | null;
  lineNumber: number;
  columnNumber: number | null;
  severity: DiagnosticSeverity;
  message: string;
  rawLine: number;
  hint?: string;
}

export interface ErrorLineResult {
  lineNumber: number;
  columnNumber?: number | null;
  message: string;
  hint?: string;
}

export interface ParseDiagnosticsOptions {
  /**
   * Number of generated wrapper lines immediately preceding user code.
   * Only set when the compiler does NOT already remap lines (e.g., via `#line 1`).
   */
  lineOffset?: number;
}

const HARNESS_FILE_RE = /(?:^|[\\/])harness\.(?:c|cc|cpp|cxx|h|hpp|java|py|js|mjs|cjs)$/i;
const GCC_DIAG_RE =
  /^\s*((?:[a-zA-Z]:[\\/])?[^:\r\n]+?):(\d+)(?::(\d+))?:\s*(fatal error|error|warning|note)\s*:\s*(.*)$/i;
const PY_FRAME_RE = /^\s*File\s+"([^"]+)",\s*line\s+(\d+)(?:,\s*in\s+.*)?$/;
const PY_EXC_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*(?:Error|Exception|Warning|Interrupt|Exit)):\s*(.*)$/;
const NODE_HEADER_RE = /^\s*((?:[a-zA-Z]:[\\/])?[^:\r\n]+?\.(?:js|mjs|cjs|ts)):(\d+)(?::(\d+))?\s*$/;
const NODE_STACK_RE = /^\s*at\s+(?:.+?\s+\()?((?:[a-zA-Z]:[\\/])?[^():\r\n]+?):(\d+):(\d+)\)?\s*$/;
const NODE_EXC_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*(?:Error|Exception)):\s*(.*)$/;
const SNIPPET_RE = /^\s*(\d+)\s*\|\s*(.*)$/;
const GENERIC_LINE_RE = /\bline\s+(\d+)(?:\s*,\s*col(?:umn)?\s+(\d+))?\b/i;
const MISSING_SEMICOLON_BEFORE_BRACE_RE = /expected\s+['"]?;['"]?\s+before\s+['"]?\}['"]?/i;

function isHarnessFilename(filename: string | null): boolean {
  if (!filename) return false;
  return HARNESS_FILE_RE.test(filename.trim());
}

function normalizeSeverity(raw: string): DiagnosticSeverity | 'note' {
  const lower = raw.toLowerCase();
  if (lower === 'note') return 'note';
  if (lower === 'warning') return 'warning';
  return 'error';
}

function buildSyntaxHint(message: string, codeLines: string[], lineNumber: number): string | undefined {
  if (!MISSING_SEMICOLON_BEFORE_BRACE_RE.test(message)) {
    return undefined;
  }

  for (let i = lineNumber - 2; i >= 0; i--) {
    const trimmed = (codeLines[i] || '').trim();
    if (!trimmed || trimmed.startsWith('//')) continue;
    return `Hint: Check line ${i + 1} for a missing ';' before this '}'.`;
  }

  return "Hint: Check the previous statement for a missing ';'.";
}

function resolveEditorLine(
  rawLine: number,
  snippet: string | null,
  codeLines: string[],
  lineOffset: number
): number | null {
  const totalLines = codeLines.length;
  if (!Number.isInteger(rawLine) || rawLine < 1 || totalLines < 1) return null;

  if (lineOffset > 0) {
    if (rawLine <= lineOffset) return null;
    const adjusted = rawLine - lineOffset;
    if (adjusted >= 1 && adjusted <= totalLines) {
      return adjusted;
    }
    return null;
  }

  if (rawLine <= totalLines) {
    return rawLine;
  }

  // Only fall back to a compiler-printed snippet line when it matches a UNIQUE editor line.
  if (snippet !== null) {
    const trimmedSnippet = snippet.trim();
    if (trimmedSnippet) {
      const matches: number[] = [];
      for (let i = 0; i < totalLines; i++) {
        if (codeLines[i].trim() === trimmedSnippet) {
          matches.push(i + 1);
          if (matches.length > 1) break;
        }
      }
      if (matches.length === 1) {
        return matches[0];
      }
    }
  }

  return null;
}

function findMatchingGccSnippet(lines: string[], startIdx: number, rawLine: number): string | null {
  const limit = Math.min(lines.length, startIdx + 4);
  for (let j = startIdx + 1; j < limit; j++) {
    const m = lines[j].match(SNIPPET_RE);
    if (m && parseInt(m[1], 10) === rawLine) {
      return m[2];
    }
    if (GCC_DIAG_RE.test(lines[j])) break;
  }
  return null;
}

function findCaretColumn(lines: string[], startIdx: number, expectedLineText?: string): number | null {
  const limit = Math.min(lines.length, startIdx + 4);
  for (let j = startIdx + 1; j < limit; j++) {
    const line = lines[j];
    const caretIdx = line.indexOf('^');
    if (caretIdx !== -1 && /^\s*\^+[~^]*\s*$/.test(line)) {
      if (expectedLineText !== undefined && j - 1 > startIdx) {
        const printedSource = lines[j - 1];
        if (printedSource.trim() && printedSource.trim() !== expectedLineText.trim()) {
          return null;
        }
      }
      return caretIdx + 1;
    }
    if (PY_FRAME_RE.test(line) || GCC_DIAG_RE.test(line)) break;
  }
  return null;
}

/**
 * Remap compiler/runtime diagnostic line numbers by subtracting a generated wrapper prefix offset.
 * Only lines inside the user's code range are remapped; wrapper boilerplate lines remain untouched.
 */
export function remapDiagnosticsLineNumbers(
  errorText: string,
  lineOffset: number,
  totalUserLines?: number
): string {
  if (!errorText || typeof errorText !== 'string' || !Number.isInteger(lineOffset) || lineOffset <= 0) {
    return errorText;
  }

  const inUserRange = (n: number): boolean => {
    if (!Number.isInteger(n) || n <= lineOffset) return false;
    if (totalUserLines !== undefined && n > lineOffset + totalUserLines) return false;
    return true;
  };

  const lines = errorText.split(/\r?\n/);
  const remapped = lines.map((line) => {
    const gcc = line.match(
      /^(\s*(?:[a-zA-Z]:[\\/])?[^:\r\n]+?):(\d+)((?::\d+)?:\s*(?:fatal error|error|warning|note)\s*:.*)$/i
    );
    if (gcc && !isHarnessFilename(gcc[1])) {
      const n = parseInt(gcc[2], 10);
      if (inUserRange(n)) {
        return `${gcc[1]}:${n - lineOffset}${gcc[3]}`;
      }
    }

    const snippet = line.match(/^(\s*)(\d+)(\s*\|.*)$/);
    if (snippet) {
      const n = parseInt(snippet[2], 10);
      if (inUserRange(n)) {
        const replacement = String(n - lineOffset).padStart(snippet[2].length, ' ');
        return `${snippet[1]}${replacement}${snippet[3]}`;
      }
    }

    const py = line.match(/^(\s*File\s+"([^"]+)",\s*line\s+)(\d+)(.*)$/);
    if (py && !isHarnessFilename(py[2])) {
      const n = parseInt(py[3], 10);
      if (inUserRange(n)) {
        return `${py[1]}${n - lineOffset}${py[4]}`;
      }
    }

    const nodeHdr = line.match(/^(\s*(?:[a-zA-Z]:[\\/])?[^:\r\n]+?\.(?:js|mjs|cjs|ts)):(\d+)((?::\d+)?\s*)$/);
    if (nodeHdr && !isHarnessFilename(nodeHdr[1])) {
      const n = parseInt(nodeHdr[2], 10);
      if (inUserRange(n)) {
        return `${nodeHdr[1]}:${n - lineOffset}${nodeHdr[3]}`;
      }
    }

    const nodeStack = line.match(
      /^(\s*at\s+(?:.+?\s+\()?((?:[a-zA-Z]:[\\/])?[^():\r\n]+?):)(\d+)(:\d+\)?\s*)$/
    );
    if (nodeStack && !isHarnessFilename(nodeStack[2]) && !nodeStack[2].startsWith('node:')) {
      const n = parseInt(nodeStack[3], 10);
      if (inUserRange(n)) {
        return `${nodeStack[1]}${n - lineOffset}${nodeStack[4]}`;
      }
    }

    return line;
  });

  return remapped.join('\n');
}

/**
 * Parse all compiler/runtime diagnostics (GCC, G++, Clang, Java, Python, JS/Node) into
 * editor-aligned line/column entries without ever confusing column numbers for line numbers.
 */
export function parseCompilerDiagnostics(
  errorText: string,
  codeText: string,
  options?: ParseDiagnosticsOptions
): CompilerDiagnostic[] {
  if (!errorText || typeof errorText !== 'string' || !codeText || typeof codeText !== 'string') {
    return [];
  }

  const lineOffset = options?.lineOffset && options.lineOffset > 0 ? options.lineOffset : 0;
  const codeLines = codeText.split(/\r?\n/);
  const lines = errorText.split(/\r?\n/);
  const diagnostics: CompilerDiagnostic[] = [];
  const seen = new Set<string>();

  const pushDiagnostic = (diag: CompilerDiagnostic) => {
    const key = `${diag.lineNumber}:${diag.columnNumber ?? 0}:${diag.severity}:${diag.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push(diag);
  };

  // 1. GCC / G++ / Clang / Godbolt / Wandbox / javac structured diagnostics
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(GCC_DIAG_RE);
    if (!match) continue;

    const filename = match[1].trim();
    const rawLine = parseInt(match[2], 10);
    const columnNumber = match[3] ? parseInt(match[3], 10) : null;
    const severity = normalizeSeverity(match[4]);
    const message = (match[5] || '').trim() || 'Compilation Error';

    if (severity === 'note' || isHarnessFilename(filename)) continue;

    const snippet = findMatchingGccSnippet(lines, i, rawLine);
    const lineNumber = resolveEditorLine(rawLine, snippet, codeLines, lineOffset);
    if (lineNumber === null) continue;

    pushDiagnostic({
      filename,
      lineNumber,
      columnNumber: columnNumber !== null && columnNumber >= 1 ? columnNumber : null,
      severity,
      message,
      rawLine,
      hint: buildSyntaxHint(message, codeLines, lineNumber),
    });
  }

  // 2. Python tracebacks & SyntaxError
  if (diagnostics.length === 0) {
    let pyMessage = '';
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i].match(PY_EXC_RE);
      if (m) {
        pyMessage = `${m[1]}: ${m[2]}`.trim();
        break;
      }
    }

    const frames: Array<{ idx: number; filename: string; rawLine: number }> = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(PY_FRAME_RE);
      if (!m) continue;
      const filename = m[1].trim();
      const rawLine = parseInt(m[2], 10);
      if (isHarnessFilename(filename)) continue;
      frames.push({ idx: i, filename, rawLine });
    }

    // Prefer the innermost frame that resolves to user code
    for (let k = frames.length - 1; k >= 0; k--) {
      const frame = frames[k];
      const lineNumber = resolveEditorLine(frame.rawLine, null, codeLines, lineOffset);
      if (lineNumber === null) continue;

      const col = findCaretColumn(lines, frame.idx, codeLines[lineNumber - 1]);
      pushDiagnostic({
        filename: frame.filename,
        lineNumber,
        columnNumber: col,
        severity: 'error',
        message: pyMessage || 'Runtime/Syntax Error',
        rawLine: frame.rawLine,
      });
      break;
    }
  }

  // 3. JavaScript / Node.js SyntaxError headers and runtime stack traces
  if (diagnostics.length === 0) {
    let nodeMessage = '';
    for (const line of lines) {
      const m = line.match(NODE_EXC_RE);
      if (m) {
        nodeMessage = `${m[1]}: ${m[2]}`.trim();
        break;
      }
    }

    if (nodeMessage) {
      for (let i = 0; i < lines.length; i++) {
        const hdr = lines[i].match(NODE_HEADER_RE);
        if (!hdr) continue;
        const filename = hdr[1].trim();
        if (isHarnessFilename(filename) || filename.startsWith('node:')) continue;
        const rawLine = parseInt(hdr[2], 10);
        const lineNumber = resolveEditorLine(rawLine, null, codeLines, lineOffset);
        if (lineNumber === null) continue;
        const col = hdr[3] ? parseInt(hdr[3], 10) : findCaretColumn(lines, i, codeLines[lineNumber - 1]);
        pushDiagnostic({
          filename,
          lineNumber,
          columnNumber: col !== null && col >= 1 ? col : null,
          severity: 'error',
          message: nodeMessage,
          rawLine,
        });
        break;
      }
    }

    if (diagnostics.length === 0) {
      for (let i = 0; i < lines.length; i++) {
        const st = lines[i].match(NODE_STACK_RE);
        if (!st) continue;
        const filename = st[1].trim();
        if (isHarnessFilename(filename) || filename.startsWith('node:') || filename.startsWith('internal/')) {
          continue;
        }
        const rawLine = parseInt(st[2], 10);
        const col = parseInt(st[3], 10);
        const lineNumber = resolveEditorLine(rawLine, null, codeLines, lineOffset);
        if (lineNumber === null) continue;
        pushDiagnostic({
          filename,
          lineNumber,
          columnNumber: Number.isInteger(col) && col >= 1 ? col : null,
          severity: 'error',
          message: nodeMessage || 'Runtime Error',
          rawLine,
        });
        break;
      }
    }
  }

  // 4. Safe generic fallback for plain messages such as "error on line 4"
  if (diagnostics.length === 0) {
    const gen = errorText.match(GENERIC_LINE_RE);
    if (gen) {
      const rawLine = parseInt(gen[1], 10);
      const col = gen[2] ? parseInt(gen[2], 10) : null;
      const lineNumber = resolveEditorLine(rawLine, null, codeLines, lineOffset);
      if (lineNumber !== null) {
        pushDiagnostic({
          filename: null,
          lineNumber,
          columnNumber: col !== null && col >= 1 ? col : null,
          severity: 'error',
          message: errorText.split(/\r?\n/)[0]?.trim() || 'Compilation/Runtime Error',
          rawLine,
          hint: buildSyntaxHint(errorText, codeLines, lineNumber),
        });
      }
    }
  }

  return diagnostics;
}

/**
 * Backward-compatible single-diagnostic wrapper returning the primary error (or first warning).
 */
export function parseErrorLine(
  errorText: string,
  codeText: string,
  options?: ParseDiagnosticsOptions
): ErrorLineResult | null {
  const diagnostics = parseCompilerDiagnostics(errorText, codeText, options);
  if (diagnostics.length === 0) return null;
  const primary = diagnostics.find((d) => d.severity === 'error') || diagnostics[0];
  return {
    lineNumber: primary.lineNumber,
    columnNumber: primary.columnNumber,
    message: primary.message,
    ...(primary.hint ? { hint: primary.hint } : {}),
  };
}

function computeMarkerSpan(
  model: any,
  lineNumber: number,
  columnNumber: number | null
): { startColumn: number; endColumn: number } {
  const lineContent: string = model.getLineContent(lineNumber) || '';
  const maxCol = Math.max(lineContent.length + 1, 2);

  if (columnNumber !== null && columnNumber >= 1) {
    const startColumn = Math.min(columnNumber, Math.max(lineContent.length + 1, 1));
    if (startColumn <= lineContent.length) {
      const word = typeof model.getWordAtPosition === 'function'
        ? model.getWordAtPosition({ lineNumber, column: startColumn })
        : null;
      if (word && word.endColumn > startColumn) {
        return { startColumn, endColumn: word.endColumn };
      }
      const ch = lineContent[startColumn - 1];
      if (ch && !/\s/.test(ch)) {
        return { startColumn, endColumn: Math.min(startColumn + 1, maxCol) };
      }
    }
    return { startColumn: Math.min(Math.max(lineContent.length, 1), maxCol - 1), endColumn: maxCol };
  }

  const firstNonWs = lineContent.search(/\S/);
  const startColumn = firstNonWs >= 0 ? firstNonWs + 1 : 1;
  return { startColumn, endColumn: Math.max(startColumn + 1, maxCol) };
}

export function highlightErrorInMonaco(
  editor: any,
  monaco: any,
  errorText: string | null | undefined,
  codeText: string,
  decorationsRef: { current: string[] },
  options?: ParseDiagnosticsOptions
) {
  if (!editor || !monaco) return;

  const model = editor.getModel();
  if (!model) return;

  const clearHighlights = () => {
    monaco.editor.setModelMarkers(model, 'compiler-error', []);
    if (decorationsRef.current && decorationsRef.current.length > 0) {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
    }
  };

  if (!errorText || !errorText.trim()) {
    clearHighlights();
    return;
  }

  const diagnostics = parseCompilerDiagnostics(errorText, codeText, options);
  const lineCount = typeof model.getLineCount === 'function' ? model.getLineCount() : codeText.split(/\r?\n/).length;
  const validDiagnostics = diagnostics.filter((d) => d.lineNumber >= 1 && d.lineNumber <= lineCount);

  if (validDiagnostics.length === 0) {
    clearHighlights();
    return;
  }

  // 1. Set Monaco markers for every parsed diagnostic (exact line, exact column, tooltip hint).
  const markers = validDiagnostics.map((d) => {
    const { startColumn, endColumn } = computeMarkerSpan(model, d.lineNumber, d.columnNumber);
    const severity =
      d.severity === 'warning'
        ? monaco.MarkerSeverity.Warning
        : d.severity === 'info'
        ? monaco.MarkerSeverity.Info
        : monaco.MarkerSeverity.Error;

    return {
      startLineNumber: d.lineNumber,
      startColumn,
      endLineNumber: d.lineNumber,
      endColumn,
      message: d.hint ? `${d.message}\n${d.hint}` : d.message,
      severity,
    };
  });
  monaco.editor.setModelMarkers(model, 'compiler-error', markers);

  // 2. Highlight each unique error line (gutter dot + subtle background).
  const errorDiags = validDiagnostics.filter((d) => d.severity === 'error');
  const linesToHighlight = Array.from(new Set((errorDiags.length > 0 ? errorDiags : validDiagnostics).map((d) => d.lineNumber)));
  const newDecorations = linesToHighlight.map((lineNumber) => {
    const lineContent: string = model.getLineContent(lineNumber) || '';
    const maxCol = Math.max(lineContent.length + 1, 2);
    return {
      range: new monaco.Range(lineNumber, 1, lineNumber, maxCol),
      options: {
        isWholeLine: true,
        className: 'monaco-error-line-highlight',
        glyphMarginClassName: 'monaco-error-line-glyph',
      },
    };
  });

  if (decorationsRef.current) {
    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, newDecorations);
  }

  // 3. Reveal the first error line (falling back to first diagnostic).
  const primaryLine = linesToHighlight[0];
  if (primaryLine) {
    editor.revealLineInCenterIfOutsideViewport(primaryLine);
  }
}
