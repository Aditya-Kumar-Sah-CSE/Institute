'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Play } from 'lucide-react';
import Card from '@/components/ui/Card';
import ProgressBarMascot from '@/components/shared/ProgressBarMascot';
import { COURSE_UPDATED_EVENT, readLastCourseActivity, type LastCourseActivity } from '@/features/courses/lib/courseProgressTracker';

export interface DashboardCourseSummary {
  enrolledCount: number;
  courseId: string;
  courseTitle: string;
  category: string;
  completedLessons: number;
  totalLessons: number;
  progressPct: number;
  currentModule: number | null;
  nextLessonId: string | null;
  nextLessonTitle: string | null;
  solvedQuestions: number | null;
  totalQuestions: number | null;
}

export default function DashboardCourseCard({ initialSummary }: { initialSummary: DashboardCourseSummary | null }) {
  const [lastLocal, setLastLocal] = useState<LastCourseActivity | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const syncLocal = () => setLastLocal(readLastCourseActivity());
    syncLocal();
    window.addEventListener(COURSE_UPDATED_EVENT, syncLocal);
    window.addEventListener('storage', syncLocal);
    return () => {
      window.removeEventListener(COURSE_UPDATED_EVENT, syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const hasEnrolledCourse = Boolean(initialSummary?.enrolledCount);
  const localActivity = mounted ? lastLocal : null;
  const activeCourseId = localActivity?.courseId || initialSummary?.courseId;
  const activeCourseTitle = localActivity?.courseTitle || initialSummary?.courseTitle || 'Available courses';
  const resumeLessonId = (localActivity?.courseId === activeCourseId && localActivity?.lessonId) || initialSummary?.nextLessonId;
  const resumeLessonTitle = (localActivity?.courseId === activeCourseId && localActivity?.lessonTitle) || initialSummary?.nextLessonTitle;
  const totalLessons = initialSummary?.totalLessons || 0;
  const progressPct = initialSummary?.progressPct || 0;
  const questionCountLabel = !initialSummary || initialSummary.totalQuestions === null
    ? '—'
    : `${initialSummary?.solvedQuestions ?? 0}/${initialSummary?.totalQuestions ?? 0}`;
  const continueHref = activeCourseId
    ? resumeLessonId ? `/courses/${activeCourseId}/${resumeLessonId}` : `/courses/${activeCourseId}`
    : '/courses';

  return (
    <Card variant="glass" padding="lg" className="stat-card dashboard-primary-card dashboard-course-card">
      <div className="dashboard-primary-header">
        <Link href="/courses" className="stat-card-icon dashboard-primary-icon dashboard-primary-icon-link" aria-label="Open Courses">
          <img src="https://api.iconify.design/fluent-emoji-flat/graduation-cap.svg" alt="" width={38} height={38} />
        </Link>
        <div className="dashboard-primary-heading">
          <div className="dashboard-primary-title-row">
            <h2 className="dashboard-primary-title">
              <Link href="/courses" className="dashboard-primary-title-link">Course</Link>
            </h2>
            <span className="dashboard-primary-category">{initialSummary?.category || 'Course overview'}</span>
          </div>
          <p className="dashboard-primary-name" title={activeCourseTitle}>{activeCourseTitle}</p>
        </div>
      </div>

      <div className="dashboard-primary-metrics">
        <div><strong>{initialSummary?.completedLessons || 0}/{totalLessons}</strong><span>Lessons</span></div>
        <div><strong>{questionCountLabel}</strong><span>Questions solved</span></div>
        <div><strong>{progressPct}%</strong><span>Complete</span></div>
      </div>

      <div className="dashboard-primary-progress" aria-label={`Course completion ${progressPct}%`}>
        <div className="dashboard-primary-progress-clip">
          <div
            className="dashboard-primary-progress-bar"
            style={{ transform: `translate3d(-${100 - progressPct}%, 0, 0)` }}
          />
        </div>
        {progressPct > 0 && <ProgressBarMascot percent={progressPct} />}
      </div>

      <div className="dashboard-primary-detail">
        {initialSummary?.currentModule ? <span>Module {initialSummary.currentModule}</span> : <span>{initialSummary?.totalLessons ? `${initialSummary.totalLessons} modules available` : 'Start with the first module'}</span>}
        <p title={resumeLessonTitle || undefined}>{resumeLessonTitle ? `Next: ${resumeLessonTitle}` : 'Recommended: begin with the first lesson'}</p>
      </div>

      <div className="dashboard-primary-footer">
        <span>{hasEnrolledCourse ? `${initialSummary?.enrolledCount} course${initialSummary?.enrolledCount === 1 ? '' : 's'} enrolled` : 'Recommended starting course'}</span>
        <Link href={continueHref} className="dashboard-continue-btn dashboard-continue-btn--course" aria-label={hasEnrolledCourse ? `Continue: ${activeCourseTitle}` : `Start Course: ${activeCourseTitle}`}>
          <Play size={13} fill="currentColor" /> {hasEnrolledCourse ? 'Continue' : 'Start Course'} <ArrowRight size={13} />
        </Link>
      </div>
    </Card>
  );
}
