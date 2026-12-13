import type { UnifiedContest } from '@/app/api/coding/contests/route';

const CONTEST_CACHE_TTL_MS = 60_000;

let cachedContests: UnifiedContest[] | null = null;
let cachedAt = 0;
let inFlightContests: Promise<UnifiedContest[]> | null = null;

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Deduplicates and short-term caches `/api/coding/contests` requests across concurrent dashboard widgets.
 */
export async function fetchContestsDeduped(options?: {
  force?: boolean;
  signal?: AbortSignal;
}): Promise<UnifiedContest[]> {
  const force = Boolean(options?.force);
  const now = Date.now();

  if (!force && cachedContests && now - cachedAt < CONTEST_CACHE_TTL_MS) {
    return cachedContests;
  }

  if (!inFlightContests) {
    inFlightContests = fetch('/api/coding/contests')
      .then((res) => {
        if (!res.ok) throw new Error('Unable to load contests');
        return res.json();
      })
      .then((json) => {
        const list = Array.isArray(json?.contests) ? (json.contests as UnifiedContest[]) : [];
        cachedContests = list;
        cachedAt = Date.now();
        return list;
      })
      .finally(() => {
        inFlightContests = null;
      });
  }

  return raceWithAbort(inFlightContests, options?.signal);
}

