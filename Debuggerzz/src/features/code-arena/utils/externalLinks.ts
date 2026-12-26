export type ExternalLinkPlatform =
  | 'leetcode'
  | 'codeforces'
  | 'codechef'
  | 'gfg'
  | 'coding_ninjas'
  | 'a2z'
  | 'hackerrank'
  | 'hackerearth';

export interface ExternalPlatformLink {
  platform: ExternalLinkPlatform;
  label: string;
  url: string;
  problem_id?: string;
  title?: string;
  premium?: boolean;
}

export const PLATFORM_LINK_META: Record<
  ExternalLinkPlatform,
  { shortLabel: string; color: string; bg: string; border: string }
> = {
  leetcode: {
    shortLabel: 'LC',
    color: '#fbbf24',
    bg: 'rgba(251, 191, 36, 0.12)',
    border: 'rgba(251, 191, 36, 0.35)',
  },
  gfg: {
    shortLabel: 'GFG',
    color: '#4ade80',
    bg: 'rgba(74, 222, 128, 0.12)',
    border: 'rgba(74, 222, 128, 0.35)',
  },
  coding_ninjas: {
    shortLabel: 'CN',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.12)',
    border: 'rgba(251, 146, 60, 0.35)',
  },
  a2z: {
    shortLabel: 'A2Z',
    color: '#f87171',
    bg: 'rgba(248, 113, 113, 0.12)',
    border: 'rgba(248, 113, 113, 0.35)',
  },
  codechef: {
    shortLabel: 'CC',
    color: '#c084fc',
    bg: 'rgba(192, 132, 252, 0.12)',
    border: 'rgba(192, 132, 252, 0.35)',
  },
  codeforces: {
    shortLabel: 'CF',
    color: '#60a5fa',
    bg: 'rgba(96, 165, 250, 0.12)',
    border: 'rgba(96, 165, 250, 0.35)',
  },
  hackerrank: {
    shortLabel: 'HR',
    color: '#2ec866',
    bg: 'rgba(46, 200, 102, 0.12)',
    border: 'rgba(46, 200, 102, 0.35)',
  },
  hackerearth: {
    shortLabel: 'HE',
    color: '#93c5fd',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(96, 165, 250, 0.35)',
  },
};

export function getProblemExternalLinks(problem: any): ExternalPlatformLink[] {
  const fromMeta = problem?.metadata?.external_links;
  if (Array.isArray(fromMeta) && fromMeta.length > 0) {
    return fromMeta.filter(
      (item): item is ExternalPlatformLink =>
        Boolean(item && typeof item.url === 'string' && item.url.startsWith('https://'))
    );
  }
  const fromTop = problem?.external_links;
  if (Array.isArray(fromTop) && fromTop.length > 0) {
    return fromTop.filter(
      (item): item is ExternalPlatformLink =>
        Boolean(item && typeof item.url === 'string' && item.url.startsWith('https://'))
    );
  }
  return [];
}

export function pickPrimaryExternalUrl(links: ExternalPlatformLink[]): string | null {
  if (!links.length) return null;
  const preferred = links.find((l) => l.platform === 'leetcode' && !l.premium);
  if (preferred) return preferred.url;
  const free = links.find((l) => !l.premium);
  return (free || links[0]).url;
}

