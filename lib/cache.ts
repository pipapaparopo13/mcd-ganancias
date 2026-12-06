// Caché corta en memoria (5 min) para no gastar las API. Si dos peticiones piden lo mismo
// a la vez, comparten la misma llamada.

type Entry = { at: number; value: Promise<unknown> };
const store = new Map<string, Entry>();
export const TTL_MS = 5 * 60 * 1000;

export function cached<T>(key: string, fn: () => Promise<T>, ttl = TTL_MS): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as Promise<T>;
  const value = fn().catch((err) => {
    store.delete(key);
    throw err;
  });
  store.set(key, { at: Date.now(), value });
  if (store.size > 200) {
    const oldest = [...store.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) store.delete(oldest[0]);
  }
  return value;
}

export function clearCache() {
  store.clear();
}
