export interface ParsedYouTubeVideo {
  videoId: string;
  embedUrl: string;
  watchUrl: string;
  startSeconds: number | null;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
]);

function parseStartSeconds(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const match = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return null;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const total = h * 3600 + m * 60 + s;
  return total > 0 ? total : null;
}

/**
 * Strictly validates and converts a YouTube URL into safe embed & watch URLs.
 * Returns null for invalid hosts, malformed IDs, or unsafe schemes.
 */
export function parseYouTubeVideoUrl(rawUrl: string | null | undefined): ParsedYouTubeVideo | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    return null;
  }

  let videoId: string | null = null;
  const parts = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    videoId = parts[0] ?? null;
  } else if (parsed.pathname === '/watch') {
    videoId = parsed.searchParams.get('v');
  } else if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
    videoId = parts[1] ?? null;
  }

  if (!videoId || !YOUTUBE_ID_RE.test(videoId)) {
    return null;
  }

  const startSeconds = parseStartSeconds(
    parsed.searchParams.get('start') ?? parsed.searchParams.get('t')
  );
  const embedParams = new URLSearchParams({ rel: '0', modestbranding: '1' });
  if (startSeconds !== null) {
    embedParams.set('start', String(startSeconds));
  }

  const watchParams = new URLSearchParams({ v: videoId });
  if (startSeconds !== null) {
    watchParams.set('t', String(startSeconds));
  }

  return {
    videoId,
    embedUrl: `https://www.youtube.com/embed/${videoId}?${embedParams.toString()}`,
    watchUrl: `https://www.youtube.com/watch?${watchParams.toString()}`,
    startSeconds,
  };
}

export function buildProblemVideoViewerPath(problemId: string, sheetId?: string | null): string {
  const safeId = encodeURIComponent(String(problemId || '').trim());
  const base = `/code-arena/problems/${safeId}/video`;
  if (sheetId && String(sheetId).trim()) {
    return `${base}?sheet=${encodeURIComponent(String(sheetId).trim())}`;
  }
  return base;
}

