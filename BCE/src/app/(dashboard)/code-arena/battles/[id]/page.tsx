import { notFound } from 'next/navigation';
import { unstable_cache } from 'next/cache';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { createAdminClient } from '@/lib/supabase/server';
import BattleArenaClient from '@/features/code-arena/components/BattleArenaClient';
import { hydrateBattleBranding } from '@/features/code-arena/lib/battleBranding';
import { sortBattleParticipants } from '@/features/code-arena/lib/battleService';
import '@/features/code-arena/components/CodeArena.css';

function fetchCachedBattleProblemsAndSamples(battleId: string) {
  return unstable_cache(
    async () => {
      const adminClient = await getOptionalAdminClient();
      if (!adminClient) return { problems: [], samples: [] };

      const { data: problemLinks } = await adminClient
        .from('coding_battle_problems')
        .select(
          'points, order_index, coding_problems(id, title, slug, difficulty, tags, description, constraints, input_format, output_format, supported_languages, source_type, external_platform, external_problem_id, external_url, explanation, follow_up)'
        )
        .eq('battle_id', battleId)
        .order('order_index', { ascending: true });

      const problems = (problemLinks || []).map((link: any) => ({
        ...link.coding_problems,
        points: link.points,
        orderIndex: link.order_index,
      }));

      let allSamples: any[] = [];
      if (problems.length > 0) {
        const problemIds = problems.map((p: any) => p.id);
        const { data: fetchedSamples } = await adminClient
          .from('coding_problem_test_cases')
          .select('id, problem_id, input, expected_output, sample_name, order_index')
          .in('problem_id', problemIds)
          .eq('is_hidden', false)
          .order('order_index', { ascending: true });
        allSamples = fetchedSamples || [];
      }

      return { problems, samples: allSamples };
    },
    [`battle-problems-v1-${battleId}`],
    { revalidate: 30, tags: [`battle-problems-${battleId}`] }
  )();
}

export default async function BattleRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params;
  const battleId = resolvedParams.id;
  const { supabase, user, isInstructor } = await getCodeArenaActor();
  if (!user) return null;

  // 1. Fetch battle details (select * so organizer_name, organizer_logo, team settings, and branding all load immediately) + viewer profile name
  const [{ data: rawBattle }, { data: viewerProfile }] = await Promise.all([
    supabase
      .from('coding_battles')
      .select('*, profiles:created_by(full_name:name, role)')
      .eq('id', battleId)
      .maybeSingle(),
    supabase
      .from('profiles')
      .select('name, role, avatar_url')
      .eq('id', user.id)
      .maybeSingle(),
  ]);

  if (!rawBattle) return notFound();
  const battle = hydrateBattleBranding(rawBattle);

  // 2. Fetch linked battle problems + samples through per-battle cached loader so 50-100 concurrent joins avoid redundant DB load
  let { problems, samples: allSamples } = await fetchCachedBattleProblemsAndSamples(battleId);
  if (problems.length === 0) {
    const adminClient = await createAdminClient();
    const { data: problemLinks } = await adminClient
      .from('coding_battle_problems')
      .select(
        'points, order_index, coding_problems(id, title, slug, difficulty, tags, description, constraints, input_format, output_format, supported_languages, source_type, external_platform, external_problem_id, external_url, explanation, follow_up)'
      )
      .eq('battle_id', battleId)
      .order('order_index', { ascending: true });
    problems = (problemLinks || []).map((link: any) => ({
      ...link.coding_problems,
      points: link.points,
      orderIndex: link.order_index,
    }));
    if (problems.length > 0) {
      const problemIds = problems.map((p: any) => p.id);
      const { data: fetchedSamples } = await adminClient
        .from('coding_problem_test_cases')
        .select('id, problem_id, input, expected_output, sample_name, order_index')
        .in('problem_id', problemIds)
        .eq('is_hidden', false)
        .order('order_index', { ascending: true });
      allSamples = fetchedSamples || [];
    }
  }

  // Fetch sample test cases mapped per problem and sanitize explanations per battle state
  let problemsWithSamples = problems;
  if (problems.length > 0) {
    const canRevealExplanation = battle.status === 'COMPLETED';
    problemsWithSamples = problems.map((p: any) => {
      const problemSamples = (allSamples || [])
        .filter((s: any) => s.problem_id === p.id)
        .map((s: any) => ({
          id: s.id,
          input: s.input,
          output: s.expected_output,
          expected_output: s.expected_output,
          sample_name: s.sample_name || `Sample #${s.order_index + 1}`,
          order_index: s.order_index,
        }));
      return {
        ...p,
        explanation: canRevealExplanation ? p.explanation : null,
        follow_up: canRevealExplanation ? p.follow_up : null,
        samples: problemSamples,
        examples: problemSamples,
      };
    });
  }

  // 3. Fetch participants roster ordered deterministically by score DESC, exact finished_at ASC
  const { data: rawParticipants } = await supabase
    .from('coding_battle_participants')
    .select('student_id, score, rank, joined_at, finished_at, is_flagged, suspicious_paste_count, tab_switch_count, focus_loss_count, devtools_count, profiles(id, full_name:name, email, avatar_url)')
    .eq('battle_id', battleId)
    .order('score', { ascending: false })
    .order('finished_at', { ascending: true, nullsFirst: false });

  const participants = sortBattleParticipants(rawParticipants || [], battle.start_time || null);

  // 4. Set initial testcases for first problem from our fetched samples
  const initialTestCases = problemsWithSamples.length > 0 ? problemsWithSamples[0].samples : [];
  const enrichedCurrentUser = {
    ...user,
    name: viewerProfile?.name || user.user_metadata?.name || null,
    avatar_url: viewerProfile?.avatar_url || null,
  };

  return (
    <BattleArenaClient
      battle={battle}
      problems={problemsWithSamples}
      participants={participants || []}
      initialTestCases={initialTestCases}
      currentUser={enrichedCurrentUser}
      isInstructor={isInstructor}
    />
  );
}
