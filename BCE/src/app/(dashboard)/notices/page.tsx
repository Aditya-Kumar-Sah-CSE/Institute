import { createClient } from '@/lib/supabase/server';
import { getNotices } from '@/features/notices/actions';
import NoticeBoard from '@/features/notices/components/NoticeBoard';
import type { Notice } from '@/features/notices/components/NoticeBoard';

export const metadata = {
  title: 'Notices | Debuggerzz',
};

export default async function NoticesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return null;

  const [globalNotices, { data: profile }, { data: enrollments }] = await Promise.all([
    getNotices(),
    supabase.from('profiles').select('role').eq('id', user.id).maybeSingle(),
    supabase.from('enrollments').select('course_id').eq('user_id', user.id).eq('status', 'approved'),
  ]);

  const enrolledCourseIds = (enrollments || []).map((e: any) => e.course_id).filter(Boolean);
  const { data: courseNotices } = enrolledCourseIds.length > 0
    ? await supabase
        .from('course_notices')
        .select('id, course_id, title, content, created_by, created_at, profiles:public_profiles(name, role:public_profile_type), courses:course_id(title)')
        .in('course_id', enrolledCourseIds)
        .order('created_at', { ascending: false })
        .limit(50)
    : { data: [] as any[] };

  const notices = [
    ...((globalNotices as any[]) || []).map((notice: any) => ({ ...notice, noticeScope: 'Global' })),
    ...((courseNotices as any[]) || []).map((notice: any) => {
      const course = Array.isArray(notice.courses) ? notice.courses[0] : notice.courses;
      return { ...notice, author_id: notice.created_by, noticeScope: course?.title || 'Enrolled course' };
    }),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xl)' }}>
      <div>
        <h1 className="text-gradient" style={{ fontSize: 'var(--text-3xl)', marginBottom: 'var(--space-xs)' }}>
          All Notices
        </h1>
        <p className="text-secondary" style={{ fontSize: 'var(--text-lg)' }}>
          Stay updated with the latest institute &amp; course announcements.
        </p>
      </div>

      <NoticeBoard notices={notices as Notice[]} currentUserId={user.id} currentUserRole={profile?.role} />
    </div>
  );
}
