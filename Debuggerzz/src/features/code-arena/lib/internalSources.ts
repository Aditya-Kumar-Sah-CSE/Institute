import type { SupabaseClient } from '@supabase/supabase-js';
import { getMcqLanguageForMode, parseMcqProblem, type McqSelectionMode } from './mcq';

export type InternalSourceKind = 'ALL' | 'SHEET' | 'COURSE';
export type InternalItemTypeFilter = 'ALL' | 'CODING' | 'MCQ';
export type InternalDifficultyFilter = 'ALL' | 'EASY' | 'MEDIUM' | 'HARD';

export interface InternalCatalogSheet {
  id: string;
  slug: string | null;
  title: string;
  sheetType: string;
  itemCount: number | null;
  description?: string | null;
}

export interface InternalCatalogCourse {
  id: string;
  title: string;
  difficulty?: string | null;
  mcqCount: number;
  description?: string | null;
}

export interface NormalizedTestCaseSeed {
  input: string;
  expected_output: string;
  is_hidden: boolean;
  sample_name?: string | null;
  order_index: number;
}

export interface NormalizedInternalCandidate {
  key: string;
  origin:
    | 'coding_problems'
    | 'course_mcqs'
    | 'coding_sheet_aptitude_questions'
    | 'coding_sheet_tcs_questions'
    | 'coding_sheet_tcs_drills'
    | 'coding_sheet_sql_questions'
    | 'coding_sheet_roadmap_problems';
  problemId: string | null;
  externalKey: string | null;
  title: string;
  description: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  itemType: 'CODING' | 'MCQ';
  selectionMode?: McqSelectionMode;
  options?: [string, string, string, string];
  correctIndices?: number[];
  explanation?: string | null;
  constraints?: string | null;
  inputFormat?: string | null;
  outputFormat?: string | null;
  tags: string[];
  subtitle?: string | null;
  defaultPoints: number;
  testCases?: NormalizedTestCaseSeed[];
}

export interface BattleProblemPayload {
  id: string;
  externalKey?: string | null;
  title: string;
  platform: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  tags: string[];
  points: number;
  sampleCount: number;
  hasStatement: boolean;
  hasConstraints: boolean;
}

export function normalizeInternalDifficulty(raw: unknown): 'EASY' | 'MEDIUM' | 'HARD' {
  const value = String(raw || '').trim().toUpperCase();
  if (value === 'HARD' || value === 'ADVANCE' || value === 'ADVANCED') return 'HARD';
  if (value === 'EASY' || value === 'BASIC') return 'EASY';
  return 'MEDIUM';
}

export function extractFourMcqOptions(row: any): [string, string, string, string] | null {
  if (!row || typeof row !== 'object') return null;

  let rawList: unknown[] | null = null;

  if (Array.isArray(row.options)) {
    rawList = row.options;
  } else if (row.options && typeof row.options === 'object') {
    const opts = row.options;
    rawList = [
      opts.A ?? opts.a ?? opts['0'],
      opts.B ?? opts.b ?? opts['1'],
      opts.C ?? opts.c ?? opts['2'],
      opts.D ?? opts.d ?? opts['3'],
    ];
  } else if (
    row.option_a !== undefined ||
    row.option_b !== undefined ||
    row.option_c !== undefined ||
    row.option_d !== undefined
  ) {
    rawList = [row.option_a, row.option_b, row.option_c, row.option_d];
  }

  if (!rawList || rawList.length < 4) return null;
  const cleaned = rawList.slice(0, 4).map((v) => String(v ?? '').trim());
  if (cleaned.some((v) => v.length === 0)) return null;
  return [cleaned[0], cleaned[1], cleaned[2], cleaned[3]];
}

const LETTER_TO_INDEX: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };

export function parseMcqCorrectIndices(
  rawCorrect: unknown
): { selectionMode: McqSelectionMode; correctIndices: number[] } | null {
  const rawStr = String(rawCorrect ?? '').trim();
  if (!rawStr) return null;

  const cleaned = rawStr.replace(/^option\s+/i, '').trim();
  const indices = new Set<number>();

  // Case 1: delimited tokens e.g. "A", "A,C", "A, C", "B / D", "1,3"
  const tokens = cleaned
    .split(/[,;/\s&+|]+/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);

  if (tokens.length > 1) {
    for (const tok of tokens) {
      if (tok in LETTER_TO_INDEX) {
        indices.add(LETTER_TO_INDEX[tok]);
      } else if (/^[1-4]$/.test(tok)) {
        indices.add(Number(tok) - 1);
      }
    }
  } else if (tokens.length === 1) {
    const single = tokens[0];
    if (single in LETTER_TO_INDEX) {
      indices.add(LETTER_TO_INDEX[single]);
    } else if (/^[1-4]$/.test(single)) {
      indices.add(Number(single) - 1);
    } else if (/^[A-D]{1,4}$/.test(single)) {
      for (const ch of single) {
        indices.add(LETTER_TO_INDEX[ch]);
      }
    }
  }

  if (indices.size === 0) return null;
  const sorted = Array.from(indices).sort((a, b) => a - b);
  return {
    selectionMode: sorted.length > 1 ? 'multiple' : 'single',
    correctIndices: sorted,
  };
}

export function createMcqConstraintsPayload(
  selectionMode: McqSelectionMode,
  options: [string, string, string, string]
): string {
  return JSON.stringify({
    kind: 'MCQ',
    selectionMode,
    options,
  });
}

export function buildMcqTestCaseSeeds(
  selectionMode: McqSelectionMode,
  options: [string, string, string, string],
  correctIndices: number[]
): NormalizedTestCaseSeed[] {
  return [
    {
      input: JSON.stringify({ selectionMode, options }),
      expected_output: 'MCQ_OPTIONS',
      is_hidden: false,
      sample_name: '__MCQ_OPTIONS__',
      order_index: 0,
    },
    {
      input: selectionMode,
      expected_output: JSON.stringify({ selectionMode, correctIndices }),
      is_hidden: true,
      sample_name: '__MCQ_ANSWER_KEY__',
      order_index: 1,
    },
  ];
}

export function buildBattleProblemSlug(title: string, externalKey?: string | null): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 72);
  const keyHash = externalKey
    ? externalKey.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(-24)
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return `${base || 'battle-item'}-${keyHash}`;
}

export function shuffleAndTake<T>(items: T[], count: number): T[] {
  if (!Array.isArray(items) || items.length === 0 || count <= 0) return [];
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}

export function filterInternalCandidates(
  candidates: NormalizedInternalCandidate[],
  opts: {
    difficulty?: InternalDifficultyFilter;
    itemType?: InternalItemTypeFilter;
    q?: string;
    excludedIdsOrKeys?: Set<string>;
  }
): NormalizedInternalCandidate[] {
  const diff = opts.difficulty && opts.difficulty !== 'ALL' ? opts.difficulty : null;
  const itemType = opts.itemType && opts.itemType !== 'ALL' ? opts.itemType : null;
  const needle = (opts.q || '').trim().toLowerCase();
  const excluded = opts.excludedIdsOrKeys;

  return candidates.filter((item) => {
    if (excluded) {
      if (item.problemId && excluded.has(item.problemId)) return false;
      if (item.externalKey && excluded.has(item.externalKey)) return false;
      if (excluded.has(item.key)) return false;
    }
    if (diff && item.difficulty !== diff) return false;
    if (itemType && item.itemType !== itemType) return false;
    if (needle) {
      const haystack = `${item.title} ${item.subtitle || ''} ${item.tags.join(' ')} ${item.description}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
}

export function toBattleProblemPayload(problemRow: any): BattleProblemPayload {
  const isMcq =
    Boolean(parseMcqProblem(problemRow)) ||
    (Array.isArray(problemRow.supported_languages) &&
      (problemRow.supported_languages.includes('mcq_single') ||
        problemRow.supported_languages.includes('mcq_multi')));

  const mcqModeLabel =
    Array.isArray(problemRow.supported_languages) && problemRow.supported_languages.includes('mcq_multi')
      ? 'MCQ (Multi)'
      : 'MCQ (Single)';

  return {
    id: problemRow.id,
    externalKey: problemRow.external_problem_id || null,
    title: problemRow.title,
    platform: isMcq ? mcqModeLabel : problemRow.source_type || 'INTERNAL',
    difficulty: normalizeInternalDifficulty(problemRow.difficulty),
    tags: Array.isArray(problemRow.tags) ? problemRow.tags : [],
    points: isMcq ? 50 : 100,
    sampleCount: 1,
    hasStatement: Boolean(problemRow.description),
    hasConstraints: Boolean(problemRow.constraints),
  };
}

function summarizePromptTitle(rawPrompt: string, fallbackPrefix: string): string {
  const collapsed = String(rawPrompt || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return fallbackPrefix;
  if (collapsed.length <= 84) return collapsed;
  return `${collapsed.slice(0, 81).trimEnd()}...`;
}

export function normalizeCourseMcqCandidate(row: any, courseTitle?: string): NormalizedInternalCandidate | null {
  const options = extractFourMcqOptions(row);
  const parsed = parseMcqCorrectIndices(row.correct_option);
  const prompt = String(row.question_text || '').trim();
  if (!options || !parsed || !prompt) return null;

  const externalKey = `course_mcq:${row.id}`;
  const category = row.category ? String(row.category).trim() : null;
  const tags = Array.from(
    new Set(
      [
        'mcq',
        'course-mcq',
        parsed.selectionMode === 'multiple' ? 'multi-correct' : 'single-correct',
        courseTitle ? courseTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') : '',
        category ? category.toLowerCase().replace(/[^a-z0-9]+/g, '-') : '',
      ].filter(Boolean)
    )
  );

  return {
    key: externalKey,
    origin: 'course_mcqs',
    problemId: null,
    externalKey,
    title: summarizePromptTitle(prompt, courseTitle ? `${courseTitle} MCQ` : 'Course MCQ'),
    description: prompt,
    difficulty: normalizeInternalDifficulty(row.difficulty),
    itemType: 'MCQ',
    selectionMode: parsed.selectionMode,
    options,
    correctIndices: parsed.correctIndices,
    explanation: row.explanation ? String(row.explanation).trim() : null,
    constraints: createMcqConstraintsPayload(parsed.selectionMode, options),
    tags,
    subtitle: [courseTitle, category].filter(Boolean).join(' • ') || 'Course MCQ',
    defaultPoints: 50,
    testCases: buildMcqTestCaseSeeds(parsed.selectionMode, options, parsed.correctIndices),
  };
}

export function normalizeAptitudeCandidate(row: any, sheetTitle?: string): NormalizedInternalCandidate | null {
  const options = extractFourMcqOptions(row);
  const parsed = parseMcqCorrectIndices(row.correct_option);
  const prompt = String(row.question || '').trim();
  if (!options || !parsed || !prompt) return null;

  const externalKey = `apt:${row.id}`;
  const subtitle = [row.category, row.chapter_title || row.section].filter(Boolean).join(' • ');
  return {
    key: externalKey,
    origin: 'coding_sheet_aptitude_questions',
    problemId: null,
    externalKey,
    title: row.question_number
      ? `Q${row.question_number}: ${summarizePromptTitle(prompt, 'Aptitude Question')}`
      : summarizePromptTitle(prompt, 'Aptitude Question'),
    description: prompt,
    difficulty: normalizeInternalDifficulty(row.difficulty || row.level_label),
    itemType: 'MCQ',
    selectionMode: parsed.selectionMode,
    options,
    correctIndices: parsed.correctIndices,
    explanation: row.explanation ? String(row.explanation).trim() : null,
    constraints: createMcqConstraintsPayload(parsed.selectionMode, options),
    tags: Array.from(
      new Set(
        ['mcq', 'aptitude', parsed.selectionMode === 'multiple' ? 'multi-correct' : 'single-correct', sheetTitle ? 'sheet' : ''].filter(
          Boolean
        )
      )
    ),
    subtitle: subtitle || sheetTitle || 'Aptitude MCQ',
    defaultPoints: 50,
    testCases: buildMcqTestCaseSeeds(parsed.selectionMode, options, parsed.correctIndices),
  };
}

export function normalizeTcsQuestionCandidate(row: any, sheetTitle?: string): NormalizedInternalCandidate | null {
  const options = extractFourMcqOptions(row);
  const parsed = parseMcqCorrectIndices(row.correct_option);
  const prompt = String(row.question || '').trim();
  if (!options || !parsed || !prompt) return null;

  const externalKey = `tcs_mcq:${row.id}`;
  const subtitle = [row.category, row.chapter_title || row.section].filter(Boolean).join(' • ');
  return {
    key: externalKey,
    origin: 'coding_sheet_tcs_questions',
    problemId: null,
    externalKey,
    title: row.question_number
      ? `TCS Q${row.question_number}: ${summarizePromptTitle(prompt, 'TCS MCQ')}`
      : summarizePromptTitle(prompt, 'TCS MCQ'),
    description: prompt,
    difficulty: normalizeInternalDifficulty(row.difficulty || row.level_label),
    itemType: 'MCQ',
    selectionMode: parsed.selectionMode,
    options,
    correctIndices: parsed.correctIndices,
    explanation: row.explanation ? String(row.explanation).trim() : null,
    constraints: createMcqConstraintsPayload(parsed.selectionMode, options),
    tags: ['mcq', 'tcs-nqt', parsed.selectionMode === 'multiple' ? 'multi-correct' : 'single-correct'],
    subtitle: subtitle || sheetTitle || 'TCS NQT MCQ',
    defaultPoints: 50,
    testCases: buildMcqTestCaseSeeds(parsed.selectionMode, options, parsed.correctIndices),
  };
}

export function normalizeTcsDrillCandidate(row: any, sheetTitle?: string): NormalizedInternalCandidate | null {
  if (String(row.drill_type || '').toUpperCase() !== 'CODING') return null;
  const prompt = String(row.prompt || '').trim();
  const title = String(row.title || '').trim();
  if (!prompt || !title) return null;

  const externalKey = `tcs_drill:${row.id}`;
  const sampleInput = String(row.sample_input ?? '').trim();
  const sampleOutput = String(row.sample_output ?? '').trim();

  const testCases: NormalizedTestCaseSeed[] =
    sampleOutput.length > 0
      ? [
          {
            input: sampleInput,
            expected_output: sampleOutput,
            is_hidden: false,
            sample_name: 'Sample 1',
            order_index: 0,
          },
        ]
      : [];

  return {
    key: externalKey,
    origin: 'coding_sheet_tcs_drills',
    problemId: null,
    externalKey,
    title,
    description: prompt,
    difficulty: normalizeInternalDifficulty(row.difficulty),
    itemType: 'CODING',
    constraints: row.hint ? `Hint: ${String(row.hint).trim()}` : null,
    explanation: row.solution_text ? String(row.solution_text).trim() : null,
    tags: ['tcs-nqt', 'coding'],
    subtitle: [row.drill_code, sheetTitle || 'TCS Coding'].filter(Boolean).join(' • '),
    defaultPoints: 100,
    testCases,
  };
}

export function normalizeSqlMcqCandidate(row: any, sheetTitle?: string): NormalizedInternalCandidate | null {
  if (String(row.type || '').toUpperCase() !== 'MCQ') return null;
  const options = extractFourMcqOptions(row);
  const parsed = parseMcqCorrectIndices(row.correct_option);
  const prompt = String(row.question || '').trim();
  if (!options || !parsed || !prompt) return null;

  const externalKey = `sql_mcq:${row.id}`;
  const explanationParts = Array.isArray(row.explanation_points)
    ? row.explanation_points.map((x: unknown) => String(x)).filter(Boolean).join('\n')
    : null;

  return {
    key: externalKey,
    origin: 'coding_sheet_sql_questions',
    problemId: null,
    externalKey,
    title: row.question_number
      ? `SQL Q${row.question_number}: ${summarizePromptTitle(prompt, 'SQL MCQ')}`
      : summarizePromptTitle(prompt, 'SQL MCQ'),
    description: prompt,
    difficulty: normalizeInternalDifficulty(row.difficulty),
    itemType: 'MCQ',
    selectionMode: parsed.selectionMode,
    options,
    correctIndices: parsed.correctIndices,
    explanation: explanationParts || (row.solution_sql ? String(row.solution_sql).trim() : null),
    constraints: createMcqConstraintsPayload(parsed.selectionMode, options),
    tags: ['mcq', 'sql', parsed.selectionMode === 'multiple' ? 'multi-correct' : 'single-correct'],
    subtitle: [row.section, sheetTitle || 'SQL MCQ'].filter(Boolean).join(' • '),
    defaultPoints: 50,
    testCases: buildMcqTestCaseSeeds(parsed.selectionMode, options, parsed.correctIndices),
  };
}

export function normalizeRoadmapCandidate(row: any, sheetTitle?: string): NormalizedInternalCandidate | null {
  const title = String(row.title || '').trim();
  const description = String(row.problem_statement || row.description || '').trim();
  if (!title || !description) return null;

  const externalKey = `roadmap:${row.id}`;
  const rawConstraints = Array.isArray(row.constraints)
    ? row.constraints.map((c: unknown) => String(c).trim()).filter(Boolean).join('\n')
    : typeof row.constraints === 'string'
    ? row.constraints.trim()
    : '';

  const rawCases = Array.isArray(row.test_cases) ? row.test_cases : [];
  const testCases: NormalizedTestCaseSeed[] = rawCases
    .map((tc: any, idx: number) => ({
      input: String(tc?.input ?? ''),
      expected_output: String(tc?.expected_output ?? tc?.expectedOutput ?? tc?.output ?? ''),
      is_hidden: idx >= 2,
      sample_name: `Sample ${idx + 1}`,
      order_index: idx,
    }))
    .filter((tc: NormalizedTestCaseSeed) => tc.expected_output.length > 0 || tc.input.length > 0);

  return {
    key: externalKey,
    origin: 'coding_sheet_roadmap_problems',
    problemId: null,
    externalKey,
    title: row.problem_code ? `${row.problem_code}: ${title}` : title,
    description,
    difficulty: normalizeInternalDifficulty(row.difficulty),
    itemType: 'CODING',
    constraints: rawConstraints || null,
    explanation: row.explanation ? String(row.explanation).trim() : null,
    tags: Array.from(new Set(['roadmap', row.topic ? String(row.topic).toLowerCase() : 'dsa'].filter(Boolean))),
    subtitle: [row.topic, row.batch_name || sheetTitle].filter(Boolean).join(' • '),
    defaultPoints: 100,
    testCases,
  };
}

export function normalizeCodingProblemCandidate(row: any): NormalizedInternalCandidate {
  const isMcq =
    Boolean(parseMcqProblem(row)) ||
    (Array.isArray(row.supported_languages) &&
      (row.supported_languages.includes('mcq_single') || row.supported_languages.includes('mcq_multi')));

  const selectionMode: McqSelectionMode | undefined = isMcq
    ? Array.isArray(row.supported_languages) && row.supported_languages.includes('mcq_multi')
      ? 'multiple'
      : 'single'
    : undefined;

  return {
    key: `cp:${row.id}`,
    origin: 'coding_problems',
    problemId: row.id,
    externalKey: row.external_problem_id || null,
    title: row.title,
    description: row.description || '',
    difficulty: normalizeInternalDifficulty(row.difficulty),
    itemType: isMcq ? 'MCQ' : 'CODING',
    selectionMode,
    tags: Array.isArray(row.tags) ? row.tags : [],
    subtitle: isMcq
      ? selectionMode === 'multiple'
        ? 'MCQ (Multi)'
        : 'MCQ (Single)'
      : row.source_type || 'INTERNAL',
    defaultPoints: isMcq ? 50 : 100,
  };
}

function isRlsOrPermissionError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === '42501' || msg.includes('row-level security') || msg.includes('permission denied');
}

function isInvalidKeyError(err: any): boolean {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('invalid api key') || msg.includes('jwt');
}

export async function insertProblemWithTestCasesSafely(params: {
  supabase: SupabaseClient<any, any, any>;
  getAdminClient: () => Promise<SupabaseClient<any, any, any> | null>;
  isInstructor: boolean;
  userId: string;
  problemPayload: Record<string, any>;
  testCaseRows: NormalizedTestCaseSeed[];
  existingExternalKey?: string | null;
}): Promise<{ problem: any | null; error?: string; status?: number }> {
  const { supabase, getAdminClient, isInstructor, userId, problemPayload, testCaseRows, existingExternalKey } = params;

  const findExistingByExternalKey = async (client: SupabaseClient<any, any, any>) => {
    if (!existingExternalKey) return null;
    const { data } = await client
      .from('coding_problems')
      .select('*')
      .eq('external_platform', 'INTERNAL')
      .eq('external_problem_id', existingExternalKey)
      .maybeSingle();
    return data || null;
  };

  if (existingExternalKey) {
    const existingViaUser = await findExistingByExternalKey(supabase);
    if (existingViaUser) {
      if (!existingViaUser.is_published && isInstructor) {
        await supabase.from('coding_problems').update({ is_published: true }).eq('id', existingViaUser.id);
      }
      return { problem: { ...existingViaUser, is_published: true } };
    }
  }

  const attemptInsertWithClient = async (client: SupabaseClient<any, any, any>) => {
    const { data: createdProblem, error: problemErr } = await client
      .from('coding_problems')
      .insert({
        ...problemPayload,
        created_by: userId,
      })
      .select()
      .single();

    if (problemErr || !createdProblem) {
      if (problemErr?.code === '23505' && existingExternalKey) {
        const raceWinner = await findExistingByExternalKey(client);
        if (raceWinner) return { problem: raceWinner };
      }
      return { problem: null, error: problemErr };
    }

    if (testCaseRows.length > 0) {
      const rows = testCaseRows.map((tc, idx) => ({
        problem_id: createdProblem.id,
        input: tc.input,
        expected_output: tc.expected_output,
        is_hidden: Boolean(tc.is_hidden),
        sample_name: tc.sample_name ?? null,
        order_index: typeof tc.order_index === 'number' ? tc.order_index : idx,
      }));
      const { error: tcErr } = await client.from('coding_problem_test_cases').insert(rows);
      if (tcErr) {
        await client.from('coding_problems').delete().eq('id', createdProblem.id);
        return { problem: null, error: tcErr };
      }
    }

    return { problem: createdProblem };
  };

  // Prefer user's authenticated RLS client for instructors so service-role outages or key drift cannot block authoring.
  if (isInstructor) {
    const primaryAttempt = await attemptInsertWithClient(supabase);
    if (primaryAttempt.problem) {
      return { problem: primaryAttempt.problem };
    }
    if (primaryAttempt.error && !isRlsOrPermissionError(primaryAttempt.error)) {
      return {
        problem: null,
        error: primaryAttempt.error?.message || 'Failed to save problem.',
        status: 400,
      };
    }
  }

  // Fallback to adminClient if caller lacks instructor RLS or RLS rejected.
  const adminClient = await getAdminClient();
  if (!adminClient) {
    return {
      problem: null,
      error: 'Unable to persist problem: server admin client is unavailable.',
      status: 500,
    };
  }

  if (existingExternalKey) {
    const existingViaAdmin = await findExistingByExternalKey(adminClient);
    if (existingViaAdmin) {
      if (!existingViaAdmin.is_published) {
        await adminClient.from('coding_problems').update({ is_published: true }).eq('id', existingViaAdmin.id);
      }
      return { problem: { ...existingViaAdmin, is_published: true } };
    }
  }

  const adminAttempt = await attemptInsertWithClient(adminClient);
  if (adminAttempt.problem) {
    return { problem: adminAttempt.problem };
  }

  const rawMsg = adminAttempt.error?.message || 'Failed to save problem.';
  if (isInvalidKeyError(adminAttempt.error)) {
    return {
      problem: null,
      error: 'Database service key is misconfigured on the server (Invalid API key). Please contact administrator.',
      status: 500,
    };
  }
  return { problem: null, error: rawMsg, status: 400 };
}

async function fetchAllPaginated(
  supabase: SupabaseClient<any, any, any>,
  buildQuery: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>,
  pageSize = 1000
): Promise<any[]> {
  const all: any[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery(from, from + pageSize - 1);
    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

export async function fetchInternalCatalog(supabase: SupabaseClient<any, any, any>): Promise<{
  sheets: InternalCatalogSheet[];
  courses: InternalCatalogCourse[];
}> {
  const [sheetsRes, coursesRes, mcqsMetaRes, roadmapCountsRes, aptCountsRes, tcsCountsRes, sqlCountsRes] =
    await Promise.all([
      supabase
        .from('coding_sheets')
        .select('id, slug, title, description, sheet_type, is_public, coding_sheet_problems(count)')
        .order('created_at', { ascending: false }),
      supabase
        .from('courses')
        .select('id, title, description, difficulty, is_published')
        .order('title', { ascending: true }),
      supabase
        .from('course_mcqs')
        .select('course_id')
        .neq('is_active', false),
      supabase.from('coding_sheet_roadmap_problems').select('sheet_id'),
      fetchAllPaginated(supabase, (from, to) =>
        supabase.from('coding_sheet_aptitude_questions').select('sheet_id').range(from, to)
      ),
      fetchAllPaginated(supabase, (from, to) =>
        supabase.from('coding_sheet_tcs_questions').select('sheet_id').range(from, to)
      ),
      supabase.from('coding_sheet_sql_questions').select('sheet_id').eq('type', 'MCQ'),
    ]);

  const countBy = (rows: any[] | null | undefined, col: string) => {
    const map = new Map<string, number>();
    for (const row of rows || []) {
      const id = row?.[col];
      if (id) map.set(id, (map.get(id) || 0) + 1);
    }
    return map;
  };

  const mcqCountByCourse = countBy(mcqsMetaRes.data, 'course_id');
  const roadmapCountBySheet = countBy(roadmapCountsRes.data, 'sheet_id');
  const aptCountBySheet = countBy(aptCountsRes, 'sheet_id');
  const tcsCountBySheet = countBy(tcsCountsRes, 'sheet_id');
  const sqlCountBySheet = countBy(sqlCountsRes.data, 'sheet_id');

  const sheets: InternalCatalogSheet[] = (sheetsRes.data || []).map((s: any) => {
    const st = String(s.sheet_type || 'DSA').toUpperCase();
    let itemCount: number | null = null;
    if (st === 'APTITUDE') itemCount = aptCountBySheet.get(s.id) ?? 0;
    else if (st === 'TCS_PREP') itemCount = tcsCountBySheet.get(s.id) ?? 0;
    else if (st === 'SQL') itemCount = sqlCountBySheet.get(s.id) ?? 0;
    else if (st === 'ROADMAP') itemCount = roadmapCountBySheet.get(s.id) ?? 0;
    else itemCount = s.coding_sheet_problems?.[0]?.count ?? 0;

    return {
      id: s.id,
      slug: s.slug || null,
      title: s.title,
      sheetType: st,
      itemCount,
      description: s.description || null,
    };
  });

  const courses: InternalCatalogCourse[] = (coursesRes.data || [])
    .map((c: any) => ({
      id: c.id,
      title: c.title,
      difficulty: c.difficulty || null,
      mcqCount: mcqCountByCourse.get(c.id) ?? 0,
      description: c.description || null,
    }))
    .filter((c: InternalCatalogCourse) => c.mcqCount > 0);

  return { sheets, courses };
}

export async function fetchCandidatesForSource(
  supabase: SupabaseClient<any, any, any>,
  params: {
    sourceKind: InternalSourceKind;
    sourceId?: string | null;
    userId: string;
  }
): Promise<{
  candidates: NormalizedInternalCandidate[];
  sourceTitle?: string;
  sheetType?: string;
  error?: string;
}> {
  const { sourceKind, sourceId, userId } = params;

  if (sourceKind === 'COURSE') {
    if (!sourceId) {
      // Load all active course MCQs across courses
      const [{ data: courses }, mcqRows] = await Promise.all([
        supabase.from('courses').select('id, title'),
        fetchAllPaginated(supabase, (from, to) =>
          supabase
            .from('course_mcqs')
            .select('id, course_id, question_text, option_a, option_b, option_c, option_d, correct_option, difficulty, category, explanation, display_order')
            .neq('is_active', false)
            .order('display_order', { ascending: true })
            .range(from, to)
        ),
      ]);
      const courseNameMap = new Map<string, string>((courses || []).map((c: any) => [c.id, c.title]));
      const candidates = mcqRows
        .map((row) => normalizeCourseMcqCandidate(row, courseNameMap.get(row.course_id)))
        .filter(Boolean) as NormalizedInternalCandidate[];
      return { candidates, sourceTitle: 'All Courses' };
    }

    const [{ data: course }, mcqRows] = await Promise.all([
      supabase.from('courses').select('id, title').eq('id', sourceId).maybeSingle(),
      fetchAllPaginated(supabase, (from, to) =>
        supabase
          .from('course_mcqs')
          .select('id, course_id, question_text, option_a, option_b, option_c, option_d, correct_option, difficulty, category, explanation, display_order')
          .eq('course_id', sourceId)
          .neq('is_active', false)
          .order('display_order', { ascending: true })
          .range(from, to)
      ),
    ]);

    if (!course) return { candidates: [], error: 'Course not found.' };
    const candidates = mcqRows
      .map((row) => normalizeCourseMcqCandidate(row, course.title))
      .filter(Boolean) as NormalizedInternalCandidate[];
    return { candidates, sourceTitle: course.title };
  }

  if (sourceKind === 'SHEET' && sourceId) {
    const { data: sheet, error: sheetErr } = await supabase
      .from('coding_sheets')
      .select('id, title, sheet_type')
      .eq('id', sourceId)
      .maybeSingle();

    if (sheetErr || !sheet) {
      return { candidates: [], error: sheetErr?.message || 'Coding sheet not found.' };
    }

    const sheetType = String(sheet.sheet_type || 'DSA').toUpperCase();

    if (sheetType === 'APTITUDE') {
      const rows = await fetchAllPaginated(supabase, (from, to) =>
        supabase
          .from('coding_sheet_aptitude_questions')
          .select('id, question_number, category, section, chapter_title, level_label, difficulty, question, options, correct_option, explanation')
          .eq('sheet_id', sheet.id)
          .order('question_number', { ascending: true })
          .range(from, to)
      );
      return {
        candidates: rows.map((r) => normalizeAptitudeCandidate(r, sheet.title)).filter(Boolean) as NormalizedInternalCandidate[],
        sourceTitle: sheet.title,
        sheetType,
      };
    }

    if (sheetType === 'TCS_PREP') {
      const [mcqRows, drillRes] = await Promise.all([
        fetchAllPaginated(supabase, (from, to) =>
          supabase
            .from('coding_sheet_tcs_questions')
            .select('id, question_number, category, section, chapter_title, level_label, difficulty, question, options, correct_option, explanation')
            .eq('sheet_id', sheet.id)
            .order('question_number', { ascending: true })
            .range(from, to)
        ),
        supabase
          .from('coding_sheet_tcs_drills')
          .select('id, drill_code, drill_type, order_index, title, difficulty, prompt, sample_input, sample_output, hint, solution_text')
          .eq('sheet_id', sheet.id)
          .eq('drill_type', 'CODING')
          .order('order_index', { ascending: true }),
      ]);

      const codingDrills = (drillRes.data || [])
        .map((r: any) => normalizeTcsDrillCandidate(r, sheet.title))
        .filter(Boolean) as NormalizedInternalCandidate[];
      const mcqs = mcqRows
        .map((r) => normalizeTcsQuestionCandidate(r, sheet.title))
        .filter(Boolean) as NormalizedInternalCandidate[];

      return {
        candidates: [...codingDrills, ...mcqs],
        sourceTitle: sheet.title,
        sheetType,
      };
    }

    if (sheetType === 'SQL') {
      const rows = await fetchAllPaginated(supabase, (from, to) =>
        supabase
          .from('coding_sheet_sql_questions')
          .select('id, question_number, type, section, difficulty, question, options, correct_option, solution_sql, explanation_points')
          .eq('sheet_id', sheet.id)
          .eq('type', 'MCQ')
          .order('question_number', { ascending: true })
          .range(from, to)
      );
      return {
        candidates: rows.map((r) => normalizeSqlMcqCandidate(r, sheet.title)).filter(Boolean) as NormalizedInternalCandidate[],
        sourceTitle: sheet.title,
        sheetType,
      };
    }

    if (sheetType === 'ROADMAP') {
      const rows = await fetchAllPaginated(supabase, (from, to) =>
        supabase
          .from('coding_sheet_roadmap_problems')
          .select('id, problem_code, order_index, batch_name, topic, title, difficulty, problem_statement, description, constraints, test_cases, explanation')
          .eq('sheet_id', sheet.id)
          .order('order_index', { ascending: true })
          .range(from, to)
      );
      return {
        candidates: rows.map((r) => normalizeRoadmapCandidate(r, sheet.title)).filter(Boolean) as NormalizedInternalCandidate[],
        sourceTitle: sheet.title,
        sheetType,
      };
    }

    // Standard DSA Coding Sheet: linked coding_problems
    const { data: linkedRows, error: linkErr } = await supabase
      .from('coding_sheet_problems')
      .select(
        'order_index, coding_problems(id, title, slug, difficulty, tags, description, constraints, source_type, external_platform, external_problem_id, supported_languages, created_by, is_published)'
      )
      .eq('sheet_id', sheet.id)
      .order('order_index', { ascending: true });

    if (linkErr) {
      return { candidates: [], error: linkErr.message };
    }

    const candidates = (linkedRows || [])
      .map((row: any) => row.coding_problems)
      .filter((p: any) => p && (p.is_published || p.created_by === userId))
      .map((p: any) => normalizeCodingProblemCandidate(p));

    return { candidates, sourceTitle: sheet.title, sheetType };
  }

  // Default: ALL published or instructor-owned coding_problems
  const rows = await fetchAllPaginated(supabase, (from, to) =>
    supabase
      .from('coding_problems')
      .select(
        'id, title, slug, difficulty, tags, description, constraints, source_type, external_platform, external_problem_id, supported_languages, created_by, is_published'
      )
      .or(`created_by.eq.${userId},is_published.eq.true`)
      .order('created_at', { ascending: false })
      .range(from, to)
  );

  return {
    candidates: rows.map((r) => normalizeCodingProblemCandidate(r)),
    sourceTitle: 'All Internal Problems',
  };
}

export async function materializeCandidateToBattleProblem(params: {
  candidate: NormalizedInternalCandidate;
  supabase: SupabaseClient<any, any, any>;
  getAdminClient: () => Promise<SupabaseClient<any, any, any> | null>;
  isInstructor: boolean;
  userId: string;
}): Promise<{ problem: BattleProblemPayload | null; error?: string }> {
  const { candidate, supabase, getAdminClient, isInstructor, userId } = params;

  if (candidate.origin === 'coding_problems' && candidate.problemId) {
    // Already exists in coding_problems; ensure it's published so battle participants can read & submit under RLS
    const { data: existing } = await supabase
      .from('coding_problems')
      .select('id, title, difficulty, tags, description, constraints, source_type, supported_languages, is_published, created_by')
      .eq('id', candidate.problemId)
      .maybeSingle();

    if (!existing) {
      return { problem: null, error: `Problem "${candidate.title}" is no longer accessible.` };
    }

    if (!existing.is_published) {
      const { error: pubErr } = await supabase.from('coding_problems').update({ is_published: true }).eq('id', existing.id);
      if (pubErr) {
        const adminClient = await getAdminClient();
        if (adminClient) {
          await adminClient.from('coding_problems').update({ is_published: true }).eq('id', existing.id);
        }
      }
    }

    return { problem: toBattleProblemPayload(existing) };
  }

  const supportedLanguages =
    candidate.itemType === 'MCQ'
      ? [getMcqLanguageForMode(candidate.selectionMode || 'single')]
      : ['cpp17', 'c', 'java', 'python', 'javascript'];

  const slug = buildBattleProblemSlug(candidate.title, candidate.externalKey);

  const { problem, error } = await insertProblemWithTestCasesSafely({
    supabase,
    getAdminClient,
    isInstructor,
    userId,
    existingExternalKey: candidate.externalKey,
    problemPayload: {
      title: candidate.title,
      slug,
      description: candidate.description,
      difficulty: candidate.difficulty,
      tags: candidate.tags,
      constraints: candidate.constraints ?? null,
      explanation: candidate.explanation ?? null,
      supported_languages: supportedLanguages,
      source_type: 'INTERNAL',
      external_platform: 'INTERNAL',
      external_problem_id: candidate.externalKey,
      is_published: true,
    },
    testCaseRows: candidate.testCases || [],
  });

  if (!problem) {
    return { problem: null, error: error || `Could not materialize "${candidate.title}".` };
  }

  return { problem: toBattleProblemPayload(problem) };
}
