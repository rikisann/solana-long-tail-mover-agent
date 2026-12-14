import { getCache } from '@vercel/functions';

// Vercel Runtime Cache: one copy per region shared by every function instance, so
// a cold start does not spend a rate-limited upstream call again. Falls back to
// memory outside Vercel. Errors here never break a request: the load still runs.

let runtime = null;
const cacheOf = () => {
  runtime ??= getCache({ namespace: 'mover-agent' });
  return runtime;
};

/** Reads a shared value; null when missing or the cache fails. */
export async function sharedGet(key) {
  try {
    return (await cacheOf().get(key)) ?? null;
  } catch (error) {
    console.error(`[shared-cache] get ${key}: ${error.message}`);
    return null;
  }
}

/** Writes a shared value; failures are logged, never thrown. */
export async function sharedSet(key, value, ttlSeconds) {
  try {
    await cacheOf().set(key, value, { ttl: ttlSeconds, name: key.split(':')[0] });
  } catch (error) {
    console.error(`[shared-cache] set ${key}: ${error.message}`);
  }
}

/**
 * Returns the shared value for `key`, or runs `load` and shares its result for `ttlSeconds`.
 * Failed loads are not stored.
 * @template T
 * @param {string} key
 * @param {number} ttlSeconds
 * @param {() => Promise<T>} load
 * @returns {Promise<T>}
 */
export async function sharedCached(key, ttlSeconds, load) {
  try {
    const hit = await cacheOf().get(key);
    if (hit !== null && hit !== undefined) return hit;
  } catch (error) {
    console.error(`[shared-cache] get ${key}: ${error.message}`);
  }
  const value = await load();
  try {
    await cacheOf().set(key, value, { ttl: ttlSeconds, name: key.split(':')[0] });
  } catch (error) {
    console.error(`[shared-cache] set ${key}: ${error.message}`);
  }
  return value;
}
