import { cgGet, coingeckoClient } from './coingecko.js';
import { formatUsd } from './format.js';

// Live tape: the latest on-chain trades of a token, with the wallets that have
// made the most money on it highlighted. From CoinGecko on-chain token trades
// and top traders.

const MAX_TRADES = 40;
const WINDOW_MINUTES = 5;
const SMART_LIMIT = 10;
const BIG_TRADE_MIN_USD = 1_000;
const BIG_TRADE_MEDIAN_MULTIPLE = 8;
const SMART_HEADLINE_MIN_USD = 250;
const DUST_USD = 1;
const DUST_SHARE_WARNING = 0.3;
const DUST_MIN_TRADES = 20;

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** One trade from this token's side, or null when the token is neither leg. */
export function tradeView(raw, mint) {
  const a = raw.attributes ?? {};
  const side = a.to_token_address === mint ? 'buy' : a.from_token_address === mint ? 'sell' : null;
  if (!side || !Number.isFinite(Date.parse(a.block_timestamp))) return null;
  return {
    id: raw.id,
    side,
    usd: num(a.volume_in_usd),
    price: num(side === 'buy' ? a.price_to_in_usd : a.price_from_in_usd),
    wallet: a.tx_from_address ?? null,
    at: a.block_timestamp ?? null,
    dex: a.pool_dex ?? null,
    url: a.tx_hash ? `https://solscan.io/tx/${a.tx_hash}` : null,
  };
}

/** Wallets with the highest realized profit on this token, ranked. Labelled wallets (pools, exchanges) are left out. */
export function smartWallets(response) {
  const traders = response?.data?.attributes?.traders ?? [];
  const ranked = traders
    .filter((trader) => trader.address && !trader.label && num(trader.realized_pnl_usd) > 0)
    .sort((x, y) => num(y.realized_pnl_usd) - num(x.realized_pnl_usd))
    .slice(0, SMART_LIMIT);
  return new Map(ranked.map((trader, index) => [trader.address, { rank: index + 1, pnl: num(trader.realized_pnl_usd) }]));
}

const median = (values) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.floor(sorted.length / 2)];
};

const ordinal = (rank) => `#${rank}`;

function headlineOf(window, smartTrade) {
  if (smartTrade) {
    const verb = smartTrade.side === 'buy' ? 'bought' : 'sold';
    return `The ${ordinal(smartTrade.smart.rank)} most profitable wallet on this token ${verb} ${formatUsd(smartTrade.usd)} in the last ${window.minutes} min.`;
  }
  if (window.trades === 0) return `No trades in the last ${window.minutes} min.`;
  const net = window.buyUsd - window.sellUsd;
  const direction = net >= 0 ? 'buying' : 'selling';
  return `Net ${direction} of ${formatUsd(Math.abs(net))} in the last ${window.minutes} min across ${window.wallets} wallet${window.wallets === 1 ? '' : 's'}.`;
}

/** Latest trades with smart-money and big-trade marks, plus a 5-minute flow summary. Pure. */
/** "Tracked KOLs in the last 5 min: @a bought $1.2K, @b sold $800." Null when none traded. */
function kolLineOf(recent, minutes) {
  const byKol = new Map();
  for (const trade of recent.filter((t) => t.kol)) {
    const key = `${trade.kol.label}|${trade.side}`;
    byKol.set(key, { label: trade.kol.label, side: trade.side, usd: (byKol.get(key)?.usd ?? 0) + trade.usd });
  }
  if (byKol.size === 0) return null;
  const parts = [...byKol.values()]
    .sort((a, b) => b.usd - a.usd)
    .slice(0, 3)
    .map((entry) => `${entry.label} ${entry.side === 'buy' ? 'bought' : 'sold'} ${formatUsd(entry.usd)}`);
  return `Tracked KOLs in the last ${minutes} min: ${parts.join(', ')}.`;
}

/** Roster entry → the short label shown on the tape. */
const kolMark = (known) => (known ? { label: known.handle ? `@${known.handle}` : known.name ?? 'KOL', name: known.name ?? null } : null);

/**
 * @param {Map<string, {name: string|null, handle: string|null}>|null} kols tracked KOL roster, if available
 */
export function buildTape(tradesResponse, tradersResponse, mint, now = Date.now(), kols = null) {
  const smart = smartWallets(tradersResponse);
  const all = (tradesResponse?.data ?? [])
    .map((raw) => tradeView(raw, mint))
    .filter(Boolean)
    .map((trade) => ({ ...trade, kol: kolMark(kols?.get(trade.wallet)) }));
  const typical = median(all.map((trade) => trade.usd));
  const bigAt = Math.max(BIG_TRADE_MIN_USD, typical * BIG_TRADE_MEDIAN_MULTIPLE);
  const trades = all
    .sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
    .slice(0, MAX_TRADES)
    .map((trade) => ({ ...trade, smart: smart.get(trade.wallet) ?? null, big: trade.usd >= bigAt }));

  // CoinGecko returns the latest 300 trades: on a busy token they may cover less than
  // 5 minutes, so the window shrinks to what the data actually spans.
  const oldest = Math.min(...all.map((trade) => Date.parse(trade.at)));
  const covered = all.length >= 300 && now - oldest < WINDOW_MINUTES * 60_000;
  const minutes = covered ? Math.max(1, Math.floor((now - oldest) / 60_000)) : WINDOW_MINUTES;
  const since = now - minutes * 60_000;
  const recent = all.filter((trade) => Date.parse(trade.at) >= since);
  const sum = (list, side) => Math.round(list.filter((trade) => trade.side === side).reduce((total, trade) => total + trade.usd, 0));
  const window = {
    minutes,
    buyUsd: sum(recent, 'buy'),
    sellUsd: sum(recent, 'sell'),
    trades: recent.length,
    wallets: new Set(recent.map((trade) => trade.wallet).filter(Boolean)).size,
  };
  const dust = recent.filter((trade) => trade.usd < DUST_USD).length;
  const dustShare = recent.length ? dust / recent.length : 0;
  const warning =
    recent.length >= DUST_MIN_TRADES && dustShare >= DUST_SHARE_WARNING
      ? `${Math.round(dustShare * 100)}% of the last ${recent.length} trades were under $1. Bots often pad trade and wallet counts like this to reach trending lists, so real demand is thinner than it looks.`
      : null;
  const smartRecent = recent.filter((trade) => smart.has(trade.wallet));
  const smartFlow = { buyUsd: sum(smartRecent, 'buy'), sellUsd: sum(smartRecent, 'sell'), trades: smartRecent.length };
  const smartTrade =
    smartRecent.filter((trade) => trade.usd >= SMART_HEADLINE_MIN_USD).sort((x, y) => y.usd - x.usd).map((trade) => ({ ...trade, smart: smart.get(trade.wallet) }))[0] ?? null;

  return {
    trades,
    window,
    smartFlow,
    smartTracked: smart.size > 0,
    warning,
    kolTracked: Boolean(kols),
    kolLine: kolLineOf(recent, minutes),
    headline: headlineOf(window, smartTrade),
  };
}

/** Fetches trades (fast-changing) and top traders (slow-changing) separately so each can be cached on its own clock. */
export const fetchTrades = (mint, client = coingeckoClient()) => cgGet(`/onchain/networks/solana/tokens/${mint}/trades`, {}, client);

export const fetchTopTraders = (mint, client = coingeckoClient()) =>
  cgGet(`/onchain/networks/solana/tokens/${mint}/top_traders`, { traders: 50, sort: 'realized_pnl_usd_desc', include_address_label: 'true' }, client)
    // Only tokens created after Sep 2023 are covered (404 otherwise): those get the tape without smart-money marks.
    // Any other error is thrown, so it is not cached as "not covered".
    .catch((error) => {
      if (/HTTP (404|422)/.test(error.message)) return null;
      throw error;
    });
