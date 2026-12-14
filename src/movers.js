import { cgGet, coingeckoClient } from './coingecko.js';

export const CATEGORY = 'solana-ecosystem';
const PER_PAGE = 250;
const PUBLIC_PAGES = 2;
const PRO_PAGES = 4;
const MIN_VOLUME_USD = 500_000;
const VOLUME_FLOOR_USD = 100_000;

// Pegged or derivative assets: their price tracks something else, so a
// "move" says nothing about the token itself.
const EXCLUDED_IDS = new Set(['solana', 'wrapped-solana', 'pax-gold', 'tether-gold']);
// Symbols: stablecoins (usdc, pyusd, eurc...), BTC wrappers (wbtc, cbbtc, lbtc...) and ETH wrappers.
const EXCLUDED_SYMBOL = /usd|eur|btc|^(w|st|cb|we)?eth$/i;
const EXCLUDED_NAME =
  /\b(staked|wrapped|bridged|liquidity provider|treasury|fund|bond|government|tokenized|gold|dollar|stablecoin)\b/i;

const MARKET_PARAMS = {
  vs_currency: 'usd',
  order: 'market_cap_desc',
  price_change_percentage: '1h,24h,7d',
  sparkline: 'false',
};

export async function fetchSolanaMarkets({ client = coingeckoClient(), pages = client.tier === 'pro' ? PRO_PAGES : PUBLIC_PAGES } = {}) {
  const results = [];
  for (let page = 1; page <= pages; page += 1) {
    const batch = await cgGet(
      '/coins/markets',
      { ...MARKET_PARAMS, category: CATEGORY, per_page: PER_PAGE, page },
      client,
    );
    results.push(...batch);
    if (batch.length < PER_PAGE) break;
  }
  return results;
}

export async function fetchMarketsByIds(ids, { client = coingeckoClient(), sparkline = false } = {}) {
  if (ids.length === 0) return [];
  return cgGet(
    '/coins/markets',
    { ...MARKET_PARAMS, ids: ids.join(','), per_page: PER_PAGE, sparkline: String(sparkline) },
    client,
  );
}

const SPARK_POINTS = 56;

/** Downsamples CoinGecko's hourly 7d sparkline (~168 points) for the UI. */
export function compactSparkline(prices) {
  if (!Array.isArray(prices)) return null;
  const clean = prices.filter(Number.isFinite);
  if (clean.length < 2) return null;
  const step = Math.max(1, Math.ceil(clean.length / SPARK_POINTS));
  const sampled = clean.filter((_, index) => index % step === 0);
  if (sampled[sampled.length - 1] !== clean[clean.length - 1]) sampled.push(clean[clean.length - 1]);
  return sampled;
}

export function isExcluded(coin) {
  return (
    EXCLUDED_IDS.has(coin.id) ||
    EXCLUDED_SYMBOL.test(coin.symbol ?? '') ||
    EXCLUDED_NAME.test(coin.name ?? '')
  );
}

function hasUsableData(coin) {
  return (
    Number.isFinite(coin.price_change_percentage_24h) &&
    Number.isFinite(coin.total_volume) &&
    Number.isFinite(coin.current_price) &&
    coin.current_price > 0
  );
}

/** |24h % change| boosted by log-scaled USD volume. */
export function moverScore(coin) {
  const volumeBoost = Math.log10(Math.max(coin.total_volume, VOLUME_FLOOR_USD) / VOLUME_FLOOR_USD);
  return Math.abs(coin.price_change_percentage_24h) * volumeBoost;
}

export function rankMovers(coins, { limit = 10, minVolume = MIN_VOLUME_USD } = {}) {
  return coins
    .filter((coin) => hasUsableData(coin) && !isExcluded(coin) && coin.total_volume >= minVolume)
    .map((coin) => ({ coin, score: moverScore(coin) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Market backdrop each explanation is measured against. */
export function marketContext(coins) {
  const sol = coins.find((coin) => coin.id === 'solana');
  const changes = coins
    .filter((coin) => hasUsableData(coin) && !isExcluded(coin) && coin.total_volume >= MIN_VOLUME_USD)
    .map((coin) => coin.price_change_percentage_24h);
  return {
    solChange24h: sol && Number.isFinite(sol.price_change_percentage_24h) ? sol.price_change_percentage_24h : null,
    medianChange24h: median(changes),
    sampleSize: changes.length,
  };
}
