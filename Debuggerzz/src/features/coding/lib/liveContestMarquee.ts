import type { UnifiedContest } from '@/app/api/coding/contests/route';

export interface LiveContestMarqueeItem {
  id: string;
  label: string;
  detail: string;
  href: string;
  external: true;
  kind: 'contest';
  accentColor: string;
}

const PLATFORM_LABELS: Record<string, string> = {
  CODECHEF: 'CodeChef',
  CODEFORCES: 'Codeforces',
  LEETCODE: 'LeetCode',
  GEEKSFORGEEKS: 'GeeksforGeeks',
  CODE360: 'Code360',
};

/**
 * Keeps only currently LIVE contests (startTime <= now < endTime),
 * sorted by soonest ending first so urgent contests appear first.
 */
export function buildLiveContestMarqueeItems(
  contests: UnifiedContest[],
  now: number,
  limit = 10
): LiveContestMarqueeItem[] {
  return contests
    .filter(
      (contest) =>
        Number.isFinite(contest.startTime) &&
        Number.isFinite(contest.endTime) &&
        contest.startTime > 0 &&
        contest.startTime <= now &&
        contest.endTime > now
    )
    .filter(
      (contest, index, list) =>
        list.findIndex((candidate) => candidate.id === contest.id) === index
    )
    .sort((a, b) => a.endTime - b.endTime)
    .slice(0, limit)
    .map((contest) => ({
      id: `contest:${contest.id}`,
      label: `LIVE · ${PLATFORM_LABELS[contest.platform] || contest.platform}`,
      detail: contest.title,
      href: contest.registerUrl,
      external: true as const,
      kind: 'contest' as const,
      accentColor: '#ef4444',
    }));
}
