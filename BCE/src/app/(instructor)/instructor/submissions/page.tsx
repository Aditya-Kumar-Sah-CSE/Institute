import { createClient } from '@/lib/supabase/server';
import { createClient as createRawClient } from '@supabase/supabase-js';
import { awardXP } from '@/features/auth/actions/auth';
import { revalidatePath } from 'next/cache';
import SubmissionsReviewTabs from '@/features/admin/components/SubmissionsReviewTabs';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function InstructorSubmissionsPage(props: {
  searchParams: Promise<{ page?: string }>
}) {
  const searchParams = await props.searchParams;
  const page = parseInt(searchParams.page || '1', 10);
  const limit = 20;
  const start = (page - 1) * limit;
  const end = start + limit - 1;

  const supabase = await createClient();
  
  // Create a raw client without cookies to genuinely bypass RLS
  const serviceRoleClient = createRawClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: actorProfile } = await supabase.from('profiles').select('role, status').eq('id', user.id).single();
  const actorRole = (actorProfile?.role || '').toLowerCase();
  const isPlatformAdmin = ['admin', 'super_admin', 'superadmin', 'developer'].includes(actorRole);
  if (actorProfile?.status !== 'active' || (!isPlatformAdmin && actorRole !== 'instructor')) redirect('/dashboard');

  let query = serviceRoleClient
    .from('submissions')
    .select('*, assignments(title, type, xp_reward)', { count: 'exact' })
    .eq('status', 'pending')
    .order('submitted_at', { ascending: false })
    .range(start, end);

  // Make these variables accessible in the JSX for debugging
  let courseIds: string[] = [];
  let lessonIds: string[] = [];
  let assignmentIds: string[] = [];

  if (!isPlatformAdmin) {
    const [{ data: myCourses }, { data: assignedCourses }] = await Promise.all([
      serviceRoleClient.from('courses').select('id').eq('created_by', user.id),
      serviceRoleClient.from('course_instructors').select('course_id').eq('instructor_id', user.id),
    ]);
    courseIds = [...new Set([...(myCourses || []).map(c => c.id), ...(assignedCourses || []).map(c => c.course_id)])];

    if (courseIds.length > 0) {
      const { data: myLessons } = await serviceRoleClient.from('lessons').select('id').in('course_id', courseIds);
      lessonIds = myLessons?.map(l => l.id) || [];

      if (lessonIds.length > 0) {
        const { data: myAssignments } = await serviceRoleClient.from('assignments').select('id').in('lesson_id', lessonIds);
        assignmentIds = myAssignments?.map(a => a.id) || [];
      }
    }

    if (assignmentIds.length > 0) {
      query = query.in('assignment_id', assignmentIds);
    } else {
      query = query.in('assignment_id', ['00000000-0000-0000-0000-000000000000']);
    }
  }

  const { data: submissionRows, count } = await query;
  const submitterIds = [...new Set((submissionRows || []).map(row => row.user_id))];
  const [{ data: publicProfiles }, { data: privateProfiles }] = await Promise.all([
    serviceRoleClient.from('public_profiles').select('id, name, avatar_url').in('id', submitterIds),
    serviceRoleClient.from('profiles').select('id, email').in('id', submitterIds),
  ]);
  const publicById = new Map((publicProfiles || []).map(row => [row.id, row]));
  const privateById = new Map((privateProfiles || []).map(row => [row.id, row]));
  const submissions = (submissionRows || []).map(row => ({
    ...row,
    profiles: { ...publicById.get(row.user_id), ...privateById.get(row.user_id) },
  }));
  const { data: pendingApps } = await serviceRoleClient
    .from('student_apps')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: false });
  const totalPages = Math.ceil((count || 0) / limit);

  async function reviewSubmission(formData: FormData) {
    'use server';
    const userSupabase = await createClient();
    const { data: { user: currentUser } } = await userSupabase.auth.getUser();
    if (!currentUser) throw new Error('Not authenticated');

    const { data: profile } = await userSupabase
      .from('profiles')
      .select('role, status')
      .eq('id', currentUser.id)
      .single();

    if (profile?.status !== 'active' || !profile || (profile.role !== 'admin' && profile.role !== 'instructor' && profile.role !== 'developer')) {
      throw new Error('Unauthorized');
    }

    // Use raw client to bypass RLS for Instructor actions
    const sb = createRawClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    const submissionId = formData.get('submissionId') as string;
    const action = formData.get('action') as 'approve' | 'reject';
    const feedback = formData.get('feedback') as string;

    const { data: sub } = await sb.from('submissions').select('*, assignments(xp_reward, title, lessons(course_id, courses(created_by)))').eq('id', submissionId).single();
    if (!sub) return;
    const assignment = sub.assignments as any;
    const lesson = Array.isArray(assignment?.lessons) ? assignment.lessons[0] : assignment?.lessons;
    const course = Array.isArray(lesson?.courses) ? lesson.courses[0] : lesson?.courses;
    const [{ data: assignedCourse }, { data: actor }] = await Promise.all([
      sb.from('course_instructors').select('course_id').eq('course_id', lesson?.course_id).eq('instructor_id', currentUser.id).maybeSingle(),
      userSupabase.from('profiles').select('role, status').eq('id', currentUser.id).single(),
    ]);
    const isAdminActor = ['admin', 'developer', 'super_admin', 'superadmin'].includes((actor?.role || '').toLowerCase());
    if (actor?.status !== 'active' || (!isAdminActor && course?.created_by !== currentUser.id && !assignedCourse)) throw new Error('Unauthorized for this course');

    if (action === 'approve') {
      await awardXP(sub.user_id, sub.assignments.xp_reward, `Approved Assignment: ${sub.assignments.title}`, 'assignment', sub.assignments.id);
      
      // Update the submission status to approved (keeps DB history for community view)
      await sb.from('submissions').update({ status: 'approved', feedback }).eq('id', submissionId);

      const { checkBadges } = await import('@/features/gamification/actions/gamification');
      await checkBadges(sub.user_id);
    } else {
      await sb.from('submissions').update({
        status: 'rejected',
        feedback
      }).eq('id', submissionId);
    }
    
    revalidatePath('/instructor/submissions');
    revalidatePath('/instructor');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xl)' }}>
      <div className="page-header">
        <h1 className="text-gradient">Review Submissions</h1>
      </div>

      <SubmissionsReviewTabs
        submissions={submissions || []}
        reviewSubmissionAction={reviewSubmission}
        pendingApps={pendingApps || []}
        totalPages={totalPages}
        currentPage={page}
        basePath="/instructor/submissions"
      />
    </div>
  );
}


