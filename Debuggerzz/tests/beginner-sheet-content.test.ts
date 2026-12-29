import test from 'node:test';
import assert from 'node:assert/strict';

const {
  extractConstraintUpperBounds,
  sanitizeProblemMetadataForDisplay,
} = (await import(
  new URL('../src/features/code-arena/lib/problemContentValidator.ts', import.meta.url).href
)) as typeof import('../src/features/code-arena/lib/problemContentValidator');

const BOILERPLATE_ASSUMPTION =
  'Complexity is for the standard optimal approach; excludes input storage and, where stated, output storage. Output-heavy problems have an unavoidable output-size cost. Validate numeric limits and input contract before coding.';

test('01. Array problems strip generic empty-array, N=200,000, boilerplate assumptions & hints', () => {
  const res = sanitizeProblemMetadataForDisplay({
    external_problem_id: 'tcs-049',
    title: '049. Calculate sum and average of array elements',
    constraints: '1 <= N <= 10^5, -10^6 <= arr[i] <= 10^6',
    metadata: {
      source: 'TCS',
      edge_cases: 'Empty array if allowed, N=1, all equal, duplicates, sorted/reverse-sorted, INT_MIN/INT_MAX.',
      extreme_test_case: 'N=200,000; every element = 2,147,483,647. Sum exceeds 32-bit; use 64-bit and floating average.',
      optimal_worst_case_time: 'O(N)',
      optimal_auxiliary_space: 'O(1)',
      assumptions: BOILERPLATE_ASSUMPTION,
    },
    hints: [
      '🚨 Key Edge Cases: Empty array if allowed, N=1, all equal, duplicates, sorted/reverse-sorted, INT_MIN/INT_MAX.',
      '🧪 Extreme Stress Test Case: N=200,000; every element = 2,147,483,647.',
      '⏱️ Target Optimal Complexity: Time: O(N) | Auxiliary Space: O(1)',
      `📌 Assumptions & Constraints: ${BOILERPLATE_ASSUMPTION}`,
    ],
  });

  assert.equal(res.hasAnyVerifiedSection, false);
  assert.equal(res.edgeCases, undefined);
  assert.equal(res.extremeTestCase, undefined);
  assert.equal(res.assumptions, undefined);
  assert.equal(res.timeComplexity, undefined);
  assert.equal(res.auxiliarySpace, undefined);
  assert.deepEqual(res.hints, []);
});

test('02. String problems strip contradictory length=1,000,000 and disallowed empty string', () => {
  const res = sanitizeProblemMetadataForDisplay({
    external_problem_id: 'tcs-081',
    title: '081. Convert lowercase to uppercase and vice versa',
    constraints: '1 <= |S| <= 10^5',
    metadata: {
      source: 'TCS',
      edge_cases: 'Empty string, one character, all same, all distinct, whitespace-only, mismatch at final character.',
      extreme_test_case: 'Length = 1,000,000; include mixed case, digits, punctuation and locale/non-ASCII policy.',
      optimal_worst_case_time: 'O(N)',
      optimal_auxiliary_space: 'O(N)',
      assumptions: BOILERPLATE_ASSUMPTION,
    },
    hints: ['🚨 Key Edge Cases: Empty string, one character, all same, all distinct, whitespace-only, mismatch at final character.'],
  });

  assert.equal(res.hasAnyVerifiedSection, false);
  assert.equal(res.hints.length, 0);
});

test('03. Searching & sorting problems strip contradictory N=200,000 and empty input', () => {
  const bounds = extractConstraintUpperBounds('1 <= N <= 10^5');
  assert.equal(bounds.maxN, 100000);
  assert.equal(bounds.forbidsEmpty, true);

  const res = sanitizeProblemMetadataForDisplay({
    external_problem_id: 'tcs-105',
    title: '105. Count occurrences of a target in a sorted array',
    constraints: '1 <= N <= 10^5',
    metadata: {
      source: 'TCS',
      edge_cases: 'Empty input, N=1, target absent, target at boundaries, duplicates, already/reverse sorted.',
      extreme_test_case: 'N=200,000; all equal and target absent; count must be 0 or N.',
      optimal_worst_case_time: 'O(log N)',
      optimal_auxiliary_space: 'O(1) iterative; O(log N) recursive',
      assumptions: BOILERPLATE_ASSUMPTION,
    },
    hints: [],
  });

  assert.equal(res.hasAnyVerifiedSection, false);
  assert.equal(res.timeComplexity, undefined);
});

test('04. Basic math problems strip contradictory range [1, 10^7] and generic integer template', () => {
  const res = sanitizeProblemMetadataForDisplay({
    external_problem_id: 'tcs-027',
    title: '027. Print prime numbers in a range',
    constraints: '1 <= L <= R <= 10^5',
    metadata: {
      source: 'TCS',
      edge_cases: '0, 1, negative input, smallest/largest supported integer, and overflow boundary.',
      extreme_test_case: 'Range [1, 10^7] for sieve stress; also [10^7,10^7] and empty/reversed range. Trial division per number will be too slow.',
      optimal_worst_case_time: 'O(N√N)',
      optimal_auxiliary_space: 'O(1)',
      assumptions: BOILERPLATE_ASSUMPTION,
    },
    hints: [],
  });

  assert.equal(res.hasAnyVerifiedSection, false);
  assert.equal(res.extremeTestCase, undefined);
});

test('05. Simple loop / IO problems drop 1,000,000-char boilerplate while preserving valid ASCII edge cases', () => {
  const io = sanitizeProblemMetadataForDisplay({
    external_problem_id: 'tcs-001',
    title: '001. Print a message and read input in the required format',
    constraints: '1 <= N <= 10^5, Length of string S <= 100',
    metadata: {
      source: 'TCS',
      edge_cases: 'Empty input / whitespace-only input; malformed token count.',
      extreme_test_case: 'Input: the longest allowed line (e.g. 1,000,000 characters), leading/trailing spaces, empty line if permitted.',
      assumptions: BOILERPLATE_ASSUMPTION,
    },
  });
  assert.equal(io.hasAnyVerifiedSection, false);

  const ascii = sanitizeProblemMetadataForDisplay({
    external_problem_id: 'tcs-010',
    title: '010. Check whether a character is an alphabet, digit or special character',
    constraints: 'Printable ASCII character',
    metadata: {
      source: 'TCS',
      edge_cases: 'Boundary ASCII letters/digits; punctuation; whitespace.',
      extreme_test_case: "Test 'A', 'z', '9', '0', '#', space, and non-ASCII input if supported.",
      assumptions: BOILERPLATE_ASSUMPTION,
    },
    hints: [
      '🚨 Key Edge Cases: Boundary ASCII letters/digits; punctuation; whitespace.',
      `📌 Assumptions & Constraints: ${BOILERPLATE_ASSUMPTION}`,
    ],
  });
  assert.equal(ascii.hasAnyVerifiedSection, true);
  assert.equal(ascii.edgeCases, 'Boundary ASCII letters/digits; punctuation; whitespace.');
  assert.equal(ascii.assumptions, undefined);
  assert.equal(ascii.hints.length, 1);
});

test('06. Verified problem-specific metadata, hints, and complexity are preserved', () => {
  const res = sanitizeProblemMetadataForDisplay({
    external_problem_id: 'roadmap-012',
    title: 'Two Sum',
    constraints: '2 <= nums.length <= 10^4',
    text_solution: 'Use a hash map to look up target - nums[i] in a single pass.',
    metadata: {
      source: 'DSA Roadmap',
      complexity_verified: true,
      optimal_worst_case_time: 'O(N)',
      optimal_auxiliary_space: 'O(N)',
      complexity_note: 'Single pass over nums storing seen values in a hash map.',
      edge_cases: 'Duplicate values summing to target, negative numbers.',
    },
    hints: ['Store each seen value and its index in a hash map.'],
  });

  assert.equal(res.hasAnyVerifiedSection, true);
  assert.equal(res.timeComplexity, 'O(N)');
  assert.equal(res.auxiliarySpace, 'O(N)');
  assert.equal(res.complexityNote, 'Single pass over nums storing seen values in a hash map.');
  assert.equal(res.edgeCases, 'Duplicate values summing to target, negative numbers.');
  assert.deepEqual(res.hints, ['Store each seen value and its index in a hash map.']);
});

