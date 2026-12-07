/**
 * tests/mcq-code-and-db.test.ts
 * Verifies MCQ C/C++/Java code formatting, Markdown vs HTML routing, explanation hiding gates,
 * and RLS retry detection helpers.
 *
 * Run with: node --experimental-strip-types --test tests/mcq-code-and-db.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import type * as McqMod from '../src/features/code-arena/lib/mcq';
import type * as BattleServiceMod from '../src/features/code-arena/lib/battleService';

const {
  MCQ_CODE_LANGUAGES,
  formatMcqCodeFence,
  buildMcqQuestionWithCode,
  isHtmlProblemMarkup,
} = (await import(
  new URL('../src/features/code-arena/lib/mcq.ts', import.meta.url).href
)) as typeof McqMod;

const {
  shouldHideBattleExplanation,
  shouldRetryWithAdminClient,
  sanitizeBattleForViewer,
} = (await import(
  new URL('../src/features/code-arena/lib/battleService.ts', import.meta.url).href
)) as typeof BattleServiceMod;

test('MCQ code helper supports C, C++, Java and composes non-duplicated Markdown fences', () => {
  const values = MCQ_CODE_LANGUAGES.map((l) => l.value);
  assert.ok(values.includes('c'));
  assert.ok(values.includes('cpp'));
  assert.ok(values.includes('java'));
  assert.ok(values.includes('python'));

  const cCode = `#include <stdio.h>\nint main() {\n  printf("%d", 5);\n  return 0;\n}`;
  const fenced = formatMcqCodeFence('c', cCode);
  assert.equal(fenced, `\`\`\`c\n${cCode}\n\`\`\``);

  const combined = buildMcqQuestionWithCode('What is the output of the following C code?', 'c', cCode);
  assert.equal(
    combined,
    `What is the output of the following C code?\n\n\`\`\`c\n${cCode}\n\`\`\``
  );

  // Already inserted in prompt -> do not double-append
  assert.equal(buildMcqQuestionWithCode(combined, 'c', cCode), combined);
});

test('isHtmlProblemMarkup treats fenced C/C++/Java headers as Markdown, never HTML DOM', () => {
  const cMcq = `What is the output?\n\n\`\`\`c\n#include <stdio.h>\nint main() { return 0; }\n\`\`\``;
  const cppMcq = `Analyze:\n\n\`\`\`cpp\n#include <iostream>\nvector<int> v;\n\`\`\``;
  const javaInline = 'Consider `ArrayList<String>` vs `HashMap<Integer, String>` in Java.';
  const cfHtml = '<div class="problem-statement"><p>You are given an integer <i>n</i>.</p></div>';

  assert.equal(isHtmlProblemMarkup(cMcq), false);
  assert.equal(isHtmlProblemMarkup(cppMcq), false);
  assert.equal(isHtmlProblemMarkup(javaInline), false);
  assert.equal(isHtmlProblemMarkup(cfHtml), true);
});

test('shouldHideBattleExplanation hides notes in LIVE, LOBBY, SCHEDULED, and Practice Mode until ended', () => {
  assert.equal(shouldHideBattleExplanation({ battleStatus: 'LOBBY', isVirtualPractice: false }), true);
  assert.equal(shouldHideBattleExplanation({ battleStatus: 'SCHEDULED', isVirtualPractice: false }), true);
  assert.equal(shouldHideBattleExplanation({ battleStatus: 'LIVE', isVirtualPractice: false }), true);
  assert.equal(shouldHideBattleExplanation({ battleStatus: 'LIVE', isVirtualPractice: true }), true);
  assert.equal(shouldHideBattleExplanation({ battleStatus: 'COMPLETED', isVirtualPractice: true }), true);
  assert.equal(shouldHideBattleExplanation({ battleStatus: 'COMPLETED', isVirtualPractice: false }), false);
});

test('sanitizeBattleForViewer redacts explanations for students during active battles and keeps for COMPLETED/instructors', () => {
  const rawBattle = {
    id: 'battle-1',
    status: 'LIVE',
    created_by: 'host-1',
    coding_battle_problems: [
      {
        problem_id: 'prob-1',
        coding_problems: {
          id: 'prob-1',
          title: 'Short-Circuit',
          explanation: 'Answer is 5 due to short-circuit.',
          follow_up: 'Try b++ first.',
        },
      },
    ],
  };

  const forStudentLive = sanitizeBattleForViewer(rawBattle, { viewerId: 'student-1', isInstructor: false });
  assert.equal(forStudentLive.coding_battle_problems[0].coding_problems.explanation, null);
  assert.equal(forStudentLive.coding_battle_problems[0].coding_problems.follow_up, null);

  const forHostLive = sanitizeBattleForViewer(rawBattle, { viewerId: 'host-1', isInstructor: false });
  assert.equal(forHostLive.coding_battle_problems[0].coding_problems.explanation, 'Answer is 5 due to short-circuit.');

  const forStudentCompleted = sanitizeBattleForViewer(
    { ...rawBattle, status: 'COMPLETED' },
    { viewerId: 'student-1', isInstructor: false }
  );
  assert.equal(forStudentCompleted.coding_battle_problems[0].coding_problems.explanation, 'Answer is 5 due to short-circuit.');
});

test('shouldRetryWithAdminClient identifies RLS 42501 errors accurately', () => {
  assert.equal(
    shouldRetryWithAdminClient({
      code: '42501',
      message: 'new row violates row-level security policy for table "coding_submissions"',
    }),
    true
  );
  assert.equal(
    shouldRetryWithAdminClient({
      code: 'PGRST301',
      message: 'permission denied for table coding_problems',
    }),
    true
  );
  assert.equal(
    shouldRetryWithAdminClient({
      code: '23505',
      message: 'duplicate key value violates unique constraint',
    }),
    false
  );
});

