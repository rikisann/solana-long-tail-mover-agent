import { coingeckoClient } from './coingecko.js';
import { explainMove, rangePosition, turnoverRatio } from './explain.js';
import { compactSparkline, fetchMarketsByIds, fetchSolanaMarkets, marketContext, moverScore, rankMovers } from './movers.js';
import { catalystsFor } from './catalyst/fetch.js';
import { decisionsFor } from './decision.js';
import { fetchDexActivityMany } from './onchain.js';

export const SOURCE = { name: 'CoinGecko', url: 'https://www.coingecko.com' };

// Watchlist ids come from the user, so fewer catalyst lookups per request.
const WATCHLIST_CATALYSTS = 8;

const CG = 'https://www.coingecko.com/en';
const slug = (value) => (typeof value === 'string' && /^[a-z0-9_-]{1,100}$/i.test(value) ? value : null);

/** One-click ways to check the agent's claims on CoinGecko and GeckoTerminal. */
export function coingeckoLinks(coin, { dex = null, catalyst = null } = {}) {
  const id = slug(coin.id);
  const links = [];
  if (id) {
    links.push({ kind: 'coin', label: 'Coin page', url: `${CG}/coins/${id}` });
    links.push({ kind: 'history', label: 'Price history', url: `${CG}/coins/${id}/historical_data` });
  }
  const sector = catalyst?.refs?.sector;
  if (slug(sector?.id)) links.push({ kind: 'sector', label: `${sector.name} sector`, url: `${CG}/categories/${sector.id}` });
  for (const venue of catalyst?.refs?.venues ?? []) {
    if (slug(venue.id)) links.push({ kind: 'exchange', label: `${venue.name}`, url: `${CG}/exchanges/${venue.id}` });
  }
  if (dex?.topPool?.address && SOLANA_POOL.test(dex.topPool.address)) {
    links.push({ kind: 'pool', label: 'Top pool on GeckoTerminal', url: `https://www.geckoterminal.com/solana/pools/${dex.topPool.address}` });
  }
  return links;
}

/** The CoinGecko API data each answer was built from. */
export function builtFrom({ dex = null, catalyst = null, decision = null } = {}) {
  const used = ['Markets'];
  if (dex) used.push('On-chain pools and trades');
  if (catalyst?.timing) used.push('15-min OHLCV');
  if (catalyst?.checked?.includes('CoinGecko news')) used.push('News');
  if (catalyst?.checked?.includes('CoinGecko insights')) used.push('Insights');
  if (catalyst?.checked?.includes('sector moves')) used.push('Categories');
  if (catalyst?.checked?.includes('exchange volume')) used.push('Exchange tickers');
  if (catalyst?.checked?.includes('holders and launchpad') || decision?.risk) used.push('Token info and holders');
  if (decision?.track) used.push('Hourly price history');
  return used;
}

const SOLANA_POOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);

function dexView(dex) {
  if (!dex) return null;
  const { buys, sells, buyers, sellers, volume24h, volume6h, liquidity, poolCount, topPool, address } = dex;
  return {
    buys, sells, buyers, sellers, volume24h, volume6h, liquidity, poolCount, topPool, address,
    geckoterminalUrl: topPool?.address ? `https://www.geckoterminal.com/solana/pools/${topPool.address}` : null,
  };
}

export function toTokenView(coin, context, { score = moverScore(coin), dex = null, sparkline = null, catalyst = null, decision = null } = {}) {
  return {
    id: coin.id,
    symbol: (coin.symbol ?? '').toUpperCase(),
    name: coin.name,
    image: typeof coin.image === 'string' && coin.image.startsWith('https://') ? coin.image : null,
    marketCapRank: coin.market_cap_rank ?? null,
    price: coin.current_price,
    change1h: finiteOrNull(coin.price_change_percentage_1h_in_currency),
    change24h: coin.price_change_percentage_24h,
    change7d: finiteOrNull(coin.price_change_percentage_7d_in_currency),
    volume24h: coin.total_volume,
    marketCap: coin.market_cap,
    high24h: coin.high_24h,
    low24h: coin.low_24h,
    turnover: turnoverRatio(coin),
    rangePosition: rangePosition(coin),
    score: Number.isFinite(score) ? Number(score.toFixed(2)) : null,
    lastUpdated: coin.last_updated,
    explanation: explainMove(coin, context, { dex }),
    catalyst,
    risk: decision?.risk ?? null,
    track: decision?.track ?? null,
    dex: dexView(dex),
    sparkline7d: sparkline ?? compactSparkline(coin.sparkline_in_7d?.price),
    coingeckoUrl: slug(coin.id) ? `${CG}/coins/${coin.id}` : null,
    coingeckoLinks: coingeckoLinks(coin, { dex, catalyst }),
    builtFrom: builtFrom({ dex, catalyst, decision }),
  };
}

/** On-chain DEX data is a Pro/Analyst feature; on the public API we skip it. */
async function dexFor(coins, client) {
  if (client.tier !== 'pro' || coins.length === 0) return new Map();
  return fetchDexActivityMany(coins.map((coin) => coin.id), client);
}

/** One small extra call for the ranked coins only: 7d sparklines for the UI. */
async function sparklinesFor(coins, client) {
  if (coins.length === 0) return new Map();
  try {
    const rows = await fetchMarketsByIds(coins.map((coin) => coin.id), { client, sparkline: true });
    return new Map(rows.map((row) => [row.id, compactSparkline(row.sparkline_in_7d?.price)]));
  } catch (error) {
    console.error(`[report] sparklines unavailable: ${error.message}`);
    return new Map();
  }
}

export async function buildMoversReport({ limit = 10, client = coingeckoClient() } = {}) {
  const markets = await fetchSolanaMarkets({ client });
  const context = marketContext(markets);
  const ranked = rankMovers(markets, { limit });
  const coins = ranked.map(({ coin }) => coin);
  const [dex, sparks] = await Promise.all([dexFor(coins, client), sparklinesFor(coins, client)]);
  const [catalysts, decisions] = await Promise.all([catalystsFor(coins, dex, client), decisionsFor(coins, dex, client)]);
  const movers = ranked.map(({ coin, score }) =>
    toTokenView(coin, context, {
      score,
      dex: dex.get(coin.id),
      sparkline: sparks.get(coin.id),
      catalyst: catalysts.get(coin.id),
      decision: decisions.get(coin.id),
    }),
  );
  return { source: SOURCE, tier: client.tier, generatedAt: new Date().toISOString(), context, movers };
}

export async function buildTokensReport(ids, context, { client = coingeckoClient() } = {}) {
  const coins = await fetchMarketsByIds(ids, { client, sparkline: true });
  const dex = await dexFor(coins, client);
  const [catalysts, decisions] = await Promise.all([
    catalystsFor(coins, dex, client, WATCHLIST_CATALYSTS),
    decisionsFor(coins, dex, client, WATCHLIST_CATALYSTS),
  ]);
  return {
    source: SOURCE,
    generatedAt: new Date().toISOString(),
    tokens: coins.map((coin) =>
      toTokenView(coin, context, { dex: dex.get(coin.id), catalyst: catalysts.get(coin.id), decision: decisions.get(coin.id) }),
    ),
  };
}
