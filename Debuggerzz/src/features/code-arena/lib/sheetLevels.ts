export type SheetLevelNumber = 1 | 2 | 3 | 4;

export interface SheetLevelMeta {
  level: SheetLevelNumber;
  shortLabel: string;
  label: string;
  description: string;
  color: string;
  bg: string;
  border: string;
}

export const SHEET_LEVELS: Record<SheetLevelNumber, SheetLevelMeta> = {
  1: {
    level: 1,
    shortLabel: 'L1',
    label: 'Beginner',
    description: 'Start here — fundamentals, aptitude, SQL, and core placement prep.',
    color: '#4ade80',
    bg: 'rgba(74, 222, 128, 0.12)',
    border: 'rgba(74, 222, 128, 0.32)',
  },
  2: {
    level: 2,
    shortLabel: 'L2',
    label: 'Intermediate',
    description: 'Build strong problem-solving patterns across DSA, LeetCode & Codeforces.',
    color: '#60a5fa',
    bg: 'rgba(96, 165, 250, 0.12)',
    border: 'rgba(96, 165, 250, 0.32)',
  },
  3: {
    level: 3,
    shortLabel: 'L3',
    label: 'Pro',
    description: 'Level up with medium/hard interview patterns and algorithmic depth.',
    color: '#fbbf24',
    bg: 'rgba(251, 191, 36, 0.12)',
    border: 'rgba(251, 191, 36, 0.32)',
  },
  4: {
    level: 4,
    shortLabel: 'L4',
    label: 'Master',
    description: 'Sharpen competitive speed and tougher rated challenges.',
    color: '#c084fc',
    bg: 'rgba(192, 132, 252, 0.12)',
    border: 'rgba(192, 132, 252, 0.32)',
  },
};

export const SHEET_LEVEL_ORDER: SheetLevelNumber[] = [1, 2, 3, 4];

const SLUG_FALLBACK_LEVELS: Record<string, { level: SheetLevelNumber; sortOrder: number }> = {
  'beginner-coder': { level: 1, sortOrder: 1 },
  'tcs-nqt-complete-prep-2027': { level: 1, sortOrder: 2 },
  'placement-aptitude-mastery-1139': { level: 1, sortOrder: 3 },
  'tcs-sql-mastery-530': { level: 1, sortOrder: 4 },
  'dsa-company-roadmap-520': { level: 2, sortOrder: 1 },
  'leetcode': { level: 2, sortOrder: 2 },
  'codeforces-800-rated': { level: 2, sortOrder: 3 },
  'leetcode-100-intermediate': { level: 3, sortOrder: 1 },
  'codeforces-900-rated': { level: 4, sortOrder: 1 },
};

export function getSheetLevel(sheet: { slug?: string | null; metadata?: any }): SheetLevelNumber {
  const raw = Number(sheet?.metadata?.level);
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4) {
    return raw;
  }
  const slug = String(sheet?.slug || '').trim().toLowerCase();
  if (SLUG_FALLBACK_LEVELS[slug]) {
    return SLUG_FALLBACK_LEVELS[slug].level;
  }
  return 1;
}

export function getSheetSortOrder(sheet: { slug?: string | null; metadata?: any }): number {
  const raw = Number(sheet?.metadata?.sort_order);
  if (Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  const slug = String(sheet?.slug || '').trim().toLowerCase();
  if (SLUG_FALLBACK_LEVELS[slug]) {
    return SLUG_FALLBACK_LEVELS[slug].sortOrder;
  }
  return 999;
}

export function sortSheetsByLevel<
  T extends { slug?: string | null; metadata?: any; title?: string; created_at?: string },
>(sheets: T[]): T[] {
  return [...sheets].sort((a, b) => {
    const levelDiff = getSheetLevel(a) - getSheetLevel(b);
    if (levelDiff !== 0) return levelDiff;
    const orderDiff = getSheetSortOrder(a) - getSheetSortOrder(b);
    if (orderDiff !== 0) return orderDiff;
    return String(a.title || '').localeCompare(String(b.title || ''));
  });
}

