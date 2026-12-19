import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { enrichProblemWithExternalLinks } from '@/features/code-arena/utils/externalLinksServer';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { supabase, user, isInstructor } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: problem, error } = await supabase
      .from('coding_problems')
      .select('*, coding_problem_test_cases(id, input, expected_output, is_hidden, sample_name, order_index)')
      .eq('id', id)
      .single();

    if (error || !problem) {
      return NextResponse.json({ error: 'Problem not found.' }, { status: 404 });
    }

    // Filter hidden testcases for security so expected outputs of hidden tests are never leaked
    const allTestCases = problem.coding_problem_test_cases || [];
    const safeTestCases = allTestCases.map((tc: any) => {
      if (tc.is_hidden && problem.created_by !== user.id) {
        return {
          id: tc.id,
          is_hidden: true,
          sample_name: tc.sample_name,
          order_index: tc.order_index,
        };
      }
      return tc;
    });

    // Separate public samples into examples
    const examples = allTestCases
      .filter((tc: any) => !tc.is_hidden)
      .sort((a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0))
      .map((tc: any) => ({
        input: tc.input || '',
        output: tc.expected_output || '',
        explanation: tc.sample_name || undefined,
      }));

    const visibleCases = allTestCases.filter((tc: any) => !tc.is_hidden);
    const isCreator = problem.created_by === user.id;
    let constraintTestCase = null;
    if (isCreator && allTestCases.length > 0) {
      const boundaryCase = allTestCases[allTestCases.length - 1];
      constraintTestCase = {
        input: boundaryCase.input,
        expectedOutput: boundaryCase.expected_output,
        name: `Constraint (${boundaryCase.sample_name || 'Boundary'})`
      };
    } else if (visibleCases.length > 0) {
      const lastVisible = visibleCases[visibleCases.length - 1];
      constraintTestCase = {
        input: lastVisible.input || '',
        expectedOutput: lastVisible.expected_output || '',
        name: `Sample (${lastVisible.sample_name || 'Example'})`
      };
    }

    // Hide explanations/follow_up when this problem belongs to an active non-completed battle
    let hideExplanation = false;
    if (!isInstructor && problem.created_by !== user.id) {
      const adminClient = await getOptionalAdminClient();
      const { data: activeLinks } = await (adminClient || supabase)
        .from('coding_battle_problems')
        .select('coding_battles!inner(status)')
        .eq('problem_id', id)
        .in('coding_battles.status', ['LOBBY', 'SCHEDULED', 'LIVE'])
        .limit(1);
      hideExplanation = Array.isArray(activeLinks) && activeLinks.length > 0;
    }

    const enrichedProblem = enrichProblemWithExternalLinks(problem);
    const normalizedData = {
      ...enrichedProblem,
      explanation: hideExplanation ? null : enrichedProblem.explanation,
      follow_up: hideExplanation ? null : enrichedProblem.follow_up,
      statement: enrichedProblem.description,
      inputDescription: enrichedProblem.input_format,
      outputDescription: enrichedProblem.output_format,
      constraints: enrichedProblem.constraints,
      sourceUrl: enrichedProblem.external_url,
      platform: enrichedProblem.source_type || enrichedProblem.external_platform || 'INTERNAL',
      externalProblemId: enrichedProblem.external_problem_id,
      examples,
      testCases: safeTestCases,
      constraintTestCase,
    };

    return NextResponse.json({ data: normalizedData });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
