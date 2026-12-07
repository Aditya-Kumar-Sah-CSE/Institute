import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import {
  hydrateBattleBranding,
  resolveBattleSignatoryDefaults,
} from '@/features/code-arena/lib/battleBranding';
import { hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { finalizeBattleIfEligible } from '@/features/code-arena/lib/battleFinalizer';
import {
  evaluateBattleCertificateEligibility,
  generateSecureCertificateCode,
} from '@/features/code-arena/lib/certificateEligibility';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';
import {
  computeParticipantCompetitiveMetrics,
  PENDING_SUBMISSION_STATUSES,
  rankBattleParticipants,
  type BattleSubmissionRecord,
} from '@/features/code-arena/lib/scoringEngine';

async function evaluateUserBattleCertificateContext(args: {
  readClient: any;
  battleId: string;
  userId: string;
}) {
  const { readClient, battleId, userId } = args;

  const { data: rawBattle, error: battleError } = await readClient
    .from('coding_battles')
    .select('*, profiles:created_by(name, role)')
    .eq('id', battleId)
    .maybeSingle();

  if (battleError || !rawBattle) {
    return { notFound: true as const };
  }

  let latestBattle = rawBattle;
  const now = new Date();
  const endPassed = Boolean(latestBattle.end_time && now >= new Date(latestBattle.end_time));

  if ((latestBattle.status === 'LIVE' && endPassed) || latestBattle.status === 'FINALIZING') {
    await finalizeBattleIfEligible({ adminClient: readClient, battleId });
    const { data: reloaded } = await readClient
      .from('coding_battles')
      .select('*, profiles:created_by(name, role)')
      .eq('id', battleId)
      .maybeSingle();
    if (reloaded) latestBattle = reloaded;
  }

  const hydratedBattle = hydrateBattleConfig(hydrateBattleBranding(latestBattle));

  const [{ data: battleProblems }, { data: allParticipants }, { data: allSubs }] = await Promise.all([
    readClient.from('coding_battle_problems').select('problem_id, points').eq('battle_id', battleId),
    readClient
      .from('coding_battle_participants')
      .select('*')
      .eq('battle_id', battleId),
    readClient
      .from('coding_submissions')
      .select('id, student_id, problem_id, status, created_at')
      .eq('battle_id', battleId),
  ]);

  const submissions = (allSubs || []) as BattleSubmissionRecord[];
  const pendingCount = submissions.filter((s) => PENDING_SUBMISSION_STATUSES.has(s.status)).length;
  const hasFinalizedCol = 'finalized_at' in latestBattle;
  const battleFinalized =
    hydratedBattle.status === 'COMPLETED' &&
    (hasFinalizedCol ? Boolean((latestBattle as any).finalized_at) : pendingCount === 0);

  const problemPointsMap = new Map<string, number>(
    ((battleProblems || []) as any[]).map((bp) => [bp.problem_id, Number(bp.points || 100)])
  );

  const enriched = ((allParticipants || []) as any[]).map((part) => {
    const metrics = computeParticipantCompetitiveMetrics({
      studentId: part.student_id,
      submissions,
      problemPointsMap,
      battleStartTime: hydratedBattle.start_time || hydratedBattle.created_at,
      battleEndTime: hydratedBattle.end_time || null,
      scoringMode: hydratedBattle.scoring_mode,
      icpcPenaltyMinutes: hydratedBattle.icpc_penalty_minutes,
    });
    return {
      ...part,
      ...metrics,
      finished_at: metrics.last_accepted_at || part.finished_at || null,
    };
  });

  const ranked = rankBattleParticipants({
    participants: enriched,
    scoringMode: hydratedBattle.scoring_mode,
    battleStartTime: hydratedBattle.start_time || hydratedBattle.created_at,
  });

  const targetRanked = ranked.find((r) => r.student_id === userId) || null;
  const userSubs = submissions.filter((s) => {
    if (s.student_id !== userId) return false;
    if (!problemPointsMap.has(s.problem_id)) return false;
    if (hydratedBattle.end_time && new Date(s.created_at).getTime() > new Date(hydratedBattle.end_time).getTime()) {
      return false;
    }
    return true;
  });

  const solvedCount = targetRanked?.solved_count ?? 0;
  const eligibility = evaluateBattleCertificateEligibility({
    battle: hydratedBattle,
    battleFinalized,
    hasPendingSubmissions: pendingCount > 0,
    participant: targetRanked?.raw || null,
    userId,
    rank: targetRanked?.rank ?? null,
    solvedCount,
  });

  const judgedSubs = userSubs.filter((s) => !PENDING_SUBMISSION_STATUSES.has(s.status));
  const acceptedSubs = judgedSubs.filter((s) => s.status === 'ACCEPTED');
  const accuracy =
    judgedSubs.length > 0 ? Math.round((acceptedSubs.length / judgedSubs.length) * 100) : 0;

  return {
    notFound: false as const,
    hydratedBattle,
    totalProblems: battleProblems?.length || 0,
    targetRanked,
    eligibility,
    solvedCount,
    accuracy,
  };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: battleId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adminClient = await getOptionalAdminClient();
    const readClient = adminClient || supabase;

    const ctx = await evaluateUserBattleCertificateContext({
      readClient,
      battleId,
      userId: user.id,
    });

    if (ctx.notFound) {
      return NextResponse.json({ error: 'Battle not found' }, { status: 404 });
    }

    if (!ctx.eligibility.eligible) {
      return NextResponse.json(
        {
          success: false,
          code: ctx.eligibility.reasonCode,
          error: ctx.eligibility.message,
        },
        { status: 403 }
      );
    }

    const { data: cert, error } = await readClient
      .from('certificates')
      .select('*, profiles(name, role), coding_battles(*)')
      .eq('user_id', user.id)
      .eq('battle_id', battleId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!cert) {
      return NextResponse.json({ success: true, data: null });
    }

    const hydratedBattle = cert.coding_battles
      ? hydrateBattleConfig(hydrateBattleBranding(cert.coding_battles))
      : ctx.hydratedBattle;
    const defaults = hydratedBattle ? resolveBattleSignatoryDefaults(hydratedBattle, null) : null;

    return NextResponse.json({
      success: true,
      data: {
        ...cert,
        certificate_type: (cert as any).certificate_type || ctx.eligibility.tier,
        achievement_tier: (cert as any).achievement_tier || ctx.eligibility.achievementTier,
        is_winner: (cert as any).is_winner ?? ctx.eligibility.isWinner,
        coding_battles: hydratedBattle,
        organizer_logo: (cert as any).organizer_logo || defaults?.organizerLogo || null,
        instructor_signature:
          cert.signature_image_url ||
          (cert as any).instructor_signature ||
          defaults?.instructorSignature ||
          null,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: battleId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adminClient = await getOptionalAdminClient();
    const readClient = adminClient || supabase;

    const ctx = await evaluateUserBattleCertificateContext({
      readClient,
      battleId,
      userId: user.id,
    });

    if (ctx.notFound) {
      return NextResponse.json({ error: 'Battle not found' }, { status: 404 });
    }

    if (!ctx.eligibility.eligible || !ctx.targetRanked) {
      return NextResponse.json(
        {
          success: false,
          code: ctx.eligibility.reasonCode,
          error: ctx.eligibility.message,
        },
        { status: 403 }
      );
    }

    const { hydratedBattle, totalProblems, targetRanked, eligibility, solvedCount, accuracy } = ctx;
    const computedRank = targetRanked.rank;
    const scoreVal = targetRanked.score;

    let duration = 0;
    const refEnd = targetRanked.last_accepted_at || targetRanked.finished_at;
    const refStart = hydratedBattle.start_time || targetRanked.joined_at;
    if (refStart && refEnd) {
      duration = Math.max(
        0,
        Math.round((new Date(refEnd).getTime() - new Date(refStart).getTime()) / 60000)
      );
    }

    const [{ data: settings }, { data: recipientProfile }] = await Promise.all([
      readClient.from('company_settings').select('company_name').maybeSingle(),
      readClient.from('profiles').select('name, role').eq('id', user.id).maybeSingle(),
    ]);

    const signatory = resolveBattleSignatoryDefaults(hydratedBattle, (hydratedBattle as any).profiles);
    const companyName =
      hydratedBattle.organizer_name ||
      settings?.company_name ||
      signatory.organizerName ||
      'Debuggerzz Code Arena';
    const instructorNameVal = signatory.instructorName;
    const instructorDesignationVal = signatory.instructorDesignation;
    const instructorSigVal = signatory.instructorSignature;
    const organizerLogoVal = signatory.organizerLogo;

    const { data: existingCert } = await readClient
      .from('certificates')
      .select('*')
      .eq('user_id', user.id)
      .eq('battle_id', battleId)
      .maybeSingle();

    let certData;
    if (existingCert) {
      const keepManualDraw =
        existingCert.signature_type === 'draw' && Boolean(existingCert.signature_image_url);
      const certUpdates: Record<string, any> = {
        xp_earned: scoreVal,
        course_rank: computedRank,
        tasks_completed: solvedCount,
        total_tasks: totalProblems,
        accuracy,
        duration_minutes: duration,
        company_name: companyName,
        organizer_logo: organizerLogoVal || (existingCert as any).organizer_logo || null,
        certificate_type: eligibility.tier,
        achievement_tier: eligibility.achievementTier,
        is_winner: eligibility.isWinner,
      };

      if (!keepManualDraw) {
        certUpdates.signature_type = instructorSigVal ? 'upload' : 'default';
        certUpdates.signature_name = instructorNameVal;
        certUpdates.signature_designation = instructorDesignationVal;
        certUpdates.signature_image_url = instructorSigVal || existingCert.signature_image_url || null;
        certUpdates.instructor_signature = instructorSigVal || existingCert.signature_image_url || null;
      }

      const { result: updateRes } = await executeWithMissingColumnFallback({
        payload: certUpdates,
        optionalColumns: [
          'certificate_type',
          'achievement_tier',
          'is_winner',
          'instructor_signature',
          'organizer_logo',
        ],
        run: async (payload) => {
          const primary = await supabase
            .from('certificates')
            .update(payload)
            .eq('id', existingCert.id)
            .select()
            .single();
          if (primary.error && adminClient && shouldRetryWithAdminClient(primary.error)) {
            return await adminClient
              .from('certificates')
              .update(payload)
              .eq('id', existingCert.id)
              .select()
              .single();
          }
          return primary;
        },
      });

      if (updateRes.error) {
        return NextResponse.json({ error: updateRes.error.message }, { status: 500 });
      }
      certData = updateRes.data;
    } else {
      const certCode = generateSecureCertificateCode('DBZ-BTL');
      const { result: insertRes } = await executeWithMissingColumnFallback({
        payload: {
          user_id: user.id,
          battle_id: battleId,
          xp_earned: scoreVal,
          course_rank: computedRank,
          tasks_completed: solvedCount,
          total_tasks: totalProblems,
          accuracy,
          duration_minutes: duration,
          company_name: companyName,
          certificate_code: certCode,
          signature_type: instructorSigVal ? 'upload' : 'default',
          signature_name: instructorNameVal,
          signature_designation: instructorDesignationVal,
          signature_image_url: instructorSigVal || null,
          instructor_signature: instructorSigVal || null,
          organizer_logo: organizerLogoVal || null,
          certificate_type: eligibility.tier,
          achievement_tier: eligibility.achievementTier,
          is_winner: eligibility.isWinner,
        },
        optionalColumns: [
          'certificate_type',
          'achievement_tier',
          'is_winner',
          'instructor_signature',
          'organizer_logo',
        ],
        run: async (payload) => {
          const primary = await supabase.from('certificates').insert(payload).select().single();
          if (primary.error && primary.error.code !== '23505' && adminClient && shouldRetryWithAdminClient(primary.error)) {
            return await adminClient.from('certificates').insert(payload).select().single();
          }
          return primary;
        },
      });

      if (insertRes.error?.code === '23505') {
        const { data: racedCert } = await readClient
          .from('certificates')
          .select('*')
          .eq('user_id', user.id)
          .eq('battle_id', battleId)
          .single();
        certData = racedCert;
      } else if (insertRes.error) {
        return NextResponse.json({ error: insertRes.error.message }, { status: 500 });
      } else {
        certData = insertRes.data;
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        ...certData,
        course_rank: certData?.course_rank ?? computedRank,
        certificate_type: (certData as any)?.certificate_type || eligibility.tier,
        achievement_tier: (certData as any)?.achievement_tier || eligibility.achievementTier,
        is_winner: (certData as any)?.is_winner ?? eligibility.isWinner,
        profiles: recipientProfile || null,
        coding_battles: hydratedBattle,
        organizer_logo: (certData as any)?.organizer_logo || organizerLogoVal || null,
        instructor_signature:
          certData?.signature_image_url ||
          (certData as any)?.instructor_signature ||
          instructorSigVal ||
          null,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}
