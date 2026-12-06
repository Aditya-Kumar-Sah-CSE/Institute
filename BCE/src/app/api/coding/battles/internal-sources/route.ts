import { NextResponse } from 'next/server';
import { getCodeArenaActor } from '@/features/code-arena/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  fetchCandidatesForSource,
  fetchInternalCatalog,
  filterInternalCandidates,
  materializeCandidateToBattleProblem,
  shuffleAndTake,
  type BattleProblemPayload,
  type InternalDifficultyFilter,
  type InternalItemTypeFilter,
  type InternalSourceKind,
} from '@/features/code-arena/lib/internalSources';

function parseSourceKind(raw: string | null | undefined): InternalSourceKind {
  const upper = String(raw || '').toUpperCase();
  if (upper === 'SHEET' || upper === 'SHEETS') return 'SHEET';
  if (upper === 'COURSE' || upper === 'COURSES') return 'COURSE';
  return 'ALL';
}

function parseDifficultyFilter(raw: string | null | undefined): InternalDifficultyFilter {
  const upper = String(raw || '').toUpperCase();
  if (upper === 'EASY' || upper === 'MEDIUM' || upper === 'HARD') return upper;
  return 'ALL';
}

function parseItemTypeFilter(raw: string | null | undefined): InternalItemTypeFilter {
  const upper = String(raw || '').toUpperCase();
  if (upper === 'CODING' || upper === 'MCQ') return upper;
  return 'ALL';
}

export async function GET(request: Request) {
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
        { success: false, error: { code: 'FORBIDDEN', message: 'Only instructors can browse battle question banks.' } },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode') || 'catalog';

    if (mode === 'catalog') {
      const catalog = await fetchInternalCatalog(supabase);
      return NextResponse.json({ success: true, data: catalog });
    }

    const sourceKind = parseSourceKind(searchParams.get('sourceKind'));
    const sourceId = searchParams.get('sourceId')?.trim() || null;
    const difficulty = parseDifficultyFilter(searchParams.get('difficulty'));
    const itemType = parseItemTypeFilter(searchParams.get('itemType'));
    const q = searchParams.get('q')?.trim() || '';
    const offset = Math.max(0, Number(searchParams.get('offset') || 0) || 0);
    const limit = Math.min(150, Math.max(1, Number(searchParams.get('limit') || 60) || 60));

    const { candidates, sourceTitle, sheetType, error } = await fetchCandidatesForSource(supabase, {
      sourceKind,
      sourceId,
      userId: user.id,
    });

    if (error) {
      return NextResponse.json(
        { success: false, error: { code: 'SOURCE_LOAD_FAILED', message: error } },
        { status: 400 }
      );
    }

    const filtered = filterInternalCandidates(candidates, { difficulty, itemType, q });
    const pageItems = filtered.slice(offset, offset + limit).map((item) => ({
      key: item.key,
      origin: item.origin,
      problemId: item.problemId,
      externalKey: item.externalKey,
      title: item.title,
      difficulty: item.difficulty,
      itemType: item.itemType,
      selectionMode: item.selectionMode || null,
      subtitle: item.subtitle || null,
      tags: item.tags,
      defaultPoints: item.defaultPoints,
      preview: item.description.replace(/\s+/g, ' ').slice(0, 140),
    }));

    return NextResponse.json({
      success: true,
      data: {
        items: pageItems,
        totalCount: filtered.length,
        hasMore: offset + pageItems.length < filtered.length,
        sourceTitle: sourceTitle || null,
        sheetType: sheetType || null,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Failed to load internal sources.' } },
      { status: 500 }
    );
  }
}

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
        { success: false, error: { code: 'FORBIDDEN', message: 'Only instructors can import battle questions.' } },
        { status: 403 }
      );
    }

    const { checkRateLimitByTier } = await import('@/lib/rate-limit');
    const rl = checkRateLimitByTier(`battleInternalSources:${user.id}`, 'standard');
    if (!rl.success) {
      return NextResponse.json(
        { success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: rl.error } },
        { status: 429 }
      );
    }

    const body = await request.json();
    const action = body?.action === 'select' ? 'select' : 'random';
    const sourceKind = parseSourceKind(body?.sourceKind);
    const sourceId = typeof body?.sourceId === 'string' && body.sourceId.trim() ? body.sourceId.trim() : null;
    const difficulty = parseDifficultyFilter(body?.difficulty);
    const itemType = parseItemTypeFilter(body?.itemType);
    const q = typeof body?.q === 'string' ? body.q.trim() : '';
    const count = Math.min(50, Math.max(1, Math.floor(Number(body?.count || 5)) || 5));
    const pointsOverrideRaw = Number(body?.pointsOverride);
    const hasPointsOverride = Number.isFinite(pointsOverrideRaw) && pointsOverrideRaw >= 1 && pointsOverrideRaw <= 1000;

    const excludeProblemIds: string[] = Array.isArray(body?.excludeProblemIds)
      ? body.excludeProblemIds.map((id: unknown) => String(id).trim()).filter(Boolean)
      : [];

    const excludedIdsOrKeys = new Set<string>(excludeProblemIds);
    if (excludeProblemIds.length > 0) {
      const { data: existingRows } = await supabase
        .from('coding_problems')
        .select('id, external_problem_id')
        .in('id', excludeProblemIds);

      for (const row of existingRows || []) {
        if (row.id) excludedIdsOrKeys.add(row.id);
        if (row.external_problem_id) excludedIdsOrKeys.add(row.external_problem_id);
      }
    }

    const { candidates, error } = await fetchCandidatesForSource(supabase, {
      sourceKind,
      sourceId,
      userId: user.id,
    });

    if (error) {
      return NextResponse.json(
        { success: false, error: { code: 'SOURCE_LOAD_FAILED', message: error } },
        { status: 400 }
      );
    }

    let chosen = [] as typeof candidates;
    let matchedCount = candidates.length;

    if (action === 'random') {
      const pool = filterInternalCandidates(candidates, {
        difficulty,
        itemType,
        q,
        excludedIdsOrKeys,
      });
      matchedCount = pool.length;
      if (pool.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: 'NO_MATCHING_ITEMS',
              message: 'No unadded questions match your selected source, type, and difficulty filters.',
            },
          },
          { status: 400 }
        );
      }
      chosen = shuffleAndTake(pool, count);
    } else {
      const selectedKeys: string[] = Array.isArray(body?.selectedKeys)
        ? body.selectedKeys.map((k: unknown) => String(k).trim()).filter(Boolean)
        : [];
      if (selectedKeys.length === 0) {
        return NextResponse.json(
          { success: false, error: { code: 'NO_SELECTION', message: 'Select at least one question to add.' } },
          { status: 400 }
        );
      }
      const keySet = new Set(selectedKeys.slice(0, 50));
      chosen = candidates.filter(
        (c) =>
          keySet.has(c.key) &&
          (!c.problemId || !excludedIdsOrKeys.has(c.problemId)) &&
          (!c.externalKey || !excludedIdsOrKeys.has(c.externalKey))
      );
      matchedCount = chosen.length;
      if (chosen.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: { code: 'ALREADY_ADDED', message: 'Selected questions are already added to the battle.' },
          },
          { status: 400 }
        );
      }
    }

    // Lazily obtain admin client only if fallback is actually needed
    let cachedAdminClient: Awaited<ReturnType<typeof createAdminClient>> | null | undefined;
    const getAdminClient = async () => {
      if (cachedAdminClient === undefined) {
        try {
          cachedAdminClient = await createAdminClient();
        } catch {
          cachedAdminClient = null;
        }
      }
      return cachedAdminClient;
    };

    const added: BattleProblemPayload[] = [];
    let firstError: string | null = null;

    // Chunk materialization in small batches of 5 to keep DB connections well-bounded
    const BATCH_SIZE = 5;
    for (let i = 0; i < chosen.length; i += BATCH_SIZE) {
      const slice = chosen.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        slice.map((candidate) =>
          materializeCandidateToBattleProblem({
            candidate,
            supabase,
            getAdminClient,
            isInstructor,
            userId: user.id,
          })
        )
      );

      for (const res of results) {
        if (res.problem) {
          added.push({
            ...res.problem,
            points: hasPointsOverride ? Math.round(pointsOverrideRaw) : res.problem.points,
          });
        } else if (!firstError && res.error) {
          firstError = res.error;
        }
      }
    }

    if (added.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'MATERIALIZE_FAILED',
            message: firstError || 'Could not prepare selected questions for battle.',
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        added,
        matchedCount,
        skippedCount: chosen.length - added.length,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Failed to pick internal questions.' } },
      { status: 500 }
    );
  }
}

