'use client';

import Link from 'next/link';
import { ArrowRight, Play } from 'lucide-react';
import Card from '@/components/ui/Card';

export interface DashboardSheetSummary {
  availableSheets: number;
  availableQuestions: number;
  dataUnavailable?: boolean;
  sheetId: string | null;
  sheetTitle: string | null;
  totalQuestions: number;
  solvedQuestions: number;
  nextProblemId: string | null;
  nextProblemTitle: string | null;
}

export default function DashboardSheetsCard({ initialSummary }: { initialSummary: DashboardSheetSummary }) {
  const percent = initialSummary.dataUnavailable ? null : initialSummary.totalQuestions > 0
    ? Math.round((initialSummary.solvedQuestions / initialSummary.totalQuestions) * 100)
    : 0;
  const nextHref = initialSummary.nextProblemId
    ? `/code-arena/problems/${initialSummary.nextProblemId}${initialSummary.sheetId ? `?sheet=${initialSummary.sheetId}` : ''}`
    : initialSummary.sheetId ? `/code-arena/sheets/${initialSummary.sheetId}` : '/code-arena/sheets';
  const hasSheet = Boolean(initialSummary.sheetId);

  return (
    <Card variant="glass" padding="lg" className="stat-card dashboard-primary-card dashboard-sheets-card">
      <div className="dashboard-primary-header">
        <Link href="/code-arena/sheets" className="stat-card-icon dashboard-primary-icon dashboard-primary-icon-link" aria-label="Open Coding Sheets">
          <img src="https://api.iconify.design/fluent-color/book-open-24.svg" alt="" width={38} height={38} />
        </Link>
        <div className="dashboard-primary-heading">
          <div className="dashboard-primary-title-row">
            <h2 className="dashboard-primary-title">
              <Link href="/code-arena/sheets" className="dashboard-primary-title-link">Sheets</Link>
            </h2>
            <span className="dashboard-primary-category">{initialSummary.dataUnavailable ? 'Data unavailable' : `${initialSummary.availableSheets} available`}</span>
          </div>
          <p className="dashboard-primary-name" title={initialSummary.sheetTitle || undefined}>{initialSummary.sheetTitle || (initialSummary.dataUnavailable ? 'Progress is temporarily unavailable' : 'Coding practice sheets')}</p>
        </div>
      </div>

      <div className="dashboard-primary-metrics">
        <div><strong>{initialSummary.dataUnavailable ? '—' : `${initialSummary.solvedQuestions}/${initialSummary.totalQuestions}`}</strong><span>Questions solved</span></div>
        <div><strong>{percent === null ? '—' : `${percent}%`}</strong><span>Complete</span></div>
        <div><strong>{initialSummary.dataUnavailable ? '—' : initialSummary.availableQuestions}</strong><span>Available total</span></div>
      </div>

      <div className="dashboard-primary-progress" aria-label={percent === null ? 'Sheet completion unavailable' : `Sheet completion ${percent}%`}>
        <div className="dashboard-primary-progress-clip">
          <div
            className="dashboard-primary-progress-bar"
            style={{ transform: `translate3d(-${100 - (percent || 0)}%, 0, 0)` }}
          />
        </div>
      </div>

      <div className="dashboard-primary-detail">
        <span>{hasSheet ? `${initialSummary.totalQuestions} questions in this sheet` : 'Curated problem sets'}</span>
        <p title={initialSummary.nextProblemTitle || undefined}>
          {initialSummary.dataUnavailable ? 'Try again from the sheets page.' : initialSummary.nextProblemTitle ? `Next: ${initialSummary.nextProblemTitle}` : hasSheet ? 'All linked questions are solved' : `${initialSummary.availableQuestions} questions across available sheets`}
        </p>
      </div>

      <div className="dashboard-primary-footer">
        <span>{hasSheet ? 'Continue your practice' : 'Choose a coding sheet'}</span>
        <Link href={nextHref} className="dashboard-continue-btn dashboard-continue-btn--sheets">
          <Play size={13} fill="currentColor" /> {initialSummary.nextProblemId ? 'Continue Solving' : 'Explore'} <ArrowRight size={13} />
        </Link>
      </div>
    </Card>
  );
}
