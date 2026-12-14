import { cgGet, coingeckoClient } from '../coingecko.js';
import { SOLANA_ADDRESS } from '../onchain.js';
import { linkCatalysts } from './link.js';
import { moveTiming } from './timing.js';

// Gathers catalyst evidence from CoinGecko for a mover and links it. Each
// source fails on its own: a missing feed narrows the evidence, it never
// breaks the card.

const MINUTE = 60 * 1000;
const CATALYST_TTL_MS = 10 * MINUTE;
const CATEGORY_LIST_TTL_MS = 10 * MINUTE;
const COIN_CATEGORIES_TTL_MS = 6 * 60 * MINUTE;
const MAX_CACHE = 500;
const MAX_LOOKUPS = 20;
const CEX_DOMINANT_SHARE = 0.1;
// Chain-wide buckets say nothing about a token's own sector.
const GENERIC_CATEGORY = /^(solana|ethereum|bnb chain|base|arbitrum one|polygon pos|avalanche|sui|tron) ecosystem$/i;

const store = new Map();

/** TTL cache that shares in-flight loads and forgets failures. */
function remember(key, ttl, load) {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttl) return hit.value;
  if (store.size >= MAX_CACHE) store.delete(store.keys().next().value);
  const value = load().catch((error) => {
    if (store.get(key)?.value === value) store.delete(key);
    throw error;
  });
  store.set(key, { at: now, value });
  return value;
}

const list = (value) => (Array.isArray(value) ? value : []);

async function categoryIndex(client) {
  return remember('categories', CATEGORY_LIST_TTL_MS, async () => {
    const rows = list(await cgGet('/coins/categories', {}, client));
    return new Map(rows.map((row) => [String(row.name).toLowerCase(), { name: row.name, change: row.market_cap_change_24h, marketCap: row.market_cap }]));
  });
}

async function coinCategories(id, client) {
  return remember(`coin-categories:${id}`, COIN_CATEGORIES_TTL_MS, async () => {
    const coin = await cgGet(`/coins/${encodeURIComponent(id)}`, {
      localization: false, tickers: false, market_data: false, community_data: false, developer_data: false, sparkline: false,
    }, client);
    return list(coin.categories).filter((name) => typeof name === 'string');
  });
}

/** The coin's most specific (smallest) sector that CoinGecko tracks. */
export function pickSector(names, index) {
  const sectors = names
    .filter((name) => !GENERIC_CATEGORY.test(name))
    .map((name) => index.get(name.toLowerCase()))
    .filter((sector) => sector && Number.isFinite(sector.change) && Number.isFinite(sector.marketCap) && sector.marketCap > 0);
  return sectors.sort((a, b) => a.marketCap - b.marketCap)[0] ?? null;
}

async function sectorFor(id, client) {
  const [names, index] = await Promise.all([coinCategories(id, client), categoryIndex(client)]);
  return pickSector(names, index);
}

/** Largest exchanges by volume, as shares of the coin's ticker volume. */
export function topVenues(tickersResponse) {
  const byExchange = new Map();
  for (const ticker of list(tickersResponse?.tickers)) {
    const usd = Number(ticker?.converted_volume?.usd);
    const name = ticker?.market?.name;
    if (!name || ticker.is_anomaly || ticker.is_stale || !Number.isFinite(usd) || usd <= 0) continue;
    byExchange.set(name, (byExchange.get(name) ?? 0) + usd);
  }
  const total = [...byExchange.values()].reduce((sum, usd) => sum + usd, 0);
  if (total <= 0) return null;
  return [...byExchange]
    .map(([name, usd]) => ({ name, share: usd / total }))
    .sort((a, b) => b.share - a.share)
    .slice(0, 3);
}

async function venuesFor(id, client) {
  const tickers = await cgGet(`/coins/${encodeURIComponent(id)}/tickers`, { order: 'volume_desc', depth: false }, client);
  return topVenues(tickers);
}

/** Holder concentration and launchpad graduation from GeckoTerminal token info. */
export function tokenProfile(infoResponse) {
  const a = infoResponse?.data?.attributes;
  if (!a) return null;
  const top10 = Number(a.holders?.distribution_percentage?.top_10);
  const count = Number(a.holders?.count);
  const launchpad = a.launchpad_details;
  return {
    holders: Number.isFinite(count) ? count : null,
    top10Share: Number.isFinite(top10) ? top10 / 100 : null,
    graduatedAt: launchpad?.completed && typeof launchpad.completed_at === 'string' ? launchpad.completed_at : null,
  };
}

async function profileFor(address, client) {
  if (!SOLANA_ADDRESS.test(address ?? '')) return null;
  return tokenProfile(await cgGet(`/onchain/networks/solana/tokens/${address}/info`, {}, client));
}

async function timingFor(address, change24h, client) {
  if (!SOLANA_ADDRESS.test(address ?? '')) return null;
  const ohlcv = await cgGet(`/onchain/networks/solana/tokens/${address}/ohlcv/minute`, { aggregate: 15, limit: 100 }, client);
  return moveTiming(ohlcv?.data?.attributes?.ohlcv_list, change24h);
}

const settle = async (label, id, task) => {
  try {
    return await task();
  } catch (error) {
    // 404 just means CoinGecko has no such data for this token.
    if (!/HTTP 404/.test(error.message)) console.error(`[catalyst] ${label} for ${id}: ${error.message}`);
    return null;
  }
};

const cexDriven = (coin, dex) =>
  coin.total_volume > 0 && Number.isFinite(dex?.volume24h) && dex.volume24h / coin.total_volume < CEX_DOMINANT_SHARE;

async function gather(coin, dex, client) {
  const id = coin.id;
  const [timing, news, insights, sector, venues, profile] = await Promise.all([
    settle('timing', id, () => timingFor(dex?.address, coin.price_change_percentage_24h, client)),
    settle('news', id, () => cgGet('/news', { coin_id: id }, client)),
    settle('insights', id, () => cgGet('/insights', { coin_id: id }, client)),
    settle('sector', id, () => sectorFor(id, client)),
    cexDriven(coin, dex) ? settle('venues', id, () => venuesFor(id, client)) : null,
    settle('profile', id, () => profileFor(dex?.address, client)),
  ]);
  return linkCatalysts({ coin, timing, news: list(news), insights: list(insights), dex, sector, venues, profile });
}

/** Catalyst analysis for one coin, cached for 10 minutes. Pro tier only. */
export function catalystFor(coin, dex, client = coingeckoClient()) {
  if (client.tier !== 'pro') return Promise.resolve(null);
  return remember(`catalyst:${coin.id}`, CATALYST_TTL_MS, () => gather(coin, dex, client)).catch(() => null);
}

/** Catalysts for up to 20 coins, keyed by coin id. */
export async function catalystsFor(coins, dexById, client = coingeckoClient()) {
  const picked = coins.slice(0, MAX_LOOKUPS);
  const results = await Promise.all(picked.map((coin) => catalystFor(coin, dexById.get(coin.id) ?? null, client)));
  return new Map(picked.map((coin, index) => [coin.id, results[index]]));
}
