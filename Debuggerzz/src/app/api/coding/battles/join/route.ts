import { NextResponse, after } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import { invalidateBattleAiGuardCache } from '@/features/code-arena/lib/battleAiGuard';
import { hydrateBattleConfig, resolveBattleParticipationMode } from '@/features/code-arena/lib/battleConfig';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';
import { enqueueBattleRegistrationEmail } from '@/lib/email/battleEmails';
import { deliverClaimedJobById } from '@/lib/email/service';

export async function POST(request: Request) {
  const { supabase, user, profile, isInstructor } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required to join battle.' } },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const { joinCode, asParticipant, mode, teamName, teamId } = body;
    if (!joinCode || typeof joinCode !== 'string') {
      return NextResponse.json(
        { success: false, error: { code: 'INVALID_CODE', message: 'Battle code is required.' } },
        { status: 400 }
      );
    }

    const normalizedCode = joinCode.trim().toUpperCase();

    // 1. Resolve battle by join_code
    const { data: battle, error: findError } = await supabase
      .from('coding_battles')
      .select('*')
      .eq('join_code', normalizedCode)
      .maybeSingle();

    if (findError || !battle) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_NOT_FOUND', message: 'Battle not found. Check the code and try again.' } },
        { status: 404 }
      );
    }

    const hydratedBattle = hydrateBattleConfig(battle);
    const participationMode = resolveBattleParticipationMode(hydratedBattle);
    const normalizedTeamName = typeof teamName === 'string' ? teamName.trim() : '';
    const normalizedTeamId = typeof teamId === 'string' ? teamId.trim() : '';
    const requestedTeamJoin =
      mode === 'TEAM' || normalizedTeamName.length > 0 || normalizedTeamId.length > 0;

    if (requestedTeamJoin && !participationMode.isTeamBattle) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'TEAM_MODE_DISABLED',
            message: 'Team registration is disabled for single-player battles.',
          },
        },
        { status: 400 }
      );
    }

    if (
      participationMode.isTeamBattle &&
      mode === 'TEAM' &&
      !normalizedTeamName &&
      !normalizedTeamId
    ) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'TEAM_NAME_REQUIRED',
            message: 'Please enter a team name to create or join a team.',
          },
        },
        { status: 400 }
      );
    }

    const now = new Date();
    const isExpired = Boolean(hydratedBattle.end_time && now >= new Date(hydratedBattle.end_time));

    if (['CANCELLED', 'COMPLETED', 'FINALIZING'].includes(hydratedBattle.status) || isExpired) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_ENDED', message: 'Joining is closed because this battle has already ended or been cancelled.' } },
        { status: 403 }
      );
    }

    // 1.5 Batch / Isolation Enforcements
    const isCreator = hydratedBattle.created_by === user.id;
    const isHost = isCreator || isInstructor;
    if (!isHost && hydratedBattle.batch_id && profile?.graduation_period && hydratedBattle.batch_id !== profile.graduation_period) {
      return NextResponse.json(
        { success: false, error: { code: 'BATCH_MISMATCH', message: `This battle is restricted to students of batch: ${hydratedBattle.batch_id}.` } },
        { status: 403 }
      );
    }

    // Creators default to Spectator Host Mode and do NOT auto-register as participants
    if (isCreator && !asParticipant && hydratedBattle.host_mode !== 'PARTICIPANT') {
      return NextResponse.json({
        success: true,
        data: hydratedBattle,
        hostSpectator: true,
      });
    }

    // 2. Check existing participation first so re-joining is idempotent and never resets score
    const { data: existingParticipant } = await supabase
      .from('coding_battle_participants')
      .select('student_id, score')
      .eq('battle_id', hydratedBattle.id)
      .eq('student_id', user.id)
      .maybeSingle();

    if (existingParticipant) {
      return NextResponse.json({
        success: true,
        data: hydratedBattle,
        alreadyJoined: true,
      });
    }

    // 3. Enforce max_participants limit safely under concurrency
    const { count: currentParticipantsCount } = await supabase
      .from('coding_battle_participants')
      .select('student_id', { count: 'exact', head: true })
      .eq('battle_id', hydratedBattle.id);

    const maxLimit = Math.max(1, Number(hydratedBattle.max_participants || 25));
    if ((currentParticipantsCount || 0) >= maxLimit) {
      return NextResponse.json(
        { success: false, error: { code: 'BATTLE_FULL', message: `Battle is full. Maximum ${maxLimit} participants allowed.` } },
        { status: 409 }
      );
    }

    // 4. Resolve optional team assignment (only when battle supports team mode)
    const adminClient = await getOptionalAdminClient();
    const dbClient = adminClient || supabase;
    let resolvedTeamId: string | null = null;
    let newlyCreatedTeamId: string | null = null;

    if (participationMode.isTeamBattle && (normalizedTeamId || normalizedTeamName)) {
      if (normalizedTeamId) {
        const { data: existingTeam } = await dbClient
          .from('coding_battle_teams')
          .select('id')
          .eq('id', normalizedTeamId)
          .eq('battle_id', hydratedBattle.id)
          .maybeSingle();

        if (!existingTeam) {
          return NextResponse.json(
            { success: false, error: { code: 'TEAM_NOT_FOUND', message: 'Selected team does not exist in this battle.' } },
            { status: 404 }
          );
        }

        const { count: memberCount } = await dbClient
          .from('coding_battle_participants')
          .select('student_id', { count: 'exact', head: true })
          .eq('battle_id', hydratedBattle.id)
          .eq('team_id', existingTeam.id);

        if ((memberCount || 0) >= participationMode.maxTeamSize) {
          return NextResponse.json(
            {
              success: false,
              error: {
                code: 'TEAM_FULL',
                message: `That team already reached the maximum of ${participationMode.maxTeamSize} members.`,
              },
            },
            { status: 409 }
          );
        }
        resolvedTeamId = existingTeam.id;
      } else if (normalizedTeamName) {
        const { data: matchingTeam } = await dbClient
          .from('coding_battle_teams')
          .select('id, name')
          .eq('battle_id', hydratedBattle.id)
          .ilike('name', normalizedTeamName)
          .maybeSingle();

        if (matchingTeam) {
          const { count: memberCount } = await dbClient
            .from('coding_battle_participants')
            .select('student_id', { count: 'exact', head: true })
            .eq('battle_id', hydratedBattle.id)
            .eq('team_id', matchingTeam.id);

          if ((memberCount || 0) >= participationMode.maxTeamSize) {
            return NextResponse.json(
              {
                success: false,
                error: {
                  code: 'TEAM_FULL',
                  message: `Team "${matchingTeam.name}" is already full (${participationMode.maxTeamSize}/${participationMode.maxTeamSize} members).`,
                },
              },
              { status: 409 }
            );
          }
          resolvedTeamId = matchingTeam.id;
        } else {
          const primaryTeam = await supabase
            .from('coding_battle_teams')
            .insert({
              battle_id: hydratedBattle.id,
              name: normalizedTeamName,
              created_by: user.id,
            })
            .select('id')
            .single();

          let createdTeam = primaryTeam.data;
          let teamErr = primaryTeam.error;

          if (teamErr && adminClient && shouldRetryWithAdminClient(teamErr)) {
            const adminTeam = await adminClient
              .from('coding_battle_teams')
              .insert({
                battle_id: hydratedBattle.id,
                name: normalizedTeamName,
                created_by: user.id,
              })
              .select('id')
              .single();
            createdTeam = adminTeam.data;
            teamErr = adminTeam.error;
          }

          if (teamErr || !createdTeam) {
            return NextResponse.json(
              {
                success: false,
                error: {
                  code: 'TEAM_CREATE_FAILED',
                  message: teamErr?.message || 'Unable to create team.',
                },
              },
              { status: 400 }
            );
          }
          resolvedTeamId = createdTeam.id;
          newlyCreatedTeamId = createdTeam.id;
        }
      }
    }

    // 5. Insert participant row cleanly (gracefully strip Migration 157 participation_role if absent)
    const { result: insertRes } = await executeWithMissingColumnFallback({
      payload: {
        battle_id: hydratedBattle.id,
        student_id: user.id,
        score: 0,
        participation_role: isCreator ? 'CREATOR_PARTICIPANT' : 'PARTICIPANT',
        ...(resolvedTeamId ? { team_id: resolvedTeamId } : {}),
      },
      optionalColumns: ['participation_role'],
      run: async (payload) => {
        const primary = await supabase.from('coding_battle_participants').insert(payload);
        if (
          primary.error &&
          primary.error.code !== '23505' &&
          adminClient &&
          shouldRetryWithAdminClient(primary.error)
        ) {
          return await adminClient.from('coding_battle_participants').insert(payload);
        }
        return primary;
      },
    });
    const joinError = insertRes.error;

    if (joinError) {
      if (newlyCreatedTeamId) {
        await dbClient.from('coding_battle_teams').delete().eq('id', newlyCreatedTeamId);
      }
      if (joinError.code === '23505') {
        return NextResponse.json({ success: true, data: hydratedBattle, alreadyJoined: true });
      }
      const isCapacityOrRls = joinError.code === '42501';
      return NextResponse.json(
        {
          success: false,
          error: {
            code: isCapacityOrRls ? 'BATTLE_FULL' : 'JOIN_FAILED',
            message: isCapacityOrRls
              ? `Battle could not accept more participants (limit ${maxLimit}).`
              : joinError.message || 'Failed to join battle.',
          },
        },
        { status: isCapacityOrRls ? 409 : 400 }
      );
    }

    invalidateBattleLeaderboardCache(hydratedBattle.id);
    invalidateBattleAiGuardCache(user.id);

    // Durable battle registration confirmation email (non-blocking if migration 168 pending)
    if (adminClient) {
      try {
        const queued = await enqueueBattleRegistrationEmail({
          adminClient,
          userId: user.id,
          battleId: hydratedBattle.id,
          battleTitle: hydratedBattle.title,
          joinCode: hydratedBattle.join_code,
          durationMinutes: hydratedBattle.duration_minutes,
        });
        if (queued.logId) {
          const jobId = queued.logId;
          after(async () => {
            try {
              await deliverClaimedJobById({ adminClient, logId: jobId });
            } catch (err) {
              console.warn('[BATTLE REG EMAIL] Deferred send warning:', err);
            }
          });
        }
      } catch (err) {
        console.warn('[BATTLE REG EMAIL] Non-critical enqueue warning:', err);
      }
    }

    return NextResponse.json({
      success: true,
      data: hydratedBattle,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: err.message || 'Failed to join battle.' } },
      { status: 500 }
    );
  }
}
