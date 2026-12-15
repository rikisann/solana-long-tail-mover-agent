// In-memory, per-instance caches that store the in-flight promise, so concurrent
// requests share one CoinGecko call. Failures are dropped so the next request retries.
// Two stores: shared data (movers, radar) never competes for room with entries keyed
// by user input (searches, mints, ids), which a visitor could otherwise use to flush it.

const DEFAULT_TTL_MS = 60_000;

function makeCache(maxEntries) {
  const store = new Map();

  function evict(now) {
    for (const [key, entry] of store) {
      if (now - entry.at >= entry.ttl) store.delete(key);
    }
    // Still full: drop the oldest (Map keeps insertion order).
    while (store.size >= maxEntries) store.delete(store.keys().next().value);
  }

  function cached(key, load, ttl = DEFAULT_TTL_MS) {
    const now = Date.now();
    const hit = store.get(key);
    if (hit && now - hit.at < hit.ttl) return hit.value;
    store.delete(key);
    evict(now);
    const value = load().catch((error) => {
      if (store.get(key)?.value === value) store.delete(key);
      throw error;
    });
    store.set(key, { at: now, ttl, value });
    return value;
  }

  /** Drops an entry, e.g. a degraded answer that should not be served for the full TTL. */
  cached.forget = (key) => store.delete(key);
  return cached;
}

/** For data every visitor shares: a handful of fixed keys. */
export const cached = makeCache(20);

/** For entries keyed by what a visitor typed or picked. */
export const userCached = makeCache(300);
