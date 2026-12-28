import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';

export const dynamic = 'force-dynamic';

function authErrorResponse(err: unknown) {
  const e = err as { status?: number; message?: string };
  const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 403;
  return NextResponse.json(
    { success: false, error: e?.message || 'Admin or Developer access required.' },
    { status }
  );
}

/**
 * Admin/Developer-only student & user directory for the Advanced Manual Email Composer.
 * Supports search, role filtering, course enrollment, coding-sheet enrollment, and 7d activity status.
 */
export async function GET(request: Request) {
  try {
    await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase().slice(0, 100);
  const roleFilter = (searchParams.get('role') || 'student').trim().toLowerCase();
  const courseId = (searchParams.get('courseId') || '').trim();
  const sheetId = (searchParams.get('sheetId') || '').trim();
  const activity = (searchParams.get('activity') || 'all').trim().toLowerCase();
  const limit = Math.min(200, Math.max(10, Number.parseInt(searchParams.get('limit') || '120', 10) || 120));

  const [coursesRes, sheetsRes, courseEnrollsRes, sheetEnrollsRes, profilesRes] = await Promise.all([
    adminClient.from('courses').select('id, title').eq('is_deleted', false).order('title', { ascending: true }).limit(100),
    adminClient.from('coding_sheets').select('id, title, slug').order('title', { ascending: true }).limit(100),
    courseId
      ? adminClient.from('enrollments').select('user_id').eq('course_id', courseId).eq('status', 'approved')
      : Promise.resolve({ data: null }),
    sheetId
      ? adminClient.from('coding_sheet_enrollments').select('user_id').eq('sheet_id', sheetId)
      : Promise.resolve({ data: null }),
    adminClient
      .from('profiles')
      .select('id, name, email, role, status, last_active_at, xp')
      .order('name', { ascending: true })
      .limit(1000),
  ]);

  const courseUserIds = courseEnrollsRes.data
    ? new Set<string>(courseEnrollsRes.data.map((r: any) => String(r.user_id || '')))
    : null;
  const sheetUserIds = sheetEnrollsRes.data
    ? new Set<string>(sheetEnrollsRes.data.map((r: any) => String(r.user_id || '')))
    : null;

  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const filtered = (profilesRes.data || []).filter((p: any) => {
    const email = String(p.email || '').trim().toLowerCase();
    const name = String(p.name || '').trim().toLowerCase();
    const role = String(p.role || 'student').trim().toLowerCase();
    if (!email) return false;
    if (roleFilter !== 'all' && role !== roleFilter) return false;
    if (courseUserIds && !courseUserIds.has(String(p.id))) return false;
    if (sheetUserIds && !sheetUserIds.has(String(p.id))) return false;
    if (q && !name.includes(q) && !email.includes(q)) return false;

    if (activity === 'active_7d') {
      const ts = p.last_active_at ? new Date(p.last_active_at).getTime() : NaN;
      if (!Number.isFinite(ts) || ts < sevenDaysAgoMs) return false;
    } else if (activity === 'inactive_7d') {
      const ts = p.last_active_at ? new Date(p.last_active_at).getTime() : NaN;
      if (Number.isFinite(ts) && ts >= sevenDaysAgoMs) return false;
    }

    return true;
  });

  return NextResponse.json({
    success: true,
    totalMatched: filtered.length,
    recipients: filtered.slice(0, limit).map((p: any) => ({
      id: String(p.id),
      name: String(p.name || 'Member'),
      email: String(p.email),
      role: String(p.role || 'student'),
      status: String(p.status || 'active'),
      lastActiveAt: p.last_active_at || null,
      xp: Number(p.xp || 0),
    })),
    courses: (coursesRes.data || []).map((c: any) => ({ id: String(c.id), title: String(c.title || 'Course') })),
    sheets: (sheetsRes.data || []).map((s: any) => ({ id: String(s.id), title: String(s.title || 'Sheet') })),
  });
}

