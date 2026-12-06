/**
 * Strangler Fig Feature-Flagged FastAPI Client Helper
 *
 * Allows incremental client/SSR opt-in to FastAPI (/api/v1/*) while preserving
 * existing Next.js endpoints as automatic fallback during phased rollout.
 */

export function isFastApiEnabled(): boolean {
  return process.env.NEXT_PUBLIC_USE_FASTAPI_BACKEND === 'true';
}

export async function fetchWithStranglerFallback<T>(options: {
  fastapiPath: string;
  legacyPath: string;
  init?: RequestInit;
  unwrapData?: boolean;
}): Promise<T> {
  const { fastapiPath, legacyPath, init, unwrapData = true } = options;

  if (isFastApiEnabled()) {
    try {
      const res = await fetch(fastapiPath, init);
      if (res.ok) {
        const json = await res.json();
        return (unwrapData && json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
      }
      // Do not fall back on genuine authorization or validation rejections
      if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 422 || res.status === 429) {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      if (err instanceof Error && /^HTTP (401|403|404|422|429)$/.test(err.message)) {
        throw err;
      }
    }
  }

  const fallbackRes = await fetch(legacyPath, init);
  if (!fallbackRes.ok) {
    throw new Error(`Legacy endpoint failed with HTTP ${fallbackRes.status}`);
  }
  return (await fallbackRes.json()) as T;
}

