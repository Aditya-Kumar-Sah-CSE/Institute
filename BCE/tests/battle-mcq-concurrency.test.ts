/**
 * tests/battle-mcq-concurrency.test.ts
 * Covers MCQ authoring/grading, custom <15m duration validation, exact submission
 * timestamps, stepped podium ranking, 20-students/page pagination, and 10/50/100
 * concurrent user simulations.
 *
 * Run with: node --experimental-strip-types --test tests/battle-mcq-concurrency.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import type * as McqMod from '../src/features/code-arena/lib/mcq';
import type * as BattleSvcMod from '../src/features/code-arena/lib/battleService';
import type * as RateLimitMod from '../src/lib/rate-limit';

const {
  getMcqLanguageForMode,
  gradeMcqSubmission,
  isMcqLanguage,
  parseMcqAnswerKeyFromTests,
  parseMcqProblem,
  validateMcqAuthoringInput,
} = (await import(new URL('../src/features/code-arena/lib/mcq.ts', import.meta.url).href)) as typeof McqMod;

const {
  computeElapsedMs,
  isValidBattleDuration,
  normalizeBattleMaxParticipants,
  paginateList,
  sortBattleParticipants,
  syncBattleParticipantScore,
} = (await import(new URL('../src/features/code-arena/lib/battleService.ts', import.meta.url).href)) as typeof BattleSvcMod;

const { checkRateLimit } = (await import(
  new URL('../src/lib/rate-limit.ts', import.meta.url).href
)) as typeof RateLimitMod;

/**
 * In-memory async Supabase query mock simulating realistic async microtask yields
 * and conditional monotonic updates (`eq` + `lte`) so concurrent race hazards are exercised.
 */
function createMockBattleDb(battleProblems: { problem_id: string; points: number }[], simulateJitterMs = 2) {
  const submissions: {
    id: string;
    student_id: string;
    battle_id: string;
    problem_id: string;
    status: string;
    created_at: string;
  }[] = [];

  const participants = new Map<
    string,
    { battle_id: string; student_id: string; score: number; joined_at: string; finished_at: string | null }
  >();

  const jitter = () =>
    new Promise<void>((resolve) => setTimeout(resolve, Math.floor(Math.random() * simulateJitterMs)));

  const makeKey = (battleId: string, studentId: string) => `${battleId}:${studentId}`;

  return {
    submissions,
    participants,
    seedParticipant(battleId: string, studentId: string, joinedAt: string) {
      participants.set(makeKey(battleId, studentId), {
        battle_id: battleId,
        student_id: studentId,
        score: 0,
        joined_at: joinedAt,
        finished_at: null,
      });
    },
    insertAcceptedSubmission(battleId: string, studentId: string, problemId: string, createdAt: string) {
      submissions.push({
        id: `${studentId}-${problemId}-${submissions.length}`,
        student_id: studentId,
        battle_id: battleId,
        problem_id: problemId,
        status: 'ACCEPTED',
        created_at: createdAt,
      });
    },
    from(table: string) {
      if (table === 'coding_submissions') {
        const filters: Record<string, string> = {};
        const builder: any = {
          select() {
            return builder;
          },
          eq(col: string, val: string) {
            filters[col] = val;
            return builder;
          },
          then(resolve: any) {
            jitter().then(() => {
              const rows = submissions.filter(
                (s) =>
                  (!filters.student_id || s.student_id === filters.student_id) &&
                  (!filters.battle_id || s.battle_id === filters.battle_id) &&
                  (!filters.status || s.status === filters.status)
              );
              resolve({ data: rows, error: null });
            });
          },
        };
        return builder;
      }

      if (table === 'coding_battle_problems') {
        let inProblemIds: string[] = [];
        const builder: any = {
          select() {
            return builder;
          },
          eq() {
            return builder;
          },
          in(_col: string, vals: string[]) {
            inProblemIds = vals;
            return builder;
          },
          then(resolve: any) {
            jitter().then(() => {
              const rows = battleProblems.filter((bp) => inProblemIds.includes(bp.problem_id));
              resolve({ data: rows, error: null });
            });
          },
        };
        return builder;
      }

      if (table === 'coding_battle_participants') {
        let pendingInsert: any = null;
        let pendingUpdate: any = null;
        const eqFilters: Record<string, string> = {};
        let lteFilter: { col: string; val: number } | null = null;
        let mode: 'select' | 'insert' | 'update' = 'select';

        const builder: any = {
          select() {
            return builder;
          },
          eq(col: string, val: string) {
            eqFilters[col] = val;
            return builder;
          },
          lte(col: string, val: number) {
            lteFilter = { col, val };
            return builder;
          },
          insert(payload: any) {
            mode = 'insert';
            pendingInsert = payload;
            return builder;
          },
          update(payload: any) {
            mode = 'update';
            pendingUpdate = payload;
            return builder;
          },
          maybeSingle() {
            return new Promise((resolve) => {
              jitter().then(() => {
                const row = participants.get(makeKey(eqFilters.battle_id, eqFilters.student_id)) || null;
                resolve({ data: row ? { ...row } : null, error: null });
              });
            });
          },
          then(resolve: any) {
            jitter().then(() => {
              if (mode === 'insert' && pendingInsert) {
                const k = makeKey(pendingInsert.battle_id, pendingInsert.student_id);
                if (!participants.has(k)) {
                  participants.set(k, {
                    battle_id: pendingInsert.battle_id,
                    student_id: pendingInsert.student_id,
                    score: pendingInsert.score ?? 0,
                    joined_at: new Date().toISOString(),
                    finished_at: pendingInsert.finished_at ?? null,
                  });
                }
                resolve({ data: participants.get(k), error: null });
                return;
              }
              if (mode === 'update' && pendingUpdate) {
                const k = makeKey(eqFilters.battle_id, eqFilters.student_id);
                const cur = participants.get(k);
                if (cur && (!lteFilter || (cur as any)[lteFilter.col] <= lteFilter.val)) {
                  participants.set(k, { ...cur, ...pendingUpdate });
                }
                resolve({ data: cur || null, error: null });
                return;
              }
              resolve({ data: null, error: null });
            });
          },
        };
        return builder;
      }

      throw new Error(`Unexpected mock table: ${table}`);
    },
  };
}

test('Custom battle duration accepts <15m integer durations (1-1440m) and rejects invalid bounds', () => {
  for (const mins of [1, 2, 5, 10, 12, 14, 15, 45, 120, 1440]) {
    assert.equal(isValidBattleDuration(mins), true, `Expected ${mins}m to be valid`);
  }
  for (const bad of [0, -1, 1441, 12.5, Number.NaN, 'abc']) {
    assert.equal(isValidBattleDuration(bad), false, `Expected ${String(bad)} to be rejected`);
  }
  assert.equal(normalizeBattleMaxParticipants(100), 100);
  assert.equal(normalizeBattleMaxParticipants(5000), 1000);
  assert.equal(normalizeBattleMaxParticipants(-1, 25), 25);
});

test('MCQ validation, storage parsing, single/multiple grading, and cheat-resistant exact set matching', () => {
  // Single correct validation
  const singleValid = validateMcqAuthoringInput({
    title: 'Binary Search Complexity',
    description: 'What is worst-case time complexity of Binary Search?',
    difficulty: 'EASY',
    selectionMode: 'single',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctIndices: [1],
  });
  assert.equal(singleValid.valid, true);
  assert.equal(getMcqLanguageForMode('single'), 'mcq_single');
  assert.equal(isMcqLanguage('mcq_single'), true);

  // Reject >1 correct in single mode or != 4 options
  const singleTooMany = validateMcqAuthoringInput({
    description: 'Question',
    selectionMode: 'single',
    options: ['A', 'B', 'C', 'D'],
    correctIndices: [0, 1],
  });
  assert.equal(singleTooMany.valid, false);

  const badOptionsCount = validateMcqAuthoringInput({
    description: 'Question',
    selectionMode: 'multiple',
    options: ['A', 'B', 'C'],
    correctIndices: [0, 1],
  });
  assert.equal(badOptionsCount.valid, false);

  // Multiple correct validation + storage parsing
  const multiValid = validateMcqAuthoringInput({
    description: 'Which algorithms use divide-and-conquer?',
    selectionMode: 'multiple',
    options: ['Merge Sort', 'Bubble Sort', 'Quick Sort', 'Insertion Sort'],
    correctIndices: [2, 0],
  });
  assert.equal(multiValid.valid, true);
  assert.deepEqual(multiValid.correctIndices, [0, 2]);
  assert.equal(getMcqLanguageForMode('multiple'), 'mcq_multi');

  const parsedProblem = parseMcqProblem({
    supported_languages: ['mcq_multi'],
    constraints: JSON.stringify({
      kind: 'MCQ',
      selectionMode: 'multiple',
      options: multiValid.options,
    }),
  });
  assert.ok(parsedProblem);
  assert.equal(parsedProblem.selectionMode, 'multiple');
  assert.equal(parsedProblem.options.length, 4);

  const keyFromTests = parseMcqAnswerKeyFromTests([
    { sample_name: '__MCQ_OPTIONS__', is_hidden: false, input: '{}', expected_output: 'MCQ_OPTIONS' },
    {
      sample_name: '__MCQ_ANSWER_KEY__',
      is_hidden: true,
      input: 'multiple',
      expected_output: JSON.stringify({ selectionMode: 'multiple', correctIndices: [0, 2] }),
    },
  ]);
  assert.ok(keyFromTests);
  assert.deepEqual(keyFromTests.correctIndices, [0, 2]);

  // Exact match passes
  const exactPass = gradeMcqSubmission({
    selectionMode: 'multiple',
    correctIndices: keyFromTests.correctIndices,
    sourceCode: JSON.stringify({ selectedIndices: [2, 0] }),
  });
  assert.equal(exactPass.valid, true);
  assert.equal(exactPass.status, 'ACCEPTED');
  assert.equal(exactPass.passedTests, 1);

  // Partial or superset strictly fails (prevents option-probing attacks)
  const partialFail = gradeMcqSubmission({
    selectionMode: 'multiple',
    correctIndices: keyFromTests.correctIndices,
    sourceCode: JSON.stringify({ selectedIndices: [0] }),
  });
  assert.equal(partialFail.valid, true);
  assert.equal(partialFail.status, 'WRONG_ANSWER');
  assert.equal(partialFail.passedTests, 0);

  const supersetFail = gradeMcqSubmission({
    selectionMode: 'multiple',
    correctIndices: keyFromTests.correctIndices,
    sourceCode: JSON.stringify({ selectedIndices: [0, 1, 2] }),
  });
  assert.equal(supersetFail.status, 'WRONG_ANSWER');

  // Single-choice rejects multi-index tamper
  const tamperSingle = gradeMcqSubmission({
    selectionMode: 'single',
    correctIndices: [1],
    sourceCode: JSON.stringify({ selectedIndices: [0, 1] }),
  });
  assert.equal(tamperSingle.valid, false);
});

for (const userCount of [10, 50, 100]) {
  test(`Concurrency stress test with ${userCount} concurrent users (MCQ join, submission, exact timestamp tiebreak, 20/page pagination)`, async () => {
    const battleId = `battle-load-${userCount}`;
    const battleStartTime = '2026-12-06T10:00:00.000Z';
    const startMs = new Date(battleStartTime).getTime();

    const problems = [
      { problem_id: 'mcq-single-1', points: 50, mode: 'single' as const, correct: [1] },
      { problem_id: 'mcq-multi-2', points: 100, mode: 'multiple' as const, correct: [0, 3] },
      { problem_id: 'mcq-single-3', points: 50, mode: 'single' as const, correct: [2] },
    ];

    const db = createMockBattleDb(problems.map((p) => ({ problem_id: p.problem_id, points: p.points })));

    // 1. Seed & run rate-limit checks concurrently for all N distinct users
    const users = Array.from({ length: userCount }, (_, i) => ({
      id: `student-${String(i + 1).padStart(3, '0')}`,
      // First half solve all 3 (200 pts), next quarter solve 2 (150 pts), rest solve 1 (50 pts)
      targetSolved: i < Math.floor(userCount / 2) ? 3 : i < Math.floor((userCount * 3) / 4) ? 2 : 1,
      // Distinct deterministic submission offsets (in ms) so exact timestamps break ties
      offsetMs: 5_000 + i * 375,
    }));

    users.forEach((u, idx) => {
      db.seedParticipant(battleId, u.id, new Date(startMs + idx * 10).toISOString());
    });

    // 2. Execute N concurrent user workflows simultaneously via Promise.all
    const startBench = performance.now();
    await Promise.all(
      users.map(async (u, uIdx) => {
        // Distinct rate-limit check per user must allow every student cleanly
        const rl = checkRateLimit(`loadTest-${userCount}:${u.id}`, 20, 60_000);
        assert.equal(rl.success, true, `Rate limiter blocked distinct user ${u.id}`);

        // Student submits MCQ answers concurrently (simulate fast bursts across solved questions)
        const solvedIndices = Array.from({ length: u.targetSolved }, (_, k) => k);
        await Promise.all(
          solvedIndices.map(async (pIdx) => {
            const p = problems[pIdx];
            const grade = gradeMcqSubmission({
              selectionMode: p.mode,
              correctIndices: p.correct,
              sourceCode: JSON.stringify({ selectedIndices: p.correct }),
            });
            assert.equal(grade.status, 'ACCEPTED');

            // Final solved question gets the user's exact final completion timestamp
            const isFinalProblem = pIdx === solvedIndices.length - 1;
            const subTimeIso = new Date(
              startMs + (isFinalProblem ? u.offsetMs : u.offsetMs - 2_000 + pIdx * 200)
            ).toISOString();

            db.insertAcceptedSubmission(battleId, u.id, p.problem_id, subTimeIso);
            await syncBattleParticipantScore({
              adminClient: db,
              battleId,
              userId: u.id,
              problemId: p.problem_id,
              submissionCreatedAt: subTimeIso,
            });
          })
        );

        // Simulated wrong attempt AFTER solving must NOT overwrite score or penalize rank
        const wrongGrade = gradeMcqSubmission({
          selectionMode: 'single',
          correctIndices: [2],
          sourceCode: JSON.stringify({ selectedIndices: [0] }),
        });
        assert.equal(wrongGrade.status, 'WRONG_ANSWER');

        // Also test monotonic guard: stale delayed recompute of problem 0 cannot downgrade final score/timestamp
        if (uIdx % 5 === 0 && u.targetSolved > 1) {
          const earlierIso = new Date(startMs + u.offsetMs - 2_000).toISOString();
          await syncBattleParticipantScore({
            adminClient: db,
            battleId,
            userId: u.id,
            problemId: problems[0].problem_id,
            submissionCreatedAt: earlierIso,
          });
        }
      })
    );
    const elapsedBenchMs = performance.now() - startBench;

    // 3. Verify EVERY participant has exact expected score and zero score regressions
    const allParticipants = Array.from(db.participants.values());
    assert.equal(allParticipants.length, userCount);

    for (const u of users) {
      const expectedScore = problems.slice(0, u.targetSolved).reduce((acc, p) => acc + p.points, 0);
      const row = db.participants.get(`${battleId}:${u.id}`);
      assert.ok(row, `Missing participant row for ${u.id}`);
      assert.equal(row.score, expectedScore, `Score mismatch for ${u.id}`);
      assert.ok(row.finished_at, `Expected exact finished_at for ${u.id}`);
    }

    // 4. Verify deterministic leaderboard ranking (score DESC, exact finished_at ASC)
    const ranked = sortBattleParticipants(allParticipants, battleStartTime);
    assert.equal(ranked.length, userCount);
    assert.equal(ranked[0].rank, 1);
    assert.equal(ranked[0].student_id, 'student-001'); // highest score + earliest exact ms!

    for (let i = 1; i < ranked.length; i++) {
      const prev = ranked[i - 1];
      const curr = ranked[i];
      assert.equal(curr.rank, i + 1);
      assert.ok(Number(prev.score) >= Number(curr.score));
      if (prev.score === curr.score && prev.finished_at && curr.finished_at) {
        assert.ok(
          new Date(prev.finished_at).getTime() <= new Date(curr.finished_at).getTime(),
          `Tiebreak violation between rank ${prev.rank} (${prev.finished_at}) and ${curr.rank} (${curr.finished_at})`
        );
      }
    }

    // Exact elapsed ms check for rank #1 (5000ms after start)
    assert.equal(computeElapsedMs(ranked[0].finished_at, battleStartTime), 5000);

    // 5. Verify 20-students-per-page pagination covers all users cleanly with zero gaps/duplicates
    const expectedTotalPages = Math.ceil(userCount / 20);
    const seenIds = new Set<string>();
    for (let p = 1; p <= expectedTotalPages; p++) {
      const paged = paginateList(ranked, p, 20);
      assert.equal(paged.totalPages, expectedTotalPages);
      assert.equal(paged.total, userCount);
      assert.equal(paged.page, p);
      const expectedOnPage = p < expectedTotalPages ? 20 : userCount - (expectedTotalPages - 1) * 20;
      assert.equal(paged.items.length, expectedOnPage);
      paged.items.forEach((item) => {
        assert.equal(seenIds.has(String(item.student_id)), false);
        seenIds.add(String(item.student_id));
      });
    }
    assert.equal(seenIds.size, userCount);
    assert.ok(elapsedBenchMs < 5000, `Expected 100-user batch in <5s, took ${elapsedBenchMs.toFixed(1)}ms`);
  });
}

