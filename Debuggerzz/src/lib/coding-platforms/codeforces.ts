import type { CodingPlatformAdapter, ExternalProblem, PlatformProblemIdentifier } from './types';

export interface CodeforcesApiProblemMeta {
  contestId: number;
  index: string;
  name: string;
  rating?: number;
  points?: number;
  tags: string[];
  contestName?: string;
  contestPhase?: string;
  source: 'problemset' | 'contest';
}

const PROBLEMSET_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const STANDINGS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes for active/recent contests
const g = globalThis as unknown as {
  __cfProblemsetCache?: {
    data: Map<string, CodeforcesApiProblemMeta>;
    expiresAt: number;
    inFlight?: Promise<Map<string, CodeforcesApiProblemMeta>>;
  };
  __cfContestCache?: Map<string, { data: Map<string, CodeforcesApiProblemMeta>; expiresAt: number }>;
};
if (!g.__cfContestCache) g.__cfContestCache = new Map();

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Official Codeforces JSON API — never spoof browser headers or bypass anti-bot protections.
    // Use cache: 'no-store' because problemset.problems (~2.3 MB) exceeds Next.js's 2 MB fetch cache limit.
    const res = await fetch(url, {
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Codeforces API returned HTTP ${res.status}.`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getProblemsetIndex(): Promise<Map<string, CodeforcesApiProblemMeta>> {
  const now = Date.now();
  const cached = g.__cfProblemsetCache;
  if (cached && cached.data.size > 0 && now < cached.expiresAt) {
    return cached.data;
  }
  if (cached?.inFlight) return cached.inFlight;

  const pending = (async () => {
    const json = await fetchJsonWithTimeout('https://codeforces.com/api/problemset.problems', 12000);
    if (json?.status !== 'OK' || !Array.isArray(json?.result?.problems)) {
      throw new Error(json?.comment || 'Codeforces problemset API unavailable.');
    }
    const map = new Map<string, CodeforcesApiProblemMeta>();
    for (const p of json.result.problems) {
      if (!p?.contestId || !p?.index) continue;
      const key = `${p.contestId}${String(p.index).toUpperCase()}`;
      map.set(key, {
        contestId: Number(p.contestId),
        index: String(p.index).toUpperCase(),
        name: String(p.name || key),
        rating: typeof p.rating === 'number' ? p.rating : undefined,
        points: typeof p.points === 'number' ? p.points : undefined,
        tags: Array.isArray(p.tags) ? p.tags : [],
        source: 'problemset',
      });
    }
    g.__cfProblemsetCache = { data: map, expiresAt: Date.now() + PROBLEMSET_CACHE_TTL_MS };
    return map;
  })();

  g.__cfProblemsetCache = {
    data: cached?.data || new Map(),
    expiresAt: cached?.expiresAt || 0,
    inFlight: pending,
  };

  try {
    return await pending;
  } catch (err) {
    if (g.__cfProblemsetCache) g.__cfProblemsetCache.inFlight = undefined;
    if (cached?.data && cached.data.size > 0) return cached.data;
    throw err;
  }
}

async function getContestProblemsIndex(contestId: string): Promise<Map<string, CodeforcesApiProblemMeta>> {
  const now = Date.now();
  const hit = g.__cfContestCache!.get(contestId);
  if (hit && now < hit.expiresAt) return hit.data;

  // Non-gym contest standings require an anonymous GET with NO extra parameters.
  const json = await fetchJsonWithTimeout(
    `https://codeforces.com/api/contest.standings?contestId=${encodeURIComponent(contestId)}`,
    10000
  );
  if (json?.status !== 'OK' || !Array.isArray(json?.result?.problems)) {
    return new Map();
  }

  const contestName = String(json.result.contest?.name || '').trim() || undefined;
  const contestPhase = String(json.result.contest?.phase || '').trim() || undefined;
  const map = new Map<string, CodeforcesApiProblemMeta>();
  for (const p of json.result.problems) {
    if (!p?.index) continue;
    const idx = String(p.index).toUpperCase();
    map.set(`${contestId}${idx}`, {
      contestId: Number(p.contestId || contestId),
      index: idx,
      name: String(p.name || `${contestId}${idx}`),
      rating: typeof p.rating === 'number' ? p.rating : undefined,
      points: typeof p.points === 'number' ? p.points : undefined,
      tags: Array.isArray(p.tags) ? p.tags : [],
      contestName,
      contestPhase,
      source: 'contest',
    });
  }

  if (g.__cfContestCache!.size > 60) {
    const oldest = g.__cfContestCache!.keys().next().value;
    if (oldest !== undefined) g.__cfContestCache!.delete(oldest);
  }
  g.__cfContestCache!.set(contestId, { data: map, expiresAt: now + STANDINGS_CACHE_TTL_MS });
  return map;
}

export async function lookupCodeforcesProblemMeta(
  contestId: string,
  problemIndex: string
): Promise<CodeforcesApiProblemMeta | null> {
  const key = `${contestId}${problemIndex.toUpperCase()}`;

  // 1. Check finished problemset archive via cached official API
  try {
    const index = await getProblemsetIndex();
    const found = index.get(key);
    if (found) return found;
  } catch (err) {
    console.warn('Codeforces problemset API lookup failed, trying contest.standings:', err);
  }

  // 2. Fallback to official contest.standings for active/recent contests (e.g. live Div. 3 rounds)
  try {
    const contestIndex = await getContestProblemsIndex(contestId);
    const found = contestIndex.get(key);
    if (found) return found;
  } catch (err) {
    console.warn(`Codeforces contest.standings lookup failed for contest ${contestId}:`, err);
  }

  return null;
}

export const codeforcesAdapter: CodingPlatformAdapter = {
  platform: 'CODEFORCES',

  parseIdentifier(input: string): PlatformProblemIdentifier | null {
    if (!input || typeof input !== 'string') return null;
    const trimmed = input.trim();

    // Match URLs:
    // https://codeforces.com/problemset/problem/4/A
    // https://codeforces.com/contest/4/problem/A
    const urlMatch = trimmed.match(
      /codeforces\.com\/(?:problemset\/problem|contest)\/(\d+)\/(?:problem\/)?([A-Za-z][A-Za-z0-9]*)/i
    );
    if (urlMatch) {
      return {
        platform: 'CODEFORCES',
        contestId: urlMatch[1],
        problemIndex: urlMatch[2].toUpperCase(),
        rawInput: trimmed,
      };
    }

    // Match short forms: "4A", "4a", "123B"
    const shortMatch = trimmed.match(/^(\d+)\s*([A-Za-z][A-Za-z0-9]*)$/i);
    if (shortMatch) {
      return {
        platform: 'CODEFORCES',
        contestId: shortMatch[1],
        problemIndex: shortMatch[2].toUpperCase(),
        rawInput: trimmed,
      };
    }

    return null;
  },

  async fetchProblem(identifier: PlatformProblemIdentifier): Promise<ExternalProblem> {
    const { contestId, problemIndex } = identifier;
    if (!contestId || !problemIndex || !/^\d+$/.test(contestId) || !/^[A-Za-z0-9]+$/.test(problemIndex)) {
      throw new Error('Invalid Codeforces identifier. Use format like 4A or problem URL.');
    }

    const externalId = `${contestId}${problemIndex.toUpperCase()}`;
    const meta = await lookupCodeforcesProblemMeta(contestId, problemIndex);

    if (!meta) {
      throw new Error(
        `Codeforces problem ${externalId} was not found via the official Codeforces API. Verify the contest ID and problem index (e.g. 4A, 1985B).`
      );
    }

    const isFinishedArchive = meta.source === 'problemset' || meta.contestPhase === 'FINISHED';
    const officialUrl = isFinishedArchive
      ? `https://codeforces.com/problemset/problem/${contestId}/${problemIndex.toUpperCase()}`
      : `https://codeforces.com/contest/${contestId}/problem/${problemIndex.toUpperCase()}`;

    const rating = meta.rating;
    let difficulty: 'EASY' | 'MEDIUM' | 'HARD' = 'EASY';
    if (typeof rating === 'number') {
      if (rating >= 1900) difficulty = 'HARD';
      else if (rating >= 1300) difficulty = 'MEDIUM';
    } else if (typeof meta.points === 'number') {
      if (meta.points >= 1750) difficulty = 'HARD';
      else if (meta.points >= 1000) difficulty = 'MEDIUM';
    }

    const infoBits: string[] = [];
    if (meta.contestName) infoBits.push(`Contest: ${escapeHtml(meta.contestName)}`);
    if (meta.contestPhase) infoBits.push(`Status: ${escapeHtml(meta.contestPhase)}`);
    if (typeof meta.rating === 'number') infoBits.push(`Rating: ${meta.rating}`);
    if (typeof meta.points === 'number') infoBits.push(`Points: ${meta.points}`);

    // Codeforces' official REST API exposes metadata only; its HTML problem pages are gated by Cloudflare.
    // We intentionally do not spoof headers or bypass anti-bot verification.
    const statement = [
      `<p><strong>${escapeHtml(externalId)} — ${escapeHtml(meta.name)}</strong>${infoBits.length ? `<br/><span>${infoBits.join(' · ')}</span>` : ''}</p>`,
      `<p>Codeforces does not include full problem statements or sample test cases in its public REST API, and its HTML problem pages are protected by Cloudflare verification. Open the official link below to read the statement and samples, then code and test your solution here with custom input.</p>`,
      `<p><a href="${officialUrl}" target="_blank" rel="noopener noreferrer">Open ${escapeHtml(externalId)} on Codeforces ↗</a></p>`,
    ].join('');

    const starterCode: Record<string, string> = {
      cpp17: `#include <iostream>\nusing namespace std;\n\nint main() {\n    ios_base::sync_with_stdio(false);\n    cin.tie(NULL);\n    // Write solution for Codeforces ${externalId} (${meta.name})\n    return 0;\n}`,
      c: `#include <stdio.h>\n\nint main(void) {\n    // Write solution for Codeforces ${externalId} (${meta.name})\n    return 0;\n}`,
      java: `import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // Write solution for Codeforces ${externalId} (${meta.name})\n    }\n}`,
      python: `import sys\n\ndef solve():\n    input = sys.stdin.read\n    # Write solution for Codeforces ${externalId} (${meta.name})\n\nif __name__ == '__main__':\n    solve()\n`,
      javascript: `'use strict';\nconst fs = require('fs');\n\nfunction main() {\n    const input = fs.readFileSync(0, 'utf-8');\n    // Write solution for Codeforces ${externalId} (${meta.name})\n}\n\nmain();\n`,
    };

    return {
      platform: 'CODEFORCES',
      externalId,
      slug: externalId.toLowerCase(),
      title: `${externalId} — ${meta.name}`,
      statement,
      constraints: 'See official Codeforces page for exact time/memory limits.',
      inputFormat: 'Standard stdin (see official Codeforces page)',
      outputFormat: 'Standard stdout (see official Codeforces page)',
      examples: [],
      explanation: null,
      difficulty,
      rating: rating ?? 800,
      tags: meta.tags.length > 0 ? meta.tags : ['codeforces', 'competitive-programming'],
      officialUrl,
      starterCode,
      metadata: {
        statement_source: 'official_api_only',
        contest_name: meta.contestName || null,
        contest_phase: meta.contestPhase || null,
        points: meta.points ?? null,
        rating: meta.rating ?? null,
      },
    };
  },
};
