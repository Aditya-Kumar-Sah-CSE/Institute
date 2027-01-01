export interface TestCaseRowLike {
  input?: string | null;
  expected_output?: string | null;
  is_hidden?: boolean | null;
  sample_name?: string | null;
  order_index?: number | null;
}

export interface SampleTestCaseInsert {
  problem_id: string;
  input: string;
  expected_output: string;
  is_hidden: boolean;
  sample_name: string;
  order_index: number;
}

/**
 * Deterministic deduplication key matching the proposed database unique index:
 * (problem_id, md5(input), md5(expected_output), is_hidden) scoped per problem.
 */
export function buildTestCaseDedupeKey(tc: Pick<TestCaseRowLike, 'input' | 'expected_output' | 'is_hidden'>): string {
  const input = String(tc.input ?? '');
  const expected = String(tc.expected_output ?? '');
  const isHidden = Boolean(tc.is_hidden);
  return `${isHidden ? '1' : '0'}\u0000${input.length}:${input}\u0000${expected.length}:${expected}`;
}

/**
 * Returns only incoming test cases that are not already present in `existing`
 * and not duplicated within `incoming` itself.
 */
export function filterNewUniqueTestCases<T extends TestCaseRowLike>(
  incoming: T[],
  existing: TestCaseRowLike[]
): T[] {
  const seen = new Set<string>();
  for (const row of existing) {
    seen.add(buildTestCaseDedupeKey(row));
  }

  const uniqueNew: T[] = [];
  for (const row of incoming) {
    const key = buildTestCaseDedupeKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueNew.push(row);
  }
  return uniqueNew;
}

/**
 * Prepares idempotent public sample test cases to insert for a problem,
 * preserving existing rows and assigning non-overlapping order_index values.
 */
export function prepareSampleTestCasesToInsert(
  problemId: string,
  examples: Array<{ input: string; output: string }>,
  existingSamples: TestCaseRowLike[]
): SampleTestCaseInsert[] {
  const mapped: SampleTestCaseInsert[] = examples.map((example, idx) => ({
    problem_id: problemId,
    input: String(example.input ?? ''),
    expected_output: String(example.output ?? ''),
    is_hidden: false,
    sample_name: `Sample ${idx + 1}`,
    order_index: idx,
  }));

  const uniqueNew = filterNewUniqueTestCases(mapped, existingSamples);
  if (uniqueNew.length === 0) return [];

  let nextOrder = existingSamples.reduce((max, row) => {
    const val = typeof row.order_index === 'number' && Number.isFinite(row.order_index) ? row.order_index : -1;
    return val > max ? val : max;
  }, -1) + 1;

  return uniqueNew.map((row) => {
    const assignedOrder = nextOrder;
    nextOrder += 1;
    return {
      ...row,
      sample_name: `Sample ${assignedOrder + 1}`,
      order_index: assignedOrder,
    };
  });
}

/**
 * Idempotently syncs public sample test cases for `problemId`.
 * Skips inserting rows whose (input, expected_output, is_hidden=false) already exist.
 */
export async function syncSampleTestCasesIdempotently(params: {
  client: any;
  problemId: string;
  examples: Array<{ input: string; output: string }>;
  getFallbackAdminClient?: () => Promise<any>;
  shouldRetryWithAdmin?: (error: any) => boolean;
}): Promise<{ savedSamples: any[]; insertedCount: number; skippedCount: number }> {
  const { client, problemId, examples, getFallbackAdminClient, shouldRetryWithAdmin } = params;
  if (!examples || examples.length === 0) {
    return { savedSamples: [], insertedCount: 0, skippedCount: 0 };
  }

  let activeClient = client;
  const { data: existingRows, error: readErr } = await activeClient
    .from('coding_problem_test_cases')
    .select('id, problem_id, input, expected_output, is_hidden, sample_name, order_index')
    .eq('problem_id', problemId)
    .eq('is_hidden', false)
    .order('order_index', { ascending: true });

  if (readErr) {
    // Fail closed on lookup errors so transient DB hiccups cannot introduce duplicate rows.
    console.warn('[TESTCASE DEDUPE] Existing sample lookup failed; skipping insert:', readErr.message);
    return { savedSamples: [], insertedCount: 0, skippedCount: examples.length };
  }

  const existingSamples: TestCaseRowLike[] = Array.isArray(existingRows) ? existingRows : [];

  const toInsert = prepareSampleTestCasesToInsert(problemId, examples, existingSamples);
  const skippedCount = examples.length - toInsert.length;

  if (toInsert.length === 0) {
    return {
      savedSamples: existingSamples,
      insertedCount: 0,
      skippedCount,
    };
  }

  let { data: insertedData, error: insertError } = await activeClient
    .from('coding_problem_test_cases')
    .insert(toInsert)
    .select();

  if (insertError && shouldRetryWithAdmin?.(insertError) && getFallbackAdminClient) {
    const adminClient = await getFallbackAdminClient();
    if (adminClient && adminClient !== activeClient) {
      activeClient = adminClient;
      const retry = await activeClient
        .from('coding_problem_test_cases')
        .insert(toInsert)
        .select();
      insertedData = retry.data;
      insertError = retry.error;
    }
  }

  // Handle concurrent race once DB unique index uq_coding_problem_test_cases_dedupe is enabled.
  if (insertError?.code === '23505') {
    const { data: refreshed } = await activeClient
      .from('coding_problem_test_cases')
      .select('id, problem_id, input, expected_output, is_hidden, sample_name, order_index')
      .eq('problem_id', problemId)
      .eq('is_hidden', false)
      .order('order_index', { ascending: true });
    return {
      savedSamples: Array.isArray(refreshed) ? refreshed : existingSamples,
      insertedCount: 0,
      skippedCount: examples.length,
    };
  }

  if (insertError) {
    console.error('[CODE ARENA SAMPLE TESTCASES DB ERROR]', insertError);
    return {
      savedSamples: existingSamples,
      insertedCount: 0,
      skippedCount,
    };
  }

  const inserted = Array.isArray(insertedData) ? insertedData : [];
  return {
    savedSamples: [...existingSamples, ...inserted],
    insertedCount: inserted.length,
    skippedCount,
  };
}

