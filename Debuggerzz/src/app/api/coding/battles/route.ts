import { NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  publishBattleProblems,
  shouldRetryWithAdminClient,
} from '@/features/code-arena/server';
import {
  encodeBattleBrandingDescription,
  hydrateBattleBranding,
} from '@/features/code-arena/lib/battleBranding';
import {
  encodeBattleConfigDescription,
  hydrateBattleConfig,
  normalizeBattleConfig,
  resolveBattleParticipationMode,
} from '@/features/code-arena/lib/battleConfig';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';

async function generateUniqueJoinCode(supabase: any): Promise<string> {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 10; attempt++) {
    const bytes = crypto.randomBytes(5);
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(bytes[i] % chars.length);
    }
    const fullCode = `BCE-${code}`;
    const { data } = await supabase
      .from('coding_battles')
      .select('id')
      .eq('join_code', fullCode)
      .maybeSingle();

    if (!data) return fullCode;
  }
  return `BCE-${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

export async function GET() {
  const { supabase, user, isInstructor, profile } = await getCodeArenaActor();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let query = supabase
    .from('coding_battles')
    .select('id, title, description, status, start_time, end_time, duration_minutes, batch_id, creator_role, join_code, visibility, created_by, created_at, max_participants, team_mode, min_team_size, max_team_size, organizer_name, organizer_logo, coding_battle_problems(count), coding_battle_participants(count)')
    .order('created_at', { ascending: false })
    .limit(50);

  if (!isInstructor) {
    const safeBatch = String(profile?.graduation_period || '').replace(/[^a-zA-Z0-9_-]/g, '');
    query = safeBatch
      ? query.or(`created_by.eq.${user.id},visibility.eq.CODE,batch_id.eq.${safeBatch}`)
      : query.or(`created_by.eq.${user.id},visibility.eq.CODE`);
  }

  const { data, error } = await query;
  return error
    ? NextResponse.json({ success: false, error: { message: error.message } }, { status: 400 })
    : NextResponse.json({
        success: true,
        data: (data || []).map((b: any) => hydrateBattleConfig(hydrateBattleBranding(b))),
      });
}

export async function POST(request: Request) {
  const { supabase, user, isInstructor } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, { status: 401 });
  }

  if (!isInstructor) {
    return NextResponse.json(
      { success: false, error: { code: 'FORBIDDEN', message: 'Only faculty and instructors can create coding battles.' } },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { 
      title, 
      description, 
      durationMinutes, 
      batchId, 
      visibility = 'CODE', 
      problems = [],
      maxParticipants = 25,
      teamMode = false,
      minTeamSize = 1,
      maxTeamSize = 1,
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
    const duration = Number(durationMinutes || 30);
    const normalizedParticipation = resolveBattleParticipationMode({
      teamMode,
      minTeamSize: minTeamSize ?? 1,
      maxTeamSize: teamMode ? (maxTeamSize ?? 4) : 1,
    });
    if (
      Boolean(teamMode) &&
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
    const competitiveConfig = normalizeBattleConfig({
      host_mode: hostMode ?? body.host_mode,
      scoring_mode: scoringMode ?? body.scoring_mode,
      icpc_penalty_minutes: icpcPenaltyMinutes ?? body.icpc_penalty_minutes,
      anti_cheat_config: antiCheatConfig ?? body.anti_cheat_config ?? body,
    });

    if (!title?.trim()) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_NAME_REQUIRED', message: 'Please enter a battle name.' } },
        { status: 400 }
      );
    }

    if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_DURATION', message: 'Duration must be between 1 and 1440 minutes.' } },
        { status: 400 }
      );
    }

    if (!Array.isArray(problems) || problems.length === 0) {
      return NextResponse.json(
        { success: false, error: { code: 'NO_PROBLEMS', message: 'Please add at least one problem to the battle.' } },
        { status: 400 }
      );
    }

    const creatorRole = isInstructor ? 'FACULTY' : 'STUDENT';
    const joinCode = await generateUniqueJoinCode(supabase);

    // Calculate dates if scheduled
    const hasScheduled = !!scheduledStartTime;
    const statusVal = hasScheduled ? 'SCHEDULED' : 'LOBBY';
    const startTimeVal = hasScheduled ? new Date(scheduledStartTime).toISOString() : null;
    const endTimeVal = hasScheduled ? new Date(new Date(scheduledStartTime).getTime() + duration * 60 * 1000).toISOString() : null;

    const MAX_INLINE_DATA_URI_CHARS = 100_000;
    const normalizedLogo = organizerLogo?.trim() || null;
    const normalizedSignature = instructorSignature?.trim() || null;
    if (
      (normalizedLogo?.startsWith('data:') && normalizedLogo.length > MAX_INLINE_DATA_URI_CHARS) ||
      (normalizedSignature?.startsWith('data:') && normalizedSignature.length > MAX_INLINE_DATA_URI_CHARS)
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

    const rawBrandingPayload: Record<string, any> = {
      title: title.trim(),
      description: description || null,
      duration_minutes: duration,
      batch_id: isInstructor && batchId ? batchId : null,
      creator_role: creatorRole,
      join_code: joinCode,
      visibility: isInstructor ? (batchId ? 'BATCH' : visibility) : visibility,
      status: statusVal,
      start_time: startTimeVal,
      end_time: endTimeVal,
      created_by: user.id,
      max_participants: Number(maxParticipants || 25),
      team_mode: normalizedParticipation.teamMode,
      min_team_size: normalizedParticipation.minTeamSize,
      max_team_size: normalizedParticipation.maxTeamSize,
      organizer_name: organizerName?.trim() || null,
      organizer_logo: organizerLogo?.trim() || null,
      instructor_name: instructorName?.trim() || null,
      instructor_designation: instructorDesignation?.trim() || null,
      instructor_signature: instructorSignature?.trim() || null,
      host_mode: competitiveConfig.host_mode,
      scoring_mode: competitiveConfig.scoring_mode,
      icpc_penalty_minutes: competitiveConfig.icpc_penalty_minutes,
      anti_cheat_config: competitiveConfig.anti_cheat_config,
    };

    // Always embed competitive config fallback cleanly in description if DB lacks Migration 157 columns
    rawBrandingPayload.description = encodeBattleConfigDescription(
      rawBrandingPayload.description,
      competitiveConfig
    );

    // 1. Create battle (gracefully strip un-migrated optional branding / competitive columns)
    const { result: createRes, strippedColumns } = await executeWithMissingColumnFallback({
      payload: rawBrandingPayload,
      optionalColumns: [
        'instructor_name',
        'instructor_designation',
        'instructor_signature',
        'host_mode',
        'scoring_mode',
        'icpc_penalty_minutes',
        'anti_cheat_config',
      ],
      run: (payload) => supabase.from('coding_battles').insert(payload).select().single(),
    });

    const { data: battle, error: createError } = createRes;

    if (createError) {
      console.error('Battle creation DB error:', createError);
      return NextResponse.json(
        { success: false, error: { code: 'DATABASE_ERROR', message: createError.message || 'Failed to save battle.' } },
        { status: 400 }
      );
    }

    const adminClient = await getOptionalAdminClient();

    // Persist stripped branding keys inside description metadata without overwriting competitive config
    if (strippedColumns.length > 0) {
      let encodedDesc = encodeBattleBrandingDescription(
        battle.description,
        rawBrandingPayload,
        strippedColumns
      );
      encodedDesc = encodeBattleConfigDescription(encodedDesc, competitiveConfig);
      if (encodedDesc !== battle.description) {
        await (adminClient || supabase)
          .from('coding_battles')
          .update({ description: encodedDesc })
          .eq('id', battle.id);
        battle.description = encodedDesc;
      }
    }

    // 2. Link problems atomically (auto-publish battle problems so all students pass problem & submission checks)
    const problemLinks = problems.map((p: any, idx: number) => ({
      battle_id: battle.id,
      problem_id: p.id,
      points: Number(p.points || 100),
      order_index: idx,
    }));

    let { error: linkError } = await supabase.from('coding_battle_problems').insert(problemLinks);
    if (linkError && adminClient && shouldRetryWithAdminClient(linkError)) {
      const retryLink = await adminClient.from('coding_battle_problems').insert(problemLinks);
      linkError = retryLink.error;
    }

    if (linkError) {
      console.error('Battle problem link error:', linkError);
      // Clean up orphaned battle if linking fails
      await (adminClient || supabase).from('coding_battles').delete().eq('id', battle.id);
      return NextResponse.json(
        { success: false, error: { code: 'PROBLEM_LINK_FAILED', message: 'Could not attach problems to battle.' } },
        { status: 400 }
      );
    }

    await publishBattleProblems({
      supabase,
      adminClient,
      problemIds: problems.map((p: any) => p.id),
    });

    // Creator operates in Host Dashboard / Spectator mode by default and is NEVER auto-enrolled as a participant
    return NextResponse.json(
      { success: true, data: hydrateBattleConfig(hydrateBattleBranding(battle)) },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'SERVER_ERROR', message: err.message || 'Battle creation failed' } },
      { status: 500 }
    );
  }
}
