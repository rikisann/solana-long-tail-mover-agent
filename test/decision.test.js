import assert from 'node:assert/strict';
import test from 'node:test';
import { impactFromQuotes } from '../src/jupiter.js';
import { riskChecks } from '../src/risk.js';
import { band, buildTable, featuresAt, findEvents, hourlySeries, matchTrack, medianInterval, summarize } from '../src/track/outcomes.js';

const HOUR = 3600;
const T0 = 1_700_000_000 - (1_700_000_000 % (6 * HOUR));

/** CoinGecko market_chart shape: ms timestamps, rolling 24h volume. */
function rows(prices, volume = () => 1_000_000) {
  return {
    prices: prices.map((close, i) => [(T0 + i * HOUR) * 1000 + 37_000, close]),
    total_volumes: prices.map((_, i) => [(T0 + i * HOUR) * 1000 + 37_000, volume(i)]),
  };
}

test('risk card: revoked authorities and deep liquidity give no flags', () => {
  const risk = riskChecks({
    profile: { mintAuthority: 'no', freezeAuthority: 'no', honeypot: 'no', top10Share: 0.2, devHolding: '0.0' },
    dex: { liquidity: 2_000_000, volume24h: 1_000_000 },
    impact: { pct: 0.2 },
  });
  assert.equal(risk.level, 'lower');
  assert.ok(risk.checks.every((check) => check.status === 'ok'));
});

test('risk card: active authorities, honeypot and thin liquidity are red flags', () => {
  const risk = riskChecks({
    profile: { mintAuthority: 'Abc123', freezeAuthority: 'Abc123', honeypot: 'yes', top10Share: 0.8, devHolding: '25' },
    dex: { liquidity: 20_000, volume24h: 2_000_000 },
    impact: { pct: 9 },
  });
  assert.equal(risk.level, 'high');
  assert.equal(risk.checks.filter((check) => check.status === 'bad').length, 4);
  // An active authority can sit with a multisig: a caution, not a verdict.
  assert.equal(risk.checks.find((check) => check.id === 'mint').status, 'warn');
  assert.match(risk.summary, /4 red flags, 3 cautions/);
});

test('risk card: never a clean badge without liquidity and price impact', () => {
  const risk = riskChecks({ profile: { mintAuthority: 'no', freezeAuthority: 'no', top10Share: 0.2, devHolding: '0' } });
  assert.equal(risk.level, 'unknown');
});

test('risk card: missing data is unknown, never ok', () => {
  const risk = riskChecks({});
  assert.ok(risk.checks.every((check) => check.status === 'unknown'));
  assert.ok(!risk.checks.some((check) => check.id === 'honeypot'), 'untested honeypot is left out');
  assert.equal(risk.level, 'unknown');
  assert.match(risk.summary, /6 unknown/);
});

test('risk card: busy-day churn is a caution, a shallow pool is a red flag', () => {
  const busy = riskChecks({ dex: { liquidity: 400_000, volume24h: 5_000_000 } }).checks.find((check) => check.id === 'liquidity');
  assert.equal(busy.status, 'warn');
  const shallow = riskChecks({ dex: { liquidity: 30_000, volume24h: 10_000 } }).checks.find((check) => check.id === 'liquidity');
  assert.equal(shallow.status, 'bad');
  const blocked = riskChecks({ impact: { pct: null, notTradable: true } }).checks.find((check) => check.id === 'impact');
  assert.equal(blocked.status, 'warn');
});

test('price impact compares a $1,000 fill with a $10 fill', () => {
  assert.equal(impactFromQuotes(1000, 100_000), 0);
  assert.equal(Math.round(impactFromQuotes(1000, 95_000)), 5);
  assert.equal(impactFromQuotes(0, 100), null);
});

test('hourly series snaps to the hour and forward-fills gaps', () => {
  const chart = {
    prices: [[T0 * 1000 + 5000, 1], [T0 * 1000 + 9000, 1.5], [(T0 + 3 * HOUR) * 1000, 2], [T0 * 1000, -1]],
    total_volumes: [[T0 * 1000, 5], [(T0 + 3 * HOUR) * 1000, 7]],
  };
  const series = hourlySeries(chart);
  assert.deepEqual(series.map((row) => row.close), [1.5, 1.5, 1.5, 2]);
  assert.deepEqual(series.map((row) => row.volume24h), [5, 5, 5, 7]);
  assert.deepEqual(hourlySeries(null), []);
});

test('events: no look-ahead, outcome is the next 24h, one per token per day', () => {
  // 8 flat days, then +60% over a day on 10x volume, then -20% the next day.
  const prices = [...Array(8 * 24).fill(1), ...Array.from({ length: 24 }, (_, i) => 1 + (0.6 * (i + 1)) / 24), ...Array(48).fill(1.28)];
  const series = hourlySeries(rows(prices, (i) => (i >= 192 ? 10_000_000 : 1_000_000)));
  const events = findEvents(series);
  assert.ok(events.length >= 1);
  const first = events[0];
  assert.equal(series.find((row) => row.ts === first.at).ts % (6 * HOUR), 0);
  const index = series.findIndex((row) => row.ts === first.at);
  assert.equal(first.change.toFixed(6), featuresAt(series, index).change.toFixed(6));
  // Next observation for the token is at least 24h later.
  for (let i = 1; i < events.length; i += 1) assert.ok(events[i].at - events[i - 1].at >= 24 * HOUR);
});

test('volume below $500K per day never counts as a move', () => {
  const prices = [...Array(8 * 24).fill(1), ...Array(24).fill(2), ...Array(30).fill(2)];
  assert.equal(findEvents(hourlySeries(rows(prices, () => 100))).length, 0);
});

test('bands, summaries and bucket fallback', () => {
  assert.equal(band(150), 'up100');
  assert.equal(band(-40), 'down35');
  assert.equal(band(10), null);
  const events = Array.from({ length: 40 }, (_, i) => ({ at: T0 + (i % 10) * 86400, token: `t${i % 7}`, change: 30, volumeRatio: i < 35 ? 5 : 1, next24: i < 30 ? -10 : 5, retrace: i < 20 ? 0.6 : 0.1 }));
  const stats = summarize(events);
  assert.equal(stats.n, 40);
  assert.equal(stats.tokens, 7);
  assert.equal(stats.median, -10);
  assert.equal(stats.continued, 25);
  assert.equal(stats.gaveBackHalf, 50);
  const table = buildTable(events);
  assert.equal(matchTrack(table, { change: 25, volumeRatio: 4 }).key, 'up20:surge');
  // Only 5 calm moves: falls back to the whole band.
  assert.equal(matchTrack(table, { change: 25, volumeRatio: 1 }).key, 'up20');
  assert.equal(matchTrack(table, { change: 25, volumeRatio: null }).key, 'up20');
  assert.equal(matchTrack(table, { change: -25, volumeRatio: 4 }), null);
});

test('median interval resamples whole days and is reproducible', () => {
  const events = Array.from({ length: 60 }, (_, i) => ({ at: T0 + (i % 20) * 86400, next24: (i % 20) - 10 }));
  const [lo, hi] = medianInterval(events);
  assert.ok(lo < -0.5 && hi > 0.5, 'spread days give an interval that spans zero');
  assert.deepEqual(medianInterval(events), [lo, hi]);
  assert.equal(medianInterval(events.slice(0, 3)), null);
});

test('CoinGecko links: coin, sector, exchanges and pool, with unsafe ids dropped', async () => {
  const { coingeckoLinks, builtFrom } = await import('../src/report.js');
  const links = coingeckoLinks(
    { id: 'tensor' },
    {
      dex: { topPool: { address: 'GKLev6UHeX1KSDCyo2bzyG6wqhByEzDBkmYTxEdmYJgB' } },
      catalyst: { refs: { sector: { id: 'solana-nft', name: 'Solana NFT' }, venues: [{ id: 'binance', name: 'Binance' }, { id: '../evil', name: 'Evil' }] } },
    },
  );
  assert.deepEqual(links.map((link) => link.url), [
    'https://www.coingecko.com/en/coins/tensor',
    'https://www.coingecko.com/en/coins/tensor/historical_data',
    'https://www.coingecko.com/en/categories/solana-nft',
    'https://www.coingecko.com/en/exchanges/binance',
    'https://www.geckoterminal.com/solana/pools/GKLev6UHeX1KSDCyo2bzyG6wqhByEzDBkmYTxEdmYJgB',
  ]);
  assert.deepEqual(coingeckoLinks({ id: 'a/b' }), []);
  assert.deepEqual(builtFrom({ catalyst: { timing: 'x', checked: ['CoinGecko news', 'exchange volume'] } }), ['Markets', '15-min OHLCV', 'News', 'Exchange tickers']);
});

test('shipped track record matches the current method and has intervals', async () => {
  const { default: data } = await import('../src/track/outcomes-data.js');
  assert.match(data.method, /market_chart/);
  assert.match(data.method, /\$500K/);
  for (const [key, stats] of Object.entries(data.table)) {
    if (stats.n >= 30) assert.ok(Array.isArray(stats.interval), `${key} has an interval`);
    assert.ok(stats.days > 0, `${key} counts days`);
  }
});
