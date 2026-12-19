import { createClient } from '@/lib/supabase/server';
import { getGlobalPolls } from '@/features/polls/actions';
import { getDashboardPolls } from '@/features/courses/actions/polls';
import GlobalPollBoard from '@/features/polls/components/GlobalPollBoard';
import type { GlobalPoll } from '@/features/polls/components/GlobalPollCard';
import GlobalPollManager from '@/features/polls/components/GlobalPollManager';
import PollCard from '@/features/courses/components/PollCard';

export const metadata = {
  title: 'Polls | Debuggerzz',
};

export default async function PollsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return null;

  const [{ data: profile }, { data: enrollments }, polls] = await Promise.all([
    supabase.from('profiles').select('role, email').eq('id', user.id).single(),
    supabase.from('enrollments').select('course_id').eq('user_id', user.id).eq('status', 'approved'),
    getGlobalPolls(),
  ]);

  const enrolledCourseIds = (enrollments || []).map((e: any) => e.course_id).filter(Boolean);
  const { data: coursePolls } = enrolledCourseIds.length > 0
    ? await getDashboardPolls(enrolledCourseIds)
    : { data: [] as any[] };
  const activeCoursePolls = (coursePolls || []).filter(
    (p: any) => !p.expires_at || new Date(p.expires_at) >= new Date()
  );

  const authorizedRoles = ['admin', 'instructor', 'developer', 'superadmin', 'super_admin', 'platform_owner', 'root_admin'];
  const ownerEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const isAuthorized = 
    profile && (
      authorizedRoles.includes(String(profile.role || '').trim().toLowerCase()) || 
      Boolean(ownerEmail && profile.email?.trim().toLowerCase() === ownerEmail)
    );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xl)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-md)' }}>
        <div>
          <h1 className="text-gradient" style={{ fontSize: 'var(--text-3xl)', marginBottom: 'var(--space-xs)' }}>
            All Polls
          </h1>
          <p className="text-secondary" style={{ fontSize: 'var(--text-lg)' }}>
            Participate in institute-wide &amp; course voting and see what others think.
          </p>
        </div>
        
        {isAuthorized && (
          <div style={{ marginTop: 'var(--space-xs)' }}>
            <GlobalPollManager hideHeading={true} />
          </div>
        )}
      </div>

      {activeCoursePolls.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
          <h2 className="section-title" style={{ margin: 0 }}>Enrolled Course Polls</h2>
          <div className="polls-flex">
            {activeCoursePolls.map((poll: any) => (
              <div key={poll.id} style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--neon-cyan)', marginBottom: 'var(--space-xs)', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Course: {poll.courses?.title}
                </div>
                <PollCard poll={poll} currentUserId={user.id} />
              </div>
            ))}
          </div>
        </div>
      )}

      <GlobalPollBoard 
        polls={polls as GlobalPoll[]} 
        currentUserId={user.id} 
        currentUserRole={profile?.role || 'student'}
        currentUserEmail={profile?.email}
      />
    </div>
  );
}
