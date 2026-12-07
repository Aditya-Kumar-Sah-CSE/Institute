import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getOptionalAdminClient, shouldRetryWithAdminClient } from '@/features/code-arena/server';
import {
  hydrateBattleBranding,
  resolveBattleSignatoryDefaults,
} from '@/features/code-arena/lib/battleBranding';
import { sortBattleParticipants } from '@/features/code-arena/lib/battleService';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: battleId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: cert, error } = await supabase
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

    const hydratedBattle = cert.coding_battles ? hydrateBattleBranding(cert.coding_battles) : null;
    const defaults = hydratedBattle ? resolveBattleSignatoryDefaults(hydratedBattle, null) : null;

    return NextResponse.json({
      success: true,
      data: {
        ...cert,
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
  request: Request,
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

    // 1. Get battle info + creator profile (wildcard avoids PGRST204 when optional migration-105 columns are absent)
    const { data: battle, error: battleError } = await readClient
      .from('coding_battles')
      .select('*, profiles:created_by(name, role)')
      .eq('id', battleId)
      .single();

    if (battleError || !battle) {
      return NextResponse.json({ error: 'Battle not found' }, { status: 404 });
    }

    const hydratedBattle = hydrateBattleBranding(battle);

    // 2. Get all battle participants so exact rank (score + finished_at tiebreak) is real and accurate
    const { data: allParticipants, error: partsErr } = await readClient
      .from('coding_battle_participants')
      .select('student_id, score, joined_at, finished_at')
      .eq('battle_id', battleId);

    if (partsErr || !allParticipants) {
      return NextResponse.json({ error: 'Participant stats not found' }, { status: 404 });
    }

    const rankedAll = sortBattleParticipants(allParticipants, hydratedBattle.start_time || null);
    const participant = rankedAll.find((p) => p.student_id === user.id);

    if (!participant) {
      return NextResponse.json({ error: 'Participant stats not found' }, { status: 404 });
    }

    const computedRank = participant.rank || 1;

    // 3. Count problems and submissions
    const { data: battleProblems } = await readClient
      .from('coding_battle_problems')
      .select('problem_id')
      .eq('battle_id', battleId);

    const totalProblems = battleProblems?.length || 0;
    const problemIds = battleProblems?.map(p => p.problem_id) || [];

    let solvedCount = 0;
    let accuracy = 100;

    if (problemIds.length > 0) {
      // Solved submissions in this battle
      const { data: subs } = await readClient
        .from('coding_submissions')
        .select('problem_id, status')
        .eq('battle_id', battleId)
        .eq('student_id', user.id);

      if (subs) {
        const solvedSet = new Set(subs.filter(s => s.status === 'ACCEPTED').map(s => s.problem_id));
        solvedCount = solvedSet.size;

        const totalSubmissions = subs.length;
        if (totalSubmissions > 0) {
          accuracy = Math.round((subs.filter(s => s.status === 'ACCEPTED').length / totalSubmissions) * 100);
        }
      }
    }

    // 4. Calculate duration
    let duration = 0;
    if (participant.joined_at && participant.finished_at) {
      duration = Math.round(
        (new Date(participant.finished_at).getTime() - new Date(participant.joined_at).getTime()) / 60000
      );
    }

    // 5. Resolve real organizer, partner logo, instructor name, designation, and signature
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

    // 6. Generate Certificate Code: CB-YYYY-MMDD-SCORE-RANDOM
    const issueDateObj = new Date();
    const year = issueDateObj.getFullYear();
    const month = String(issueDateObj.getMonth() + 1).padStart(2, '0');
    const day = String(issueDateObj.getDate()).padStart(2, '0');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const scoreVal = participant.score || 0;
    const certCode = `CB-${year}-${month}${day}-${scoreVal}-${rand}`;

    // 7. Check if certificate exists, else insert
    const { data: existingCert } = await readClient
      .from('certificates')
      .select('*')
      .eq('user_id', user.id)
      .eq('battle_id', battleId)
      .maybeSingle();

    let certData;
    if (existingCert) {
      const keepManualDraw = existingCert.signature_type === 'draw' && Boolean(existingCert.signature_image_url);
      const certUpdates: Record<string, any> = {
        xp_earned: scoreVal,
        course_rank: computedRank,
        tasks_completed: solvedCount,
        total_tasks: totalProblems,
        accuracy,
        duration_minutes: duration,
        company_name: companyName,
        organizer_logo: organizerLogoVal || (existingCert as any).organizer_logo || null,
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
        optionalColumns: ['instructor_signature', 'organizer_logo'],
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
      // Create new certificate with snapshot of real battle signatory details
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
        },
        optionalColumns: ['instructor_signature', 'organizer_logo'],
        run: async (payload) => {
          const primary = await supabase.from('certificates').insert(payload).select().single();
          if (primary.error && adminClient && shouldRetryWithAdminClient(primary.error)) {
            return await adminClient.from('certificates').insert(payload).select().single();
          }
          return primary;
        },
      });

      const { data: newCert, error: insertError } = insertRes;
      if (insertError) {
        return NextResponse.json({ error: insertError.message }, { status: 500 });
      }
      certData = newCert;
    }

    return NextResponse.json({
      success: true,
      data: {
        ...certData,
        course_rank: certData?.course_rank ?? computedRank,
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
