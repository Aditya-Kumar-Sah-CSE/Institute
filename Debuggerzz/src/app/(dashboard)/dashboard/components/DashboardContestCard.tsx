'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import { ChevronLeft, ChevronRight, Clock3, ExternalLink } from 'lucide-react';
import type { UnifiedContest } from '@/app/api/coding/contests/route';
import { fetchContestsDeduped } from '@/features/coding/lib/contestClientCache';
import './DashboardContestCard.css';

const CONTEST_PLATFORMS = new Set(['CODECHEF', 'CODEFORCES', 'LEETCODE', 'GEEKSFORGEEKS', 'CODE360']);
const PLATFORM_LOGOS: Record<UnifiedContest['platform'], string> = {
  CODECHEF: 'https://cdn.simpleicons.org/codechef',
  CODEFORCES: 'https://cdn.simpleicons.org/codeforces',
  LEETCODE: 'https://cdn.simpleicons.org/leetcode',
  GEEKSFORGEEKS: 'https://cdn.simpleicons.org/geeksforgeeks',
  CODE360: 'https://cdn.simpleicons.org/codingninjas',
};
const PLATFORM_NAMES: Record<UnifiedContest['platform'], string> = {
  CODECHEF: 'CodeChef',
  CODEFORCES: 'Codeforces',
  LEETCODE: 'LeetCode',
  GEEKSFORGEEKS: 'GeeksforGeeks',
  CODE360: 'Code360',
};

function ContestCountdown({ targetTime, prefix }: { targetTime: number; prefix: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const clock = window.setInterval(() => {
      if (!document.hidden) {
        setNow(Date.now());
      }
    }, 1000);
    return () => window.clearInterval(clock);
  }, []);

  return (
    <span className="contest-card-countdown">
      <Clock3 size={13} /> {prefix} {formatTimeLeft(targetTime - now)}
    </span>
  );
}

function formatTimeLeft(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return days > 0 ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${seconds}s`;
}

function sortContests(items: UnifiedContest[], now: number) {
  return items
    .filter((item) => CONTEST_PLATFORMS.has(item.platform) && item.endTime > now && item.startTime > 0)
    .filter((item, index, all) => all.findIndex((candidate) => candidate.id === item.id) === index)
    .sort((a, b) => {
      const aLive = a.startTime <= now && a.endTime > now;
      const bLive = b.startTime <= now && b.endTime > now;
      if (aLive !== bLive) return aLive ? -1 : 1;
      if (aLive) return a.endTime - b.endTime;
      return a.startTime - b.startTime;
    });
}

export default function DashboardContestCard() {
  const [contests, setContests] = useState<UnifiedContest[]>([]);
  const [now, setNow] = useState(0);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadContests = useCallback(async (signal?: AbortSignal, force = false) => {
    try {
      const list = await fetchContestsDeduped({ signal, force });
      const currentTime = Date.now();
      const sorted = sortContests(list, currentTime);
      if (!signal?.aborted) {
        setContests(sorted);
        setNow(currentTime);
        setIndex((previous) => sorted.length ? previous % sorted.length : 0);
      }
    } catch {
      // Keep the last useful list visible if an upstream contest provider is temporarily unavailable.
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadContests(controller.signal, false);
    const refresh = window.setInterval(() => {
      if (!document.hidden) {
        void loadContests(controller.signal, true);
      }
    }, 5 * 60 * 1000);
    const boundarySync = window.setInterval(() => {
      if (!document.hidden) {
        setNow(Date.now());
      }
    }, 60 * 1000);
    setNow(Date.now());
    return () => {
      controller.abort();
      window.clearInterval(refresh);
      window.clearInterval(boundarySync);
    };
  }, [loadContests]);

  useEffect(() => {
    if (contests.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rotate = window.setInterval(() => setIndex((current) => (current + 1) % contests.length), 8000);
    return () => window.clearInterval(rotate);
  }, [contests.length]);

  const contest = contests[index] || null;
  const maxContestTitleChars = 50;
  const contestTitleCharacters = Array.from(contest?.title || '');
  const contestTitleLabel =
    contestTitleCharacters.length > maxContestTitleChars
      ? `${contestTitleCharacters.slice(0, maxContestTitleChars).join('')}...`
      : contestTitleCharacters.join('');
  const isLive = !!contest && contest.startTime <= now && contest.endTime > now;
  const targetTime = contest ? (isLive ? contest.endTime : contest.startTime) : 0;
  const timeLabel = useMemo(() => (value: number) => new Date(value).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }), []);
  const move = (direction: number) => {
    if (!contests.length) return;
    setIndex((current) => (current + direction + contests.length) % contests.length);
  };

  return (
    <Card variant="default" padding="md" className="dashboard-contest-card dashboard-primary-card stat-card stat-card--centered">
      <div className="dashboard-primary-header contest-card-header">
        <Link href="/code-arena" className="stat-card-icon dashboard-primary-icon dashboard-primary-icon-link" aria-label="Open Contests" style={{ background: 'transparent', borderRadius: 0 }}>
          {contest ? (
            <img src={PLATFORM_LOGOS[contest.platform]} alt={`${PLATFORM_NAMES[contest.platform]} logo`} width={38} height={38} style={{ objectFit: 'contain' }} />
          ) : (
            <Clock3 size={24} aria-label="Contest" />
          )}
        </Link>
        <div className="dashboard-primary-heading">
          <div className="dashboard-primary-title-row">
            <h2 className="dashboard-primary-title">
              <Link href="/code-arena" className="dashboard-primary-title-link">Contests</Link>
            </h2>
            {contest && <span className="dashboard-primary-category">{PLATFORM_NAMES[contest.platform]}</span>}
          </div>
          {contest && <p className="dashboard-primary-name contest-card-title" title={contest.title}>{contestTitleLabel}</p>}
        </div>
      </div>
      <div className="stat-card-content contest-card-content">
        {contest ? (
          <>
            <div className="stat-card-meta">
              <span>Starts {timeLabel(contest.startTime)}</span>
              <span>Ends {timeLabel(contest.endTime)}</span>
              <ContestCountdown targetTime={targetTime} prefix={isLive ? 'Ends in' : 'Starts in'} />
            </div>
            <div className="contest-card-footer">
              {contest.registerUrl ? <a href={contest.registerUrl} target="_blank" rel="noopener noreferrer" className="contest-card-action">
                Go <ExternalLink size={12} />
              </a> : <span className="contest-card-no-link">Contest details</span>}
              {contests.length > 1 && (
                <div className="contest-card-controls" aria-label="Contest carousel controls">
                  <button type="button" aria-label="Previous contest" onClick={() => move(-1)}><ChevronLeft size={16} /></button>
                  <span aria-live="polite">{index + 1} / {contests.length}</span>
                  <button type="button" aria-label="Next contest" onClick={() => move(1)}><ChevronRight size={16} /></button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="text-secondary contest-card-empty">{loading ? 'Loading contests...' : 'No active or upcoming contests'}</div>
        )}
      </div>
    </Card>
  );
}
