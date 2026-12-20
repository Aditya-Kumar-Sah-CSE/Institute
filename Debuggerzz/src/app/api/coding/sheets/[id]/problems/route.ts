import { NextResponse } from 'next/server';
import { getCodeArenaActor, canManageSheet } from '@/features/code-arena/server';
import {
  fetchSheetProblemsPage,
  parseSheetProblemFilters,
} from '@/lib/sheet-problems-query';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { supabase, user, isInstructor } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isUUID = UUID_RE.test(id);
    let sheetQuery = supabase
      .from('coding_sheets')
      .select('id, created_by, enrollment_access, metadata');
    sheetQuery = isUUID ? sheetQuery.eq('id', id) : sheetQuery.eq('slug', id);

    const { data: sheet, error: sheetErr } = await sheetQuery.maybeSingle();
    if (sheetErr || !sheet) {
      return NextResponse.json(
        { success: false, error: { message: sheetErr?.message || 'Coding sheet not found.' } },
        { status: 404 }
      );
    }

    // Enforce private/restricted access before exposing problem catalogue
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
        return NextResponse.json(
          { success: false, error: { message: 'Enroll in this sheet to view its problems.' } },
          { status: 403 }
        );
      }
    }

    const filters = parseSheetProblemFilters(new URL(request.url).searchParams);
    const metaTotal =
      typeof (sheet.metadata as any)?.total_count === 'number'
        ? (sheet.metadata as any).total_count
        : null;

    const result = await fetchSheetProblemsPage({
      supabase,
      sheetId: sheet.id,
      userId: user.id,
      knownTotalCount: metaTotal,
      filters,
    });

    return NextResponse.json(
      { success: true, data: result },
      {
        headers: {
          // Response contains user-specific solved_status_map — never cache publicly
          'Cache-Control': 'private, no-store, max-age=0',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: { message: err?.message || 'Failed to load problems page.' } },
      { status: 500 }
    );
  }
}

