import { Suspense } from 'react';
import Card from '@/components/ui/Card';
import { createClient } from '@/lib/supabase/server';
import AddGoalDashboardCard from '@/features/goals/components/AddGoalDashboardCard';
import DashboardCourseCard, { type DashboardCourseSummary } from '@/features/courses/components/DashboardCourseCard';
import DashboardSheetsCard, { type DashboardSheetSummary } from '@/features/code-arena/components/DashboardSheetsCard';

export function DashboardActivityHubSkeleton() {
  return (
    <>
      <div className="dashboard-skeleton-block dashboard-alert-marquee-skeleton" aria-hidden="true" />
      <div className="companion-hub-wrapper companion-hub-skeleton" aria-hidden="true">
        <div className="dashboard-skeleton-block companion-hub-skeleton-inner" />
      </div>
    </>
  );
}

export function DashboardCardSkeleton() {
  return (
    <Card
      variant="glass"
      padding="lg"
      className="stat-card dashboard-primary-card dashboard-card-skeleton"
      aria-hidden="true"
    >
      <div className="dashboard-primary-header">
        <div
          className="stat-card-icon dashboard-primary-icon dashboard-skeleton-block"
          style={{ borderRadius: '12px' }}
        />
        <div className="dashboard-primary-heading">
          <div className="dashboard-primary-title-row">
            <div className="dashboard-skeleton-block" style={{ height: '22px', width: '120px', borderRadius: '6px' }} />
            <div className="dashboard-skeleton-block" style={{ height: '22px', width: '78px', borderRadius: '999px' }} />
          </div>
          <div
            className="dashboard-skeleton-block"
            style={{ height: '16px', width: '58%', borderRadius: '4px', marginTop: '6px' }}
          />
        </div>
      </div>
      <div className="dashboard-primary-metrics">
        <div className="dashboard-skeleton-block" style={{ minHeight: '48px' }} />
        <div className="dashboard-skeleton-block" style={{ minHeight: '48px' }} />
        <div className="dashboard-skeleton-block" style={{ minHeight: '48px' }} />
      </div>
      <div className="dashboard-primary-progress" />
      <div className="dashboard-primary-detail">
        <div className="dashboard-skeleton-block" style={{ height: '14px', width: '110px', borderRadius: '4px' }} />
        <div
          className="dashboard-skeleton-block"
          style={{ height: '14px', width: '68%', borderRadius: '4px', marginTop: '6px' }}
        />
      </div>
      <div className="dashboard-primary-footer">
        <div className="dashboard-skeleton-block" style={{ height: '14px', width: '130px', borderRadius: '4px' }} />
        <div className="dashboard-skeleton-block" style={{ height: '30px', width: '116px', borderRadius: '8px' }} />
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

