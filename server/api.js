import { parseQuestion, resolveToken, resolverDeps } from '../src/ask.js';
import { coingeckoClient } from '../src/coingecko.js';
import { SOLANA_ADDRESS } from '../src/onchain.js';
import { loadRadar } from '../src/radar.js';
import { buildMoversReport, buildTokensReport } from '../src/report.js';
import { buildTape, fetchTopTraders, fetchTrades } from '../src/tape.js';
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
    if (now - entry.at >= entry.ttl) cache.delete(key);
  }
  // Still full: drop the oldest (Map keeps insertion order).
  while (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
}

// Caches the in-flight promise so concurrent requests share one CoinGecko call;
// failures are dropped so the next request retries.
export function cached(key, load, ttl = CACHE_TTL_MS) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.value;
  cache.delete(key);
  evictExpired(now);
  const value = load().catch((error) => {
    if (cache.get(key)?.value === value) cache.delete(key);
    throw error;
  });
  cache.set(key, { at: now, ttl, value });
  return value;
}

const getMovers = () => cached('movers', () => buildMoversReport());
// Shared by every viewer: 2 CoinGecko calls per 20s however many people watch.
const RADAR_TTL_MS = 20_000;
const getRadar = () => cached('radar', () => loadRadar(), RADAR_TTL_MS);

// Live tape: trades refresh every 10s, the smart-money list every 5 min, both shared per mint.
const TRADES_TTL_MS = 10_000;
const TRADERS_TTL_MS = 5 * 60_000;
const TAPE_REQUEST_COST = 10; // ~24 tape refreshes a minute per IP
async function getTape(mint) {
  const [trades, traders] = await Promise.all([
    cached(`trades:${mint}`, () => fetchTrades(mint), TRADES_TTL_MS),
    cached(`traders:${mint}`, () => fetchTopTraders(mint), TRADERS_TTL_MS),
  ]);
  return { mint, generatedAt: new Date().toISOString(), ...buildTape(trades, traders, mint) };
}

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

// One question: a CoinGecko search (skipped for a pasted mint) plus one token analysis.
// Shares the per-IP budget with /api/tokens, since both spend paid calls on user input.
async function answer(question, pickedId) {
  const key = `resolve:${question.address ?? question.term}`;
  const resolved = pickedId ? { id: pickedId, others: [] } : await cached(key, () => resolveToken(question, resolverDeps(coingeckoClient())));
  if (resolved.error) return { status: 404, body: { error: resolved.error } };
  const { tokens } = await getTokens([resolved.id]);
  if (!tokens[0]) return { status: 404, body: { error: 'CoinGecko has no current market data for that token.' } };
  return { status: 200, body: { intent: question.intent, token: tokens[0], others: resolved.others } };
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
    } else if (url.pathname === '/api/tape') {
      const mint = url.searchParams.get('mint') ?? '';
      if (!SOLANA_ADDRESS.test(mint)) send(res, 400, { error: 'Pass a Solana mint address.' });
      else if (!takeBudget(`tape:${clientIp(req)}`, TAPE_REQUEST_COST)) send(res, 429, { error: 'Too many requests. Try again in a minute.' });
      else send(res, 200, await getTape(mint));
    } else if (url.pathname === '/api/radar') {
      send(res, 200, await getRadar());
    } else if (url.pathname === '/api/tokens') {
      const { ids, error } = parseIds(url.searchParams.get('ids'));
      if (error) send(res, 400, { error });
      else if (!takeBudget(`tokens:${clientIp(req)}`, TOKENS_REQUEST_COST)) send(res, 429, { error: 'Too many requests. Try again in a minute.' });
      else send(res, 200, await getTokens(ids));
    } else if (url.pathname === '/api/ask') {
      const question = parseQuestion(url.searchParams.get('q'));
      const pickedId = url.searchParams.get('id');
      if (pickedId !== null && !ID_PATTERN.test(pickedId)) send(res, 400, { error: 'Invalid token id.' });
      else if (question.error && !pickedId) send(res, 400, { error: question.error });
      else if (!takeBudget(`tokens:${clientIp(req)}`, TOKENS_REQUEST_COST)) send(res, 429, { error: 'Too many questions. Try again in a minute.' });
      else {
        const { status, body } = await answer({ intent: question.intent ?? 'why', ...question }, pickedId);
        send(res, status, body);
      }
    } else {
      send(res, 404, { error: 'Not found' });
    }
  } catch (error) {
    console.error(`[api] ${url.pathname}: ${error.message}`);
    send(res, 502, { error: 'Could not load market data from CoinGecko. Try again in a minute.' });
  }
  return true;
}
