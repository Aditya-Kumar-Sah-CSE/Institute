export interface ResolvedProfileLink {
  key: string;
  name: string;
  tone: string;
  href: string;
}

export interface ExternalAccountLike {
  platform?: string | null;
  handle?: string | null;
}

export const PLATFORM_ORDER = [
  'linkedin',
  'github',
  'codolio',
  'portfolio',
  'leetcode',
  'codeforces',
  'codechef',
  'gfg',
  'codingninjas',
  'naukri',
  'x',
  'youtube',
  'instagram',
  'discord',
  'facebook',
] as const;

const KNOWN_PLATFORM_NAMES: Record<string, { name: string; tone: string }> = {
  linkedin: { name: 'LinkedIn', tone: 'linkedin' },
  linkedin_url: { name: 'LinkedIn', tone: 'linkedin' },
  github: { name: 'GitHub', tone: 'github' },
  codolio: { name: 'Codolio', tone: 'codolio' },
  portfolio: { name: 'Portfolio', tone: 'portfolio' },
  leetcode: { name: 'LeetCode', tone: 'leetcode' },
  codeforces: { name: 'Codeforces', tone: 'codeforces' },
  codechef: { name: 'CodeChef', tone: 'codechef' },
  gfg: { name: 'GeeksforGeeks', tone: 'gfg' },
  geeksforgeeks: { name: 'GeeksforGeeks', tone: 'gfg' },
  codingninjas: { name: 'Coding Ninjas', tone: 'codingninjas' },
  naukri: { name: 'Naukri', tone: 'naukri' },
  x: { name: 'X (Twitter)', tone: 'x' },
  twitter: { name: 'X (Twitter)', tone: 'x' },
  youtube: { name: 'YouTube', tone: 'youtube' },
  instagram: { name: 'Instagram', tone: 'instagram' },
  discord: { name: 'Discord', tone: 'discord' },
  facebook: { name: 'Facebook', tone: 'facebook' },
};

export function safeExternalUrl(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const candidate = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(candidate);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function titleFromCustomKey(key: string): string {
  const raw = key.startsWith('custom_') ? key.slice('custom_'.length) : key;
  return (
    raw
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase())
      .trim() || 'Website'
  );
}

function externalAccountUrl(platform?: string | null, handle?: string | null): { key: string; href: string } | null {
  const cleanHandle = handle?.trim();
  if (!cleanHandle) return null;
  const clean = encodeURIComponent(cleanHandle);
  switch ((platform || '').toUpperCase()) {
    case 'CODEFORCES':
      return { key: 'codeforces', href: `https://codeforces.com/profile/${clean}` };
    case 'LEETCODE':
      return { key: 'leetcode', href: `https://leetcode.com/u/${clean}/` };
    case 'CODECHEF':
      return { key: 'codechef', href: `https://www.codechef.com/users/${clean}` };
    case 'GEEKSFORGEEKS':
    case 'GFG':
      return { key: 'gfg', href: `https://www.geeksforgeeks.org/user/${clean}/` };
    default:
      return null;
  }
}

export function buildProfileLinks(input: {
  linkedin_url?: string | null;
  social_links?: Record<string, string> | null;
  externalAccounts?: ExternalAccountLike[] | null;
}): ResolvedProfileLink[] {
  const byTone = new Map<string, ResolvedProfileLink>();

  const linkedinHref = safeExternalUrl(input.linkedin_url);
  if (linkedinHref) {
    byTone.set('linkedin', {
      key: 'linkedin',
      name: 'LinkedIn',
      tone: 'linkedin',
      href: linkedinHref,
    });
  }

  for (const [rawKey, rawVal] of Object.entries(input.social_links || {})) {
    const normKey = rawKey.trim().toLowerCase();
    const href = safeExternalUrl(rawVal);
    if (!href) continue;

    const meta = KNOWN_PLATFORM_NAMES[normKey];
    const tone = meta?.tone || (normKey.startsWith('custom_') ? `custom:${normKey}` : normKey);
    if (tone === 'linkedin' && byTone.has('linkedin')) continue;

    byTone.set(tone, {
      key: rawKey,
      name: meta?.name || titleFromCustomKey(rawKey),
      tone: meta?.tone || 'custom',
      href,
    });
  }

  for (const acc of input.externalAccounts || []) {
    const fallback = externalAccountUrl(acc.platform, acc.handle);
    if (!fallback) continue;
    if (!byTone.has(fallback.key)) {
      const meta = KNOWN_PLATFORM_NAMES[fallback.key];
      byTone.set(fallback.key, {
        key: fallback.key,
        name: meta?.name || fallback.key,
        tone: meta?.tone || fallback.key,
        href: fallback.href,
      });
    }
  }

  const orderIndex = new Map<string, number>(PLATFORM_ORDER.map((k, idx) => [k, idx]));
  return Array.from(byTone.values()).sort((a, b) => {
    const ia = orderIndex.get(a.tone) ?? 999;
    const ib = orderIndex.get(b.tone) ?? 999;
    if (ia !== ib) return ia - ib;
    return a.name.localeCompare(b.name);
  });
}

