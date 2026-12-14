import { cgGet, coingeckoClient } from './coingecko.js';
import { profileFor } from './catalyst/fetch.js';
import { buyImpact } from './jupiter.js';
import { SOLANA_ADDRESS } from './onchain.js';
import { riskChecks } from './risk.js';
import { featuresAt, hourlySeries, matchTrack } from './track/outcomes.js';
import outcomes from './track/outcomes-data.js';

// Decision support per token: what can hurt you here (risk card) and what
// usually happened next after moves like this one (track record).

const TTL_MS = 10 * 60 * 1000;
const PARALLEL = 4;
const MAX_LOOKUPS = 20;
const HISTORY_DAYS = 9; // a week of prior volume + today, hourly
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const FAILED_TTL_MS = 30 * 1000; // a result with a failed lookup is retried soon
const DEADLINE_MS = 14_000; // leave room in Vercel's 30s limit

const store = new Map();

/** Runs one lookup; a 404 is "no data", any other error marks the result as partial. */
async function quiet(label, id, task, failed) {
  try {
    return await task();
  } catch (error) {
    if (/HTTP 404/.test(error.message)) return null;
    console.error(`[decision] ${label} for ${id}: ${error.message}`);
    failed.push(label);
    return null;
  }
}

/** Same series and formula as the backfill: today's 24h volume vs the prior week. */
async function volumeRatioFor(coinId, client) {
  const series = hourlySeries(await cgGet(`/coins/${coinId}/market_chart`, { vs_currency: 'usd', days: HISTORY_DAYS }, client));
  return featuresAt(series, series.length - 1)?.volumeRatio ?? null;
}

/** Track record for a move of `change` % on `volumeRatio`× the prior week's volume. */
export function trackView(change, volumeRatio, data = outcomes) {
  const match = matchTrack(data.table, { change, volumeRatio });
  if (!match) return null;
  return {
    ...match,
    volumeRatio: Number.isFinite(volumeRatio) ? Math.round(volumeRatio * 10) / 10 : null,
    baseline: data.baseline,
    window: data.window,
    method: data.method,
  };
}

async function gather(coin, dex, client) {
  const address = SOLANA_ADDRESS.test(dex?.address ?? '') ? dex.address : null;
  const failed = [];
  const [profile, impact, volumeRatio] = await Promise.all([
    address ? quiet('profile', coin.id, () => profileFor(address, client), failed) : null,
    address ? quiet('jupiter', coin.id, () => buyImpact(USDC_MINT, address), failed) : null,
    quiet('hourly', coin.id, () => volumeRatioFor(coin.id, client), failed),
  ]);
  // The band comes from CoinGecko's 24h change, the number the card shows; the
  // surge ratio from the same hourly series and formula as the backfill.
  const track = trackView(coin.price_change_percentage_24h, volumeRatio);
  const risk = riskChecks({ profile, dex, impact });
  const value = { risk: address ? { ...risk, jupiterUrl: `https://jup.ag/swap/USDC-${address}` } : risk, track };
  return { value, partial: failed.length > 0 };
}

function decisionFor(coin, dex, client) {
  // The risk card depends on the pool data too, so it is part of the key.
  const key = `${coin.id}|${dex?.address ?? ''}|${Math.round(dex?.liquidity ?? 0)}`;
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  if (store.size > 500) store.delete(store.keys().next().value);
  const entry = { at: Date.now(), ttl: TTL_MS, value: null };
  entry.value = gather(coin, dex, client)
    .then(({ value, partial }) => {
      if (partial) entry.ttl = FAILED_TTL_MS;
      return value;
    })
    .catch((error) => {
      console.error(`[decision] ${coin.id}: ${error.message}`);
      store.delete(key);
      return null;
    });
  store.set(key, entry);
  return entry.value;
}

/** Risk card + track record for up to `limit` coins, keyed by coin id. */
export async function decisionsFor(coins, dexById, client = coingeckoClient(), limit = MAX_LOOKUPS) {
  const results = new Map();
  if (client.tier !== 'pro') return results;
  const picked = coins.slice(0, Math.min(limit, MAX_LOOKUPS));
  const work = (async () => {
    for (let i = 0; i < picked.length; i += PARALLEL) {
      const batch = picked.slice(i, i + PARALLEL);
      const values = await Promise.all(batch.map((coin) => decisionFor(coin, dexById.get(coin.id) ?? null, client)));
      batch.forEach((coin, index) => results.set(coin.id, values[index]));
    }
  })();
  // Past the deadline, answer with what is ready; the rest keeps warming the cache.
  let timer;
  await Promise.race([work, new Promise((resolve) => (timer = setTimeout(resolve, DEADLINE_MS)))]);
  clearTimeout(timer);
  return new Map(results);
}
