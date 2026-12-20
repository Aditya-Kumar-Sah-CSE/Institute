import { NextResponse } from 'next/server';
import { getCodeArenaActor, canManageSheet } from '@/features/code-arena/server';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; problemId: string }> }
) {
  try {
    const { id, problemId } = await params;
    if (!UUID_RE.test(problemId)) {
      return NextResponse.json({ error: 'Invalid problem ID.' }, { status: 400 });
    }

    const { supabase, user, isInstructor } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let sheetQuery = supabase
      .from('coding_sheets')
      .select('id, created_by, enrollment_access');
    sheetQuery = UUID_RE.test(id) ? sheetQuery.eq('id', id) : sheetQuery.eq('slug', id);
    const { data: sheet } = await sheetQuery.maybeSingle();

    if (!sheet) {
      return NextResponse.json({ error: 'Sheet not found.' }, { status: 404 });
    }

    const canEdit = canManageSheet({ user, isInstructor }, sheet.created_by);
    const access = sheet.enrollment_access || 'public';
    if (!canEdit && access !== 'public') {
      const { data: enrollment } = await supabase
        .from('coding_sheet_enrollments')
        .select('id')
        .eq('sheet_id', sheet.id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!enrollment) {
        return NextResponse.json({ error: 'Enrollment required.' }, { status: 403 });
      }
    }

    const { data, error } = await supabase
      .from('coding_sheet_problems')
      .select('problem_id, youtube_url, text_solution')
      .eq('sheet_id', sheet.id)
      .eq('problem_id', problemId)
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: error?.message || 'Solution not found.' }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, data },
      {
        headers: {
          'Cache-Control': 'private, max-age=900, stale-while-revalidate=300',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 });
  }
}

