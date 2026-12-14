import { cgGet, coingeckoClient } from '../coingecko.js';
import { SOLANA_ADDRESS } from '../onchain.js';
import { linkCatalysts } from './link.js';
import { fetchPromotions } from './promotion.js';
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
const PARALLEL_COINS = 4; // ~6 calls each: keeps bursts well under the rate limit
const RETRY_FAILED_MS = 30 * 1000;
const CEX_DOMINANT_SHARE = 0.1;
// Chain-wide buckets say nothing about a token's own sector.
const GENERIC_CATEGORY = /^(solana|ethereum|bnb chain|base|arbitrum one|polygon pos|avalanche|sui|tron) ecosystem$/i;

// Separate maps so per-coin churn never evicts the shared category data.
const store = new Map();
const sharedStore = new Map();

/** TTL cache that shares in-flight loads and forgets failures. */
function remember(key, ttl, load, map = store) {
  const now = Date.now();
  const hit = map.get(key);
  if (hit && now - hit.at < ttl) return hit.value;
  if (map.size >= MAX_CACHE) map.delete(map.keys().next().value);
  const value = load().catch((error) => {
    if (map.get(key)?.value === value) map.delete(key);
    throw error;
  });
  map.set(key, { at: now, value });
  return value;
}

const list = (value) => (Array.isArray(value) ? value : []);

async function categoryIndex(client) {
  return remember('categories', CATEGORY_LIST_TTL_MS, async () => {
    const rows = list(await cgGet('/coins/categories', {}, client));
    return new Map(rows.map((row) => [String(row.name).toLowerCase(), { id: typeof row.id === 'string' ? row.id : null, name: row.name, change: row.market_cap_change_24h, marketCap: row.market_cap }]));
  }, sharedStore);
}

async function coinCategories(id, client) {
  return remember(`coin-categories:${id}`, COIN_CATEGORIES_TTL_MS, async () => {
    const coin = await cgGet(`/coins/${encodeURIComponent(id)}`, {
      localization: false, tickers: false, market_data: false, community_data: false, developer_data: false, sparkline: false,
    }, client);
    return list(coin.categories).filter((name) => typeof name === 'string');
  }, sharedStore);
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
    const prev = byExchange.get(name);
    byExchange.set(name, { usd: (prev?.usd ?? 0) + usd, id: prev?.id ?? ticker.market.identifier ?? null });
  }
  const total = [...byExchange.values()].reduce((sum, venue) => sum + venue.usd, 0);
  if (total <= 0) return null;
  return [...byExchange]
    .map(([name, venue]) => ({ name, id: typeof venue.id === 'string' ? venue.id : null, share: venue.usd / total }))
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
    mintAuthority: typeof a.mint_authority === 'string' ? a.mint_authority : null,
    freezeAuthority: typeof a.freeze_authority === 'string' ? a.freeze_authority : null,
    honeypot: typeof a.is_honeypot === 'string' ? a.is_honeypot : null,
    devHolding: a.developer_holding_percentage ?? null,
    twitter: typeof a.twitter_handle === 'string' ? a.twitter_handle : null,
    telegram: typeof a.telegram_handle === 'string' ? a.telegram_handle : null,
    websites: list(a.websites).filter((url) => typeof url === 'string'),
    description: typeof a.description === 'string' ? a.description : null,
  };
}

/** Token info (holders, authorities, launchpad), shared by the linker and the risk card. */
export async function profileFor(address, client) {
  if (!SOLANA_ADDRESS.test(address ?? '')) return null;
  return remember(`profile:${address}`, CATALYST_TTL_MS, async () =>
    tokenProfile(await cgGet(`/onchain/networks/solana/tokens/${address}/info`, {}, client)),
  );
}

/** DexScreener paid promotions for a mint, cached like the other per-coin sources. */
function promotionsFor(address) {
  if (!SOLANA_ADDRESS.test(address ?? '')) return Promise.resolve(null);
  return remember(`promotion:${address}`, CATALYST_TTL_MS, () => fetchPromotions(address));
}

async function timingFor(address, change24h, client) {
  if (!SOLANA_ADDRESS.test(address ?? '')) return null;
  const ohlcv = await cgGet(`/onchain/networks/solana/tokens/${address}/ohlcv/minute`, { aggregate: 15, limit: 100 }, client);
  return moveTiming(ohlcv?.data?.attributes?.ohlcv_list, change24h);
}

/** Runs one source; a 404 means "no data", anything else means "not checked". */
const settle = async (label, id, task, failed) => {
  try {
    return await task();
  } catch (error) {
    if (/HTTP 404/.test(error.message)) return null;
    console.error(`[catalyst] ${label} for ${id}: ${error.message}`);
    failed.push(label);
    return null;
  }
};

const cexDriven = (coin, dex) =>
  coin.total_volume > 0 && Number.isFinite(dex?.volume24h) && dex.volume24h / coin.total_volume < CEX_DOMINANT_SHARE;

async function gather(coin, dex, client) {
  const id = coin.id;
  const failed = [];
  const [timing, news, insights, sector, venues, profile, promotions] = await Promise.all([
    settle('timing', id, () => timingFor(dex?.address, coin.price_change_percentage_24h, client), failed),
    settle('news', id, () => cgGet('/news', { coin_id: id }, client), failed),
    settle('insights', id, () => cgGet('/insights', { coin_id: id }, client), failed),
    settle('sector', id, () => sectorFor(id, client), failed),
    cexDriven(coin, dex) ? settle('venues', id, () => venuesFor(id, client), failed) : null,
    settle('profile', id, () => profileFor(dex?.address, client), failed),
    settle('promotion', id, () => promotionsFor(dex?.address), failed),
  ]);
  const result = linkCatalysts({ coin, timing, news: list(news), insights: list(insights), dex, sector, venues, profile, promotions, unavailable: failed });
  return { result, failed };
}

/** Catalyst analysis for one coin, cached for 10 minutes. Pro tier only. */
export function catalystFor(coin, dex, client = coingeckoClient()) {
  if (client.tier !== 'pro') return Promise.resolve(null);
  const key = `catalyst:${coin.id}`;
  return remember(key, CATALYST_TTL_MS, () => gather(coin, dex, client))
    .then(({ result, failed }) => {
      // Partial results are served but retried soon instead of cached for 10 min.
      if (failed.length > 0) setTimeout(() => store.delete(key), RETRY_FAILED_MS).unref?.();
      return result;
    })
    .catch((error) => {
      console.error(`[catalyst] ${coin.id}: ${error.message}`);
      return null;
    });
}

/** Catalysts for up to `limit` coins (default 20), keyed by coin id. */
export async function catalystsFor(coins, dexById, client = coingeckoClient(), limit = MAX_LOOKUPS) {
  const picked = coins.slice(0, Math.min(limit, MAX_LOOKUPS));
  const results = new Map();
  for (let i = 0; i < picked.length; i += PARALLEL_COINS) {
    const batch = picked.slice(i, i + PARALLEL_COINS);
    const values = await Promise.all(batch.map((coin) => catalystFor(coin, dexById.get(coin.id) ?? null, client)));
    batch.forEach((coin, index) => results.set(coin.id, values[index]));
  }
  return results;
}
