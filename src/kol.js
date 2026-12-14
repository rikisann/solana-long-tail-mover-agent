import { SOLANA_ADDRESS } from './onchain.js';

// Known KOL wallets on a token, from MadeOnSol's tracked roster: who got in,
// when relative to the move, and what they have done since. Facts only: the
// wording never says intent, because a wrong accusation names a real person.

const MADEONSOL_API = 'https://madeonsol.com/api/v1';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_KOLS = 10;
const MAX_NAME = 40;
// Free plan: 200 calls a day. Keep headroom; each token costs 2 calls.
const DAILY_CALL_CAP = 180;
const X_URL = /^https:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?$/;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const stamp = (value) => {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const clip = (text) => (typeof text === 'string' && text.trim() ? text.trim().slice(0, MAX_NAME) : null);

const DUST_SOL = 0.05;

function statusOf(kol) {
  if (kol.sells === 0) return 'holding';
  // Tokens that arrived by transfer or airdrop: sold, but no tracked buy to compare against.
  if (kol.bought < DUST_SOL) return 'no-buy';
  return kol.sold >= kol.bought ? 'cashed-out' : 'trimmed';
}

/**
 * Per-token KOL totals merged with the order they first bought in.
 * @returns {{count: number, netSol: number, signal: string|null, kols: object[]}}
 */
export function kolView(tokenResponse, entryResponse) {
  const entries = new Map(list(entryResponse?.entries).filter((entry) => SOLANA_ADDRESS.test(entry?.wallet ?? '')).map((entry) => [entry.wallet, entry]));
  const kols = list(tokenResponse?.kols)
    .filter((kol) => SOLANA_ADDRESS.test(kol?.wallet ?? ''))
    .map((kol) => {
      const entry = entries.get(kol.wallet);
      const handle = X_URL.exec(entry?.kol_twitter ?? '')?.[1] ?? null;
      const row = {
        wallet: kol.wallet,
        name: clip(kol.name) ?? clip(entry?.kol_name),
        handle,
        xUrl: handle ? `https://x.com/${handle}` : null,
        solscanUrl: `https://solscan.io/account/${kol.wallet}`,
        rank: Number.isInteger(entry?.rank) ? entry.rank : null,
        firstBuyAt: stamp(entry?.first_buy_at) ?? stamp(kol.first_trade),
        lastTradeAt: stamp(kol.last_trade),
        bought: num(kol.total_bought),
        sold: num(kol.total_sold),
        buys: num(kol.buy_count),
        sells: num(kol.sell_count),
      };
      return { ...row, status: statusOf(row) };
    })
    .sort((a, b) => b.bought - a.bought)
    .slice(0, MAX_KOLS);
  const summary = tokenResponse?.summary ?? {};
  return {
    count: Number.isInteger(summary.kol_count) ? summary.kol_count : kols.length,
    netSol: num(summary.net_flow_sol),
    signal: typeof summary.signal === 'string' ? summary.signal.slice(0, 30) : null,
    kols,
  };
}

const sol = (value) => `${Math.abs(value) < 10 ? Math.abs(value).toFixed(1) : Math.round(Math.abs(value)).toLocaleString('en-US')} SOL`;

function span(ms) {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / MIN));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 6 * 60) {
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
  }
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}

/**
 * Places each KOL against the sharpest leg of the move, and writes a one-line summary.
 * @param {{count: number, netSol: number, kols: object[]}} view
 * @param {string|null} legStart ISO time the sharpest leg began, if known
 */
export function kolStory(view, legStart, symbol) {
  if (!view || view.count === 0 || view.kols.length === 0) {
    return { headline: `None of the tracked KOL wallets has traded ${symbol}.`, beforeLeg: null, rows: [] };
  }
  const leg = Date.parse(legStart ?? '');
  const hasLeg = Number.isFinite(leg);
  const rows = view.kols.map((kol) => {
    const first = Date.parse(kol.firstBuyAt ?? '');
    if (!hasLeg || !Number.isFinite(first)) return { ...kol, relative: null, beforeLeg: false };
    const before = first < leg;
    return { ...kol, relative: `${span(first - leg)} ${before ? 'before' : 'after'} the leg`, beforeLeg: before };
  });
  const flow = view.netSol >= 0 ? `net buying of ${sol(view.netSol)}` : `net selling of ${sol(view.netSol)}`;
  const parts = [`${view.count} tracked KOL wallet${view.count === 1 ? '' : 's'} traded ${symbol}: ${flow}.`];
  if (!hasLeg) return { headline: parts[0], beforeLeg: null, rows };
  // Counted over the rows shown, so the numbers in one sentence always agree.
  const beforeLeg = rows.filter((row) => row.beforeLeg).length;
  const scope = rows.length === view.count ? 'Of these' : `Of the ${rows.length} that put in the most SOL`;
  parts.push(`${scope}, ${beforeLeg === 0 ? 'none' : beforeLeg} first bought before the sharpest leg.`);
  return { headline: parts.join(' '), beforeLeg, rows };
}

// Per-instance guards. The real protection is upstream of these: only CoinGecko-listed
// mints are accepted, and the edge cache shares each answer across instances for 30 min.
const PAUSE_MS = 10 * MIN;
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

/** KOL totals and entry order for one mint. Needs MADEONSOL_API_KEY. */
export async function fetchKols(mint, key = process.env.MADEONSOL_API_KEY) {
  // Not an error: the panel is optional and hides itself.
  if (!key) return { mint, configured: false };
  if (!SOLANA_ADDRESS.test(mint ?? '')) throw new KolError('mint must be a Solana address', 400);
  const tokens = await kolGet(`/kol/tokens/${mint}`, key);
  // No KOL ever traded it: skip the second call.
  const entries = tokens ? await kolGet(`/kol/tokens/${mint}/entry-order?limit=50`, key) : null;
  return { mint, configured: true, generatedAt: new Date().toISOString(), ...kolView(tokens, entries) };
}
