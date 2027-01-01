'use client';

import { useEffect, useMemo, useState } from 'react';
import { BellRing, ChevronRight } from 'lucide-react';
import type { UnifiedContest } from '@/app/api/coding/contests/route';
import { fetchContestsDeduped } from '@/features/coding/lib/contestClientCache';
import { buildLiveContestMarqueeItems } from '@/features/coding/lib/liveContestMarquee';
import './DashboardAlertMarquee.css';

interface Notice { id: string; title: string; content?: string | null }
interface Battle { id: string; title: string; status: string; start_time: string | null; end_time: string | null }

export default function DashboardAlertMarquee({
  initialContests = [],
}: {
  initialContests?: UnifiedContest[];
  initialBattles?: Battle[];
  initialNotices?: Notice[];
}) {
  const [contests, setContests] = useState(initialContests);
  const [now, setNow] = useState(() => Date.now());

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
      try {
        const list = await fetchContestsDeduped({ force: true, signal: controller.signal });
        if (!active) return;
        setContests(list);
        setNow(Date.now());
      } catch {
        // Keep last known contest list on transient fetch failures
      }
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

  const items = useMemo(() => buildLiveContestMarqueeItems(contests, now), [contests, now]);

  if (items.length === 0) {
    return (
      <section className="dashboard-alert-marquee" aria-label="Live contests">
        <div className="dashboard-alert-marquee-label" aria-label="Live contests">
          <BellRing size={15} />
          <span className="dashboard-alert-marquee-label-text">Live contests</span>
        </div>
        <div className="dashboard-alert-marquee-window dashboard-alert-marquee-empty">
          No live contests right now.
        </div>
      </section>
    );
  }

  const repeated = [...items, ...items];

  return (
    <section className="dashboard-alert-marquee" aria-label="Live contests">
      <div className="dashboard-alert-marquee-label" aria-label="Live contests">
        <BellRing size={15} />
        <span className="dashboard-alert-marquee-label-text">Live contests</span>
      </div>
      <div className="dashboard-alert-marquee-window">
        <div className="dashboard-alert-marquee-track">
          {repeated.map((item, index) => (
            <a
              key={`${item.id}:${index}`}
              className="dashboard-alert-marquee-item"
              href={item.href}
              target="_blank"
              rel="noreferrer"
              aria-hidden={index >= items.length}
              tabIndex={index >= items.length ? -1 : undefined}
            >
              <span
                className="dashboard-alert-marquee-dot"
                style={{ background: item.accentColor, boxShadow: `0 0 8px ${item.accentColor}` }}
              />
              <strong style={{ color: item.accentColor }}>{item.label}</strong>
              <span>{item.detail}</span>
              <ChevronRight size={13} />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
