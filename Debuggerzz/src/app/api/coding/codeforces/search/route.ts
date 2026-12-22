import { NextResponse } from 'next/server';
import { getCodeArenaActor } from '@/features/code-arena/server';
import { lookupCodeforcesProblemMeta } from '@/lib/coding-platforms/codeforces';

export async function GET(request: Request) {
  const { user, isInstructor } = await getCodeArenaActor();
  if (!user || !isInstructor) return NextResponse.json({ error: 'Instructor access is required.' }, { status: 403 });

  const { checkRateLimit } = await import('@/lib/rate-limit');
  const rl = checkRateLimit(`cfSearch:${user.id}`, 10, 60000);
  if (!rl.success) return NextResponse.json({ error: rl.error }, { status: 429 });
  const value = new URL(request.url).searchParams.get('q')?.trim().toUpperCase();
  const match = value?.match(/(?:CODEFORCES\.COM\/(?:PROBLEMSET\/PROBLEM|CONTEST)\/)?(\d+)\/(?:PROBLEM\/)?([A-Z][A-Z0-9]*)/i)
    || value?.match(/^(\d+)\s*([A-Z][A-Z0-9]*)$/i);
  if (!match) return NextResponse.json({ error: 'Use a Codeforces id such as 4A or its public URL.' }, { status: 400 });
  try {
    const problem = await lookupCodeforcesProblemMeta(match[1], match[2]);
    if (!problem) return NextResponse.json({ error: 'Public Codeforces problem not found.' }, { status: 404 });
    const isFinished = problem.source === 'problemset' || problem.contestPhase === 'FINISHED';
    const externalUrl = isFinished
      ? `https://codeforces.com/problemset/problem/${problem.contestId}/${problem.index}`
      : `https://codeforces.com/contest/${problem.contestId}/problem/${problem.index}`;
    return NextResponse.json({
      data: {
        title: problem.name,
        tags: problem.tags || [],
        rating: problem.rating || null,
        points: problem.points || null,
        contestName: problem.contestName || null,
        contestPhase: problem.contestPhase || null,
        external_problem_id: `${problem.contestId}${problem.index}`,
        external_url: externalUrl,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not contact Codeforces.' }, { status: 502 });
  }
}
