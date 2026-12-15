import { parseQuestion, resolveToken, resolverDeps } from '../src/ask.js';
import { coingeckoClient } from '../src/coingecko.js';
import { SOLANA_ADDRESS, solanaAddresses } from '../src/onchain.js';
import { loadRadar } from '../src/radar.js';
import { buildMoversReport, buildTokensReport } from '../src/report.js';
import { buildTape, fetchTopTraders, fetchTrades } from '../src/tape.js';
import { cached, userCached } from './cache.js';
import { KolError, getKols as loadKols, rosterForTape } from './kols.js';
import { clientIp, handleRpc, takeBudget } from './rpc.js';
import { BudgetError, XaiError, getXSummary, xSummaryEnabled } from './xsummary.js';

const MAX_IDS = 50;
const ID_PATTERN = /^[a-z0-9-]{1,100}$/;
// /api/tokens spends paid CoinGecko calls on user-chosen ids: budget it per IP.
const TOKENS_REQUEST_COST = 40; // 6 watchlist loads a minute per IP
const ASK_REQUEST_COST = 20; // 12 questions a minute per IP, on its own budget

export { cached };

const getMovers = () => cached('movers', () => buildMoversReport());
// Shared by every viewer: 2 CoinGecko calls per 20s however many people watch.
const RADAR_TTL_MS = 20_000;
const getRadar = () => cached('radar', () => loadRadar(), RADAR_TTL_MS);

// Live tape: trades refresh every 10s, the smart-money list every 5 min, both shared per mint.
const TRADES_TTL_MS = 10_000;
const TRADERS_TTL_MS = 5 * 60_000;
const TAPE_REQUEST_COST = 5; // ~48 tape refreshes a minute per IP; the CDN absorbs repeats
async function getTape(mint) {
  const [trades, traders, kols] = await Promise.all([
    userCached(`trades:${mint}`, () => fetchTrades(mint), TRADES_TTL_MS),
    // Smart-money marks are optional: on an upstream error the tape still loads, and the next poll retries.
    userCached(`traders:${mint}`, () => fetchTopTraders(mint), TRADERS_TTL_MS).catch((error) => {
      console.error(`[api] top traders ${mint}: ${error.message}`);
      return null;
    }),
    // KOL marks come from the daily roster: no per-token KOL calls.
    rosterForTape(),
  ]);
  return { mint, generatedAt: new Date().toISOString(), ...buildTape(trades, traders, mint, Date.now(), kols) };
}

// KOL wallets on a token (MadeOnSol, 200 calls a day): cached 30 min here and at the edge.
const KOLS_TTL_MS = 30 * 60_000;
const KOLS_REQUEST_COST = 10; // 24 token pages a minute per IP
const getKols = (mint) => userCached(`kols:${mint}`, () => loadKols(mint), KOLS_TTL_MS);

// "What is X saying?" (Grok): on demand only, one paid call per token an hour.
const XSUMMARY_REQUEST_COST = 60; // 4 a minute per IP; the shared cache serves repeats
const XSUMMARY_TTL_MS = 60 * 60_000;

/** Name, ticker, mint and sharpest leg for a listed Solana token, from movers first. */
async function tokenFacts(id) {
  const mint = (await solanaAddresses()).get(id);
  if (!mint) return null;
  const { movers } = await getMovers();
  const token = movers.find((t) => t.id === id) ?? (await getTokens([id])).tokens[0];
  if (!token) return null;
  const legStart = token.catalyst?.timeline?.find((entry) => entry.type === 'move')?.at ?? null;
  return { id, name: token.name, symbol: token.symbol, mint, legStart };
}

async function sendXSummary(res, id) {
  try {
    const token = await tokenFacts(id);
    if (!token) send(res, 404, { error: 'X summaries cover Solana tokens listed on CoinGecko.' });
    else send(res, 200, await userCached(`xsummary:${id}`, () => getXSummary(token), XSUMMARY_TTL_MS), EDGE_CACHE['/api/xsummary']);
  } catch (error) {
    console.error(`[api] xsummary ${id}: ${error.message}`);
    if (error instanceof BudgetError) send(res, 429, { error: error.message });
    else if (error instanceof XaiError) send(res, 502, { error: error.message });
    else send(res, 502, { error: 'The X summary is unavailable right now.' });
  }
}

// Mints of CoinGecko-listed Solana tokens, rebuilt only when the address book refreshes.
const mintSets = new WeakMap();
async function isListedMint(mint) {
  const book = await solanaAddresses();
  if (!mintSets.has(book)) mintSets.set(book, new Set(book.values()));
  return mintSets.get(book).has(mint);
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
  return userCached(`tokens:${ids.join(',')}`, () => buildTokensReport(ids, context));
}

// One question: a CoinGecko search (skipped for a pasted mint) plus one token analysis.
// Budgeted per IP, since it spends paid calls on user input.
async function answer(question, pickedId) {
  if (pickedId && !(await solanaAddresses()).has(pickedId)) {
    return { status: 404, body: { error: 'That is not a Solana token on CoinGecko. This agent covers Solana tokens only.' } };
  }
  const key = `resolve:${question.address ?? question.term}`;
  const resolved = pickedId ? { id: pickedId, others: [] } : await userCached(key, () => resolveToken(question, resolverDeps(coingeckoClient())));
  if (resolved.error) return { status: 404, body: { error: resolved.error } };
  const { tokens } = await getTokens([resolved.id]);
  if (!tokens[0]) return { status: 404, body: { error: 'CoinGecko has no current market data for that token.' } };
  return { status: 200, body: { intent: question.intent, token: tokens[0], others: resolved.others } };
}

// Shared, non-personal responses are cached at Vercel's edge: each serverless instance has
// its own memory, so the CDN is what makes one CoinGecko call serve every viewer.
const EDGE_CACHE = {
  '/api/movers': 'public, s-maxage=60, stale-while-revalidate=120',
  '/api/radar': 'public, s-maxage=20, stale-while-revalidate=40',
  '/api/tape': 'public, s-maxage=10, stale-while-revalidate=20',
  '/api/kols': 'public, s-maxage=1800, stale-while-revalidate=3600',
  '/api/xsummary': 'public, s-maxage=1800, stale-while-revalidate=1800',
  '/api/features': 'public, s-maxage=300, stale-while-revalidate=600',
};

function send(res, status, body, cacheControl = 'no-store') {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', status === 200 ? cacheControl : 'no-store');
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
      send(res, 200, await getMovers(), EDGE_CACHE['/api/movers']);
    } else if (url.pathname === '/api/tape') {
      const mint = url.searchParams.get('mint') ?? '';
      if (!SOLANA_ADDRESS.test(mint)) send(res, 400, { error: 'Pass a Solana mint address.' });
      else if (!takeBudget(`tape:${clientIp(req)}`, TAPE_REQUEST_COST)) send(res, 429, { error: 'Too many requests. Try again in a minute.' });
      else send(res, 200, await getTape(mint), EDGE_CACHE['/api/tape']);
    } else if (url.pathname === '/api/kols') {
      const mint = url.searchParams.get('mint') ?? '';
      if (!SOLANA_ADDRESS.test(mint)) send(res, 400, { error: 'Pass a Solana mint address.' });
      else if (!takeBudget(`kols:${clientIp(req)}`, KOLS_REQUEST_COST)) send(res, 429, { error: 'Too many requests. Try again in a minute.' });
      else {
        try {
          // Only CoinGecko-listed Solana tokens: random mints cannot burn the 200-call daily quota.
          if (!(await isListedMint(mint))) send(res, 404, { error: 'KOL data covers tokens listed on CoinGecko.' });
          else {
            const kols = await getKols(mint);
            // A failed X search should not blank the posts for the full 30 minutes.
            if (kols.x?.error) userCached.forget(`kols:${mint}`);
            send(res, 200, kols, kols.x?.error ? 'public, s-maxage=60' : EDGE_CACHE['/api/kols']);
          }
        } catch (error) {
          console.error(`[api] kols ${mint}: ${error.message}`);
          if (error instanceof KolError) send(res, error.status, { error: error.message });
          else send(res, 502, { error: 'KOL data is unavailable right now.' });
        }
      }
    } else if (url.pathname === '/api/xsummary') {
      const id = url.searchParams.get('id') ?? '';
      if (!ID_PATTERN.test(id)) send(res, 400, { error: 'Pass a CoinGecko coin id.' });
      else if (!xSummaryEnabled()) send(res, 200, { id, configured: false });
      else if (!takeBudget(`xsummary:${clientIp(req)}`, XSUMMARY_REQUEST_COST)) send(res, 429, { error: 'Too many requests. Try again in a minute.' });
      else await sendXSummary(res, id);
    } else if (url.pathname === '/api/features') {
      send(res, 200, { xSummary: xSummaryEnabled() }, EDGE_CACHE['/api/features']);
    } else if (url.pathname === '/api/radar') {
      send(res, 200, await getRadar(), EDGE_CACHE['/api/radar']);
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
      else if (!takeBudget(`ask:${clientIp(req)}`, ASK_REQUEST_COST)) send(res, 429, { error: 'Too many questions. Try again in a minute.' });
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
