const fetchPromises: Record<string, Promise<any> | undefined> = {};
const cache: Record<string, { data: any; timestamp: number }> = {};

export const fetchDeduplicated = async (
  url: string,
  maxAgeMs = 5000,
  options?: { signal?: AbortSignal }
) => {
  if (maxAgeMs > 0 && cache[url] && Date.now() - cache[url].timestamp < maxAgeMs) {
    return cache[url].data;
  }

  let pending = fetchPromises[url];
  if (!pending) {
    pending = fetch(url)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Request failed (${res.status})`);
        }
        return res.json();
      })
      .then((data) => {
        if (maxAgeMs > 0) {
          cache[url] = { data, timestamp: Date.now() };
        }
        return data;
      })
      .finally(() => {
        delete fetchPromises[url];
      });
    fetchPromises[url] = pending;
  }

  const signal = options?.signal;
  if (!signal) return pending;
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    pending!.then(
      (data) => {
        signal.removeEventListener('abort', onAbort);
        resolve(data);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
};
