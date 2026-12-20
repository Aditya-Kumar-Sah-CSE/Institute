import { NextResponse } from 'next/server';
import { getCodeArenaActor } from '@/features/code-arena/server';

export async function GET(request: Request) {
  try {
    const { supabase, user } = await getCodeArenaActor();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const q = searchParams.get('q')?.trim() || '';
    const platform = searchParams.get('platform')?.toUpperCase() || '';
    const difficulty = searchParams.get('difficulty')?.toUpperCase() || '';
    const tag = searchParams.get('tag')?.trim().toLowerCase() || '';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));
    const cursor = searchParams.get('cursor')?.trim() || '';
    const includeCount = searchParams.get('include_count') !== '0' && !cursor;
    const offset = (page - 1) * limit;

    // Lean list projection — excludes constraints, description, examples, starter_code, test_cases
    let query = supabase
      .from('coding_problems')
      .select(
        'id, title, slug, difficulty, tags, source_type, external_platform, external_problem_id, external_url, time_limit_ms, memory_limit_mb, created_at',
        includeCount ? { count: 'estimated' } : undefined
      )
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    // Keyset cursor support: "<ISO created_at>|<uuid>"
    if (cursor && cursor.includes('|')) {
      const [cTime, cId] = cursor.split('|');
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cId || '');
      const validTime = cTime && !Number.isNaN(Date.parse(cTime));
      if (validTime && isUuid) {
        query = query.or(`created_at.lt.${cTime},and(created_at.eq.${cTime},id.lt.${cId})`);
      }
      query = query.limit(limit + 1);
    } else {
      query = query.range(offset, offset + limit);
    }

    // Platform filter
    if (platform && ['CODEFORCES', 'LEETCODE', 'INTERNAL'].includes(platform)) {
      if (platform === 'INTERNAL') {
        query = query.is('external_platform', null);
      } else {
        query = query.eq('external_platform', platform);
      }
    }

    // Difficulty filter
    if (difficulty && ['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
      query = query.eq('difficulty', difficulty);
    }

    // Search filter — strip PostgREST logic chars before interpolating into .or()
    if (q) {
      const safeQ = q.replace(/[,()*%\\]/g, ' ').trim();
      if (safeQ) {
        query = query.or(`title.ilike.%${safeQ}%,slug.ilike.%${safeQ}%,external_problem_id.ilike.%${safeQ}%`);
      }
    }

    // Tag filter — use contains for array column
    if (tag) {
      query = query.contains('tags', [tag]);
    }

    const { data: rawProblems, error, count } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const fetched = rawProblems || [];
    const hasNextPage = fetched.length > limit;
    const problems = hasNextPage ? fetched.slice(0, limit) : fetched;
    const pageIds = problems.map((p: any) => p.id).filter(Boolean);
    const lastRow = problems[problems.length - 1] as any;
    const nextCursor = hasNextPage && lastRow ? `${lastRow.created_at}|${lastRow.id}` : null;

    // Single parallel round-trip scoped strictly to the <=50 returned page IDs
    const [subsRes, cfRes] = await Promise.all([
      pageIds.length > 0
        ? supabase
            .from('coding_submissions')
            .select('problem_id, status')
            .eq('student_id', user.id)
            .in('problem_id', pageIds)
        : Promise.resolve({ data: [] as any[] }),
      supabase
        .from('student_external_accounts')
        .select('metadata')
        .eq('student_id', user.id)
        .eq('platform', 'CODEFORCES')
        .maybeSingle(),
    ]);

    const solvedProblemIds = new Set<string>();
    const attemptedProblemIds = new Set<string>();
    for (const s of (subsRes.data || []) as any[]) {
      attemptedProblemIds.add(s.problem_id);
      if (s.status === 'ACCEPTED') solvedProblemIds.add(s.problem_id);
    }

    let cfSolvedSet = new Set<string>();
    const cfIds = (cfRes.data as any)?.metadata?.cf_solved_ids;
    if (Array.isArray(cfIds)) {
      cfSolvedSet = new Set(cfIds.map((id: string) => String(id).toUpperCase()));
    }

    // Enrich problems with solved status
    const enrichedProblems = problems.map((p: any) => {
      let solvedStatus: 'solved' | 'attempted' | 'unsolved' = 'unsolved';
      if (solvedProblemIds.has(p.id)) {
        solvedStatus = 'solved';
      } else if (attemptedProblemIds.has(p.id)) {
        solvedStatus = 'attempted';
      } else if (p.external_platform === 'CODEFORCES' && p.external_problem_id) {
        if (cfSolvedSet.has(p.external_problem_id.toUpperCase())) {
          solvedStatus = 'solved';
        }
      }
      return { ...p, solvedStatus };
    });

    // Get unique tags for filter options from the current page
    const allTags = new Set<string>();
    problems.forEach((p: any) => {
      if (p.tags && Array.isArray(p.tags)) {
        p.tags.forEach((t: string) => allTags.add(t));
      }
    });

    const totalVal = typeof count === 'number' ? count : null;
    return NextResponse.json(
      {
        data: enrichedProblems,
        pagination: {
          page,
          limit,
          total: totalVal ?? 0,
          totalPages: totalVal !== null ? Math.ceil(totalVal / limit) : 0,
          has_next_page: hasNextPage,
          next_cursor: nextCursor,
        },
        availableTags: Array.from(allTags).sort(),
      },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}
