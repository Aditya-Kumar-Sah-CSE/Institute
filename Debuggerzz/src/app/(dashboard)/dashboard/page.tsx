import { createClient, getUser } from '@/lib/supabase/server';
import { getNotices } from '@/features/notices/actions';
import { getGlobalPolls } from '@/features/polls/actions';
import { resolveBattleStatus } from '@/features/code-arena/utils/battleUtils';
import { SUPER_ADMIN_EMAIL } from '@/lib/constants';
import DashboardCompanionHub from './components/DashboardCompanionHub';
import DashboardContestCard from './components/DashboardContestCard';
import DashboardAlertMarquee from './components/DashboardAlertMarquee';
import GitHubOnboardingCard from '@/features/github/components/GitHubOnboardingCard';
import LeetCodeDailyCard from './components/LeetCodeDailyCard';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { getOrSyncLeetCodeDailyProblem } from '@/lib/coding-platforms/leetcode-daily';
import type { DashboardSheetSummary } from '@/features/code-arena/components/DashboardSheetsCard';
import type { DashboardCourseSummary } from '@/features/courses/components/DashboardCourseCard';
import { Suspense } from 'react';
import {
  AsyncDashboardCourseCard,
  AsyncDashboardSheetsCard,
  DashboardActivityHubSkeleton,
  DashboardCardSuspense,
  DashboardGoalSection,
} from './components/DashboardAsyncCards';

export default async function DashboardPage(props: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const searchParams = await props.searchParams;
  const supabase = await createClient();
  const user = await getUser();

  if (!user) return null;

  const { getOrCreateProfile } = await import('@/lib/profile');
  const profilePromise = getOrCreateProfile(user);
  const sheetSummaryPromise = getDashboardSheetSummary(supabase, user.id);
  
  const enrollmentsPromise = supabase
    .from('enrollments')
    .select('course_id, progress, courses(id, title, lesson_count, difficulty, tags)')
    .eq('user_id', user.id)
    .eq('status', 'approved');

  const [profile, { data: approvedEnrollments }] = await Promise.all([
    profilePromise,
    enrollmentsPromise,
  ]);

  if (!profile) return null;

  const validEnrollments = (approvedEnrollments || []).filter((e: any) => e.courses);
  const enrolledCourseIds = validEnrollments.map((e: any) => e.course_id);

  const courseSummaryPromise = (async (): Promise<DashboardCourseSummary | null> => {
    let courseSummary: DashboardCourseSummary | null = null;
  if (validEnrollments.length > 0) {
    const [{ data: courseLessons }, { data: completedProgress }] = await Promise.all([
      supabase
        .from('lessons')
        .select('id, course_id, title, sort_order, week_number')
        .in('course_id', enrolledCourseIds)
        .order('sort_order', { ascending: true }),
      (supabase as any)
        .from('lesson_progress')
        .select('lesson_id, completed_at, lessons!inner(course_id)')
        .eq('user_id', user.id)
        .eq('completed', true)
        .in('lessons.course_id', enrolledCourseIds)
        .order('completed_at', { ascending: false }),
    ]);

    const completedSet = new Set((completedProgress || []).map((p: any) => p.lesson_id));
    const lessonsByCourse = new Map<string, any[]>();
    (courseLessons || []).forEach((l: any) => {
      if (!lessonsByCourse.has(l.course_id)) lessonsByCourse.set(l.course_id, []);
      lessonsByCourse.get(l.course_id)!.push(l);
    });

    const latestCompletedLessonId = completedProgress?.[0]?.lesson_id;
    const picked =
      validEnrollments.find((e: any) =>
        latestCompletedLessonId &&
        (lessonsByCourse.get(e.course_id) || []).some((l) => l.id === latestCompletedLessonId)
      ) ||
      validEnrollments.find((e: any) => {
        const ls = lessonsByCourse.get(e.course_id) || [];
        return ls.length > 0 && ls.some((l) => !completedSet.has(l.id));
      }) ||
      validEnrollments.find((e: any) => (lessonsByCourse.get(e.course_id) || []).length > 0) ||
      validEnrollments[0];

    const cObj = Array.isArray(picked.courses) ? picked.courses[0] : picked.courses;
    const ls = lessonsByCourse.get(picked.course_id) || [];
    const doneInCourse = ls.filter((l) => completedSet.has(l.id)).length;
    const totalInCourse = Math.max(ls.length, Number(cObj?.lesson_count) || 0);
    const pct = totalInCourse > 0 ? Math.min(100, Math.round((doneInCourse / totalInCourse) * 100)) : Math.round((picked.progress || 0) * 100);
    const nextLesson = ls.find((l) => !completedSet.has(l.id)) || ls[ls.length - 1] || null;
    const [courseMcqResult, courseAttemptResult] = await Promise.all([
      supabase.from('course_mcqs').select('id, correct_option').eq('course_id', picked.course_id).eq('is_active', true),
      supabase.from('course_mcq_attempts').select('answers').eq('course_id', picked.course_id).eq('user_id', user.id),
    ]);
    const courseMcqs = courseMcqResult.data;
    const courseAttempts = courseAttemptResult.data;
    const correctOptions = new Map((courseMcqs || []).map((question: any) => [
      question.id,
      String(question.correct_option || '').split(',').map((answer: string) => answer.trim().toUpperCase()).filter(Boolean).sort().join(','),
    ]));
    const solvedQuestionIds = new Set<string>();
    for (const attempt of courseAttempts || []) {
      const answers = attempt.answers && typeof attempt.answers === 'object' ? attempt.answers as Record<string, unknown> : {};
      for (const [questionId, answer] of Object.entries(answers)) {
        const normalized = String(answer || '').split(',').map((option) => option.trim().toUpperCase()).filter(Boolean).sort().join(',');
        if (normalized && correctOptions.get(questionId) === normalized) solvedQuestionIds.add(questionId);
      }
    }

    courseSummary = {
      enrolledCount: validEnrollments.length,
      courseId: picked.course_id,
      courseTitle: cObj?.title || 'My Courses',
      category: (Array.isArray(cObj?.tags) ? cObj.tags[0] : null) || cObj?.difficulty || 'Course',
      completedLessons: doneInCourse,
      totalLessons: totalInCourse,
      progressPct: pct,
      currentModule: nextLesson?.week_number || null,
      nextLessonId: nextLesson?.id || null,
      nextLessonTitle: nextLesson?.title || null,
      solvedQuestions: courseAttemptResult.error ? null : solvedQuestionIds.size,
      totalQuestions: courseMcqResult.error ? null : correctOptions.size,
    };
  } else {
    const { data: recommendedCourse } = await supabase
      .from('courses')
      .select('id, title, lesson_count, difficulty, tags')
      .eq('is_published', true)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (recommendedCourse) {
      const [{ data: startingLesson }, { count: totalQuestions }] = await Promise.all([
        supabase.from('lessons').select('id, title, week_number').eq('course_id', recommendedCourse.id).order('sort_order', { ascending: true }).limit(1).maybeSingle(),
        supabase.from('course_mcqs').select('id', { count: 'exact', head: true }).eq('course_id', recommendedCourse.id).eq('is_active', true),
      ]);
      courseSummary = {
        enrolledCount: 0,
        courseId: recommendedCourse.id,
        courseTitle: recommendedCourse.title,
        category: (Array.isArray(recommendedCourse.tags) ? recommendedCourse.tags[0] : null) || recommendedCourse.difficulty || 'Course',
        completedLessons: 0,
        totalLessons: Number(recommendedCourse.lesson_count) || 0,
        progressPct: 0,
        currentModule: startingLesson?.week_number || null,
        nextLessonId: startingLesson?.id || null,
        nextLessonTitle: startingLesson?.title || null,
        solvedQuestions: 0,
        totalQuestions: totalQuestions ?? null,
      };
    }
  }

    return courseSummary;
  })();

  return (
    <div className="dashboard-main-container">
      {searchParams?.error === 'FileTooLarge' && (
        <div style={{ background: 'rgba(255, 0, 0, 0.1)', border: '1px solid var(--neon-red)', padding: 'var(--space-md)', borderRadius: 'var(--radius-sm)', marginBottom: 'var(--space-xl)', display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
          <strong style={{ color: 'var(--neon-red)', fontSize: 'var(--text-lg)' }}>
            Upload Failed: File Too Large
          </strong>
          <p style={{ color: 'var(--text-primary)', margin: 0 }}>The file you tried to share exceeds the 15MB server limit. Please share a smaller file.</p>
        </div>
      )}

      <Suspense fallback={<DashboardActivityHubSkeleton />}>
        <DeferredActivityHub
          userId={user.id}
          userXp={profile.xp || 0}
          streakDays={profile.streak_days || 0}
          totalActiveDays={profile.total_active_days || 0}
          courseIds={enrolledCourseIds}
        />
      </Suspense>

      <Suspense fallback={<div className="dashboard-skeleton-block lc-daily-skeleton" aria-hidden="true" />}>
        <AsyncLeetCodeDailyCard userId={user.id} />
      </Suspense>

      <Suspense fallback={null}>
        <AsyncGitHubOnboardingCard userId={user.id} />
      </Suspense>

      <div className="dashboard-stats-grid dashboard-stats-grid--cards">
        <DashboardContestCard />

        <DashboardCardSuspense>
          <AsyncDashboardCourseCard summaryPromise={courseSummaryPromise} />
        </DashboardCardSuspense>

        <DashboardCardSuspense>
          <AsyncDashboardSheetsCard summaryPromise={sheetSummaryPromise} />
        </DashboardCardSuspense>

        <DashboardCardSuspense>
          <DashboardGoalSection userId={user.id} />
        </DashboardCardSuspense>
      </div>
    </div>
  );
}

// ── DEFERRED ASYNC HUB FOR FAST FIRST-SCREEN LOADING ──

async function getDashboardSheetSummary(supabase: any, userId: string): Promise<DashboardSheetSummary> {
  const empty: DashboardSheetSummary = {
    availableSheets: 0,
    availableQuestions: 0,
    sheetId: null,
    sheetTitle: null,
    totalQuestions: 0,
    solvedQuestions: 0,
    nextProblemId: null,
    nextProblemTitle: null,
  };

  const { data: sheets, error } = await supabase
    .from('coding_sheets')
    .select('id, title, created_at, coding_sheet_problems(problem_id, coding_problems(id, title))')
    .eq('is_public', true)
    .not('published_at', 'is', null)
    .or('sheet_type.eq.DSA,sheet_type.is.null')
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) return { ...empty, dataUnavailable: true };
  if (!sheets?.length) return empty;

  const getProblem = (link: any) => {
    const problem = Array.isArray(link.coding_problems) ? link.coding_problems[0] : link.coding_problems;
    return { id: String(link.problem_id || problem?.id || ''), title: String(problem?.title || 'Untitled problem') };
  };
  const allProblemIdSet = new Set(sheets.flatMap((sheet: any) =>
    (sheet.coding_sheet_problems || []).map((link: any) => getProblem(link).id).filter(Boolean)
  ));
  const { data: solvedRows, error: solvedError } = allProblemIdSet.size
    ? await supabase
        .from('student_completed_problems')
        .select('problem_id')
        .eq('student_id', userId)
        .eq('platform', 'SMART_LEARN')
    : { data: [], error: null };
  if (solvedError) return { ...empty, dataUnavailable: true };
  const solvedIds = new Set(
    (solvedRows || [])
      .map((row: any) => String(row.problem_id))
      .filter((problemId: string) => allProblemIdSet.has(problemId))
  );
  const featured = sheets.find((sheet: any) =>
    (sheet.coding_sheet_problems || []).some((link: any) => !solvedIds.has(getProblem(link).id))
  ) || sheets[0];
  const featuredProblems = (featured.coding_sheet_problems || []).map(getProblem).filter((problem: any) => problem.id);
  const nextProblem = featuredProblems.find((problem: any) => !solvedIds.has(problem.id));

  return {
    availableSheets: sheets.length,
    availableQuestions: allProblemIdSet.size,
    sheetId: featured.id,
    sheetTitle: featured.title,
    totalQuestions: featuredProblems.length,
    solvedQuestions: featuredProblems.filter((problem: any) => solvedIds.has(problem.id)).length,
    nextProblemId: nextProblem?.id || null,
    nextProblemTitle: nextProblem?.title || null,
  };
}

async function AsyncGitHubOnboardingCard({ userId }: { userId: string }) {
  let hasAcceptedSubmission = false;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from('coding_submissions')
      .select('id')
      .eq('student_id', userId)
      .eq('status', 'ACCEPTED')
      .limit(1)
      .maybeSingle();
    hasAcceptedSubmission = Boolean(data?.id);
  } catch {
    hasAcceptedSubmission = false;
  }
  return <GitHubOnboardingCard userId={userId} hasAcceptedSubmission={hasAcceptedSubmission} />;
}

async function AsyncLeetCodeDailyCard({ userId }: { userId: string }) {
  try {
    const supabase = await createClient();
    const adminClient = (await getOptionalAdminClient()) || supabase;
    const daily = await getOrSyncLeetCodeDailyProblem({ adminClient, userId });
    if (!daily) return null;
    return <LeetCodeDailyCard daily={daily} />;
  } catch (err) {
    console.warn('[DASHBOARD LEETCODE DAILY]', err);
    return null;
  }
}

async function DeferredActivityHub({
  userId,
  userXp,
  streakDays,
  totalActiveDays,
  courseIds,
}: {
  userId: string;
  userXp: number;
  streakDays: number;
  totalActiveDays: number;
  courseIds: string[];
}) {
  const supabase = await createClient();
  const now = new Date();

  const [
    globalPolls,
    globalNotices,
    courseNoticesRes,
    battlesRes,
    higherRankRes,
    earnedBadgesRes,
    totalBadgesRes,
  ] = await Promise.all([
    getGlobalPolls({ activeOnly: true, limit: 50 }),
    getNotices(50),
    courseIds.length > 0
      ? supabase
          .from('course_notices')
          .select('id', { count: 'exact', head: true })
          .in('course_id', courseIds)
      : Promise.resolve({ count: 0 }),
    supabase
      .from('coding_battles')
      .select('id, title, status, start_time, end_time, duration_minutes')
      .not('status', 'in', '("COMPLETED","CANCELLED")')
      .limit(50),
    supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'student')
      .neq('email', SUPER_ADMIN_EMAIL)
      .eq('is_verified', true)
      .not('last_login_at', 'is', null)
      .gt('xp', userXp),
    supabase
      .from('user_badges')
      .select('id, badge:badges(id, name, icon, description)')
      .eq('user_id', userId),
    supabase.from('badges').select('id', { count: 'exact', head: true }),
  ]);

  const activeGlobalPollsCount = (globalPolls || []).filter(
    (poll: any) => !poll.expires_at || new Date(poll.expires_at) >= now
  ).length;

  const globalNoticesCount = Array.isArray(globalNotices) ? globalNotices.length : 0;
  const courseNoticesCount = (courseNoticesRes as any)?.count || 0;

  const activeBattlesCount = ((battlesRes as any)?.data || []).filter((battle: any) => {
    const resolved = resolveBattleStatus(battle);
    return resolved === 'LIVE' || resolved === 'UPCOMING';
  }).length;

  const leaderboardRank = ((higherRankRes as any)?.count || 0) + 1;
  const badges = ((earnedBadgesRes as any)?.data || [])
    .map((row: any) => (Array.isArray(row.badge) ? row.badge[0] : row.badge))
    .filter(Boolean);
  const totalBadgesCount = (totalBadgesRes as any)?.count || badges.length;

  const finalStreakDays = streakDays;
  const finalTotalDays = totalActiveDays;

  return (
    <>
      <DashboardAlertMarquee />
      <DashboardCompanionHub
        activePollsCount={activeGlobalPollsCount}
        noticesCount={globalNoticesCount + courseNoticesCount}
        leaderboardRank={leaderboardRank}
        activeBattlesCount={activeBattlesCount}
        streakDays={finalStreakDays}
        totalActiveDays={finalTotalDays}
        earnedBadges={badges}
        totalBadgesCount={totalBadgesCount}
      />
    </>
  );
}
