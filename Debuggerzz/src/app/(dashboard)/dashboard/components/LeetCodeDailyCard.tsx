import Link from 'next/link';
import { ArrowRight, CalendarCheck2, CheckCircle2, ExternalLink, GitBranch } from 'lucide-react';
import type { LeetCodeDailyResult } from '@/lib/coding-platforms/leetcode-daily';
import './LeetCodeDailyCard.css';

function formatDifficultyLabel(difficulty: LeetCodeDailyResult['difficulty']) {
  if (difficulty === 'HARD') return { text: 'Hard', cls: 'is-hard' };
  if (difficulty === 'MEDIUM') return { text: 'Medium', cls: 'is-medium' };
  return { text: 'Easy', cls: 'is-easy' };
}

export default function LeetCodeDailyCard({ daily }: { daily: LeetCodeDailyResult }) {
  const diff = formatDifficultyLabel(daily.difficulty);
  const displayTitle = daily.frontendId ? `#${daily.frontendId} · ${daily.title}` : daily.title;

  return (
    <section className="lc-daily-card" aria-label="LeetCode Problem of the Day">
      <div className="lc-daily-main">
        <span className="lc-daily-icon" aria-hidden="true">
          <CalendarCheck2 size={20} />
        </span>

        <div className="lc-daily-info">
          <div className="lc-daily-meta-row">
            <span className="lc-daily-eyebrow">LeetCode Daily</span>
            <span className="lc-daily-date">{daily.date}</span>
            <span className={`lc-daily-pill ${diff.cls}`}>{diff.text}</span>
            {daily.solved && (
              <span className="lc-daily-pill is-solved">
                <CheckCircle2 size={11} /> Solved
              </span>
            )}
            {daily.isFallback && <span className="lc-daily-pill">Cached</span>}
          </div>

          <Link href={daily.solverPath} className="lc-daily-title-link" title={displayTitle}>
            {displayTitle}
          </Link>

          <span className="lc-daily-sub">
            Sheet: <Link href={`/code-arena/sheets/${daily.sheetId}`}>{daily.sheetTitle}</Link> ·{' '}
            <GitBranch size={11} style={{ display: 'inline', verticalAlign: '-1px' }} /> accepted solutions push to{' '}
            <code>sheets/{daily.sheetSlug}/</code>
          </span>
        </div>
      </div>

      <div className="lc-daily-actions">
        <a
          href={daily.officialUrl}
          target="_blank"
          rel="noreferrer"
          className="lc-daily-ext-link"
          title="Open original problem on LeetCode"
        >
          LeetCode <ExternalLink size={12} />
        </a>
        <Link href={daily.solverPath} className="lc-daily-cta">
          {daily.solved ? 'Review Solution' : 'Solve in Compiler'} <ArrowRight size={13} />
        </Link>
      </div>
    </section>
  );
}
