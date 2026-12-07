import { NextResponse, after } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { judgeService, getCachedHiddenTests, setCachedHiddenTests } from '@/features/code-arena/judge';
import type { CodeLanguage } from '@/features/code-arena/types';
import { createHash } from 'crypto';
import {
  gradeMcqSubmission,
  isMcqLanguage,
  parseMcqAnswerKeyFromTests,
} from '@/features/code-arena/lib/mcq';
import { syncBattleParticipantScore } from '@/features/code-arena/lib/battleService';

// Short 5-second submission deduplication cache (userId + problemId + language + codeHash)
const submissionDedupeMap = new Map<string, number>();

function isDuplicateSubmission(userId: string, problemId: string, language: string, sourceCode: string): boolean {
  const hash = createHash('md5').update(sourceCode.trim()).digest('hex');
  const key = `${userId}:${problemId}:${language}:${hash}`;
  const now = Date.now();
  const lastTime = submissionDedupeMap.get(key);

  if (lastTime && now - lastTime < 5000) {
    return true;
  }
  submissionDedupeMap.set(key, now);
  // Cleanup old dedupe entries periodically
  if (submissionDedupeMap.size > 500) {
    for (const [k, time] of submissionDedupeMap.entries()) {
      if (now - time > 10000) submissionDedupeMap.delete(k);
    }
  }
  return false;
}

export async function POST(request: Request) {
  const { supabase, user, isInstructor, profile } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }, { status: 401 });
  }

  const { checkRateLimit } = await import('@/lib/rate-limit');
  const rl = checkRateLimit(`submitCode:${user.id}`, 40, 60000);
  if (!rl.success) {
    return NextResponse.json({ success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: rl.error } }, { status: 429 });
  }

  try {
    const body = await request.json();
    const { problemId, battleId = null, language, sourceCode, isVirtualPractice = false } = body as {
      problemId?: string;
      battleId?: string | null;
      language?: CodeLanguage | 'mcq_single' | 'mcq_multi';
      sourceCode?: string;
      isVirtualPractice?: boolean;
    };

    if (!problemId || !language || !sourceCode?.trim()) {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_INPUT', message: 'Problem, language and source code are required.' } },
        { status: 400 }
      );
    }

    // Submission Deduplication Check
    if (isDuplicateSubmission(user.id, problemId, language, sourceCode)) {
      return NextResponse.json(
        { success: false, error: { code: 'DUPLICATE_SUBMISSION', message: 'Identical solution was submitted seconds ago. Please wait before re-submitting.' } },
        { status: 429 }
      );
    }

    // Local/device-stored problem handling (zero Supabase database requirement)
    const isLocalProblem = problemId.startsWith('local-');
    if (isLocalProblem) {
      if (isMcqLanguage(language)) {
        return NextResponse.json(
          { success: false, error: { code: 'INVALID_LOCAL_MCQ', message: 'MCQ questions must be saved on the server.' } },
          { status: 400 }
        );
      }
      const clientTestCases = Array.isArray((body as any).testCases) ? (body as any).testCases : [];
      const clientSig = (body as any).signature || null;

      const result = await judgeService.execute({
        problemId,
        language: language as CodeLanguage,
        sourceCode,
        testCases: clientTestCases.map((tc: any) => ({
          input: tc.input || '',
          expectedOutput: tc.expectedOutput || '',
        })),
        signature: clientSig,
        timeLimitMs: 2000,
        memoryLimitMb: 256,
      });

      const localSubId = `local-sub-${Date.now()}`;
      const localResultData = {
        id: localSubId,
        status: result.status,
        passed_tests: result.passedTests,
        total_tests: result.totalTests,
        compiler_output: result.compilerOutput,
        runtime_output: result.runtimeOutput,
        execution_time_ms: 12,
        memory_used_mb: 14.5,
        xp_awarded: 0,
        created_at: new Date().toISOString(),
      };

      return NextResponse.json({ success: true, data: localResultData }, { status: 201 });
    }

    const adminClient = await getOptionalAdminClient();
    const dbClient = adminClient || supabase;

    let { data: problem, error: problemErr } = await dbClient
      .from('coding_problems')
      .select('id, title, difficulty, time_limit_ms, memory_limit_mb, supported_languages, is_published, created_by')
      .eq('id', problemId)
      .single();

    if ((problemErr || !problem) && adminClient) {
      const fallback = await supabase
        .from('coding_problems')
        .select('id, title, difficulty, time_limit_ms, memory_limit_mb, supported_languages, is_published, created_by')
        .eq('id', problemId)
        .single();
      problem = fallback.data;
    }

    if (!problem || !(problem.supported_languages || []).includes(language)) {
      return NextResponse.json(
        { success: false, error: { code: 'PROBLEM_UNAVAILABLE', message: 'Problem or language is not available.' } },
        { status: 400 }
      );
    }

    let finalBattleId = battleId;

    // SERVER-AUTHORITATIVE BATTLE EXPIRY & MEMBERSHIP GUARD
    if (battleId) {
      let { data: battle, error: battleErr } = await dbClient
        .from('coding_battles')
        .select('id, status, end_time, created_by, visibility, batch_id, max_participants')
        .eq('id', battleId)
        .single();

      if ((battleErr || !battle) && adminClient) {
        const fallback = await supabase
          .from('coding_battles')
          .select('id, status, end_time, created_by, visibility, batch_id, max_participants')
          .eq('id', battleId)
          .single();
        battle = fallback.data;
      }

      if (!battle) {
        return NextResponse.json(
          { success: false, error: { code: 'BATTLE_NOT_FOUND', message: 'Battle not found.' } },
          { status: 404 }
        );
      }

      const { data: battleProblemLink } = await dbClient
        .from('coding_battle_problems')
        .select('id')
        .eq('battle_id', battleId)
        .eq('problem_id', problemId)
        .maybeSingle();

      if (!battleProblemLink && battle.created_by !== user.id && !isInstructor) {
        return NextResponse.json(
          { success: false, error: { code: 'PROBLEM_NOT_IN_BATTLE', message: 'This problem is not part of the selected battle.' } },
          { status: 403 }
        );
      }

      if (isVirtualPractice) {
        if (battle.status !== 'COMPLETED' && battle.status !== 'CANCELLED') {
          return NextResponse.json(
            { success: false, error: { code: 'BATTLE_ACTIVE', message: 'This battle is not completed yet.' } },
            { status: 400 }
          );
        }
        finalBattleId = null;
      } else {
        if (battle.status === 'COMPLETED' || battle.status === 'CANCELLED') {
          return NextResponse.json(
            { success: false, error: { code: 'BATTLE_ENDED', message: 'This battle has ended. Submissions are no longer accepted.' } },
            { status: 403 }
          );
        }

        if (battle.status !== 'LIVE') {
          return NextResponse.json(
            { success: false, error: { code: 'BATTLE_NOT_LIVE', message: 'Battle is not active.' } },
            { status: 409 }
          );
        }

        const now = new Date();
        if (!battle.end_time || now >= new Date(battle.end_time)) {
          await dbClient
            .from('coding_battles')
            .update({ status: 'COMPLETED' })
            .eq('id', battleId);

          return NextResponse.json(
            { success: false, error: { code: 'BATTLE_ENDED', message: 'Battle time has expired. Submissions are closed.' } },
            { status: 403 }
          );
        }

        // Ensure submitter is enrolled in this live battle (auto-enroll eligible visitors / hosts so RLS never fails)
        const { data: existingParticipant } = await dbClient
          .from('coding_battle_participants')
          .select('id')
          .eq('battle_id', battleId)
          .eq('student_id', user.id)
          .maybeSingle();

        if (!existingParticipant) {
          const isHostOrInstructor = battle.created_by === user.id || isInstructor;
          const isBatchEligible = !battle.batch_id || battle.batch_id === profile?.graduation_period;
          if (!isHostOrInstructor && !isBatchEligible) {
            return NextResponse.json(
              { success: false, error: { code: 'BATTLE_FORBIDDEN', message: 'You are not eligible to submit in this battle.' } },
              { status: 403 }
            );
          }

          if (!isHostOrInstructor) {
            const { count } = await dbClient
              .from('coding_battle_participants')
              .select('*', { count: 'exact', head: true })
              .eq('battle_id', battleId);
            const maxLimit = battle.max_participants || 25;
            if ((count || 0) >= maxLimit) {
              return NextResponse.json(
                { success: false, error: { code: 'BATTLE_FULL', message: `This battle has reached its ${maxLimit} participant limit.` } },
                { status: 409 }
              );
            }
          }

          await dbClient.from('coding_battle_participants').insert({
            battle_id: battleId,
            student_id: user.id,
            score: 0,
          });
        }
      }
    } else if (!problem.is_published && problem.created_by !== user.id && !isInstructor) {
      return NextResponse.json(
        { success: false, error: { code: 'PROBLEM_UNAVAILABLE', message: 'This problem is not published yet.' } },
        { status: 403 }
      );
    }

    // Execute Judge Test Cases / MCQ Answer Key (using admin client + 5-min server cache so RLS never blocks hidden keys)
    let tests = getCachedHiddenTests(problemId);
    if (!tests) {
      let dbTests: any[] | null = null;
      let dbTestsErr: any = null;
      if (adminClient) {
        const res = await adminClient
          .from('coding_problem_test_cases')
          .select('input, expected_output, sample_name, is_hidden')
          .eq('problem_id', problemId)
          .order('order_index', { ascending: true });
        dbTests = res.data;
        dbTestsErr = res.error;
      }

      if (!adminClient || dbTestsErr) {
        if (dbTestsErr) {
          console.error('[SUBMISSIONS] Failed to fetch hidden test cases via admin client:', dbTestsErr.message);
        }
        const { data: userTests, error: userTestsErr } = await supabase
          .from('coding_problem_test_cases')
          .select('input, expected_output, sample_name, is_hidden')
          .eq('problem_id', problemId)
          .order('order_index', { ascending: true });

        if (userTestsErr) {
          return NextResponse.json(
            {
              success: false,
              error: {
                code: 'TESTCASE_FETCH_FAILED',
                message: 'Could not verify test cases right now due to server database configuration.',
              },
            },
            { status: 500 }
          );
        }

        tests = userTests || [];
      } else {
        tests = dbTests || [];
        if (tests.length > 0) {
          setCachedHiddenTests(problemId, tests);
        }
      }
    }

    let result;
    if (isMcqLanguage(language)) {
      const answerKey = parseMcqAnswerKeyFromTests(tests);
      if (!answerKey) {
        return NextResponse.json(
          { success: false, error: { code: 'MCQ_KEY_MISSING', message: 'MCQ answer key is not configured for this question.' } },
          { status: 400 }
        );
      }

      const graded = gradeMcqSubmission({
        selectionMode: language === 'mcq_multi' ? 'multiple' : 'single',
        correctIndices: answerKey.correctIndices,
        sourceCode,
      });

      if (!graded.valid) {
        return NextResponse.json(
          { success: false, error: { code: 'INVALID_MCQ_SUBMISSION', message: graded.error || 'Invalid MCQ selection.' } },
          { status: 400 }
        );
      }

      result = {
        status: graded.status,
        passedTests: graded.passedTests,
        totalTests: graded.totalTests,
        compilerOutput: null,
        runtimeOutput: JSON.stringify({
          type: 'MCQ',
          selectionMode: answerKey.selectionMode,
          selectedIndices: graded.selectedIndices,
          correct: graded.status === 'ACCEPTED',
        }),
      };
    } else {
      const testCasesToRun = (tests && tests.length > 0)
        ? tests
            .filter((t: any) => !String(t?.sample_name || '').startsWith('__MCQ_'))
            .map((testCase: any) => ({
              input: testCase.input,
              expectedOutput: testCase.expected_output || testCase.expectedOutput || '',
            }))
        : (Array.isArray((body as any).testCases) ? (body as any).testCases : []);

      result = await judgeService.execute({
        problemId,
        language,
        sourceCode,
        signature: (body as any).signature || null,
        testCases: testCasesToRun,
        timeLimitMs: problem.time_limit_ms,
        memoryLimitMb: problem.memory_limit_mb,
      });
    }

    // Redact hidden testcase inputs and expected/actual outputs before persisting or returning to students
    let sanitizedRuntimeOutput = result.runtimeOutput;
    if (result.runtimeOutput && tests && tests.some((t: any) => t.is_hidden)) {
      try {
        const parsed = JSON.parse(result.runtimeOutput);
        if (Array.isArray(parsed)) {
          sanitizedRuntimeOutput = JSON.stringify(
            parsed.map((item: any, idx: number) =>
              tests[idx]?.is_hidden
                ? {
                    ...item,
                    input: '[Hidden Test Case]',
                    expectedOutput: '[Hidden]',
                    actualOutput: '[Hidden]',
                    isHidden: true,
                  }
                : item
            )
          );
        }
      } catch {
        sanitizedRuntimeOutput = result.runtimeOutput;
      }
    }

    const submissionPayload = {
      student_id: user.id,
      problem_id: problemId,
      battle_id: finalBattleId,
      language,
      source_code: sourceCode,
      status: result.status,
      passed_tests: result.passedTests,
      total_tests: result.totalTests,
      compiler_output: result.compilerOutput,
      runtime_output: sanitizedRuntimeOutput,
    };

    let { data, error } = await dbClient
      .from('coding_submissions')
      .insert(submissionPayload)
      .select('id, status, passed_tests, total_tests, compiler_output, runtime_output, created_at')
      .single();

    if (error && adminClient && /invalid api key|jwt|service_role/i.test(error.message || '')) {
      const fallback = await supabase
        .from('coding_submissions')
        .insert(submissionPayload)
        .select('id, status, passed_tests, total_tests, compiler_output, runtime_output, created_at')
        .single();
      data = fallback.data;
      error = fallback.error;
    }

    let xpAwarded = 0;
    if (result.status === 'ACCEPTED') {
      const diff = ((problem as any)?.difficulty || 'EASY').toUpperCase();
      xpAwarded = diff === 'HARD' ? 20 : diff === 'MEDIUM' ? 10 : 5;
    }

    let battleScoreUpdate: { score: number; finished_at: string } | null = null;

    if (!error && data && data.status === 'ACCEPTED') {
      // Synchronously update battle score + exact final submission timestamp before returning
      // so concurrent/serverless requests never drop score updates or stale the leaderboard.
      if (finalBattleId) {
        try {
          battleScoreUpdate = await syncBattleParticipantScore({
            adminClient: dbClient,
            battleId: finalBattleId,
            userId: user.id,
            problemId,
            submissionCreatedAt: data.created_at,
          });
        } catch (battleErr) {
          console.error('[BATTLE SCORE SYNC ERROR]', battleErr);
        }
      }

      // Non-blocking post-submission XP, activity, and badge updates scheduled via Next.js after()
      const scheduleBackgroundTask = (fn: () => Promise<void>) => {
        try {
          after(fn);
        } catch {
          void fn();
        }
      };

      scheduleBackgroundTask(async () => {
        try {
          // 1. Check if already solved
          const { data: alreadySolved } = await dbClient
            .from('student_completed_problems')
            .select('id')
            .eq('student_id', user.id)
            .eq('platform', 'SMART_LEARN')
            .eq('problem_id', problemId)
            .maybeSingle();

          const isNewSolve = !alreadySolved;

          // 2. Perform parallelized activity & completion updates
          const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
          });
          const today = formatter.format(new Date());

          const tasks: Promise<any>[] = [];

          if (isNewSolve) {
            const awardXpTask = (async () => {
              try {
                const { awardXP } = await import('@/features/auth/actions/auth');
                await awardXP(user.id, xpAwarded, `Solved Coding Problem: ${(problem as any)?.title || problemId}`, 'code_arena', problemId);
              } catch (xErr) {
                console.error('[XP] Failed to award XP:', xErr);
              }
            })();
            tasks.push(awardXpTask);

            const updateActivityTask = (async () => {
              const { data: profileRow } = await dbClient.from('profiles').select('institution_id').eq('id', user.id).single();
              const { data: currentActivity } = await dbClient
                .from('daily_coding_activity')
                .select('problems_solved')
                .eq('user_id', user.id)
                .eq('date', today)
                .maybeSingle();

              if (currentActivity) {
                await dbClient.from('daily_coding_activity')
                  .update({ problems_solved: currentActivity.problems_solved + 1, updated_at: new Date().toISOString() })
                  .eq('user_id', user.id).eq('date', today);
              } else {
                await dbClient.from('daily_coding_activity')
                  .insert({ user_id: user.id, institution_id: profileRow?.institution_id || null, date: today, problems_solved: 1 });
              }
            })();
            tasks.push(updateActivityTask);
          }

          const updateSolvedTask = (async () => {
            await dbClient
              .from('student_completed_problems')
              .upsert({
                student_id: user.id,
                platform: 'SMART_LEARN',
                problem_id: problemId,
                solved_at: new Date().toISOString(),
              }, { onConflict: 'student_id,platform,problem_id' });
          })();
          tasks.push(updateSolvedTask);

          const triggerBadgesTask = (async () => {
            try {
              const { checkBadges } = await import('@/features/gamification/actions/gamification');
              await checkBadges(user.id);
            } catch (badgeErr) {
              console.error('[BADGES] Failed to trigger checkBadges:', badgeErr);
            }
          })();
          tasks.push(triggerBadgesTask);

          await Promise.allSettled(tasks);

          // Targeted Revalidation
          if (isNewSolve) {
            const { revalidatePath } = await import('next/cache');
            revalidatePath('/leaderboard');
            revalidatePath('/code-arena/profile');
            revalidatePath('/code-arena');
          }
        } catch (postErr) {
          console.error('Failed post-submission tasks:', postErr);
        }
      });
    }

    return error
      ? NextResponse.json({ success: false, error: { code: 'DATABASE_ERROR', message: error.message } }, { status: 400 })
      : NextResponse.json(
          {
            success: true,
            data: {
              ...data,
              xp_awarded: xpAwarded,
              coins_awarded: 0,
              battle_score: battleScoreUpdate?.score ?? null,
              battle_finished_at: battleScoreUpdate?.finished_at ?? null,
            },
          },
          { status: 201 }
        );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'SERVER_ERROR', message: err.message || 'Submission failed' } },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const { supabase, user } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(request.url);
  const problemId = url.searchParams.get('problemId');
  const battleId = url.searchParams.get('battleId');

  let query = supabase
    .from('coding_submissions')
    .select('id, student_id, problem_id, battle_id, language, status, score, passed_tests, total_tests, execution_time_ms, created_at');

  let isHostOrInstructor = false;
  if (battleId) {
    const { data: battle } = await supabase
      .from('coding_battles')
      .select('created_by')
      .eq('id', battleId)
      .maybeSingle();

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    isHostOrInstructor =
      battle?.created_by === user.id ||
      ['admin', 'instructor', 'developer'].includes(profile?.role || '');
  }

  if (!isHostOrInstructor) {
    query = query.eq('student_id', user.id);
  }

  if (problemId) {
    query = query.eq('problem_id', problemId);
  }

  if (battleId) {
    query = query.eq('battle_id', battleId);
  }

  query = query.order('created_at', { ascending: false }).limit(100);
  const { data, error } = await query;

  return error
    ? NextResponse.json({ success: false, error: { message: error.message } }, { status: 400 })
    : NextResponse.json({ success: true, data });
}
