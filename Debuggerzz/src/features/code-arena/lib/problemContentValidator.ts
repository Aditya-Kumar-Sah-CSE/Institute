/**
 * Validates and sanitizes coding-problem metadata and hints so generic,
 * copy-pasted, or constraint-contradicting boilerplate is never displayed
 * (especially on beginner DSA sheets).
 *
 * Principle: Accuracy > Completeness. Hide unverified or generic sections.
 */

export interface ProblemMetadataLike {
  extreme_test_case?: string;
  edge_cases?: string;
  optimal_worst_case_time?: string;
  optimal_auxiliary_space?: string;
  assumptions?: string;
  complexity_verified?: boolean;
  complexity_note?: string;
  source?: string;
  [key: string]: unknown;
}

export interface ProblemContentInput {
  title?: string;
  difficulty?: string;
  constraints?: string | null;
  text_solution?: string | null;
  hints?: string[] | null;
  metadata?: ProblemMetadataLike | null;
  external_problem_id?: string | null;
}

export interface SanitizedProblemDisplayContent {
  edgeCases?: string;
  extremeTestCase?: string;
  assumptions?: string;
  timeComplexity?: string;
  auxiliarySpace?: string;
  complexityNote?: string;
  hasAnyVerifiedSection: boolean;
  hints: string[];
}

const GENERIC_ASSUMPTION_PATTERNS: RegExp[] = [
  /complexity is for the standard optimal approach/i,
  /output-heavy problems have an unavoidable output-size cost/i,
  /validate numeric limits and input contract before coding/i,
];

const GENERIC_EDGE_CASE_PATTERNS: RegExp[] = [
  /^empty array if allowed,\s*n\s*=\s*1,\s*all equal,\s*duplicates,\s*sorted\/reverse-sorted,\s*int_min\/int_max\.?$/i,
  /^0,\s*1,\s*negative input,\s*smallest\/largest supported integer,\s*and overflow boundary\.?$/i,
  /^empty string,\s*one character,\s*all same,\s*all distinct,\s*whitespace-only,\s*mismatch at final character\.?$/i,
  /^empty input,\s*n\s*=\s*1,\s*target absent,\s*target at boundaries,\s*duplicates,\s*already\/reverse sorted\.?$/i,
  /^empty input,\s*smallest valid input,\s*no solution,\s*multiple solutions,\s*duplicate candidates\.?$/i,
  /^n\s*=\s*0\/1,\s*k\s*=\s*0\/1\/n\/n\+1,\s*no solution,\s*multiple solutions,\s*negative values where allowed\.?$/i,
  /^n\s*=\s*0\/1,\s*target\/capacity\s*=\s*0,\s*impossible instance,\s*duplicate values and numeric overflow\.?$/i,
  /^empty list,\s*one node,\s*two nodes,\s*head\/tail target,\s*repeated values and cycle\/no-cycle\.?$/i,
  /^v\s*=\s*0\/1,\s*disconnected graph,\s*isolated node,\s*self-loop,\s*parallel edges and cycle\/dag boundary\.?$/i,
  /^1[×x]1,\s*1[×x]n,\s*n[×x]1,\s*odd\/even square,\s*negative values and duplicate values\.?$/i,
  /^empty tree,\s*one node,\s*skewed tree,\s*duplicate keys,\s*int_min\/int_max\.?$/i,
  /^empty structure,\s*one item,\s*underflow\/overflow,\s*malformed expression and duplicate values\.?$/i,
  /^empty input\s*\/\s*whitespace-only input;\s*malformed token count\.?$/i,
];

const GENERIC_EXTREME_PATTERNS: RegExp[] = [
  /verify first\/last values and no truncation;\s*also empty and one-element input/i,
  /longest allowed line\s*\(e\.g\.\s*1,000,000 characters\)/i,
  /trial division per number will be too slow/i,
];

const INJECTED_HINT_PREFIX_RE =
  /^(?:🚨\s*Key Edge Cases:|🧪\s*Extreme Stress Test Case:|⏱️\s*Target Optimal Complexity:|📌\s*Assumptions & Constraints:)\s*/i;

function parseNumericToken(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const powMatch = cleaned.match(/^(\d+)\s*\^\s*(\d+)$/);
  if (powMatch) {
    const base = Number.parseInt(powMatch[1], 10);
    const exp = Number.parseInt(powMatch[2], 10);
    if (Number.isFinite(base) && Number.isFinite(exp) && exp <= 18) {
      return Math.pow(base, exp);
    }
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Extracts explicit numeric upper bounds stated in the problem's actual constraints.
 */
export function extractConstraintUpperBounds(constraints?: string | null): {
  maxN: number | null;
  minN: number | null;
  maxStringLen: number | null;
  maxRange: number | null;
  maxAbsValue: number | null;
  forbidsEmpty: boolean;
} {
  const text = (constraints || '').replace(/<[^>]*>/g, ' ').replace(/\u00a0/g, ' ');
  const result = {
    maxN: null as number | null,
    minN: null as number | null,
    maxStringLen: null as number | null,
    maxRange: null as number | null,
    maxAbsValue: null as number | null,
    forbidsEmpty: false,
  };
  if (!text.trim()) return result;

  // Check lower bounds >= 1 (disallows empty array / string / input)
  if (/(?:1|2)\s*<=\s*(?:n|\|s\||l|r|m|len|length)\b/i.test(text)) {
    result.forbidsEmpty = true;
    result.minN = 1;
  }

  // N upper bound e.g. "1 <= N <= 10^5"
  const nMatches = Array.from(text.matchAll(/\b(?:n|m)\s*<=\s*([\d,]+\^?\d*|\d+e\d+)/gi));
  for (const m of nMatches) {
    const val = parseNumericToken(m[1]);
    if (val !== null) result.maxN = result.maxN === null ? val : Math.max(result.maxN, val);
  }

  // String length upper bound e.g. "Length of string S <= 100" or "|S| <= 10^5"
  const sMatches = Array.from(
    text.matchAll(/(?:\|s\||length(?:\s+of\s+string(?:\s+s)?)?|len)\s*<=\s*([\d,]+\^?\d*|\d+e\d+)/gi)
  );
  for (const m of sMatches) {
    const val = parseNumericToken(m[1]);
    if (val !== null) result.maxStringLen = result.maxStringLen === null ? val : Math.max(result.maxStringLen, val);
  }

  // Range upper bound e.g. "1 <= L <= R <= 10^5"
  const rMatches = Array.from(text.matchAll(/\br\s*<=\s*([\d,]+\^?\d*|\d+e\d+)/gi));
  for (const m of rMatches) {
    const val = parseNumericToken(m[1]);
    if (val !== null) result.maxRange = result.maxRange === null ? val : Math.max(result.maxRange, val);
  }

  // Element absolute value bound e.g. "-10^6 <= arr[i] <= 10^6"
  const arrMatches = Array.from(text.matchAll(/arr\[i\]\s*<=\s*([\d,]+\^?\d*|\d+e\d+)/gi));
  for (const m of arrMatches) {
    const val = parseNumericToken(m[1]);
    if (val !== null) result.maxAbsValue = result.maxAbsValue === null ? val : Math.max(result.maxAbsValue, val);
  }

  return result;
}

export function isGenericAssumption(text?: string | null): boolean {
  const s = (text || '').trim();
  if (!s) return true;
  return GENERIC_ASSUMPTION_PATTERNS.some((re) => re.test(s));
}

export function isGenericOrInvalidEdgeCases(text?: string | null, constraints?: string | null): boolean {
  const s = (text || '').trim();
  if (!s) return true;
  if (GENERIC_EDGE_CASE_PATTERNS.some((re) => re.test(s))) return true;

  const bounds = extractConstraintUpperBounds(constraints);
  // Reject claims of "empty array / empty string / empty input / N=0" when constraints enforce >= 1
  if (bounds.forbidsEmpty && /\b(?:empty\s+(?:array|string|input|list)|n\s*=\s*0)\b/i.test(s)) {
    return true;
  }
  return false;
}

export function isGenericOrContradictoryExtremeCase(text?: string | null, constraints?: string | null): boolean {
  const s = (text || '').trim();
  if (!s) return true;
  if (GENERIC_EXTREME_PATTERNS.some((re) => re.test(s))) return true;

  const bounds = extractConstraintUpperBounds(constraints);

  // N=200,000 when constraint caps N <= 10^5 (100,000)
  const nInCase = s.match(/\bn\s*=\s*([\d,]+\^?\d*|\d+e\d+)/i);
  if (nInCase && bounds.maxN !== null) {
    const val = parseNumericToken(nInCase[1]);
    if (val !== null && val > bounds.maxN) return true;
  }

  // Matrix size e.g. 1000×1000 when constraint caps N <= 500
  const matrixInCase = s.match(/\b(\d{3,})\s*[×x]\s*(\d{3,})\b/i);
  if (matrixInCase && bounds.maxN !== null) {
    const d1 = Number.parseInt(matrixInCase[1], 10);
    const d2 = Number.parseInt(matrixInCase[2], 10);
    if (Math.max(d1, d2) > bounds.maxN) return true;
  }

  // String length e.g. "Length = 1,000,000" when |S| <= 100,000 or 100
  const lenInCase = s.match(/\blength\s*=\s*([\d,]+\^?\d*|\d+e\d+)/i);
  if (lenInCase && bounds.maxStringLen !== null) {
    const val = parseNumericToken(lenInCase[1]);
    if (val !== null && val > bounds.maxStringLen) return true;
  }

  // Range upper bound e.g. "[1, 10^7]" when R <= 10^5
  const rangeInCase = s.match(/\[\s*[\d,]+\s*,\s*([\d,]+\^?\d*|\d+e\d+)\s*\]/);
  if (rangeInCase && bounds.maxRange !== null) {
    const val = parseNumericToken(rangeInCase[1]);
    if (val !== null && val > bounds.maxRange) return true;
  }

  // Value overflow claim contradicting element constraint (e.g. 2,147,483,647 when arr[i] <= 10^6)
  if (bounds.maxAbsValue !== null && bounds.maxAbsValue < 1_000_000_000 && s.includes('2,147,483,647')) {
    return true;
  }

  // Claims empty input when constraints forbid it
  if (bounds.forbidsEmpty && /\b(?:empty\s+(?:input|array|string)|empty\s+and\s+one-element)\b/i.test(s)) {
    return true;
  }

  return false;
}

/**
 * Removes injected boilerplate hints while preserving genuine problem-specific hints.
 */
export function getValidProblemHints(problem: ProblemContentInput): string[] {
  const rawHints = Array.isArray(problem.hints) ? problem.hints : [];
  const valid: string[] = [];

  for (const raw of rawHints) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (/^📌\s*Assumptions & Constraints:/i.test(trimmed)) {
      const inner = trimmed.replace(INJECTED_HINT_PREFIX_RE, '').trim();
      if (isGenericAssumption(inner)) continue;
    } else if (/^🚨\s*Key Edge Cases:/i.test(trimmed)) {
      const inner = trimmed.replace(INJECTED_HINT_PREFIX_RE, '').trim();
      if (isGenericOrInvalidEdgeCases(inner, problem.constraints)) continue;
    } else if (/^🧪\s*Extreme Stress Test Case:/i.test(trimmed)) {
      const inner = trimmed.replace(INJECTED_HINT_PREFIX_RE, '').trim();
      if (isGenericOrContradictoryExtremeCase(inner, problem.constraints)) continue;
    } else if (/^⏱️\s*Target Optimal Complexity:/i.test(trimmed)) {
      // Never repeat unverified "Optimal Complexity" badges as hints on beginner/TCS problems
      const hasVerifiedApproach = Boolean(problem.metadata?.complexity_verified || problem.text_solution?.trim());
      if (!hasVerifiedApproach) continue;
    } else if (isGenericAssumption(trimmed) || isGenericOrInvalidEdgeCases(trimmed, problem.constraints)) {
      continue;
    }

    valid.push(trimmed);
  }

  return valid;
}

/**
 * Returns ONLY verified, problem-specific metadata sections suitable for display.
 * Unverified complexity badges, generic templates, and contradictory stress cases are omitted.
 */
export function sanitizeProblemMetadataForDisplay(problem: ProblemContentInput): SanitizedProblemDisplayContent {
  const meta = problem.metadata || {};
  const isTcsSeeded =
    meta.source === 'TCS' || Boolean(problem.external_problem_id && problem.external_problem_id.startsWith('tcs-'));

  const edgeCases =
    typeof meta.edge_cases === 'string' && !isGenericOrInvalidEdgeCases(meta.edge_cases, problem.constraints)
      ? meta.edge_cases.trim()
      : undefined;

  const extremeTestCase =
    typeof meta.extreme_test_case === 'string' &&
    !isGenericOrContradictoryExtremeCase(meta.extreme_test_case, problem.constraints)
      ? meta.extreme_test_case.trim()
      : undefined;

  const assumptions =
    typeof meta.assumptions === 'string' && !isGenericAssumption(meta.assumptions)
      ? meta.assumptions.trim()
      : undefined;

  // Complexity is shown ONLY when backed by an explicit verification flag or a real text solution.
  // Unverified boilerplate "Optimal Time" stamps on seeded beginner sheets are hidden.
  const complexitySupported =
    meta.complexity_verified === true || (!isTcsSeeded && Boolean(problem.text_solution?.trim()));

  const timeComplexity =
    complexitySupported && typeof meta.optimal_worst_case_time === 'string' && meta.optimal_worst_case_time.trim()
      ? meta.optimal_worst_case_time.trim()
      : undefined;

  const auxiliarySpace =
    complexitySupported && typeof meta.optimal_auxiliary_space === 'string' && meta.optimal_auxiliary_space.trim()
      ? meta.optimal_auxiliary_space.trim()
      : undefined;

  const complexityNote =
    complexitySupported && typeof meta.complexity_note === 'string' && meta.complexity_note.trim()
      ? meta.complexity_note.trim()
      : undefined;

  const hints = getValidProblemHints(problem);

  return {
    edgeCases,
    extremeTestCase,
    assumptions,
    timeComplexity,
    auxiliarySpace,
    complexityNote,
    hasAnyVerifiedSection: Boolean(edgeCases || extremeTestCase || assumptions || timeComplexity || auxiliarySpace),
    hints,
  };
}

