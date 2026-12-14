import { cgGet, coingeckoClient } from './coingecko.js';

// CoinGecko on-chain (DEX) data for Solana tokens: who traded the move.

const ADDRESS_TTL_MS = 6 * 60 * 60 * 1000;
const POOLS_PAGE_SIZE = 20;
const MAX_LOOKUPS = 20;
// Solana addresses are base58, 32-44 chars: anything else never reaches a URL.
export const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

let addressBook = { at: 0, map: null, pending: null };

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

async function loadAddressBook(client) {
  const coins = await cgGet('/coins/list', { include_platform: 'true' }, client);
  return new Map(
    coins
      .filter((coin) => SOLANA_ADDRESS.test(coin.platforms?.solana ?? ''))
      .map((coin) => [coin.id, coin.platforms.solana]),
  );
}

/** CoinGecko coin id -> Solana mint address, refreshed every 6 hours. */
export async function solanaAddresses(client = coingeckoClient()) {
  if (addressBook.map && Date.now() - addressBook.at < ADDRESS_TTL_MS) return addressBook.map;
  if (!addressBook.pending) {
    addressBook.pending = loadAddressBook(client)
      .then((map) => {
        addressBook = { at: Date.now(), map, pending: null };
        return map;
      })
      .catch((error) => {
        addressBook = { ...addressBook, pending: null };
        // A refresh failure keeps the last good map instead of losing on-chain data.
        if (addressBook.map) return addressBook.map;
        throw error;
      });
  }
  return addressBook.pending;
}

const dexName = (id = '') =>
  id
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');

/**
 * Aggregates the pools where the token is the base asset (so a "buy" means
 * buying this token). Pure: takes the raw /pools response.
 */
export function summarizeDex(poolsResponse, address) {
  const baseId = `solana_${address}`;
  const pools = (poolsResponse?.data ?? []).filter((pool) => pool.relationships?.base_token?.data?.id === baseId);
  if (pools.length === 0) return null;

  const totals = pools.reduce(
    (acc, { attributes: a }) => ({
      buys: acc.buys + num(a.transactions?.h24?.buys),
      sells: acc.sells + num(a.transactions?.h24?.sells),
      buyers: acc.buyers + num(a.transactions?.h24?.buyers),
      sellers: acc.sellers + num(a.transactions?.h24?.sellers),
      volume24h: acc.volume24h + num(a.volume_usd?.h24),
      volume6h: acc.volume6h + num(a.volume_usd?.h6),
      liquidity: acc.liquidity + num(a.reserve_in_usd),
    }),
    { buys: 0, sells: 0, buyers: 0, sellers: 0, volume24h: 0, volume6h: 0, liquidity: 0 },
  );

  // Missing volume fields must not read as "zero DEX volume".
  const volumeKnown = pools.every(({ attributes: a }) => Number.isFinite(Number(a.volume_usd?.h24)));
  const byVolume = [...pools].sort((x, y) => num(y.attributes.volume_usd?.h24) - num(x.attributes.volume_usd?.h24));
  const top = byVolume[0];
  const topVolume = num(top.attributes.volume_usd?.h24);
  const share = (pool) => (volumeKnown && totals.volume24h > 0 ? num(pool.attributes.volume_usd?.h24) / totals.volume24h : null);
  return {
    ...totals,
    volume24h: volumeKnown ? totals.volume24h : null,
    volume6h: volumeKnown ? totals.volume6h : null,
    poolCount: pools.length,
    // Used by the catalyst linker to spot fresh pools; not sent to the browser.
    pools: byVolume.slice(0, 5).map((pool) => ({
      name: pool.attributes.name,
      dex: dexName(pool.relationships?.dex?.data?.id),
      createdAt: pool.attributes.pool_created_at ?? null,
      volumeShare: share(pool),
    })),
    topPool: {
      name: top.attributes.name,
      dex: dexName(top.relationships?.dex?.data?.id),
      volumeShare: volumeKnown && totals.volume24h > 0 ? topVolume / totals.volume24h : null,
      address: SOLANA_ADDRESS.test(top.attributes.address ?? '') ? top.attributes.address : null,
    },
  };
}

export async function fetchDexActivity(coinId, client = coingeckoClient()) {
  const address = (await solanaAddresses(client)).get(coinId);
  if (!address || !SOLANA_ADDRESS.test(address)) return null;
  const pools = await cgGet(
    `/onchain/networks/solana/tokens/${address}/pools`,
    { page: 1, sort: 'h24_volume_usd_liquidity_desc' },
    client,
  );
  const summary = summarizeDex({ data: (pools.data ?? []).slice(0, POOLS_PAGE_SIZE) }, address);
  return summary ? { ...summary, address } : null;
}

/**
 * Looks up DEX activity for up to MAX_LOOKUPS coins; a failure for one coin is
 * logged and yields null for it, so its card simply has no on-chain panel.
 */
export async function fetchDexActivityMany(coinIds, client = coingeckoClient()) {
  const ids = coinIds.slice(0, MAX_LOOKUPS);
  const results = await Promise.allSettled(ids.map((id) => fetchDexActivity(id, client)));
  return new Map(
    ids.map((id, index) => {
      const result = results[index];
      if (result.status === 'rejected') console.error(`[onchain] ${id}: ${result.reason?.message ?? result.reason}`);
      return [id, result.status === 'fulfilled' ? result.value : null];
    }),
  );
}
