'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getNotices } from '@/features/notices/actions';
import { BellRing, ChevronRight, Swords } from 'lucide-react';
import type { UnifiedContest } from '@/app/api/coding/contests/route';
import { fetchContestsDeduped } from '@/features/coding/lib/contestClientCache';
import './DashboardAlertMarquee.css';

interface Notice { id: string; title: string; content?: string | null }
interface Battle { id: string; title: string; status: string; start_time: string | null; end_time: string | null }
interface AlertItem { id: string; label: string; detail: string; href: string; external?: boolean; kind: 'contest' | 'battle' | 'notice'; accentColor?: string }

const platforms: Record<string, string> = {
  CODECHEF: 'CodeChef', CODEFORCES: 'Codeforces', LEETCODE: 'LeetCode',
  GEEKSFORGEEKS: 'GeeksforGeeks', CODE360: 'Code360',
};

function formatContestBadge(startTime: number, now: number): { text: string; color: string } {
  if (startTime <= now) {
    return { text: 'Join', color: '#ef4444' };
  }
  const startDate = new Date(startTime);
  const nowDate = new Date(now);
  const isToday =
    startDate.getFullYear() === nowDate.getFullYear() &&
    startDate.getMonth() === nowDate.getMonth() &&
    startDate.getDate() === nowDate.getDate();

  if (isToday) {
    const timeText = startDate.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    return { text: timeText, color: '#eab308' };
  }

  const dateTimeText = startDate.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return { text: dateTimeText, color: '#22c55e' };
}

function makeItems(contests: UnifiedContest[], battles: Battle[], notices: Notice[], now: number): AlertItem[] {
  const contestItems = contests
    .filter((contest) => contest.endTime > now)
    .sort((a, b) => {
      const aLive = a.startTime <= now;
      const bLive = b.startTime <= now;
      return aLive !== bLive ? (aLive ? -1 : 1) : (aLive ? a.endTime - b.endTime : a.startTime - b.startTime);
    })
    .slice(0, 10)
    .map((contest) => {
      const badge = formatContestBadge(contest.startTime, now);
      return {
        id: `contest:${contest.id}`,
        label: `${badge.text} · ${platforms[contest.platform] || contest.platform}`,
        detail: contest.title,
        href: contest.registerUrl,
        external: true,
        kind: 'contest' as const,
        accentColor: badge.color,
      };
    });

  const battleItems = battles
    .filter((battle) => ['LIVE', 'UPCOMING', 'LOBBY', 'SCHEDULED'].includes(battle.status))
    .slice(0, 10)
    .map((battle) => ({
      id: `battle:${battle.id}`,
      label: battle.status === 'LIVE' ? 'Live battle' : 'Upcoming battle',
      detail: battle.title,
      href: `/code-arena/battles/${battle.id}`,
      kind: 'battle' as const,
    }));

  const noticeItems = notices.slice(0, 10).map((notice) => ({
    id: `notice:${notice.id}`,
    label: 'Platform announcement',
    detail: notice.title,
    href: '/notices',
    kind: 'notice' as const,
  }));
  return [...contestItems, ...battleItems, ...noticeItems];
}

export default function DashboardAlertMarquee({
  initialContests = [], initialBattles, initialNotices,
}: {
  initialContests?: UnifiedContest[];
  initialBattles: Battle[];
  initialNotices: Notice[];
}) {
  const [contests, setContests] = useState(initialContests);
  const [battles, setBattles] = useState(initialBattles);
  const [notices, setNotices] = useState(initialNotices);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    if (initialContests.length === 0) {
      fetchContestsDeduped({ signal: controller.signal })
        .then((list) => {
          if (active) {
            setContests(list);
            setNow(Date.now());
          }
        })
        .catch(() => {});
    }

    const refresh = async () => {
      if (document.hidden) return;
      const [contestResult, battleResult, noticeResult] = await Promise.allSettled([
        fetchContestsDeduped({ force: true, signal: controller.signal }),
        fetch('/api/coding/battles', { signal: controller.signal }).then((response) => response.ok ? response.json() : Promise.reject()),
        getNotices(20),
      ]);
      if (!active) return;
      if (contestResult.status === 'fulfilled') setContests(contestResult.value);
      if (battleResult.status === 'fulfilled') setBattles(Array.isArray(battleResult.value.data) ? battleResult.value.data : []);
      if (noticeResult.status === 'fulfilled' && Array.isArray(noticeResult.value)) setNotices(noticeResult.value);
      setNow(Date.now());
    };

    const poll = window.setInterval(() => void refresh(), 60_000);
    const clock = window.setInterval(() => {
      if (!document.hidden) {
        setNow(Date.now());
      }
    }, 30_000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, [initialContests.length]);

  const items = useMemo(() => makeItems(contests, battles, notices, now), [contests, battles, notices, now]);
  if (items.length === 0) return (
    <section className="dashboard-alert-marquee" aria-label="Live updates">
      <div className="dashboard-alert-marquee-label" aria-label="Live updates"><BellRing size={15} /> <span className="dashboard-alert-marquee-label-text">Live updates</span></div>
      <div className="dashboard-alert-marquee-window dashboard-alert-marquee-empty">You're all caught up.</div>
    </section>
  );
  const repeated = [...items, ...items];

  return (
    <section className="dashboard-alert-marquee" aria-label="Live platform announcements">
      <div className="dashboard-alert-marquee-label" aria-label="Live updates"><BellRing size={15} /> <span className="dashboard-alert-marquee-label-text">Live updates</span></div>
      <div className="dashboard-alert-marquee-window">
        <div className="dashboard-alert-marquee-track">
          {repeated.map((item, index) => {
            const content = <>
              {item.kind === 'battle' ? (
                <Swords size={14} />
              ) : item.kind === 'notice' ? (
                <BellRing size={14} />
              ) : (
                <span
                  className="dashboard-alert-marquee-dot"
                  style={item.accentColor ? { background: item.accentColor, boxShadow: `0 0 8px ${item.accentColor}` } : undefined}
                />
              )}
              <strong style={item.accentColor ? { color: item.accentColor } : undefined}>{item.label}</strong>
              <span>{item.detail}</span>
              <ChevronRight size={13} />
            </>;
            return item.external ? (
              <a key={`${item.id}:${index}`} className="dashboard-alert-marquee-item" href={item.href} target="_blank" rel="noreferrer" aria-hidden={index >= items.length} tabIndex={index >= items.length ? -1 : undefined}>{content}</a>
            ) : (
              <Link key={`${item.id}:${index}`} className="dashboard-alert-marquee-item" href={item.href} aria-hidden={index >= items.length} tabIndex={index >= items.length ? -1 : undefined}>{content}</Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
