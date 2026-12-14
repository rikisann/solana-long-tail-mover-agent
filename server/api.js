import { buildMoversReport, buildTokensReport } from '../src/report.js';
import { clientIp, handleRpc, takeBudget } from './rpc.js';

const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 200;
const MAX_IDS = 50;
const ID_PATTERN = /^[a-z0-9-]{1,100}$/;
// /api/tokens spends paid CoinGecko calls on user-chosen ids: budget it per IP.
const TOKENS_REQUEST_COST = 40; // 6 watchlist loads a minute per IP

const cache = new Map();

function evictExpired(now) {
  for (const [key, entry] of cache) {
    if (now - entry.at >= CACHE_TTL_MS) cache.delete(key);
  }
  // Still full: drop the oldest (Map keeps insertion order).
  while (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
}

// Caches the in-flight promise so concurrent requests share one CoinGecko call;
// failures are dropped so the next request retries.
export function cached(key, load) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.value;
  cache.delete(key);
  evictExpired(now);
  const value = load().catch((error) => {
    if (cache.get(key)?.value === value) cache.delete(key);
    throw error;
  });
  cache.set(key, { at: now, value });
  return value;
}

const getMovers = () => cached('movers', () => buildMoversReport());

export function parseIds(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return { error: 'ids is required' };
  const ids = [...new Set(raw.split(',').map((id) => id.trim().toLowerCase()).filter(Boolean))];
  if (ids.length > MAX_IDS) return { error: `at most ${MAX_IDS} ids` };
  if (!ids.every((id) => ID_PATTERN.test(id))) return { error: 'ids must be CoinGecko coin ids' };
  return { ids: ids.sort() };
}

async function getTokens(ids) {
  const { context } = await getMovers();
  return cached(`tokens:${ids.join(',')}`, () => buildTokensReport(ids, context));
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

/** Handles /api/* requests. Returns false for paths it does not own. */
export async function handleApi(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return false;
  if (url.pathname === '/api/rpc') {
    await handleRpc(req, res);
    return true;
  }
  if (req.method !== 'GET') {
    send(res, 405, { error: 'Method not allowed' });
    return true;
  }
  try {
    if (url.pathname === '/api/movers') {
      send(res, 200, await getMovers());
    } else if (url.pathname === '/api/tokens') {
      const { ids, error } = parseIds(url.searchParams.get('ids'));
      if (error) send(res, 400, { error });
      else if (!takeBudget(`tokens:${clientIp(req)}`, TOKENS_REQUEST_COST)) send(res, 429, { error: 'Too many requests. Try again in a minute.' });
      else send(res, 200, await getTokens(ids));
    } else {
      send(res, 404, { error: 'Not found' });
    }
  } catch (error) {
    console.error(`[api] ${url.pathname}: ${error.message}`);
    send(res, 502, { error: 'Could not load market data from CoinGecko. Try again in a minute.' });
  }
  return true;
}
