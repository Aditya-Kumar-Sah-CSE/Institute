import { Suspense } from 'react';
import Card from '@/components/ui/Card';
import { createClient } from '@/lib/supabase/server';
import AddGoalDashboardCard from '@/features/goals/components/AddGoalDashboardCard';
import DashboardCourseCard, { type DashboardCourseSummary } from '@/features/courses/components/DashboardCourseCard';
import DashboardSheetsCard, { type DashboardSheetSummary } from '@/features/code-arena/components/DashboardSheetsCard';

export function DashboardCardSkeleton() {
  return (
    <Card variant="glass" padding="lg" className="stat-card" style={{ minHeight: '168px' }}>
      <div
        className="stat-card-icon"
        style={{
          background: 'rgba(255,255,255,0.05)',
          width: '48px',
          height: '48px',
          borderRadius: '12px',
          animation: 'pulse 1.5s infinite ease-in-out',
        }}
      />
      <div className="stat-card-content" style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginLeft: '16px', flex: 1 }}>
        <div
          style={{
            height: '24px',
            width: '72%',
            backgroundColor: 'rgba(255,255,255,0.06)',
            borderRadius: '6px',
            animation: 'pulse 1.5s infinite ease-in-out',
          }}
        />
        <div
          style={{
            height: '16px',
            width: '48%',
            backgroundColor: 'rgba(255,255,255,0.04)',
            borderRadius: '4px',
            animation: 'pulse 1.5s infinite ease-in-out',
          }}
        />
      </div>
    </Card>
  );
}

export async function AsyncDashboardCourseCard({
  summaryPromise,
}: {
  summaryPromise: Promise<DashboardCourseSummary | null>;
}) {
  const courseSummary = await summaryPromise;
  return <DashboardCourseCard initialSummary={courseSummary} />;
}

export async function AsyncDashboardSheetsCard({
  summaryPromise,
}: {
  summaryPromise: Promise<DashboardSheetSummary>;
}) {
  const sheetSummary = await summaryPromise;
  return <DashboardSheetsCard initialSummary={sheetSummary} />;
}

export async function DashboardGoalSection({ userId }: { userId: string }) {
  const supabase = await createClient();
  const todayStr = new Date().toISOString().split('T')[0];

  const [goalRes, routinesRes, completionsRes, activeSessionRes] = await Promise.all([
    supabase
      .from('student_goals')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('daily_routines')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('daily_routine_completions')
      .select('*')
      .eq('user_id', userId)
      .eq('completed_date', todayStr),
    supabase
      .from('goal_sessions')
      .select('*, student_goals(goal_text)')
      .eq('user_id', userId)
      .eq('status', 'in_progress')
      .order('started_at', { ascending: false })
      .limit(1),
  ]);

  const activeSession =
    activeSessionRes.data && activeSessionRes.data.length > 0 ? activeSessionRes.data[0] : null;

  return (
    <AddGoalDashboardCard
      initialGoal={goalRes.data || null}
      initialRoutines={routinesRes.data || []}
      initialCompletions={completionsRes.data || []}
      initialActiveSession={activeSession}
    />
  );
}

export function DashboardCardSuspense({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<DashboardCardSkeleton />}>{children}</Suspense>;
}

