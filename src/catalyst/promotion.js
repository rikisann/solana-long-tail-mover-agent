import { SOLANA_ADDRESS } from '../onchain.js';

// Paid DexScreener promotion (boosts, community takeovers, ads, profiles) as
// dated events. A memecoin move often starts with someone paying to push it.

const DEXSCREENER_ORDERS = 'https://api.dexscreener.com/orders/v1/solana';
const FETCH_TIMEOUT_MS = 8000;

const ORDER = {
  communityTakeover: { kind: 'takeover', label: 'Paid DexScreener community takeover', phrase: 'a DexScreener community takeover (a new community claiming the token’s page)' },
  tokenAd: { kind: 'ad', label: 'Paid DexScreener ad', phrase: 'a DexScreener ad' },
  trendingBarAd: { kind: 'ad', label: 'Paid DexScreener trending-bar ad', phrase: 'a DexScreener trending-bar ad' },
  tokenProfile: { kind: 'profile', label: 'Paid DexScreener token profile', phrase: 'a DexScreener token profile' },
};

const list = (value) => (Array.isArray(value) ? value : []);
const stampOf = (value) => (Number.isFinite(value) && value > 0 ? new Date(value).toISOString() : null);

/**
 * Approved paid orders and boosts for one mint, newest first.
 * @returns {{kind: string, label: string, phrase: string, at: string, amount: number|null, url: string}[]}
 */
export function promotionEvents(response, mint) {
  if (!SOLANA_ADDRESS.test(mint ?? '')) return [];
  const url = `https://dexscreener.com/solana/${mint}`;
  const orders = list(response?.orders)
    .filter((order) => order?.status === 'approved' && ORDER[order.type])
    .map((order) => ({ ...ORDER[order.type], at: stampOf(order.paymentTimestamp), amount: null, url }));
  const boosts = list(response?.boosts)
    .filter((boost) => boost && Number.isFinite(boost.amount) && boost.amount > 0)
    .map((boost) => ({
      kind: 'boost',
      label: `Paid ${boost.amount}× DexScreener boost`,
      phrase: `a ${boost.amount}× DexScreener boost`,
      at: stampOf(boost.paymentTimestamp),
      amount: boost.amount,
      url,
    }));
  return [...orders, ...boosts].filter((event) => event.at !== null).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** Fetches DexScreener's paid orders for a mint. Throws on network or HTTP errors. */
export async function fetchPromotions(mint) {
  if (!SOLANA_ADDRESS.test(mint ?? '')) return [];
  const response = await fetch(`${DEXSCREENER_ORDERS}/${mint}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`DexScreener HTTP ${response.status}`);
  return promotionEvents(await response.json(), mint);
}
