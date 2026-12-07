export const MCQ_LANGUAGES = ['mcq_single', 'mcq_multi'] as const;
export type McqLanguage = (typeof MCQ_LANGUAGES)[number];
export type McqSelectionMode = 'single' | 'multiple';

export const MCQ_OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
export const MCQ_OPTION_COUNT = 4;

export interface McqProblemConfig {
  kind: 'MCQ';
  selectionMode: McqSelectionMode;
  options: [string, string, string, string];
}

export interface McqAnswerKey {
  selectionMode: McqSelectionMode;
  correctIndices: number[];
}

export interface McqGradeResult {
  valid: boolean;
  error?: string;
  status: 'ACCEPTED' | 'WRONG_ANSWER';
  passedTests: number;
  totalTests: number;
  selectedIndices: number[];
}

export function isMcqLanguage(lang?: string | null): lang is McqLanguage {
  return lang === 'mcq_single' || lang === 'mcq_multi';
}

export function getMcqLanguageForMode(mode: McqSelectionMode): McqLanguage {
  return mode === 'multiple' ? 'mcq_multi' : 'mcq_single';
}

function normalizeFourOptions(raw: unknown): [string, string, string, string] | null {
  if (!Array.isArray(raw) || raw.length !== MCQ_OPTION_COUNT) return null;
  const cleaned = raw.map((opt) => (typeof opt === 'string' ? opt.trim() : String(opt ?? '').trim()));
  if (cleaned.some((opt) => opt.length === 0)) return null;
  return [cleaned[0], cleaned[1], cleaned[2], cleaned[3]];
}

export function parseMcqProblem(problem: any): McqProblemConfig | null {
  if (!problem) return null;

  const langs: string[] = Array.isArray(problem.supported_languages) ? problem.supported_languages : [];
  const hasMcqLang = langs.some((l) => isMcqLanguage(l));

  // Try structured constraints JSON first
  if (typeof problem.constraints === 'string' && problem.constraints.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(problem.constraints);
      if (parsed?.kind === 'MCQ') {
        const options = normalizeFourOptions(parsed.options);
        if (options) {
          const selectionMode: McqSelectionMode =
            parsed.selectionMode === 'multiple' || langs.includes('mcq_multi') ? 'multiple' : 'single';
          return { kind: 'MCQ', selectionMode, options };
        }
      }
    } catch {
      // Ignore malformed JSON constraints on regular coding problems
    }
  }

  // Fallback to public __MCQ_OPTIONS__ sample test case if attached
  const samples = Array.isArray(problem.samples)
    ? problem.samples
    : Array.isArray(problem.examples)
    ? problem.examples
    : [];
  const sampleRow = samples.find((s: any) => s?.sample_name === '__MCQ_OPTIONS__' || s?.explanation === '__MCQ_OPTIONS__');
  if (sampleRow && typeof sampleRow.input === 'string') {
    try {
      const parsed = JSON.parse(sampleRow.input);
      const options = normalizeFourOptions(parsed?.options);
      if (options) {
        const selectionMode: McqSelectionMode =
          parsed?.selectionMode === 'multiple' || langs.includes('mcq_multi') ? 'multiple' : 'single';
        return { kind: 'MCQ', selectionMode, options };
      }
    } catch {
      // Fall through
    }
  }

  if (hasMcqLang) {
    return null;
  }

  return null;
}

export function isMcqProblem(problem: any): boolean {
  return parseMcqProblem(problem) !== null;
}

export function normalizeIndices(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const unique = new Set<number>();
  for (const item of raw) {
    const idx = typeof item === 'number' ? item : Number(item);
    if (!Number.isInteger(idx) || idx < 0 || idx >= MCQ_OPTION_COUNT) {
      return null;
    }
    unique.add(idx);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function validateMcqAuthoringInput(input: {
  title?: string;
  description?: string;
  difficulty?: string;
  selectionMode?: string;
  options?: unknown;
  correctIndices?: unknown;
}): {
  valid: boolean;
  error?: string;
  title: string;
  description: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  selectionMode: McqSelectionMode;
  options: [string, string, string, string];
  correctIndices: number[];
} {
  const description = String(input.description || '').trim();
  if (!description) {
    return {
      valid: false,
      error: 'Question prompt is required.',
      title: '',
      description: '',
      difficulty: 'EASY',
      selectionMode: 'single',
      options: ['', '', '', ''],
      correctIndices: [],
    };
  }

  const rawTitle = String(input.title || '').trim();
  const title = rawTitle || description.replace(/\s+/g, ' ').slice(0, 72);

  const rawDiff = String(input.difficulty || 'EASY').toUpperCase();
  const difficulty: 'EASY' | 'MEDIUM' | 'HARD' =
    rawDiff === 'HARD' ? 'HARD' : rawDiff === 'MEDIUM' ? 'MEDIUM' : 'EASY';

  const selectionMode: McqSelectionMode = input.selectionMode === 'multiple' ? 'multiple' : 'single';
  const options = normalizeFourOptions(input.options);
  if (!options) {
    return {
      valid: false,
      error: 'Exactly 4 non-empty options are required.',
      title,
      description,
      difficulty,
      selectionMode,
      options: ['', '', '', ''],
      correctIndices: [],
    };
  }

  const correctIndices = normalizeIndices(input.correctIndices);
  if (!correctIndices || correctIndices.length === 0) {
    return {
      valid: false,
      error: 'Please mark at least one correct option.',
      title,
      description,
      difficulty,
      selectionMode,
      options,
      correctIndices: [],
    };
  }

  if (selectionMode === 'single' && correctIndices.length !== 1) {
    return {
      valid: false,
      error: 'Single-choice MCQ must have exactly 1 correct option.',
      title,
      description,
      difficulty,
      selectionMode,
      options,
      correctIndices,
    };
  }

  return {
    valid: true,
    title,
    description,
    difficulty,
    selectionMode,
    options,
    correctIndices,
  };
}

export function parseMcqAnswerKeyFromTests(tests: any[] | null | undefined): McqAnswerKey | null {
  if (!Array.isArray(tests) || tests.length === 0) return null;
  const keyRow = tests.find((t: any) => t?.sample_name === '__MCQ_ANSWER_KEY__');
  if (!keyRow) return null;

  try {
    const parsed = JSON.parse(String(keyRow.expected_output || '{}'));
    const correctIndices = normalizeIndices(parsed?.correctIndices);
    if (!correctIndices || correctIndices.length === 0) return null;
    const selectionMode: McqSelectionMode =
      keyRow.input === 'multiple' || parsed?.selectionMode === 'multiple' ? 'multiple' : 'single';
    return { selectionMode, correctIndices };
  } catch {
    return null;
  }
}

export function parseSelectedMcqIndices(sourceCode: string): number[] | null {
  if (!sourceCode || typeof sourceCode !== 'string') return null;
  try {
    const parsed = JSON.parse(sourceCode);
    if (Array.isArray(parsed)) {
      return normalizeIndices(parsed);
    }
    if (parsed && Array.isArray(parsed.selectedIndices)) {
      return normalizeIndices(parsed.selectedIndices);
    }
    return null;
  } catch {
    return null;
  }
}

export function gradeMcqSubmission(args: {
  selectionMode: McqSelectionMode;
  correctIndices: number[];
  sourceCode: string;
}): McqGradeResult {
  const { selectionMode, correctIndices, sourceCode } = args;
  const normalizedCorrect = normalizeIndices(correctIndices) || [];
  if (normalizedCorrect.length === 0) {
    return {
      valid: false,
      error: 'MCQ answer key is misconfigured.',
      status: 'WRONG_ANSWER',
      passedTests: 0,
      totalTests: 1,
      selectedIndices: [],
    };
  }

  const selectedIndices = parseSelectedMcqIndices(sourceCode);
  if (!selectedIndices || selectedIndices.length === 0) {
    return {
      valid: false,
      error: 'Please select at least one option before submitting.',
      status: 'WRONG_ANSWER',
      passedTests: 0,
      totalTests: 1,
      selectedIndices: [],
    };
  }

  if (selectionMode === 'single' && selectedIndices.length !== 1) {
    return {
      valid: false,
      error: 'Single-choice questions accept only 1 option.',
      status: 'WRONG_ANSWER',
      passedTests: 0,
      totalTests: 1,
      selectedIndices,
    };
  }

  const exactMatch =
    selectedIndices.length === normalizedCorrect.length &&
    selectedIndices.every((val, idx) => val === normalizedCorrect[idx]);

  return {
    valid: true,
    status: exactMatch ? 'ACCEPTED' : 'WRONG_ANSWER',
    passedTests: exactMatch ? 1 : 0,
    totalTests: 1,
    selectedIndices,
  };
}

export const MCQ_CODE_LANGUAGES = [
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'sql', label: 'SQL' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'text', label: 'Plain Text' },
] as const;

export type McqCodeLanguage = (typeof MCQ_CODE_LANGUAGES)[number]['value'];

export function formatMcqCodeFence(language: string, code: string): string {
  const safeLang = String(language || 'c').trim().toLowerCase().replace(/[^a-z0-9_+#-]/g, '') || 'text';
  const normalizedCode = code.replace(/\r\n/g, '\n').replace(/^\n+|\s+$/g, '');
  if (!normalizedCode) return '';
  return `\`\`\`${safeLang}\n${normalizedCode}\n\`\`\``;
}

export function buildMcqQuestionWithCode(
  questionPrompt: string,
  codeLanguage: string,
  codeSnippet: string
): string {
  const prompt = questionPrompt.trim();
  const fenced = formatMcqCodeFence(codeLanguage, codeSnippet);
  if (!fenced) return prompt;
  if (prompt.includes(fenced)) return prompt;
  return prompt ? `${prompt}\n\n${fenced}` : fenced;
}

const HTML_ELEMENT_PATTERN =
  /<\/?(?:p|div|span|ul|ol|li|table|thead|tbody|tr|th|td|h[1-6]|pre|code|img|br|hr|strong|em|b|i|u|blockquote|section|article|sub|sup|dl|dt|dd|a)\b[^>]*>/i;

/**
 * Distinguishes rich HTML statements (e.g. Codeforces HTML) from Markdown + fenced code blocks
 * so `<stdio.h>`, `<iostream>`, or `ArrayList<String>` in C/C++/Java MCQs never trigger HTML DOM parsing.
 */
export function isHtmlProblemMarkup(rawContent: string): boolean {
  if (!rawContent) return false;
  if (/(^|\n)\s*```/.test(rawContent)) {
    return false;
  }
  return HTML_ELEMENT_PATTERN.test(rawContent);
}


