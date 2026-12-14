import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickSector, topVenues } from '../src/catalyst/fetch.js';
import { linkCatalysts } from '../src/catalyst/link.js';
import { headlineDirection, mentionStrength } from '../src/catalyst/match.js';
import { moveTiming } from '../src/catalyst/timing.js';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const HOUR = 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();

// 15-min candles over the last 24h: flat at 1.0, then +60% in one hour at `breakAt`.
function candles(breakAt, { volume = 100, spikeVolume = 1000 } = {}) {
  const rows = [];
  let price = 1;
  for (let ts = NOW - 24 * HOUR + 15 * 60 * 1000; ts <= NOW; ts += 15 * 60 * 1000) {
    const inBreak = ts >= breakAt && ts < breakAt + HOUR;
    const open = price;
    if (inBreak) price *= 1.125;
    rows.push([ts / 1000, open, Math.max(open, price), Math.min(open, price), price, inBreak ? spikeVolume : volume]);
  }
  return rows.reverse(); // GeckoTerminal returns newest first
}

const coin = (overrides = {}) => ({ id: 'tok', symbol: 'tkn', name: 'Token Labs', price_change_percentage_24h: 60, market_cap: 1_000_000, total_volume: 2_000_000, ...overrides });

test('moveTiming finds the sharpest leg and its volume spike', () => {
  const breakAt = NOW - 6 * HOUR;
  const timing = moveTiming(candles(breakAt), 60, NOW);
  assert.equal(timing.start, iso(breakAt));
  assert.equal(timing.minutes, 60);
  assert.ok(timing.change > 55 && timing.change < 65);
  assert.equal(timing.volumeMultiple, 10);
  assert.equal(moveTiming(candles(breakAt), -20, NOW), null, 'no down leg in an up-only series');
  assert.equal(moveTiming([], 10, NOW), null);
});

test('mentionStrength needs the headline itself to name the token', () => {
  const tensor = { name: 'Tensor', symbol: 'tnsr' };
  assert.equal(mentionStrength('Coinbase to suspend BAL and TNSR trading', tensor), 'name');
  assert.equal(mentionStrength('Why $TNSR is up today', tensor), 'ticker');
  assert.equal(mentionStrength('Tensor Faces Significant Liquidation Risks', tensor), 'weak');
  assert.equal(mentionStrength('Google will send four TPUs into space', tensor), null);
  assert.equal(mentionStrength('TWO firms sign deal', { name: 'TwoStrangers', symbol: 'two' }), null, 'common-word tickers need the name');
  assert.equal(mentionStrength('Nietzschean Penguin lists on Bybit', { name: 'Nietzschean Penguin', symbol: 'penguin' }), 'name');
});

test('headlineDirection reads bullish and bearish headlines', () => {
  assert.equal(headlineDirection('Coinbase to suspend BAL and TNSR trading'), -1);
  assert.equal(headlineDirection('TNSR, PORTO and CITY leading gains'), 1);
  assert.equal(headlineDirection('Delisting notice for XYZ'), -1);
  assert.equal(headlineDirection('Pump.fun ecosystem weekly recap'), 0);
});

test('a matching headline before the spike is a strong catalyst; later ones are coverage', () => {
  const breakAt = NOW - 6 * HOUR;
  const timing = moveTiming(candles(breakAt), 60, NOW);
  const news = [
    { title: 'TKN surges after Binance listing', posted_at: iso(breakAt - 2 * HOUR), source_name: 'Desk', url: 'https://example.com/a' },
    { title: 'TKN rally continues', posted_at: iso(breakAt + 3 * HOUR), source_name: 'Wire', url: 'https://example.com/b' },
    { title: 'Bitcoin hits new high', posted_at: iso(breakAt - HOUR), source_name: 'Wire', url: 'https://example.com/c' },
  ];
  const result = linkCatalysts({ coin: coin(), timing, news, now: NOW });
  assert.equal(result.confidence, 'strong');
  assert.equal(result.kind, 'news');
  assert.match(result.verdict, /TKN surges after Binance listing.*2 h before the sharpest leg/);
  const roles = Object.fromEntries(result.timeline.map((entry) => [entry.label.slice(0, 12), entry.role]));
  assert.equal(roles['TKN surges a'], 'cause');
  assert.equal(roles['TKN rally co'], 'coverage');
  assert.ok(!result.timeline.some((entry) => entry.label.startsWith('Bitcoin')), 'unrelated news is dropped');
});

test('a headline pointing the other way never explains the move', () => {
  const breakAt = NOW - 6 * HOUR;
  const timing = moveTiming(candles(breakAt), 60, NOW);
  const news = [{ title: 'Exchange to delist TKN', posted_at: iso(breakAt - HOUR), source_name: 'Desk', url: 'https://example.com' }];
  const result = linkCatalysts({ coin: coin(), timing, news, now: NOW });
  assert.equal(result.confidence, 'none');
  assert.equal(result.kind, 'flow');
  assert.equal(result.timeline.find((entry) => entry.type === 'news').role, 'context');
});

test('a fresh pump.fun pool is a launch catalyst', () => {
  const breakAt = NOW - 6 * HOUR;
  const timing = moveTiming(candles(breakAt), 60, NOW);
  const dex = { address: 'AbcPump111111111111111111111111111111pump', buys: 10, sells: 5, pools: [{ name: 'TKN / SOL', dex: 'Pumpswap', createdAt: iso(breakAt - 3 * HOUR), volumeShare: 0.9 }] };
  const result = linkCatalysts({ coin: coin(), timing, dex, now: NOW });
  assert.equal(result.kind, 'launch');
  assert.equal(result.confidence, 'strong');
  assert.match(result.verdict, /TKN \/ SOL pool on Pumpswap opened 3 h before the sharpest leg, consistent with a pump.fun token graduating/);
});

test('sector moves count only when the token is a small part of the sector', () => {
  const small = linkCatalysts({ coin: coin({ price_change_percentage_24h: 30 }), sector: { name: 'Christmas Themed', change: 20, marketCap: 50_000_000 }, now: NOW });
  assert.equal(small.kind, 'sector');
  assert.equal(small.confidence, 'possible', 'a sector tailwind is never strong evidence');
  const dominant = linkCatalysts({ coin: coin({ price_change_percentage_24h: 30 }), sector: { name: 'Tiny', change: 20, marketCap: 2_000_000 }, now: NOW });
  assert.notEqual(dominant.kind, 'sector');
});

test('with no catalyst, CEX-driven moves name the exchanges', () => {
  const venues = topVenues({ tickers: [
    { market: { name: 'WEEX' }, converted_volume: { usd: 700 } },
    { market: { name: 'Binance' }, converted_volume: { usd: 200 } },
    { market: { name: 'Binance' }, converted_volume: { usd: 100 } },
    { market: { name: 'Ghost' }, converted_volume: { usd: 9999 }, is_anomaly: true },
  ] });
  assert.deepEqual(venues.map((venue) => [venue.name, venue.share]), [['WEEX', 0.7], ['Binance', 0.3]]);
  const result = linkCatalysts({ coin: coin({ price_change_percentage_24h: -15 }), venues, now: NOW });
  assert.equal(result.kind, 'venue');
  assert.match(result.verdict, /WEEX \(70%\) and Binance \(30%\)/);
});

test('pickSector prefers the most specific tracked sector and skips chain buckets', () => {
  const index = new Map([
    ['solana ecosystem', { name: 'Solana Ecosystem', change: 3, marketCap: 1e11 }],
    ['meme', { name: 'Meme', change: 2, marketCap: 5e10 }],
    ['christmas themed', { name: 'Christmas Themed', change: 41, marketCap: 3e7 }],
  ]);
  assert.equal(pickSector(['Solana Ecosystem', 'Meme', 'Christmas Themed', 'Unknown'], index).name, 'Christmas Themed');
  assert.equal(pickSector(['Solana Ecosystem'], index), null);
});

test('a launchpad graduation just before the move is a strong launch catalyst', () => {
  const breakAt = NOW - 6 * HOUR;
  const timing = moveTiming(candles(breakAt), 60, NOW);
  const result = linkCatalysts({ coin: coin(), timing, profile: { graduatedAt: iso(breakAt - HOUR), top10Share: 0.58, holders: 8509 }, now: NOW });
  assert.equal(result.kind, 'launch');
  assert.equal(result.confidence, 'strong');
  assert.match(result.verdict, /graduated .* 1 h before the sharpest leg/);
  assert.match(result.amplifiers[0], /top 10 wallets of 8,509 holders hold 58%, counting pools and treasury wallets/);
  assert.equal(result.timeline[0].label, 'Graduates from launchpad to an open DEX pool');
});

test('tokenProfile reads holders and graduation from token info', async () => {
  const { tokenProfile } = await import('../src/catalyst/fetch.js');
  const profile = tokenProfile({ data: { attributes: { holders: { count: 8509, distribution_percentage: { top_10: '57.88' } }, launchpad_details: { completed: true, completed_at: '2025-12-18T17:58:34.000Z' }, mint_authority: 'no', freeze_authority: 'no', is_honeypot: 'unknown', developer_holding_percentage: '0.0', twitter_handle: 'tkn', telegram_handle: null, websites: ['https://tkn.fun', 7], description: 'A token.' } } });
  assert.deepEqual(profile, { holders: 8509, top10Share: 0.5788, graduatedAt: '2025-12-18T17:58:34.000Z', mintAuthority: 'no', freezeAuthority: 'no', honeypot: 'unknown', devHolding: '0.0', twitter: 'tkn', telegram: null, websites: ['https://tkn.fun'], description: 'A token.' });
  assert.equal(tokenProfile({}), null);
});

test('review fixes: no overclaiming on edge cases', () => {
  const breakAt = NOW - 6 * HOUR;
  const timing = moveTiming(candles(breakAt), 60, NOW);
  // "hackathon" is not a hack; negated headlines carry no direction.
  assert.equal(headlineDirection('TKN wins Colosseum hackathon'), 0);
  assert.equal(headlineDirection('Team denies TKN exploit rumor'), 0);
  // A story 8h before the leg is only a possible cause, even with a spike.
  const early = linkCatalysts({ coin: coin(), timing, news: [{ title: 'TKN surges on listing news', posted_at: iso(breakAt - 8 * HOUR), source_name: 'Desk', url: 'https://example.com/e' }], now: NOW });
  assert.equal(early.confidence, 'possible');
  assert.equal(early.timeline.find((entry) => entry.type === 'news').role, 'cause');
  // A fresh pool never explains a drop.
  const dex = { address: 'x', pools: [{ name: 'TKN / SOL', dex: 'Raydium', createdAt: iso(breakAt - HOUR), volumeShare: 1 }] };
  assert.notEqual(linkCatalysts({ coin: coin({ price_change_percentage_24h: -40 }), dex, now: NOW }).kind, 'launch');
  // Failed news + insights must not read as "no published catalyst".
  const unchecked = linkCatalysts({ coin: coin(), timing, unavailable: ['news', 'insights'], now: NOW });
  assert.equal(unchecked.kind, 'unchecked');
  assert.match(unchecked.verdict, /could not be checked/);
  assert.ok(!unchecked.checked.includes('CoinGecko news'));
  // Null items and junk do not crash the linker.
  assert.doesNotThrow(() => linkCatalysts({ coin: coin(), news: [null, 7, { title: null }], insights: null, now: NOW }));
  // A tiny leg on a big day is noise, not the move.
  assert.equal(moveTiming(candles(breakAt), 900, NOW), null);
});
