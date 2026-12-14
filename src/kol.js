import { SOLANA_ADDRESS } from './onchain.js';

// Known KOL wallets on a token, from MadeOnSol's tracked roster: who traded it,
// when relative to the move, what they sold after it, and (with an X key) what
// they posted. Facts only: the wording never says intent, because a wrong
// accusation names a real person.
//
// MadeOnSol's terms allow transient caching for up to 24 hours, never a stored
// dataset: the roster lives in a cache that expires daily and is never committed.

const MADEONSOL_API = 'https://madeonsol.com/api/v1';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_KOLS = 10;
const MAX_NAME = 40;
const ROSTER_PAGE = 500;
const ROSTER_MAX_PAGES = 6;
const SELLS_PAGE = 20; // the free tier's page size
// Free plan: 200 calls a day. Keep headroom.
const DAILY_CALL_CAP = 180;
const X_URL = /^https:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?$/;
const MIN = 60 * 1000;
const PAUSE_MS = 10 * MIN;
const DUST_SOL = 0.05;

const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const stamp = (value) => {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const clip = (text) => (typeof text === 'string' && text.trim() ? text.trim().slice(0, MAX_NAME) : null);
const handleOf = (url) => X_URL.exec(url ?? '')?.[1] ?? null;

/**
 * Roster pages from /kol/wallets as compact [wallet, {name, handle, followers}] pairs.
 * @returns {[string, {name: string|null, handle: string|null, followers: number|null}][]}
 */
export function rosterEntries(pages) {
  return list(pages)
    .flatMap((page) => list(page?.wallets))
    .filter((row) => SOLANA_ADDRESS.test(row?.wallet_address ?? ''))
    .map((row) => [
      row.wallet_address,
      { name: clip(row.name), handle: handleOf(row.twitter_url), followers: Number.isInteger(row.twitter_followers) ? row.twitter_followers : null },
    ]);
}

function statusOf(kol) {
  if (kol.sells === 0) return 'holding';
  // Tokens that arrived by transfer or airdrop: sold, but no tracked buy to compare against.
  if (kol.bought < DUST_SOL) return 'no-buy';
  return kol.sold >= kol.bought ? 'cashed-out' : 'trimmed';
}

/** Realized profit per wallet from CoinGecko top traders. */
function pnlByWallet(tradersResponse) {
  const traders = list(tradersResponse?.data?.attributes?.traders);
  return new Map(
    traders
      .filter((trader) => SOLANA_ADDRESS.test(trader?.address ?? '') && trader.realized_pnl_usd !== null && Number.isFinite(Number(trader.realized_pnl_usd)))
      .map((trader) => [trader.address, Number(trader.realized_pnl_usd)]),
  );
}

/** KOL sells from one page, compact and validated. */
function sellsOf(sellsResponse) {
  return list(sellsResponse?.trades)
    .map((trade) => ({ wallet: trade?.wallet, sol: num(trade?.sol_amount), at: stamp(trade?.traded_at), action: trade?.action }))
    .filter((trade) => trade.action === 'sell' && SOLANA_ADDRESS.test(trade.wallet ?? '') && trade.at)
    .map(({ wallet, sol, at }) => ({ wallet, sol, at }));
}

/**
 * From when the sells list is complete. The API pages newest first: with more pages
 * left, only sells after the oldest one returned are known.
 */
function sellsFromOf(sellsResponse, sells, since) {
  if (!sellsResponse) return null;
  if (sellsResponse.has_more !== true) return stamp(since);
  return sells.reduce((oldest, sell) => (oldest === null || sell.at < oldest ? sell.at : oldest), null);
}

/** One wallet's sells at or after the leg: count, SOL out, first and last time. */
function sellsAfterLeg(sells, wallet, leg) {
  const own = sells.filter((sell) => sell.wallet === wallet && Date.parse(sell.at) >= leg);
  if (own.length === 0) return null;
  const times = own.map((sell) => sell.at).sort();
  return { count: own.length, sol: own.reduce((total, sell) => total + sell.sol, 0), firstAt: times[0], lastAt: times[times.length - 1] };
}

/**
 * Per-token KOL totals, joined with the roster (names, X handles), recent KOL sells
 * (MadeOnSol) and realized profit (CoinGecko top traders). Sells stay a list: the
 * story places them against the exact leg.
 * @returns {{count: number, netSol: number, signal: string|null, sells: object[], sellsFrom: string|null, kols: object[]}}
 */
export function kolView({ tokenResponse = null, sellsResponse = null, roster = null, traders = null, sellsSince = null } = {}) {
  const pnl = pnlByWallet(traders);
  const sells = sellsOf(sellsResponse);
  const all = list(tokenResponse?.kols).filter((kol) => SOLANA_ADDRESS.test(kol?.wallet ?? ''));
  // Entry order across every KOL on the token, not just the rows shown.
  const order = all
    .map((kol) => ({ wallet: kol.wallet, at: Date.parse(kol.first_trade) }))
    .filter((entry) => Number.isFinite(entry.at))
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.wallet);
  const kols = all
    .map((kol) => {
      const known = roster?.get(kol.wallet) ?? null;
      const handle = known?.handle ?? null;
      const rank = order.indexOf(kol.wallet);
      const row = {
        wallet: kol.wallet,
        name: clip(kol.name) ?? known?.name ?? null,
        handle,
        followers: known?.followers ?? null,
        xUrl: handle ? `https://x.com/${handle}` : null,
        solscanUrl: `https://solscan.io/account/${kol.wallet}`,
        rank: rank >= 0 ? rank + 1 : null,
        firstTradeAt: stamp(kol.first_trade),
        lastTradeAt: stamp(kol.last_trade),
        bought: num(kol.total_bought),
        sold: num(kol.total_sold),
        buys: num(kol.buy_count),
        sells: num(kol.sell_count),
        pnlUsd: pnl.has(kol.wallet) ? pnl.get(kol.wallet) : null,
      };
      return { ...row, status: statusOf(row) };
    })
    .sort((a, b) => b.bought - a.bought)
    .slice(0, MAX_KOLS);
  const summary = tokenResponse?.summary ?? {};
  return {
    count: Number.isInteger(summary.kol_count) ? summary.kol_count : all.length,
    netSol: num(summary.net_flow_sol),
    signal: typeof summary.signal === 'string' ? summary.signal.slice(0, 30) : null,
    sells,
    sellsFrom: sellsFromOf(sellsResponse, sells, sellsSince),
    kols,
  };
}

const sol = (value) => `${Math.abs(value) < 10 ? Math.abs(value).toFixed(1) : Math.round(Math.abs(value)).toLocaleString('en-US')} SOL`;

export function span(ms) {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / MIN));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 6 * 60) {
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
  }
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}

const relativeTo = (at, leg) => {
  const ms = Date.parse(at ?? '');
  if (!Number.isFinite(ms) || !Number.isFinite(leg)) return null;
  if (Math.abs(ms - leg) < MIN) return 'at the leg';
  return `${span(ms - leg)} ${ms < leg ? 'before' : 'after'} the leg`;
};

function postsByHandle(posts) {
  const groups = new Map();
  for (const post of list(posts)) {
    const key = post?.handle?.toLowerCase();
    if (key) groups.set(key, [...(groups.get(key) ?? []), post]);
  }
  for (const [key, own] of groups) groups.set(key, [...own].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  return groups;
}

function storyRow(kol, { leg, hasLeg, sells, sellsCovered }, own) {
  const first = Date.parse(kol.firstTradeAt ?? '');
  const beforeLeg = hasLeg && Number.isFinite(first) && first < leg;
  // Sells after the leg are shown only when the list reaches back to the leg.
  const sellsAfter = sellsCovered ? sellsAfterLeg(sells, kol.wallet, leg) : null;
  const firstSell = Date.parse(sellsAfter?.firstAt ?? '');
  const postBeforeSell = own.some((post) => {
    const at = Date.parse(post.at);
    return at > first && at < firstSell;
  });
  return {
    ...kol,
    relative: hasLeg ? relativeTo(kol.firstTradeAt, leg) : null,
    beforeLeg,
    sellsAfter,
    posts: own.map((post) => ({ ...post, relative: hasLeg ? relativeTo(post.at, leg) : null })),
    sellWindow: sellsAfter ? { from: relativeTo(sellsAfter.firstAt, leg), to: relativeTo(sellsAfter.lastAt, leg) } : null,
    sequence: beforeLeg && Boolean(sellsAfter) && postBeforeSell,
  };
}

/**
 * Places each KOL against the sharpest leg: first trade, posts on X, sells after.
 * `sequence` marks the factual order "traded before the leg, posted, then sold after it".
 * @param {object} view from kolView
 * @param {string|null} legStart ISO time the sharpest leg began, if known
 * @param {string} symbol
 * @param {{handle: string, at: string, url: string, text: string}[]} posts KOL posts about the token
 */
export function kolStory(view, legStart, symbol, posts = []) {
  if (!view || view.count === 0 || view.kols.length === 0) {
    return { headline: `None of the tracked KOL wallets has traded ${symbol}.`, beforeLeg: null, sequences: 0, sellsCovered: false, rows: [] };
  }
  const leg = Date.parse(legStart ?? '');
  const hasLeg = Number.isFinite(leg);
  const sellsFrom = Date.parse(view.sellsFrom ?? '');
  const sellsCovered = hasLeg && Number.isFinite(sellsFrom) && sellsFrom <= leg;
  const context = { leg, hasLeg, sells: list(view.sells), sellsCovered };
  const byHandle = postsByHandle(posts);
  const rows = view.kols.map((kol) => storyRow(kol, context, kol.handle ? byHandle.get(kol.handle.toLowerCase()) ?? [] : []));
  const flow = view.netSol >= 0 ? `net buying of ${sol(view.netSol)}` : `net selling of ${sol(view.netSol)}`;
  const parts = [`${view.count} tracked KOL wallet${view.count === 1 ? '' : 's'} traded ${symbol}: ${flow}.`];
  const beforeLeg = hasLeg ? rows.filter((row) => row.beforeLeg).length : null;
  if (hasLeg) {
    // Counted over the rows shown, so the numbers in one sentence always agree.
    const scope = rows.length === view.count ? 'Of these' : `Of the ${rows.length} that put in the most SOL`;
    parts.push(`${scope}, ${beforeLeg === 0 ? 'none' : beforeLeg} first traded it before the sharpest leg.`);
  }
  const soldAfter = rows.filter((row) => row.sellsAfter).length;
  if (soldAfter > 0) parts.push(`${soldAfter} sold some after the leg.`);
  const posted = rows.filter((row) => row.posts.length > 0).length;
  if (posted > 0) parts.push(`${posted} posted about it on X in the window checked.`);
  const sequences = rows.filter((row) => row.sequence).length;
  if (sequences > 0) {
    parts.push(`${sequences} ${sequences === 1 ? 'wallet shows' : 'wallets show'} this order: traded before the leg, posted about it, then sold after the leg.`);
  }
  return { headline: parts.join(' '), beforeLeg, sequences, sellsCovered, rows };
}

// Per-instance guards behind the shared cache: only CoinGecko-listed mints are
// accepted, and each answer is shared across instances for 30 min.
let budget = { day: '', used: 0 };
let pausedUntil = 0;
function spendCall() {
  const day = new Date().toISOString().slice(0, 10);
  if (budget.day !== day) budget = { day, used: 0 };
  if (budget.used >= DAILY_CALL_CAP || Date.now() < pausedUntil) return false;
  budget = { ...budget, used: budget.used + 1 };
  return true;
}

const LIMITED = 'KOL data is temporarily unavailable: the API limit was reached. Try again later.';

export class KolError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function kolGet(path, key) {
  if (!spendCall()) throw new KolError(LIMITED, 503);
  const response = await fetch(`${MADEONSOL_API}${path}`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (response.status === 429) {
    // Stop retrying on every page view while the upstream limit lasts.
    pausedUntil = Date.now() + PAUSE_MS;
    throw new KolError(LIMITED, 503);
  }
  if (!response.ok) throw new KolError(`KOL data is unavailable right now (MadeOnSol HTTP ${response.status}).`, 502);
  return response.json();
}

export const kolKey = () => process.env.MADEONSOL_API_KEY ?? '';

/** The whole tracked roster (~1,300 wallets, 3 calls). Cache it for at most 24 h. */
export async function fetchRoster(key = kolKey()) {
  if (!key) return null;
  const pages = [];
  for (let page = 0; page < ROSTER_MAX_PAGES; page += 1) {
    const body = await kolGet(`/kol/wallets?limit=${ROSTER_PAGE}&offset=${page * ROSTER_PAGE}`, key);
    if (!body) break;
    pages.push(body);
    if (body.has_more !== true) break;
    if (page === ROSTER_MAX_PAGES - 1) console.error(`[kol] roster truncated at ${ROSTER_MAX_PAGES * ROSTER_PAGE} wallets`);
  }
  const entries = rosterEntries(pages);
  // Never cache an empty roster for a day: throw so the next request retries.
  if (entries.length === 0) throw new KolError('The KOL roster came back empty.', 502);
  return entries;
}

const SELLS_WINDOW_MS = 7 * 24 * 60 * MIN;

/**
 * Raw per-token KOL data: totals, and the newest page of KOL sells over a fixed
 * 7-day window. Nothing here depends on the caller, so one fetch serves everyone.
 */
export async function fetchKolToken(mint, key = kolKey(), now = Date.now()) {
  if (!SOLANA_ADDRESS.test(mint ?? '')) throw new KolError('mint must be a Solana address', 400);
  const tokenResponse = await kolGet(`/kol/tokens/${mint}`, key);
  // No KOL ever traded it: skip the second call.
  if (!tokenResponse) return { tokenResponse: null, sellsResponse: null, sellsSince: null };
  const sellsSince = new Date(now - SELLS_WINDOW_MS).toISOString();
  const query = new URLSearchParams({ action: 'sell', limit: String(SELLS_PAGE), since: sellsSince });
  const sellsResponse = await kolGet(`/kol/tokens/${mint}/trades?${query}`, key);
  return { tokenResponse, sellsResponse, sellsSince };
}
