export interface ArenaTestCaseSnapshot {
  name?: string;
  input?: string;
  expectedOutput?: string;
  actualOutput?: string;
  status?: string;
}

export interface ArenaLiveSnapshot {
  problemId?: string;
  problemTitle?: string;
  difficulty?: string;
  constraints?: string;
  language?: string;
  code?: string;
  selectedCode?: string;
  compilerError?: string;
  runtimeOutput?: string;
  executionStatus?: string;
  activeTestCase?: ArenaTestCaseSnapshot;
  updatedAt?: number;
}

export interface SmartHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

const PROBLEM_META_CACHE_MAX = 40;
const problemMetaCache = new Map<string, { title?: string; difficulty?: string; constraints?: string }>();

export function cacheProblemMetadata(
  problemId: string | undefined,
  meta: { title?: string; difficulty?: string; constraints?: string }
): void {
  if (!problemId) return;
  if (problemMetaCache.has(problemId)) problemMetaCache.delete(problemId);
  else if (problemMetaCache.size >= PROBLEM_META_CACHE_MAX) {
    const oldest = problemMetaCache.keys().next().value;
    if (oldest !== undefined) problemMetaCache.delete(oldest);
  }
  problemMetaCache.set(problemId, meta);
}

export function getCachedProblemMetadata(problemId: string | undefined) {
  if (!problemId) return null;
  return problemMetaCache.get(problemId) || null;
}

/**
 * Safely reads the live Practice Arena snapshot registered by CodeEditor.
 * Returns null outside Practice Arena or during SSR.
 */
export function getArenaSnapshotFromWindow(): ArenaLiveSnapshot | null {
  if (typeof window === 'undefined') return null;
  const getter = (window as unknown as { __debuggerzzGetArenaContext?: () => ArenaLiveSnapshot | null })
    .__debuggerzzGetArenaContext;
  if (typeof getter !== 'function') return null;
  try {
    const snap = getter();
    if (!snap || typeof snap !== 'object') return null;
    if (snap.problemId) {
      const cached = getCachedProblemMetadata(snap.problemId);
      if (cached && (!snap.constraints || !snap.problemTitle)) {
        return {
          ...snap,
          problemTitle: snap.problemTitle || cached.title,
          difficulty: snap.difficulty || cached.difficulty,
          constraints: snap.constraints || cached.constraints,
        };
      }
      if (snap.problemTitle || snap.constraints) {
        cacheProblemMetadata(snap.problemId, {
          title: snap.problemTitle,
          difficulty: snap.difficulty,
          constraints: snap.constraints,
        });
      }
    }
    return snap;
  } catch {
    return null;
  }
}

export function isDetailedExplanationRequested(prompt: string): boolean {
  return /\b(in\s+detail|detailed|step\s+by\s+step|deep\s+dive|explain\s+fully|full\s+explanation|detail\s+me|poora\s+samjha|elaborate)\b/i.test(
    prompt || ''
  );
}

export function isCodingOrDebuggingQuery(prompt: string): boolean {
  const p = (prompt || '').trim().toLowerCase();
  if (!p) return false;
  // Don't hijack explicit navigation/open/search commands
  if (/^(?:open|kholo|go\s+to|visit|navigate|search\s+youtube|create|make|build|click|press|tap|read\s+this\s+page)\b/i.test(p)) {
    return false;
  }
  return /\b(error|bug|wrong\s+answer|wa|tle|mle|sigsegv|segfault|syntax|compile|compilation|runtime|fix|debug|exception|undefined|null\s*pointer|line\s*\d+|why\s+(?:is\s+)?(?:it|this|my\s+code)|what(?:'s|\s+is)\s+(?:the\s+)?(?:error|wrong|issue|bug|problem)|time\s+complexity|space\s+complexity|big[\s-]*o|optimiz|edge\s+case|dry\s+run|trace|kya\s+(?:error|galat|issue|dikkat)|kyu\s+(?:error|fail|galat)|code\s+check|explain\s+(?:this\s+)?code|my\s+code)\b/i.test(
    p
  );
}

export function isExplicitUiActionQuery(prompt: string): boolean {
  const p = (prompt || '').trim().toLowerCase();
  if (!p) return false;
  if (isCodingOrDebuggingQuery(p)) return false;
  return /\b(open|kholo|go\s+to|visit|navigate|click|press|tap|submit|save|cancel|delete|create|banao|make|build|search|youtube|yt|chatgpt|gpt|gemini|google|github|scan|read\s+(?:this\s+)?page|is\s+page|yaha|yahan|current\s+page|what\s+is\s+on\s+this\s+page|sidebar|buttons|leaderboard|notice|announcement|routine|timetable|schedule|goal|targets|courses?|sheets?|profile|dashboard|instructor|admin|developer|back|close\s+drawer|voice\s+off|stop\s+listening)\b/i.test(
    p
  );
}

export function isExplicitPageScanQuery(prompt: string): boolean {
  const p = (prompt || '').trim().toLowerCase();
  return /\b(read\s+(?:this\s+)?page|scan\s+(?:this\s+)?page|is\s+page\s+(?:par|pe)\s+kya|yaha\s+kya|yahan\s+kya|what\s+is\s+on\s+this\s+page|what\s+is\s+here|screen\s+read)\b/i.test(
    p
  );
}

function addLineNumbers(code: string, startLine = 1): string {
  return code
    .split('\n')
    .map((line, i) => `${startLine + i}: ${line}`)
    .join('\n');
}

function detectErrorLine(compilerError?: string): number | null {
  if (!compilerError) return null;
  const match = compilerError.match(/(?:line\s+|:)(\d+)(?::\d+)?/i);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Selects the smallest high-signal code snippet:
 * 1) Explicit editor selection
 * 2) Full code if within budget
 * 3) Focused window around compiler error line + header lines
 * 4) Head + tail truncation
 */
export function extractRelevantCodeSnippet(
  code?: string,
  selectedCode?: string,
  compilerError?: string,
  maxChars = 3200
): { snippet: string; source: 'selection' | 'full' | 'error_window' | 'truncated' | 'none' } {
  const sel = selectedCode?.trim();
  if (sel) {
    return {
      snippet: sel.length > maxChars ? `${sel.slice(0, maxChars)}\n// ...selection truncated` : sel,
      source: 'selection',
    };
  }

  const raw = code?.replace(/\r\n/g, '\n').trimEnd();
  if (!raw) return { snippet: '', source: 'none' };

  const shouldNumberLines = Boolean(compilerError);
  if (raw.length <= maxChars) {
    return {
      snippet: shouldNumberLines ? addLineNumbers(raw, 1) : raw,
      source: 'full',
    };
  }

  const lines = raw.split('\n');
  const errLine = detectErrorLine(compilerError);
  if (errLine !== null && lines.length > 40) {
    const headEnd = Math.min(10, lines.length);
    const clampedErr = Math.max(1, Math.min(lines.length, errLine));
    const headBudget = Math.floor(maxChars * 0.22);
    const headRaw = addLineNumbers(lines.slice(0, headEnd).join('\n'), 1);
    const head = headRaw.length > headBudget ? headRaw.slice(0, headBudget) : headRaw;
    const marker = `\n... (lines omitted) ...\n`;
    const bodyBudget = Math.max(200, maxChars - head.length - marker.length);

    // Grow outward symmetrically around the error line so errLine is ALWAYS included
    let winStart = clampedErr;
    let winEnd = clampedErr;
    let bodyText = `${clampedErr}: ${lines[clampedErr - 1]}`;
    while (winStart > 1 || winEnd < lines.length) {
      let expanded = false;
      if (winStart > headEnd + 1) {
        const candidate = `${winStart - 1}: ${lines[winStart - 2]}\n${bodyText}`;
        if (candidate.length <= bodyBudget) {
          bodyText = candidate;
          winStart -= 1;
          expanded = true;
        }
      }
      if (winEnd < lines.length) {
        const candidate = `${bodyText}\n${winEnd + 1}: ${lines[winEnd]}`;
        if (candidate.length <= bodyBudget) {
          bodyText = candidate;
          winEnd += 1;
          expanded = true;
        }
      }
      if (!expanded) break;
    }

    const combined = winStart > headEnd + 1 ? `${head}${marker}${bodyText}` : `${head}\n${bodyText}`;
    return {
      snippet: combined.length > maxChars ? bodyText.slice(0, maxChars) : combined,
      source: 'error_window',
    };
  }

  const headBudget = Math.floor(maxChars * 0.65);
  const tailBudget = maxChars - headBudget - 40;
  return {
    snippet: `${raw.slice(0, headBudget)}\n// ...middle lines omitted...\n${raw.slice(Math.max(headBudget, raw.length - tailBudget))}`,
    source: 'truncated',
  };
}

export function trimConversationHistory(
  history: SmartHistoryItem[] | undefined,
  maxMessages = 4,
  maxCharsPerMessage = 400
): SmartHistoryItem[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  return history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-maxMessages)
    .map((m) => ({
      role: m.role,
      content: m.content.length > maxCharsPerMessage ? `${m.content.slice(0, maxCharsPerMessage)}...` : m.content,
    }));
}

/**
 * Formats priority-ordered compact context for fast Groq responses:
 * Problem -> Code (selection / error window / full) -> Error/Output -> Active Testcase
 */
export function formatCompactArenaContext(snapshot: ArenaLiveSnapshot | null | undefined): string {
  if (!snapshot) return '';
  const parts: string[] = [];

  if (snapshot.problemTitle) {
    const header = snapshot.difficulty
      ? `Problem: ${snapshot.problemTitle} (${snapshot.difficulty})`
      : `Problem: ${snapshot.problemTitle}`;
    parts.push(header);
  }
  if (snapshot.constraints?.trim()) {
    parts.push(`Constraints: ${snapshot.constraints.trim().slice(0, 450)}`);
  }

  const { snippet, source } = extractRelevantCodeSnippet(
    snapshot.code,
    snapshot.selectedCode,
    snapshot.compilerError,
    3200
  );
  if (snippet) {
    const label =
      source === 'selection'
        ? `Selected Code (${snapshot.language || 'code'})`
        : source === 'error_window'
        ? `Editor Code around Error (${snapshot.language || 'code'})`
        : `Editor Code (${snapshot.language || 'code'})`;
    parts.push(`${label}:\n\`\`\`${snapshot.language || ''}\n${snippet}\n\`\`\``);
  }

  if (snapshot.executionStatus) {
    parts.push(`Latest Execution Status: ${snapshot.executionStatus}`);
  }
  if (snapshot.compilerError?.trim()) {
    parts.push(`Compiler / Runtime Error:\n${snapshot.compilerError.trim().slice(0, 1200)}`);
  }
  if (snapshot.runtimeOutput?.trim()) {
    parts.push(`Latest Output:\n${snapshot.runtimeOutput.trim().slice(0, 600)}`);
  }

  const tc = snapshot.activeTestCase;
  if (tc && (tc.input || tc.expectedOutput || tc.actualOutput || tc.status)) {
    const tcLines: string[] = [];
    if (tc.name) tcLines.push(`Name: ${tc.name}`);
    if (tc.status) tcLines.push(`Status: ${tc.status}`);
    if (tc.input) tcLines.push(`Input: ${tc.input.slice(0, 220)}`);
    if (tc.expectedOutput) tcLines.push(`Expected: ${tc.expectedOutput.slice(0, 220)}`);
    if (tc.actualOutput) tcLines.push(`Actual: ${tc.actualOutput.slice(0, 220)}`);
    parts.push(`Active Testcase:\n${tcLines.join('\n')}`);
  }

  return parts.join('\n\n');
}

