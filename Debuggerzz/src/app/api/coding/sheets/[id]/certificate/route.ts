import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import {
  findLatestOwnedCertificate,
  persistOwnedCertificate,
} from '@/features/code-arena/lib/certificateService';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: sheetId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adminClient = await getOptionalAdminClient();
    const readClient = adminClient || supabase;

    const { data: certRows, error } = await readClient
      .from('certificates')
      .select('*, profiles(name, role)')
      .eq('user_id', user.id)
      .eq('sheet_id', sheetId)
      .order('issued_at', { ascending: false })
      .limit(1);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const cert = Array.isArray(certRows) ? certRows[0] || null : certRows || null;
    return NextResponse.json({ success: true, data: cert });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: sheetId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adminClient = await getOptionalAdminClient();
    const readClient = adminClient || supabase;

    // 1. Get sheet info + type
    const { data: sheet, error: sheetError } = await readClient
      .from('coding_sheets')
      .select('id, title, created_by, sheet_type')
      .eq('id', sheetId)
      .maybeSingle();

    if (sheetError || !sheet) {
      return NextResponse.json({ error: 'Sheet not found' }, { status: 404 });
    }

    let totalProblems = 0;
    let solvedCount = 0;
    let rank = 1;

    if ((sheet as any).sheet_type === 'SQL') {
      const { count: sqlTotal } = await supabase
        .from('coding_sheet_sql_questions')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId);
      totalProblems = sqlTotal || 0;

      if (totalProblems === 0) {
        return NextResponse.json({ error: 'SQL sheet has no questions' }, { status: 400 });
      }

      const { count: userSqlSolved } = await supabase
        .from('coding_sheet_sql_progress')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId)
        .eq('user_id', user.id)
        .eq('is_solved', true);
      solvedCount = userSqlSolved || 0;

      if (solvedCount < totalProblems) {
        return NextResponse.json(
          { error: `Sheet not completed. Solved ${solvedCount}/${totalProblems} SQL questions.` },
          { status: 400 }
        );
      }

      const { data: rankData } = await supabase.rpc('get_user_sheet_completion_rank', {
        p_sheet_id: sheetId,
        p_sheet_type: 'SQL',
        p_user_id: user.id,
      });
      rank = typeof rankData === 'number' && rankData > 0 ? rankData : 1;
    } else if ((sheet as any).sheet_type === 'APTITUDE') {
      const { count: aptTotal } = await supabase
        .from('coding_sheet_aptitude_questions')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId);
      totalProblems = aptTotal || 0;

      if (totalProblems === 0) {
        return NextResponse.json({ error: 'Aptitude sheet has no questions' }, { status: 400 });
      }

      const { count: userAptSolved } = await supabase
        .from('coding_sheet_aptitude_progress')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId)
        .eq('user_id', user.id)
        .eq('is_solved', true);
      solvedCount = userAptSolved || 0;

      if (solvedCount < totalProblems) {
        return NextResponse.json(
          { error: `Sheet not completed. Solved ${solvedCount}/${totalProblems} aptitude questions.` },
          { status: 400 }
        );
      }

      const { data: rankData } = await supabase.rpc('get_user_sheet_completion_rank', {
        p_sheet_id: sheetId,
        p_sheet_type: 'APTITUDE',
        p_user_id: user.id,
      });
      rank = typeof rankData === 'number' && rankData > 0 ? rankData : 1;
    } else if ((sheet as any).sheet_type === 'TCS_PREP') {
      const { count: tcsTotal } = await supabase
        .from('coding_sheet_tcs_questions')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId);
      totalProblems = tcsTotal || 0;

      if (totalProblems === 0) {
        return NextResponse.json({ error: 'TCS Prep sheet has no questions' }, { status: 400 });
      }

      const { count: userTcsSolved } = await supabase
        .from('coding_sheet_tcs_progress')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId)
        .eq('user_id', user.id)
        .eq('item_type', 'MCQ')
        .eq('is_solved', true);
      solvedCount = userTcsSolved || 0;

      if (solvedCount < totalProblems) {
        return NextResponse.json(
          { error: `Sheet not completed. Solved ${solvedCount}/${totalProblems} TCS Prep MCQs.` },
          { status: 400 }
        );
      }

      const { data: rankData } = await supabase.rpc('get_user_sheet_completion_rank', {
        p_sheet_id: sheetId,
        p_sheet_type: 'TCS_PREP',
        p_user_id: user.id,
      });
      rank = typeof rankData === 'number' && rankData > 0 ? rankData : 1;
    } else if ((sheet as any).sheet_type === 'ROADMAP') {
      const { count: rmTotal } = await supabase
        .from('coding_sheet_roadmap_problems')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId);
      totalProblems = rmTotal || 0;

      if (totalProblems === 0) {
        return NextResponse.json({ error: 'Roadmap sheet has no unlocked problems yet' }, { status: 400 });
      }

      const { count: userRmSolved } = await supabase
        .from('coding_sheet_roadmap_progress')
        .select('id', { count: 'exact', head: true })
        .eq('sheet_id', sheetId)
        .eq('user_id', user.id)
        .eq('is_solved', true);
      solvedCount = userRmSolved || 0;

      if (solvedCount < totalProblems) {
        return NextResponse.json(
          { error: `Sheet not completed. Solved ${solvedCount}/${totalProblems} unlocked roadmap problems.` },
          { status: 400 }
        );
      }

      const { data: rankData } = await supabase.rpc('get_user_sheet_completion_rank', {
        p_sheet_id: sheetId,
        p_sheet_type: 'ROADMAP',
        p_user_id: user.id,
      });
      rank = typeof rankData === 'number' && rankData > 0 ? rankData : 1;
    } else {
      // 2. Get DSA sheet problems
      const { data: sheetProblems } = await supabase
        .from('coding_sheet_problems')
        .select('problem_id')
        .eq('sheet_id', sheetId);

      const problemIds = sheetProblems?.map(p => p.problem_id) || [];
      totalProblems = problemIds.length;

      if (totalProblems === 0) {
        return NextResponse.json({ error: 'Sheet has no problems' }, { status: 400 });
      }

      // 3. Count how many the user solved
      if (problemIds.length > 0) {
        const { data: subs } = await supabase
          .from('coding_submissions')
          .select('problem_id, status')
          .eq('student_id', user.id)
          .in('problem_id', problemIds)
          .eq('status', 'ACCEPTED');

        if (subs) {
          const solvedSet = new Set(subs.map(s => s.problem_id));
          solvedCount = solvedSet.size;
        }
      }

      // 4. Verify completion — must have solved ALL problems
      if (solvedCount < totalProblems) {
        return NextResponse.json(
          { error: `Sheet not completed. Solved ${solvedCount}/${totalProblems} problems.` },
          { status: 400 }
        );
      }

      const { data: rankData } = await supabase.rpc('get_user_sheet_completion_rank', {
        p_sheet_id: sheetId,
        p_sheet_type: 'DSA',
        p_user_id: user.id,
      });
      rank = typeof rankData === 'number' && rankData > 0 ? rankData : 1;
    }

    // 6. Get company name
    const { data: settings } = await supabase
      .from('company_settings')
      .select('company_name')
      .maybeSingle();
    const companyName = settings?.company_name || 'BCE Code Arena';

    // 7. Generate certificate code: CS-YYYY-MMDD-SOLVED-RANDOM
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const certCode = `CS-${year}-${month}${day}-${solvedCount}-${rand}`;

    // 8. Check if certificate already exists without risking PGRST116
    const { data: existingCert, error: lookupError } = await findLatestOwnedCertificate({
      client: readClient,
      userId: user.id,
      scopeColumn: 'sheet_id',
      scopeId: sheetId,
    });

    if (lookupError) {
      return NextResponse.json({ error: lookupError.message }, { status: 500 });
    }

    const sheetUpdatePayload = {
      xp_earned: solvedCount * 100,
      course_rank: rank,
      tasks_completed: solvedCount,
      total_tasks: totalProblems,
      accuracy: 100,
    };

    const { data: certData, error: persistError } = await persistOwnedCertificate({
      supabase,
      adminClient,
      userId: user.id,
      scopeColumn: 'sheet_id',
      scopeId: sheetId,
      existingCert,
      updatePayload: sheetUpdatePayload,
      insertPayload: {
        user_id: user.id,
        sheet_id: sheetId,
        xp_earned: solvedCount * 100,
        course_rank: rank,
        tasks_completed: solvedCount,
        total_tasks: totalProblems,
        accuracy: 100,
        duration_minutes: 0,
        company_name: companyName,
        certificate_code: existingCert?.certificate_code || certCode,
        signature_type: 'default',
        signature_name: 'Aditya Kumar Sah',
        signature_designation: 'The Developer & The Coder',
      },
    });

    if (persistError || !certData) {
      return NextResponse.json(
        { error: persistError?.message || 'Unable to generate sheet certificate.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data: certData });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}
