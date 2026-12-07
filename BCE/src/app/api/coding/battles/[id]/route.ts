import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  publishBattleProblems,
  sanitizeBattleForViewer,
  shouldRetryWithAdminClient,
} from '@/features/code-arena/server';
import {
  encodeBattleBrandingDescription,
  extractBattleBrandingMetadata,
  hydrateBattleBranding,
} from '@/features/code-arena/lib/battleBranding';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, isInstructor } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isLight = new URL(request.url).searchParams.get('light') === '1';
  const selectFields = isLight
    ? 'id, status, start_time, end_time, duration_minutes, created_by'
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
  const battleRec = battle as Record<string, any>;

  // 1. Auto SCHEDULED/LOBBY -> LIVE/COMPLETED transition when start_time arrives
  if (
    (battleRec.status === 'LOBBY' || battleRec.status === 'SCHEDULED') &&
    battleRec.start_time &&
    now >= new Date(battleRec.start_time)
  ) {
    const elapsedMinutes = Math.floor((now.getTime() - new Date(battleRec.start_time).getTime()) / (60 * 1000));
    const adminClient = await getOptionalAdminClient();

    if (adminClient) {
      if (elapsedMinutes >= (battleRec.duration_minutes || 30)) {
        await adminClient
          .from('coding_battles')
          .update({
            status: 'COMPLETED',
            end_time: new Date(new Date(battleRec.start_time).getTime() + (battleRec.duration_minutes || 30) * 60 * 1000).toISOString(),
          })
          .eq('id', id);
      } else {
        const endTime = new Date(new Date(battleRec.start_time).getTime() + (battleRec.duration_minutes || 30) * 60 * 1000);
        await adminClient
          .from('coding_battles')
          .update({
            status: 'LIVE',
            end_time: endTime.toISOString(),
          })
          .eq('id', id);
      }
    }

    const { data: reloaded } = await supabase
      .from('coding_battles')
      .select(selectFields)
      .eq('id', id)
      .single();

    const rawResult = (reloaded || battleRec) as Record<string, any>;
    const hydrated = isLight ? rawResult : hydrateBattleBranding(rawResult);
    const sanitized = isLight ? hydrated : sanitizeBattleForViewer(hydrated, { viewerId: user.id, isInstructor });
    return NextResponse.json({ success: true, data: sanitized, server_now: now.toISOString() });
  }

  // 2. Auto LIVE -> COMPLETED verification on time expiration
  if (battleRec.status === 'LIVE' && battleRec.end_time && now >= new Date(battleRec.end_time)) {
    const adminClient = await getOptionalAdminClient();
    if (adminClient) {
      await adminClient
        .from('coding_battles')
        .update({ status: 'COMPLETED' })
        .eq('id', id);
    }

    const { data: reloaded } = await supabase
      .from('coding_battles')
      .select(selectFields)
      .eq('id', id)
      .single();

    const rawResult = (reloaded || battleRec) as Record<string, any>;
    const hydrated = isLight ? rawResult : hydrateBattleBranding(rawResult);
    const sanitized = isLight ? hydrated : sanitizeBattleForViewer(hydrated, { viewerId: user.id, isInstructor });
    return NextResponse.json({ success: true, data: sanitized, server_now: now.toISOString() });
  }

  const hydrated = isLight ? battleRec : hydrateBattleBranding(battleRec);
  const sanitized = isLight ? hydrated : sanitizeBattleForViewer(hydrated, { viewerId: user.id, isInstructor });
  return NextResponse.json({ success: true, data: sanitized, server_now: now.toISOString() });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, isInstructor } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, { status: 401 });
  }

  try {
    // 1. Fetch existing battle
    const { data: existing, error: fetchErr } = await supabase
      .from('coding_battles')
      .select('id, created_by, status, duration_minutes, description, organizer_name, organizer_logo')
      .eq('id', id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ success: false, error: { code: 'NOT_FOUND', message: 'Battle not found' } }, { status: 404 });
    }

    // 2. Ownership check
    if (existing.created_by !== user.id && !isInstructor) {
      return NextResponse.json({ success: false, error: { code: 'FORBIDDEN', message: 'Only the battle creator can edit this battle.' } }, { status: 403 });
    }

    // 3. SERVER LOCK GUARD: Cannot edit once LIVE, COMPLETED, or CANCELLED
    if (['LIVE', 'COMPLETED', 'CANCELLED'].includes(existing.status)) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'BATTLE_LOCKED',
            message: `Battle cannot be edited while in status: ${existing.status}.`,
          },
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { title, description, durationMinutes, batchId, visibility, problems, maxParticipants, teamMode, minTeamSize, maxTeamSize, scheduledStartTime, organizerName, organizerLogo, instructorName, instructorDesignation, instructorSignature } = body;

    const updates: any = {};
    if (title?.trim()) updates.title = title.trim();
    if (description !== undefined) updates.description = description || null;
    if (organizerName !== undefined) updates.organizer_name = organizerName?.trim() || null;
    if (organizerLogo !== undefined) updates.organizer_logo = organizerLogo?.trim() || null;
    if (instructorName !== undefined) updates.instructor_name = instructorName?.trim() || null;
    if (instructorDesignation !== undefined) updates.instructor_designation = instructorDesignation?.trim() || null;
    if (instructorSignature !== undefined) updates.instructor_signature = instructorSignature?.trim() || null;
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
    if (teamMode !== undefined) updates.team_mode = Boolean(teamMode);
    if (minTeamSize !== undefined) updates.min_team_size = Number(minTeamSize);
    if (maxTeamSize !== undefined) updates.max_team_size = Number(maxTeamSize);

    // Handle scheduling
    if (scheduledStartTime !== undefined) {
      if (scheduledStartTime) {
        const dur = updates.duration_minutes || existing.duration_minutes || 30;
        updates.status = 'SCHEDULED';
        updates.start_time = new Date(scheduledStartTime).toISOString();
        updates.end_time = new Date(new Date(scheduledStartTime).getTime() + dur * 60 * 1000).toISOString();
      } else {
        // Clear scheduling → revert to LOBBY
        updates.status = 'LOBBY';
        updates.start_time = null;
        updates.end_time = null;
      }
    }

    const adminClient = await getOptionalAdminClient();

    // 4. Update battle attributes (gracefully strip un-migrated optional branding columns if DB lacks migration 105)
    if (Object.keys(updates).length > 0) {
      const existingMeta = extractBattleBrandingMetadata(existing.description);
      const { result: updateRes, strippedColumns } = await executeWithMissingColumnFallback({
        payload: updates,
        optionalColumns: ['instructor_name', 'instructor_designation', 'instructor_signature'],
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

      if (strippedColumns.length > 0 || Object.keys(existingMeta).length > 0) {
        const mergedMeta = {
          ...existingMeta,
          ...(organizerName !== undefined ? { organizer_name: updates.organizer_name } : {}),
          ...(organizerLogo !== undefined ? { organizer_logo: updates.organizer_logo } : {}),
          ...(instructorName !== undefined ? { instructor_name: updates.instructor_name } : {}),
          ...(instructorDesignation !== undefined ? { instructor_designation: updates.instructor_designation } : {}),
          ...(instructorSignature !== undefined ? { instructor_signature: updates.instructor_signature } : {}),
        };
        const encodedDesc = encodeBattleBrandingDescription(
          description !== undefined ? updates.description : existing.description,
          mergedMeta,
          strippedColumns.length > 0
            ? Array.from(new Set([...strippedColumns, 'organizer_name', 'organizer_logo']))
            : undefined
        );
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

    return NextResponse.json({ success: true, data: updated ? hydrateBattleBranding(updated) : updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: { code: 'SERVER_ERROR', message: err.message || 'Battle update failed' } }, { status: 500 });
  }
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, isInstructor } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: existing } = await supabase
    .from('coding_battles')
    .select('id, created_by, status')
    .eq('id', id)
    .single();

  if (!existing) return NextResponse.json({ error: 'Battle not found' }, { status: 404 });
  if (existing.created_by !== user.id && !isInstructor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  if (existing.status === 'LIVE') {
    return NextResponse.json({ error: 'Cannot delete an active battle. End the battle first.' }, { status: 400 });
  }

  const adminClient = await getOptionalAdminClient();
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
