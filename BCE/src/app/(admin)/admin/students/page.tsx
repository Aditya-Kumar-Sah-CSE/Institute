import { createClient, createAdminClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import Card from '@/components/ui/Card';
import StudentLeaderboardTable from './components/StudentLeaderboardTable';
import { SUPER_ADMIN_EMAIL } from '@/lib/constants';
import { Users, Activity, CheckCircle, Zap } from 'lucide-react';

export default async function AdminStudentsPage() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('role, status').eq('id', user.id).single();
  const role = (profile?.role || '').toLowerCase();
  if (profile?.status !== 'active' || !['admin', 'super_admin', 'superadmin', 'developer', 'instructor'].includes(role)) redirect('/dashboard');
  const isInstructor = role === 'instructor';
  const isPlatformAdmin = ['admin', 'super_admin', 'superadmin', 'developer'].includes(role);
  const adminClient = await createAdminClient();

  let allUsers: any[] = [];
  if (isPlatformAdmin) {
    const { data } = await adminClient.from('profiles').select(`*, enrollments(id, progress, status, course_id, courses(title, created_by))`).order('xp', { ascending: false });
    allUsers = data || [];
  } else {
    // Instructor roster access is scoped to courses they own. Public profile
    // fields are joined to private contact data only on this authorized server path.
    const { data: courses } = await adminClient.from('courses').select('id').eq('created_by', user.id);
    const courseIds = (courses || []).map(course => course.id);
    if (courseIds.length) {
      const { data: enrollmentRows } = await adminClient.from('enrollments')
        .select('id, user_id, progress, status, course_id, courses(title, created_by)')
        .in('course_id', courseIds);
      const userIds = [...new Set((enrollmentRows || []).map(row => row.user_id))];
      const [{ data: publicRows }, { data: privateRows }] = await Promise.all([
        adminClient.from('public_profiles').select('id, name, xp, level').in('id', userIds),
        adminClient.from('profiles').select('id, email, created_at, last_active_at, role, status, graduation_period').in('id', userIds),
      ]);
      const publicById = new Map((publicRows || []).map(row => [row.id, row]));
      const privateById = new Map((privateRows || []).map(row => [row.id, row]));
      allUsers = userIds.map(id => {
        const enr = (enrollmentRows || []).filter(row => row.user_id === id);
        return { ...publicById.get(id), ...privateById.get(id), enrollments: enr };
      }).filter(row => row.id).sort((a, b) => (b.xp || 0) - (a.xp || 0));
    }
  }

  const students = allUsers?.filter(u => u.role === 'student') || [];
  const instructors = allUsers?.filter(u => u.role === 'instructor') || [];

  // Calculate stats for the overview panel
  const totalMembers = allUsers?.length || 0;
  const activeStudents = students.filter(s => s.last_active_at && (new Date().getTime() - new Date(s.last_active_at).getTime() < 7 * 24 * 60 * 60 * 1000)).length || 0; // active in last 7 days
  const totalXPEarned = students.reduce((sum, s) => sum + (s.xp || 0), 0) || 0;
  
  // Calculate average completion rate (only for students)
  let totalProgress = 0;
  let enrollmentCount = 0;
  students?.forEach(student => {
    student.enrollments?.forEach((enr: { progress: number }) => {
      totalProgress += (enr.progress || 0);
      enrollmentCount++;
    });
  });
  const avgCompletion = enrollmentCount > 0 ? Math.round((totalProgress / enrollmentCount) * 100) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <h1 className="text-gradient">Administration</h1>
        <p className="text-secondary">Monitor student progress, manage faculty, and view overall platform engagement.</p>
      </div>

      {/* Overview Panel */}
      <div className="dashboard-stats-grid">
        <Card variant="glass" padding="lg" className="stat-card hover-lift">
          <div className="stat-card-icon" style={{ background: 'color-mix(in srgb, var(--accent-primary) 10%, transparent)', color: 'var(--accent-primary)' }}>
            <Users size={24} />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value" style={{ color: 'var(--accent-primary)' }}>
              {totalMembers}
            </div>
            <div className="text-secondary stat-card-label">Total Members</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              {students.length} Std • {instructors.length} Fac
            </div>
          </div>
        </Card>
        
        <Card variant="glass" padding="lg" className="stat-card hover-lift">
          <div className="stat-card-icon" style={{ background: 'color-mix(in srgb, var(--accent-secondary) 10%, transparent)', color: 'var(--accent-secondary)' }}>
            <Activity size={24} />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value" style={{ color: 'var(--accent-secondary)' }}>
              {activeStudents}
            </div>
            <div className="text-secondary stat-card-label">Active (7d)</div>
          </div>
        </Card>

        <Card variant="glass" padding="lg" className="stat-card hover-lift">
          <div className="stat-card-icon" style={{ background: 'color-mix(in srgb, var(--accent-warning) 10%, transparent)', color: 'var(--accent-warning)' }}>
            <CheckCircle size={24} />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value" style={{ color: 'var(--accent-warning)' }}>
              {avgCompletion}%
            </div>
            <div className="text-secondary stat-card-label">Avg Completion</div>
          </div>
        </Card>

        <Card variant="glass" padding="lg" className="stat-card hover-lift">
          <div className="stat-card-icon" style={{ background: 'color-mix(in srgb, var(--accent-success) 10%, transparent)', color: 'var(--accent-success)' }}>
            <Zap size={24} />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value" style={{ color: 'var(--accent-success)' }}>
              {totalXPEarned}
            </div>
            <div className="text-secondary stat-card-label">Total XP Earned</div>
          </div>
        </Card>
      </div>

      {/* Student Table */}
      <Card variant="glass" padding="sm">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-md)' }}>
          <h2 style={{ fontSize: 'var(--text-xl)', margin: 0 }}>
            Administration & Leaderboard
          </h2>
        </div>
        <StudentLeaderboardTable 
          students={allUsers || []} 
          isInstructor={isInstructor} 
          currentUserId={user?.id} 
          currentUserEmail={user?.email}
          superAdminEmail={SUPER_ADMIN_EMAIL} 
        />
      </Card>
    </div>
  );
}


