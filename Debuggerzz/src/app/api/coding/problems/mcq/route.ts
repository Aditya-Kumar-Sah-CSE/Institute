import { NextResponse } from 'next/server';
import { getCodeArenaActor, slugifyProblem } from '@/features/code-arena/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  getMcqLanguageForMode,
  validateMcqAuthoringInput,
} from '@/features/code-arena/lib/mcq';
import {
  buildMcqTestCaseSeeds,
  createMcqConstraintsPayload,
  insertProblemWithTestCasesSafely,
} from '@/features/code-arena/lib/internalSources';

export async function POST(request: Request) {
  try {
    const { supabase, user, isInstructor } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
        { status: 401 }
      );
    }

    if (!isInstructor) {
      return NextResponse.json(
        { success: false, error: { code: 'FORBIDDEN', message: 'Only instructors can create battle MCQ questions.' } },
        { status: 403 }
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

    const constraintsPayload = createMcqConstraintsPayload(
      validation.selectionMode,
      validation.options
    );
    const testCaseRows = buildMcqTestCaseSeeds(
      validation.selectionMode,
      validation.options,
      validation.correctIndices
    );

    const { problem: createdProblem, error: saveError, status: saveStatus } =
      await insertProblemWithTestCasesSafely({
        supabase,
        getAdminClient: async () => {
          try {
            return await createAdminClient();
          } catch {
            return null;
          }
        },
        isInstructor,
        userId: user.id,
        problemPayload: {
          title: validation.title,
          slug,
          description: validation.description,
          difficulty: validation.difficulty,
          tags,
          constraints: constraintsPayload,
          explanation:
            typeof body.explanation === 'string' && body.explanation.trim()
              ? body.explanation.trim()
              : null,
          supported_languages: [mcqLang],
          source_type: 'INTERNAL',
          // Must be published so battle students pass coding_submissions RLS checks
          is_published: true,
        },
        testCaseRows,
      });

    if (!createdProblem) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'DATABASE_ERROR',
            message: saveError || 'Failed to save MCQ question.',
          },
        },
        { status: saveStatus || 400 }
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

