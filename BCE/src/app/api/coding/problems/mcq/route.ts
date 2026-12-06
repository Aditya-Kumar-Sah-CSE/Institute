import { NextResponse } from 'next/server';
import { getCodeArenaActor, slugifyProblem } from '@/features/code-arena/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  getMcqLanguageForMode,
  validateMcqAuthoringInput,
} from '@/features/code-arena/lib/mcq';

export async function POST(request: Request) {
  try {
    const { user, isInstructor } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
        { status: 401 }
      );
    }

    const { checkRateLimitByTier } = await import('@/lib/rate-limit');
    const rl = checkRateLimitByTier(`createMcq:${user.id}`, 'standard');
    if (!rl.success) {
      return NextResponse.json(
        { success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: rl.error } },
        { status: 429 }
      );
    }

    const body = await request.json();
    const validation = validateMcqAuthoringInput({
      title: body.title,
      description: body.description ?? body.question,
      difficulty: body.difficulty,
      selectionMode: body.selectionMode,
      options: body.options,
      correctIndices: body.correctIndices,
    });

    if (!validation.valid) {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_MCQ', message: validation.error } },
        { status: 400 }
      );
    }

    const mcqLang = getMcqLanguageForMode(validation.selectionMode);
    const customTags = Array.isArray(body.tags)
      ? body.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
      : [];
    const tags = Array.from(
      new Set(['mcq', validation.selectionMode === 'multiple' ? 'multi-correct' : 'single-correct', ...customTags])
    );

    const uniqueSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const slug = `${slugifyProblem(validation.title) || 'mcq-question'}-${uniqueSuffix}`;

    const constraintsPayload = JSON.stringify({
      kind: 'MCQ',
      selectionMode: validation.selectionMode,
      options: validation.options,
    });

    const adminClient = await createAdminClient();
    const { data: createdProblem, error: problemErr } = await adminClient
      .from('coding_problems')
      .insert({
        title: validation.title,
        slug,
        description: validation.description,
        difficulty: validation.difficulty,
        tags,
        constraints: constraintsPayload,
        explanation: typeof body.explanation === 'string' && body.explanation.trim() ? body.explanation.trim() : null,
        supported_languages: [mcqLang],
        source_type: 'INTERNAL',
        is_published: Boolean(isInstructor && body.publishToHub === true),
        created_by: user.id,
      })
      .select()
      .single();

    if (problemErr || !createdProblem) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'DATABASE_ERROR',
            message: problemErr?.message || 'Failed to save MCQ question.',
          },
        },
        { status: 400 }
      );
    }

    // Store public options (is_hidden=false) + protected answer key (is_hidden=true, unreadable by students via RLS)
    const { error: tcErr } = await adminClient.from('coding_problem_test_cases').insert([
      {
        problem_id: createdProblem.id,
        input: JSON.stringify({
          selectionMode: validation.selectionMode,
          options: validation.options,
        }),
        expected_output: 'MCQ_OPTIONS',
        is_hidden: false,
        sample_name: '__MCQ_OPTIONS__',
        order_index: 0,
      },
      {
        problem_id: createdProblem.id,
        input: validation.selectionMode,
        expected_output: JSON.stringify({
          selectionMode: validation.selectionMode,
          correctIndices: validation.correctIndices,
        }),
        is_hidden: true,
        sample_name: '__MCQ_ANSWER_KEY__',
        order_index: 1,
      },
    ]);

    if (tcErr) {
      await adminClient.from('coding_problems').delete().eq('id', createdProblem.id);
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'TESTCASE_SAVE_FAILED',
            message: tcErr.message || 'Failed to persist MCQ answer key.',
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          problem: createdProblem,
          mcqConfig: {
            kind: 'MCQ',
            selectionMode: validation.selectionMode,
            options: validation.options,
          },
        },
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'SERVER_ERROR', message: err.message || 'MCQ creation failed' } },
      { status: 500 }
    );
  }
}

