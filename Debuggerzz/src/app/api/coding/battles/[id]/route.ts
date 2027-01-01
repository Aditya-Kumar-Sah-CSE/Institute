import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  isExplicitBattleHostOrAdmin,
  publishBattleProblems,
  sanitizeBattleForViewer,
  shouldRetryWithAdminClient,
} from '@/features/code-arena/server';
import {
  encodeBattleBrandingDescription,
  extractBattleBrandingMetadata,
  hydrateBattleBranding,
} from '@/features/code-arena/lib/battleBranding';
import {
  encodeBattleConfigDescription,
  hydrateBattleConfig,
  normalizeBattleConfig,
  resolveBattleParticipationMode,
} from '@/features/code-arena/lib/battleConfig';
import { finalizeBattleIfEligible } from '@/features/code-arena/lib/battleFinalizer';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isLight = new URL(request.url).searchParams.get('light') === '1';
  const selectFields = isLight
    ? 'id, status, start_time, end_time, duration_minutes, created_by, description'
    : '*, coding_battle_problems(*, coding_problems(*))';

  const { data: battle, error } = await supabase
    .from('coding_battles')
    .select(selectFields)
    .eq('id', id)
    .single();

  if (error || !battle) {
    return NextResponse.json({ success: false, error: { message: 'Battle not found' } }, { status: 404 });
  }

  const now = new Date();
  let battleRec = battle as Record<string, any>;
  const adminClient = await getOptionalAdminClient();
  const isHostAdmin = await isExplicitBattleHostOrAdmin({
    client: adminClient || supabase,
    battle: { id: battleRec.id, created_by: battleRec.created_by },
    userId: user.id,
  });

  // 1. Guarded atomic SCHEDULED/LOBBY -> LIVE or Finalize when start_time arrives
  if (
    (battleRec.status === 'LOBBY' || battleRec.status === 'SCHEDULED') &&
    battleRec.start_time &&
    now >= new Date(battleRec.start_time)
  ) {
    const startMs = new Date(battleRec.start_time).getTime();
    const durationMs = (battleRec.duration_minutes || 30) * 60 * 1000;
    const computedEndIso = new Date(startMs + durationMs).toISOString();

    if (adminClient) {
      if (now.getTime() >= startMs + durationMs) {
        await adminClient
          .from('coding_battles')
          .update({ end_time: computedEndIso })
          .eq('id', id)
          .in('status', ['LOBBY', 'SCHEDULED']);
        await finalizeBattleIfEligible({ adminClient, battleId: id });
      } else {
        await adminClient
          .from('coding_battles')
          .update({
            status: 'LIVE',
            end_time: computedEndIso,
          })
          .eq('id', id)
          .in('status', ['LOBBY', 'SCHEDULED']);
      }

      const { data: reloaded } = await supabase
        .from('coding_battles')
        .select(selectFields)
        .eq('id', id)
        .single();
      if (reloaded) battleRec = reloaded as Record<string, any>;
    }
  } else if (
    ((battleRec.status === 'LIVE' && battleRec.end_time && now >= new Date(battleRec.end_time)) ||
      battleRec.status === 'FINALIZING') &&
    adminClient
  ) {
    // 2. Finalize cleanly once contest time ends and all pending submissions finish judging
    await finalizeBattleIfEligible({ adminClient, battleId: id });
    const { data: reloaded } = await supabase
      .from('coding_battles')
      .select(selectFields)
      .eq('id', id)
      .single();
    if (reloaded) battleRec = reloaded as Record<string, any>;
  }

  let myParticipant: Record<string, any> | null = null;
  if (isLight) {
    const readClient = adminClient || supabase;
    const { data: selfRow } = await readClient
      .from('coding_battle_participants')
      .select(
        'student_id, score, solved_count, penalty_minutes, attempts_count, finished_at, is_flagged, joined_at, suspicious_paste_count, tab_switch_count, focus_loss_count, devtools_count, suspicious_log'
      )
      .eq('battle_id', id)
      .eq('student_id', user.id)
      .maybeSingle();
    myParticipant = selfRow || null;
  }

  const hydrated = hydrateBattleConfig(isLight ? battleRec : hydrateBattleBranding(battleRec));
  const sanitized = isLight
    ? hydrated
    : sanitizeBattleForViewer(hydrated, { viewerId: user.id, isInstructor: isHostAdmin });
  return NextResponse.json({
    success: true,
    data: {
      ...sanitized,
      is_host_admin: isHostAdmin,
    },
    ...(isLight ? { my_participant: myParticipant } : {}),
    server_now: now.toISOString(),
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, { status: 401 });
  }

  try {
    // 1. Fetch existing battle
    const { data: existing, error: fetchErr } = await supabase
      .from('coding_battles')
      .select('id, created_by, status, duration_minutes, description, organizer_name, organizer_logo, team_mode, min_team_size, max_team_size')
      .eq('id', id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ success: false, error: { code: 'NOT_FOUND', message: 'Battle not found' } }, { status: 404 });
    }

    const adminClient = await getOptionalAdminClient();
    const isHostAdmin = await isExplicitBattleHostOrAdmin({
      client: adminClient || supabase,
      battle: existing,
      userId: user.id,
    });

    // 2. Ownership check: only battle creator or explicitly granted battle admin
    if (!isHostAdmin) {
      return NextResponse.json({ success: false, error: { code: 'FORBIDDEN', message: 'Only the battle creator or authorized battle administrator can edit this battle.' } }, { status: 403 });
    }

    // 3. SERVER LOCK GUARD: Cannot edit once LIVE, FINALIZING, COMPLETED, or CANCELLED
    if (['LIVE', 'FINALIZING', 'COMPLETED', 'CANCELLED'].includes(existing.status)) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'BATTLE_LOCKED',
            message: `Battle cannot be edited while in status: ${existing.status}. Use Finalize endpoint to end a live contest.`,
          },
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const {
      title,
      description,
      durationMinutes,
      batchId,
      visibility,
      problems,
      maxParticipants,
      teamMode,
      minTeamSize,
      maxTeamSize,
      scheduledStartTime,
      organizerName,
      organizerLogo,
      instructorName,
      instructorDesignation,
      instructorSignature,
      hostMode,
      scoringMode,
      icpcPenaltyMinutes,
      antiCheatConfig,
    } = body;

    const existingHydrated = hydrateBattleConfig(existing);
    const hasConfigUpdate =
      hostMode !== undefined ||
      body.host_mode !== undefined ||
      scoringMode !== undefined ||
      body.scoring_mode !== undefined ||
      icpcPenaltyMinutes !== undefined ||
      body.icpc_penalty_minutes !== undefined ||
      antiCheatConfig !== undefined ||
      body.anti_cheat_config !== undefined;

    const nextConfig = normalizeBattleConfig({
      host_mode: hostMode ?? body.host_mode ?? existingHydrated.host_mode,
      scoring_mode: scoringMode ?? body.scoring_mode ?? existingHydrated.scoring_mode,
      icpc_penalty_minutes: icpcPenaltyMinutes ?? body.icpc_penalty_minutes ?? existingHydrated.icpc_penalty_minutes,
      anti_cheat_config: antiCheatConfig ?? body.anti_cheat_config ?? existingHydrated.anti_cheat_config,
    });

    const MAX_INLINE_DATA_URI_CHARS = 100_000;
    const candidateLogo = organizerLogo !== undefined ? (organizerLogo?.trim() || null) : null;
    const candidateSig = instructorSignature !== undefined ? (instructorSignature?.trim() || null) : null;
    if (
      (candidateLogo?.startsWith('data:') && candidateLogo.length > MAX_INLINE_DATA_URI_CHARS) ||
      (candidateSig?.startsWith('data:') && candidateSig.length > MAX_INLINE_DATA_URI_CHARS)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'ASSET_TOO_LARGE',
            message: 'Inline base64 battle logos/signatures must be under 100 KB. Upload the image to Storage and provide its URL instead.',
          },
        },
        { status: 400 }
      );
    }

    const updates: any = {};
    if (title?.trim()) updates.title = title.trim();
    if (description !== undefined) updates.description = description || null;
    if (organizerName !== undefined) updates.organizer_name = organizerName?.trim() || null;
    if (organizerLogo !== undefined) updates.organizer_logo = organizerLogo?.trim() || null;
    if (instructorName !== undefined) updates.instructor_name = instructorName?.trim() || null;
    if (instructorDesignation !== undefined) updates.instructor_designation = instructorDesignation?.trim() || null;
    if (instructorSignature !== undefined) updates.instructor_signature = instructorSignature?.trim() || null;
    if (hasConfigUpdate) {
      updates.host_mode = nextConfig.host_mode;
      updates.scoring_mode = nextConfig.scoring_mode;
      updates.icpc_penalty_minutes = nextConfig.icpc_penalty_minutes;
      updates.anti_cheat_config = nextConfig.anti_cheat_config;
    }
    if (durationMinutes !== undefined) {
      const parsedDuration = Number(durationMinutes);
      if (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 1440) {
        return NextResponse.json(
          { success: false, error: { code: 'INVALID_DURATION', message: 'Duration must be between 1 and 1440 minutes.' } },
          { status: 400 }
        );
      }
      updates.duration_minutes = parsedDuration;
    }
    if (visibility) updates.visibility = visibility;
    if (batchId !== undefined) updates.batch_id = batchId || null;
    if (maxParticipants !== undefined) updates.max_participants = Number(maxParticipants);
    if (teamMode !== undefined || minTeamSize !== undefined || maxTeamSize !== undefined) {
      const nextTeamMode = teamMode !== undefined ? Boolean(teamMode) : Boolean((existing as any).team_mode);
      if (
        nextTeamMode &&
        maxTeamSize !== undefined &&
        Number.isFinite(Number(maxTeamSize)) &&
        Number(maxTeamSize) < 2
      ) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: 'INVALID_TEAM_SIZE',
              message: 'Team battles require a maximum team size of at least 2 participants.',
            },
          },
          { status: 400 }
        );
      }
      const normalizedParticipation = resolveBattleParticipationMode({
        teamMode: nextTeamMode,
        minTeamSize: minTeamSize ?? (existing as any).min_team_size ?? 1,
        maxTeamSize: maxTeamSize ?? (existing as any).max_team_size ?? (nextTeamMode ? 4 : 1),
      });
      updates.team_mode = normalizedParticipation.teamMode;
      updates.min_team_size = normalizedParticipation.minTeamSize;
      updates.max_team_size = normalizedParticipation.maxTeamSize;
    }

    // Handle scheduling
    if (scheduledStartTime !== undefined) {
      if (scheduledStartTime) {
        const dur = updates.duration_minutes || existing.duration_minutes || 30;
        updates.status = 'SCHEDULED';
        updates.start_time = new Date(scheduledStartTime).toISOString();
        updates.end_time = new Date(new Date(scheduledStartTime).getTime() + dur * 60 * 1000).toISOString();
      } else {
        updates.status = 'LOBBY';
        updates.start_time = null;
        updates.end_time = null;
      }
    }

    // 4. Update battle attributes (gracefully strip un-migrated branding/competitive columns)
    if (Object.keys(updates).length > 0) {
      const existingMeta = extractBattleBrandingMetadata(existing.description);
      const { result: updateRes, strippedColumns } = await executeWithMissingColumnFallback({
        payload: updates,
        optionalColumns: [
          'instructor_name',
          'instructor_designation',
          'instructor_signature',
          'host_mode',
          'scoring_mode',
          'icpc_penalty_minutes',
          'anti_cheat_config',
        ],
        run: async (payload) => {
          if (Object.keys(payload).length === 0) {
            return { error: null };
          }
          const primary = await supabase.from('coding_battles').update(payload).eq('id', id);
          if (primary.error && adminClient && shouldRetryWithAdminClient(primary.error)) {
            return await adminClient.from('coding_battles').update(payload).eq('id', id);
          }
          return primary;
        },
      });

      if (updateRes.error) {
        return NextResponse.json({ success: false, error: { code: 'UPDATE_FAILED', message: updateRes.error.message } }, { status: 400 });
      }

      if (strippedColumns.length > 0 || Object.keys(existingMeta).length > 0 || hasConfigUpdate) {
        const mergedMeta = {
          ...existingMeta,
          ...(organizerName !== undefined ? { organizer_name: updates.organizer_name } : {}),
          ...(organizerLogo !== undefined ? { organizer_logo: updates.organizer_logo } : {}),
          ...(instructorName !== undefined ? { instructor_name: updates.instructor_name } : {}),
          ...(instructorDesignation !== undefined ? { instructor_designation: updates.instructor_designation } : {}),
          ...(instructorSignature !== undefined ? { instructor_signature: updates.instructor_signature } : {}),
        };
        let encodedDesc = encodeBattleBrandingDescription(
          description !== undefined ? updates.description : existing.description,
          mergedMeta,
          strippedColumns.length > 0
            ? Array.from(new Set([...strippedColumns, 'organizer_name', 'organizer_logo']))
            : undefined
        );
        encodedDesc = encodeBattleConfigDescription(encodedDesc, nextConfig);
        await (adminClient || supabase)
          .from('coding_battles')
          .update({ description: encodedDesc })
          .eq('id', id);
      }
    }

    // 5. Update problem linkages if problems array provided (prevent modification if battle is COMPLETED)
    if (Array.isArray(problems)) {
      if (existing.status === 'COMPLETED') {
        return NextResponse.json(
          { success: false, error: { code: 'BATTLE_COMPLETED', message: 'Cannot modify problem set of a completed battle.' } },
          { status: 400 }
        );
      }

      const { error: delErr } = await supabase.from('coding_battle_problems').delete().eq('battle_id', id);
      if (delErr && adminClient && shouldRetryWithAdminClient(delErr)) {
        await adminClient.from('coding_battle_problems').delete().eq('battle_id', id);
      }

      if (problems.length > 0) {
        const problemLinks = problems.map((p: any, idx: number) => ({
          battle_id: id,
          problem_id: p.id,
          points: Number(p.points || 100),
          order_index: idx,
        }));
        let { error: linkErr } = await supabase.from('coding_battle_problems').insert(problemLinks);
        if (linkErr && adminClient && shouldRetryWithAdminClient(linkErr)) {
          const retryLink = await adminClient.from('coding_battle_problems').insert(problemLinks);
          linkErr = retryLink.error;
        }
        if (linkErr) {
          return NextResponse.json({ success: false, error: { code: 'PROBLEM_LINK_FAILED', message: linkErr.message } }, { status: 400 });
        }
        await publishBattleProblems({
          supabase,
          adminClient,
          problemIds: problems.map((p: any) => p.id),
        });
      }
    }

    revalidateTag(`battle-problems-${id}`, { expire: 0 });
    invalidateBattleLeaderboardCache(id);

    const { data: updated } = await supabase
      .from('coding_battles')
      .select('*, coding_battle_problems(*, coding_problems(*))')
      .eq('id', id)
      .single();

    return NextResponse.json({
      success: true,
      data: updated ? hydrateBattleConfig(hydrateBattleBranding(updated)) : updated,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: { code: 'SERVER_ERROR', message: err.message || 'Battle update failed' } }, { status: 500 });
  }
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: existing } = await supabase
    .from('coding_battles')
    .select('id, created_by, status')
    .eq('id', id)
    .single();

  if (!existing) return NextResponse.json({ error: 'Battle not found' }, { status: 404 });

  const adminClient = await getOptionalAdminClient();
  const isHostAdmin = await isExplicitBattleHostOrAdmin({
    client: adminClient || supabase,
    battle: existing,
    userId: user.id,
  });
  if (!isHostAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  if (existing.status === 'LIVE' || existing.status === 'FINALIZING') {
    return NextResponse.json({ error: 'Cannot delete an active battle. Finalize and end the battle first.' }, { status: 400 });
  }

  const writerClient = existing.created_by === user.id ? supabase : (adminClient || supabase);
  await writerClient.from('coding_battle_problems').delete().eq('battle_id', id);
  await writerClient.from('coding_battle_participants').delete().eq('battle_id', id);
  const { error: deleteErr } = await writerClient.from('coding_battles').delete().eq('id', id);
  if (deleteErr && adminClient && writerClient !== adminClient) {
    await adminClient.from('coding_battles').delete().eq('id', id);
  }

  revalidateTag(`battle-problems-${id}`, { expire: 0 });
  invalidateBattleLeaderboardCache(id);

  return NextResponse.json({ success: true, message: 'Battle deleted' });
}
