'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { syncDailyStreakAction } from '../actions/gamification';

export default function DailyStreakSync({ needsSync }: { needsSync: boolean }) {
  const router = useRouter();
  const ranRef = useRef(false);

  useEffect(() => {
    if (!needsSync || ranRef.current) return;
    ranRef.current = true;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    const run = async () => {
      try {
        const res = await syncDailyStreakAction();
        if (!cancelled && res && (res.awardedToday || res.streakDays > 0)) {
          router.refresh();
        }
      } catch {
        // Non-critical background sync; avoid disrupting navigation
      }
    };

    const win = typeof window !== 'undefined' ? (window as any) : null;
    if (win && typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => void run(), { timeout: 1500 });
    } else {
      timerId = setTimeout(() => void run(), 300);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && win && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, [needsSync, router]);

  return null;
}

