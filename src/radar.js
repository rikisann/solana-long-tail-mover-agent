import { cgGet, coingeckoClient } from './coingecko.js';
import { SOLANA_ADDRESS, solanaAddresses } from './onchain.js';

// "Move starting now": Solana pools whose last 5 minutes outrun their last hour,
// from CoinGecko's on-chain trending pools. Catches a move while it starts,
// before it shows up on the 24h mover list.

const NOT_TOKENS = new Set([
  'So11111111111111111111111111111111111111112', // wrapped SOL
  'EPjFWdd5AufqSyqeM2qJ1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);
const DURATIONS = ['5m', '1h'];
const MAX_ROWS = 24;
const ACCELERATING = 2; // 5-min volume at 2x the hour's average 5-min pace
const ONE_WAY_RATIO = 0.08;
const ONE_WAY_MIN_BUYERS = 60;
const NEW_POOL_MINUTES = 90;
const THIN_LIQUIDITY_USD = 25_000;

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const count = (value) => (Number.isFinite(value) ? value.toLocaleString('en-US') : '0');
const windowOf = (map, keys) => Object.fromEntries(keys.map((key) => [key, num(map?.[key])]));
const txWindow = (raw) => ({ buys: raw?.buys ?? 0, sells: raw?.sells ?? 0, buyers: raw?.buyers ?? 0, sellers: raw?.sellers ?? 0 });

/** One trending pool as a flat row, or null when its base token is SOL or a stablecoin. */
export function poolView(pool, tokensById, now = Date.now()) {
  const a = pool.attributes ?? {};
  const token = tokensById.get(pool.relationships?.base_token?.data?.id) ?? {};
  if (!token.address || NOT_TOKENS.has(token.address) || !SOLANA_ADDRESS.test(a.address ?? '')) return null;
  const created = Date.parse(a.pool_created_at);
  return {
    pool: a.address,
    dex: pool.relationships?.dex?.data?.id ?? null,
    pair: a.name ?? null,
    mint: token.address,
    symbol: token.symbol ?? '?',
    name: token.name ?? token.symbol ?? '?',
    image: typeof token.image_url === 'string' && token.image_url.startsWith('https://') ? token.image_url : null,
    coinId: token.coingecko_coin_id ?? null,
    price: num(a.base_token_price_usd),
    ageMinutes: Number.isFinite(created) ? Math.max(0, Math.round((now - created) / 60_000)) : null,
    change: windowOf(a.price_change_percentage, ['m5', 'm15', 'h1', 'h24']),
    volume: windowOf(a.volume_usd, ['m5', 'm15', 'h1', 'h24']),
    tx: { m5: txWindow(a.transactions?.m5), m15: txWindow(a.transactions?.m15), h1: txWindow(a.transactions?.h1) },
    liquidity: num(a.reserve_in_usd),
    fdv: num(a.fdv_usd),
    url: `https://www.geckoterminal.com/solana/pools/${a.address}`,
  };
}

/** 5-minute volume against the hour's average 5-minute pace. */
export const accelerationOf = (row) => (row.volume.h1 > 0 ? row.volume.m5 / (row.volume.h1 / 12) : 0);

/** Where the move is: starting, running, cooling, dumping or quiet. */
export function phaseOf(row) {
  const { m5 = 0, m15 = 0, h1 = 0 } = row.change;
  if (m5 <= -5 || (m15 <= -8 && m5 < 0)) return 'dumping';
  if (m5 >= 3 && accelerationOf(row) >= ACCELERATING) return 'starting';
  if (h1 >= 15 && m5 < -1) return 'cooling';
  if (Math.abs(m15) >= 3 || Math.abs(h1) >= 10) return 'running';
  return 'quiet';
}

/** Warnings a trader should see before touching the pool. */
export function flagsOf(row) {
  const flags = [];
  const { buyers, sellers } = row.tx.h1;
  if (buyers >= ONE_WAY_MIN_BUYERS && sellers <= buyers * ONE_WAY_RATIO) {
    flags.push({ id: 'one-way', level: 'bad', text: `${count(buyers)} buyers but only ${count(sellers)} sellers in the last hour. When almost nobody sells, selling may be blocked (a honeypot).` });
  }
  if (row.ageMinutes !== null && row.ageMinutes < NEW_POOL_MINUTES) {
    flags.push({ id: 'new', level: 'warn', text: `Pool opened ${row.ageMinutes} min ago.` });
  }
  if (row.liquidity !== null && row.liquidity < THIN_LIQUIDITY_USD) {
    flags.push({ id: 'thin', level: 'warn', text: `Only $${Math.round(row.liquidity / 1000)}K of liquidity: small trades move the price.` });
  }
  return flags;
}

const pct = (value) => `${value > 0 ? '+' : ''}${(value ?? 0).toFixed(1)}%`;

/** One plain sentence on what the pool is doing right now. */
export function summaryOf(row) {
  const { buyers, sellers } = row.tx.m5;
  const pace = accelerationOf(row);
  return `${pct(row.change.m5)} in 5 min on ${pace.toFixed(1)}x the hour's trading pace. ${count(buyers)} buyers and ${count(sellers)} sellers in those 5 min.`;
}

function cloneFlags(rows) {
  const bySymbol = new Map();
  for (const row of rows) {
    const key = row.symbol.toUpperCase();
    bySymbol.set(key, (bySymbol.get(key) ?? 0) + 1);
  }
  return rows.map((row) => {
    const n = bySymbol.get(row.symbol.toUpperCase());
    if (n < 2) return row;
    const flag = { id: 'clone', level: 'warn', text: `${n} different tokens named ${row.symbol.toUpperCase()} are trending at once. Check the mint before buying.` };
    return { ...row, flags: [...row.flags, flag] };
  });
}

const PHASE_RANK = { starting: 0, dumping: 1, running: 2, cooling: 3, quiet: 4 };
const heat = (row) => Math.abs(row.change.m5 ?? 0) * Math.log10(10 + (row.volume.m5 ?? 0)) * Math.min(5, 0.5 + accelerationOf(row));

/** Merges trending-pool responses into ranked rows: one per token, hottest first. Pure. */
export function buildRadar(responses, addressBook, now = Date.now()) {
  const byAddress = new Map([...addressBook].map(([id, address]) => [address, id]));
  const byToken = new Map();
  for (const response of responses) {
    const tokensById = new Map((response.included ?? []).map((item) => [item.id, item.attributes]));
    for (const pool of response.data ?? []) {
      const view = poolView(pool, tokensById, now);
      if (!view) continue;
      const previous = byToken.get(view.mint);
      if (!previous || (view.volume.h1 ?? 0) > (previous.volume.h1 ?? 0)) byToken.set(view.mint, view);
    }
  }
  const rows = [...byToken.values()].map((row) => ({
    ...row,
    coinId: row.coinId ?? byAddress.get(row.mint) ?? null,
    phase: phaseOf(row),
    acceleration: accelerationOf(row),
    flags: flagsOf(row),
    summary: summaryOf(row),
    heat: heat(row),
  }));
  return cloneFlags(rows)
    .sort((a, b) => PHASE_RANK[a.phase] - PHASE_RANK[b.phase] || b.heat - a.heat)
    .slice(0, MAX_ROWS);
}

/** Live radar from CoinGecko's 5-minute and 1-hour trending Solana pools. */
export async function loadRadar(client = coingeckoClient()) {
  const [book, ...responses] = await Promise.all([
    solanaAddresses(client).catch(() => new Map()),
    ...DURATIONS.map((duration) => cgGet('/onchain/networks/solana/trending_pools', { duration, include: 'base_token', page: 1 }, client)),
  ]);
  return { generatedAt: new Date().toISOString(), source: 'CoinGecko on-chain trending pools (5m, 1h)', rows: buildRadar(responses, book) };
}
