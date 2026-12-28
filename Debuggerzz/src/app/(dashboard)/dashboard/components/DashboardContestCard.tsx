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

type ContestUrgency = 'live' | 'today' | 'upcoming';

function isSameLocalDay(a: number, b: number) {
  const first = new Date(a);
  const second = new Date(b);
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

function getContestUrgency(contest: UnifiedContest, now: number): ContestUrgency {
  if (contest.startTime <= now && contest.endTime > now) return 'live';
  if (contest.startTime > now && isSameLocalDay(contest.startTime, now)) return 'today';
  return 'upcoming';
}

function formatDuration(contest: UnifiedContest) {
  const rawSeconds =
    contest.duration > 0
      ? contest.duration
      : Math.max(0, Math.round((contest.endTime - contest.startTime) / 1000));
  const days = Math.floor(rawSeconds / 86400);
  const hours = Math.floor((rawSeconds % 86400) / 3600);
  const minutes = Math.floor((rawSeconds % 3600) / 60);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${Math.max(1, minutes)}m`;
}

function splitTimeParts(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

function padUnit(value: number) {
  return String(value).padStart(2, '0');
}

function ContestCountdownPanel({ contest }: { contest: UnifiedContest }) {
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    setTick(Date.now());
    const clock = window.setInterval(() => {
      if (!document.hidden) {
        setTick(Date.now());
      }
    }, 1000);
    return () => window.clearInterval(clock);
  }, [contest.id]);

  const urgency = getContestUrgency(contest, tick);
  const isLive = urgency === 'live';
  const targetTime = isLive ? contest.endTime : contest.startTime;
  const parts = splitTimeParts(targetTime - tick);
  const totalWindow = Math.max(1, contest.endTime - contest.startTime);
  const liveProgress = isLive ? Math.min(1, Math.max(0.03, (tick - contest.startTime) / totalWindow)) : 0;

  const statusLabel = isLive
    ? 'Live now · Ends in'
    : urgency === 'today'
      ? 'Today · Starts in'
      : 'Starts in';

  const segments = [
    { label: 'Days', value: padUnit(parts.days) },
    { label: 'Hrs', value: padUnit(parts.hours) },
    { label: 'Min', value: padUnit(parts.minutes) },
    { label: 'Sec', value: padUnit(parts.seconds) },
  ];

  return (
    <div
      className={`contest-visual-panel is-${urgency}`}
      role="timer"
      aria-live="off"
      aria-label={`${statusLabel} ${parts.days} days ${parts.hours} hours ${parts.minutes} minutes ${parts.seconds} seconds`}
    >
      <div className="contest-panel-head">
        <span className="contest-panel-status">
          <span className="contest-status-dot" aria-hidden="true" />
          <Clock3 size={12} aria-hidden="true" />
          <span>{statusLabel}</span>
        </span>
        <span className="contest-duration-pill" title="Contest duration">
          {formatDuration(contest)}
        </span>
      </div>

      <div className="contest-timer-grid">
        {segments.map((segment) => (
          <div key={segment.label} className="contest-timer-tile">
            <span className="contest-timer-value">{segment.value}</span>
            <span className="contest-timer-unit">{segment.label}</span>
          </div>
        ))}
      </div>

      <div className="contest-panel-track" aria-hidden="true">
        {isLive ? (
          <span
            className="contest-panel-progress"
            style={{ transform: `scaleX(${liveProgress})` }}
          />
        ) : (
          <span className="contest-panel-sweep" />
        )}
      </div>
    </div>
  );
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
            <img src={PLATFORM_LOGOS[contest.platform]} alt={`${PLATFORM_NAMES[contest.platform]} logo`} width={38} height={38} decoding="async" style={{ objectFit: 'contain' }} />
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
            </div>
            <ContestCountdownPanel contest={contest} />
            <div className="contest-card-footer">
              {contest.registerUrl ? <a href={contest.registerUrl} target="_blank" rel="noopener noreferrer" className={`contest-card-action${isLive ? ' is-live' : ''}`}>
                {isLive ? 'Join' : 'Go'} <ExternalLink size={12} />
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
