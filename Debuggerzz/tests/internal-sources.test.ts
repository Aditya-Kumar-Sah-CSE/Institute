/**
 * tests/internal-sources.test.ts
 * Verifies Coding Sheet & Course MCQ/Coding normalization, difficulty/type filters,
 * Fisher-Yates Random N selection without duplicates, idempotent materialization,
 * and RLS-first authoring (so Invalid API key on service role never breaks instructors).
 *
 * Run with: node --experimental-strip-types --test tests/internal-sources.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import { fileURLToPath } from 'node:url';

type ResolveContext = { parentURL?: string };
type ResolveNext = (specifier: string, context: ResolveContext) => unknown;
const registerHooks = (
  nodeModule as unknown as {
    registerHooks?: (hooks: {
      resolve: (specifier: string, context: ResolveContext, nextResolve: ResolveNext) => unknown;
    }) => void;
  }
).registerHooks;

// Allow Node's native TS runner to resolve extensionless relative TS imports (e.g. './mcq')
registerHooks?.({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z0-9]+$/i.test(specifier) &&
      context.parentURL?.startsWith('file://')
    ) {
      const candidateTs = new URL(`${specifier}.ts`, context.parentURL);
      if (fs.existsSync(fileURLToPath(candidateTs))) {
        return { url: candidateTs.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

import type * as InternalSourcesMod from '../src/features/code-arena/lib/internalSources';
import type * as McqMod from '../src/features/code-arena/lib/mcq';

const {
  extractFourMcqOptions,
  filterInternalCandidates,
  insertProblemWithTestCasesSafely,
  materializeCandidateToBattleProblem,
  normalizeAptitudeCandidate,
  normalizeCourseMcqCandidate,
  normalizeInternalDifficulty,
  normalizeRoadmapCandidate,
  normalizeSqlMcqCandidate,
  normalizeTcsDrillCandidate,
  normalizeTcsQuestionCandidate,
  parseMcqCorrectIndices,
  shuffleAndTake,
} = (await import(
  new URL('../src/features/code-arena/lib/internalSources.ts', import.meta.url).href
)) as typeof InternalSourcesMod;

const { gradeMcqSubmission, parseMcqAnswerKeyFromTests } = (await import(
  new URL('../src/features/code-arena/lib/mcq.ts', import.meta.url).href
)) as typeof McqMod;

function createInMemoryProblemDb(options: {
  rlsErrorOnUserInsert?: boolean;
  failTestCaseInsert?: boolean;
  adminInvalidApiKey?: boolean;
  seedProblems?: any[];
} = {}) {
  const problems: any[] = [...(options.seedProblems || [])];
  const testCases: any[] = [];
  let seq = 1;
  let adminClientCallCount = 0;

  function buildClient(isAdmin: boolean) {
    const invalidKeyErr = isAdmin && options.adminInvalidApiKey
      ? { message: 'Invalid API key', code: 'PGRST301' }
      : null;

    return {
      from(table: string) {
        const filters: Array<(row: any) => boolean> = [];
        let pendingInsert: any = null;
        let pendingUpdate: any = null;
        let isDelete = false;

        const builder: any = {
          select() {
            return builder;
          },
          eq(col: string, val: any) {
            filters.push((row) => row?.[col] === val);
            return builder;
          },
          in(col: string, vals: any[]) {
            const set = new Set(vals);
            filters.push((row) => set.has(row?.[col]));
            return builder;
          },
          insert(payload: any) {
            pendingInsert = payload;
            return builder;
          },
          update(payload: any) {
            pendingUpdate = payload;
            return builder;
          },
          delete() {
            isDelete = true;
            return builder;
          },
          async maybeSingle() {
            if (invalidKeyErr) return { data: null, error: invalidKeyErr };
            const rows = (table === 'coding_problems' ? problems : testCases).filter((r) =>
              filters.every((fn) => fn(r))
            );
            return { data: rows[0] || null, error: null };
          },
          async single() {
            if (invalidKeyErr) return { data: null, error: invalidKeyErr };
            if (table === 'coding_problems' && pendingInsert) {
              if (!isAdmin && options.rlsErrorOnUserInsert) {
                return {
                  data: null,
                  error: {
                    code: '42501',
                    message: 'new row violates row-level security policy for table "coding_problems"',
                  },
                };
              }
              const dup = problems.find(
                (p) =>
                  pendingInsert.external_problem_id &&
                  p.external_platform === pendingInsert.external_platform &&
                  p.external_problem_id === pendingInsert.external_problem_id
              );
              if (dup) {
                return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
              }
              const row = { id: `prob-${seq++}`, ...pendingInsert };
              problems.push(row);
              return { data: row, error: null };
            }
            return { data: null, error: { message: 'Unsupported single query' } };
          },
          then(resolve: (res: any) => void, reject?: (err: any) => void) {
            Promise.resolve()
              .then(() => {
                if (invalidKeyErr) return { data: null, error: invalidKeyErr };
                if (pendingInsert && table === 'coding_problem_test_cases') {
                  if (options.failTestCaseInsert) {
                    return { data: null, error: { message: 'Simulated testcase write failure' } };
                  }
                  const arr = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
                  for (const item of arr) testCases.push({ id: `tc-${seq++}`, ...item });
                  return { data: arr, error: null };
                }
                if (pendingUpdate && table === 'coding_problems') {
                  for (const row of problems) {
                    if (filters.every((fn) => fn(row))) Object.assign(row, pendingUpdate);
                  }
                  return { data: null, error: null };
                }
                if (isDelete && table === 'coding_problems') {
                  for (let i = problems.length - 1; i >= 0; i--) {
                    if (filters.every((fn) => fn(problems[i]))) problems.splice(i, 1);
                  }
                  return { data: null, error: null };
                }
                return { data: [], error: null };
              })
              .then(resolve, reject);
          },
        };
        return builder;
      },
    };
  }

  return {
    problems,
    testCases,
    supabase: buildClient(false) as any,
    getAdminClient: async () => {
      adminClientCallCount++;
      return buildClient(true) as any;
    },
    getAdminClientCalls: () => adminClientCallCount,
  };
}

test('parses single and multi-correct options & normalizes difficulties', () => {
  assert.equal(normalizeInternalDifficulty('easy'), 'EASY');
  assert.equal(normalizeInternalDifficulty('Basic'), 'EASY');
  assert.equal(normalizeInternalDifficulty('Advance'), 'HARD');
  assert.equal(normalizeInternalDifficulty('hard'), 'HARD');
  assert.equal(normalizeInternalDifficulty('medium'), 'MEDIUM');

  assert.deepEqual(parseMcqCorrectIndices('B'), { selectionMode: 'single', correctIndices: [1] });
  assert.deepEqual(parseMcqCorrectIndices('a, c'), { selectionMode: 'multiple', correctIndices: [0, 2] });
  assert.deepEqual(parseMcqCorrectIndices('ACD'), { selectionMode: 'multiple', correctIndices: [0, 2, 3] });
  assert.equal(parseMcqCorrectIndices(''), null);

  assert.deepEqual(
    extractFourMcqOptions({ option_a: 'O(1)', option_b: 'O(log n)', option_c: 'O(n)', option_d: 'O(n^2)' }),
    ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)']
  );
  assert.deepEqual(
    extractFourMcqOptions({ options: { A: '10', B: '20', C: '30', D: '40' } }),
    ['10', '20', '30', '40']
  );
  assert.equal(extractFourMcqOptions({ option_a: '1', option_b: '', option_c: '3', option_d: '4' }), null);
});

test('normalizes Course MCQs, Aptitude, TCS Prep, SQL MCQs (skipping QUERY), and Roadmap coding problems', () => {
  const courseMcq = normalizeCourseMcqCandidate(
    {
      id: 'cm-1',
      question_text: 'Which data structure supports LIFO order?',
      option_a: 'Queue',
      option_b: 'Stack',
      option_c: 'Tree',
      option_d: 'Graph',
      correct_option: 'B',
      difficulty: 'easy',
      category: 'Stacks',
    },
    'DSA'
  );
  assert.ok(courseMcq);
  assert.equal(courseMcq.itemType, 'MCQ');
  assert.equal(courseMcq.difficulty, 'EASY');
  assert.equal(courseMcq.selectionMode, 'single');
  const keyParsed = parseMcqAnswerKeyFromTests(courseMcq.testCases || []);
  assert.deepEqual(keyParsed?.correctIndices, [1]);
  assert.equal(
    gradeMcqSubmission({
      selectionMode: 'single',
      correctIndices: keyParsed!.correctIndices,
      sourceCode: JSON.stringify({ selectedIndices: [1] }),
    }).status,
    'ACCEPTED'
  );
  assert.equal(
    gradeMcqSubmission({
      selectionMode: 'single',
      correctIndices: keyParsed!.correctIndices,
      sourceCode: JSON.stringify([0]),
    }).status,
    'WRONG_ANSWER'
  );

  const sqlQuerySkipped = normalizeSqlMcqCandidate({
    id: 'sql-q-1',
    type: 'QUERY',
    question: 'SELECT * FROM users;',
    options: null,
    correct_option: null,
    difficulty: 'MEDIUM',
  });
  assert.equal(sqlQuerySkipped, null);

  const sqlMcq = normalizeSqlMcqCandidate({
    id: 'sql-m-1',
    question_number: 4,
    type: 'MCQ',
    question: 'Which clause filters grouped rows?',
    options: { A: 'WHERE', B: 'HAVING', C: 'ORDER BY', D: 'LIMIT' },
    correct_option: 'B',
    difficulty: 'MEDIUM',
  });
  assert.ok(sqlMcq);
  assert.equal(sqlMcq.itemType, 'MCQ');
  assert.equal(sqlMcq.difficulty, 'MEDIUM');

  const apt = normalizeAptitudeCandidate({
    id: 'apt-1',
    question_number: 12,
    question: 'Find next number in 2, 6, 12, 20?',
    options: { A: '28', B: '30', C: '32', D: '36' },
    correct_option: 'B',
    difficulty: 'HARD',
  });
  assert.equal(apt?.difficulty, 'HARD');

  const tcsMcq = normalizeTcsQuestionCandidate({
    id: 'tcs-1',
    question_number: 2,
    question: 'Two trains problem',
    options: { A: '10s', B: '12s', C: '15s', D: '20s' },
    correct_option: 'A, C',
    difficulty: 'MEDIUM',
  });
  assert.equal(tcsMcq?.selectionMode, 'multiple');
  assert.deepEqual(tcsMcq?.correctIndices, [0, 2]);

  const emailDrillSkipped = normalizeTcsDrillCandidate({ id: 'd1', drill_type: 'EMAIL_WRITING', title: 'Mail', prompt: 'Write...' });
  assert.equal(emailDrillSkipped, null);

  const codingDrill = normalizeTcsDrillCandidate({
    id: 'd2',
    drill_type: 'CODING',
    drill_code: 'NQT-01',
    title: 'Rotate Array',
    difficulty: 'MEDIUM',
    prompt: 'Rotate an array by k steps.',
    sample_input: '5 2\n1 2 3 4 5',
    sample_output: '4 5 1 2 3',
  });
  assert.equal(codingDrill?.itemType, 'CODING');
  assert.equal(codingDrill?.testCases?.length, 1);

  const roadmap = normalizeRoadmapCandidate({
    id: 'rm-1',
    problem_code: 'L1-001',
    title: 'Two Sum',
    difficulty: 'EASY',
    problem_statement: 'Find two numbers adding to target.',
    constraints: ['2 <= n <= 10^4'],
    test_cases: [
      { input: '2 7 11\n9', output: '0 1' },
      { input: '3 2 4\n6', output: '1 2' },
      { input: '3 3\n6', output: '0 1' },
    ],
  });
  assert.equal(roadmap?.itemType, 'CODING');
  assert.equal(roadmap?.testCases?.length, 3);
  assert.equal(roadmap?.testCases?.[2].is_hidden, true);
});

test('filterInternalCandidates and shuffleAndTake select N items matching difficulty, type, and exclusions', () => {
  const pool = [
    normalizeCourseMcqCandidate({ id: 'c1', question_text: 'Easy stack MCQ', option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', correct_option: 'A', difficulty: 'easy' }, 'DSA')!,
    normalizeCourseMcqCandidate({ id: 'c2', question_text: 'Hard graph MCQ', option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', correct_option: 'B', difficulty: 'hard' }, 'DSA')!,
    normalizeCourseMcqCandidate({ id: 'c3', question_text: 'Hard DP MCQ', option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', correct_option: 'C', difficulty: 'hard' }, 'DSA')!,
    normalizeRoadmapCandidate({ id: 'r1', title: 'Hard Tree Path', difficulty: 'HARD', problem_statement: 'Solve tree', test_cases: [{ input: '1', output: '1' }] })!,
  ];

  const hardMcqs = filterInternalCandidates(pool, { difficulty: 'HARD', itemType: 'MCQ' });
  assert.equal(hardMcqs.length, 2);
  assert.ok(hardMcqs.every((i) => i.difficulty === 'HARD' && i.itemType === 'MCQ'));

  const excl = new Set(['course_mcq:c2']);
  const afterExclude = filterInternalCandidates(pool, { difficulty: 'HARD', itemType: 'MCQ', excludedIdsOrKeys: excl });
  assert.equal(afterExclude.length, 1);
  assert.equal(afterExclude[0].externalKey, 'course_mcq:c3');

  const sampled = shuffleAndTake(pool, 3);
  assert.equal(sampled.length, 3);
  assert.equal(new Set(sampled.map((x) => x.key)).size, 3);
  assert.equal(shuffleAndTake(pool, 99).length, 4);
});

test('instructor authoring succeeds without calling adminClient and sets is_published = true', async () => {
  const db = createInMemoryProblemDb({ adminInvalidApiKey: true });
  const candidate = normalizeCourseMcqCandidate(
    {
      id: 'cm-author-1',
      question_text: 'Which keyword defines constant in C?',
      option_a: 'const',
      option_b: 'let',
      option_c: 'var',
      option_d: 'val',
      correct_option: 'A',
      difficulty: 'easy',
    },
    'PPS'
  )!;

  const first = await materializeCandidateToBattleProblem({
    candidate,
    supabase: db.supabase,
    getAdminClient: db.getAdminClient,
    isInstructor: true,
    userId: 'inst-1',
  });

  assert.ok(first.problem);
  assert.equal(db.getAdminClientCalls(), 0, 'Should NOT need service_role client for authorized instructor');
  assert.equal(db.problems.length, 1);
  assert.equal(db.problems[0].is_published, true, 'Published flag required for student submission RLS');
  assert.equal(db.testCases.length, 2);

  // Idempotent second call reuses same materialized row instead of duplicating
  const second = await materializeCandidateToBattleProblem({
    candidate,
    supabase: db.supabase,
    getAdminClient: db.getAdminClient,
    isInstructor: true,
    userId: 'inst-1',
  });
  assert.equal(second.problem?.id, first.problem.id);
  assert.equal(db.problems.length, 1);
});

test('rolls back problem on testcase error and surfaces Invalid API key clearly if fallback fails', async () => {
  const rollbackDb = createInMemoryProblemDb({ failTestCaseInsert: true });
  const res = await insertProblemWithTestCasesSafely({
    supabase: rollbackDb.supabase,
    getAdminClient: rollbackDb.getAdminClient,
    isInstructor: true,
    userId: 'inst-1',
    problemPayload: { title: 'Test', slug: 'test-1', description: 'Prompt', difficulty: 'EASY' },
    testCaseRows: [{ input: 'x', expected_output: 'y', is_hidden: false, order_index: 0 }],
  });
  assert.equal(res.problem, null);
  assert.equal(rollbackDb.problems.length, 0, 'Orphaned coding_problem must be deleted if test case write fails');

  const keyErrDb = createInMemoryProblemDb({ rlsErrorOnUserInsert: true, adminInvalidApiKey: true });
  const keyRes = await insertProblemWithTestCasesSafely({
    supabase: keyErrDb.supabase,
    getAdminClient: keyErrDb.getAdminClient,
    isInstructor: true,
    userId: 'inst-1',
    problemPayload: { title: 'Test 2', slug: 'test-2', description: 'Prompt', difficulty: 'EASY' },
    testCaseRows: [],
  });
  assert.equal(keyRes.problem, null);
  assert.equal(keyRes.status, 500);
  assert.match(keyRes.error || '', /Invalid API key/i);
});
