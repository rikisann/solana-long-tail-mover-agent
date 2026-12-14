import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coingeckoClient } from '../src/coingecko.js';
import { explainMove } from '../src/explain.js';
import { isExcluded, marketContext, rankMovers } from '../src/movers.js';
import { cached, parseIds } from '../server/api.js';
import { hasWatchMemo, parseWatchlist, watchMemo } from '../web/src/lib/memo.js';

const coin = (overrides) => ({
  id: 'token',
  symbol: 'tkn',
  name: 'Token',
  current_price: 1,
  price_change_percentage_24h: 10,
  total_volume: 5_000_000,
  market_cap: 50_000_000,
  high_24h: 1.05,
  low_24h: 0.9,
  ath: 4,
  ath_change_percentage: -75,
  ...overrides,
});

test('coingeckoClient uses the Pro API only when a key is set', () => {
  assert.equal(coingeckoClient('').tier, 'public');
  assert.deepEqual(coingeckoClient(undefined).headers, {});
  const pro = coingeckoClient(' k ');
  assert.equal(pro.base, 'https://pro-api.coingecko.com/api/v3');
  assert.equal(pro.headers['x-cg-pro-api-key'], 'k');
});

test('isExcluded drops stablecoins, wrapped majors and staked SOL', () => {
  assert.ok(isExcluded(coin({ id: 'usd-coin', symbol: 'usdc', name: 'USDC' })));
  assert.ok(isExcluded(coin({ id: 'wrapped-bitcoin', symbol: 'wbtc', name: 'Wrapped Bitcoin' })));
  assert.ok(isExcluded(coin({ id: 'jito-staked-sol', symbol: 'jitosol', name: 'Jito Staked SOL' })));
  assert.ok(isExcluded(coin({ id: 'solana', symbol: 'sol', name: 'Solana' })));
  assert.ok(!isExcluded(coin({ id: 'bonk', symbol: 'bonk', name: 'Bonk' })));
  assert.ok(!isExcluded(coin({ id: 'goldfish', symbol: 'gfish', name: 'Goldfish Fundamentals' })));
  assert.ok(!isExcluded(coin({ id: 'ethena', symbol: 'ena', name: 'Ethena' })));
});

test('rankMovers favours big moves with real volume', () => {
  const ranked = rankMovers([
    coin({ id: 'thin', price_change_percentage_24h: 40, total_volume: 100_000 }),
    coin({ id: 'liquid', price_change_percentage_24h: 12, total_volume: 80_000_000 }),
    coin({ id: 'small', price_change_percentage_24h: 12, total_volume: 600_000 }),
    coin({ id: 'dump', price_change_percentage_24h: -20, total_volume: 20_000_000 }),
    coin({ id: 'broken', price_change_percentage_24h: null }),
  ]);
  assert.deepEqual(
    ranked.map((r) => r.coin.id),
    ['dump', 'liquid', 'small'],
  );
});

test('marketContext reports SOL change and the ecosystem median', () => {
  const context = marketContext([
    coin({ id: 'solana', symbol: 'sol', name: 'Solana', price_change_percentage_24h: 2 }),
    coin({ id: 'a', price_change_percentage_24h: -4 }),
    coin({ id: 'b', price_change_percentage_24h: 1 }),
    coin({ id: 'c', price_change_percentage_24h: 6 }),
  ]);
  assert.equal(context.solChange24h, 2);
  assert.equal(context.medianChange24h, 1);
  assert.equal(context.sampleSize, 3);
});

test('explainMove separates token-specific moves from market moves', () => {
  const specific = explainMove(coin({ price_change_percentage_24h: 25 }), { solChange24h: 1, medianChange24h: 0.5 });
  assert.match(specific.headline, /^TKN \+25\.0% in 24h on \$5\.0M volume$/);
  assert.match(specific.brief, /token-specific/);
  const market = explainMove(coin({ price_change_percentage_24h: 3 }), { solChange24h: 2.5, medianChange24h: 2 });
  assert.match(market.brief, /moving with the broader market/);
});

test('explainMove reads turnover, range position and new highs', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  const fresh = coin({ current_price: 1.04, total_volume: 40_000_000, ath_date: '2026-12-13T02:00:00Z' });
  const { brief, watch } = explainMove(fresh, {}, { now });
  assert.match(brief, /80% of its \$50\.0M market cap: unusually heavy turnover/);
  assert.ok(watch.some((point) => /new all-time high/.test(point)));
  const nearOldHigh = coin({ high_24h: 3.99, ath_change_percentage: -5, ath_date: '2025-01-01T00:00:00Z' });
  const old = explainMove(nearOldHigh, {}, { now });
  assert.ok(!old.watch.some((point) => /new all-time high/.test(point)));
  assert.ok(old.watch.some((point) => /5% below its all-time high/.test(point)));
  const thin = explainMove(coin({ price_change_percentage_24h: -9, total_volume: 1_000_000, current_price: 0.91 }), {});
  assert.match(thin.brief, /light turnover/);
  assert.match(thin.brief, /no bounce yet/);
});

test('watch memos round-trip through signature history', () => {
  assert.equal(watchMemo('bonk'), 'longtail:watch:v1:bonk');
  assert.throws(() => watchMemo('Bad Id'));
  const entries = parseWatchlist([
    { signature: 's1', blockTime: 100, err: null, memo: '[23] longtail:watch:v1:bonk' },
    { signature: 's2', blockTime: 200, err: null, memo: '[22] longtail:watch:v1:jup' },
    { signature: 's3', blockTime: 300, err: null, memo: '[23] longtail:watch:v1:bonk' },
    { signature: 's4', blockTime: 400, err: { InstructionError: [] }, memo: '[22] longtail:watch:v1:wif' },
    { signature: 's5', blockTime: 500, err: null, memo: null },
    { signature: 's6', blockTime: 600, err: null, memo: '[5] hello' },
    { signature: 's7', blockTime: 700, err: null, memo: '[30] spam longtail:watch:v1:scam' },
    { signature: 's8', blockTime: 800, err: null, memo: '[2] hi; [22] longtail:watch:v1:jup' },
  ]);
  assert.deepEqual(entries, [
    { id: 'jup', signature: 's8', blockTime: 800 },
    { id: 'bonk', signature: 's3', blockTime: 300 },
  ]);
  assert.ok(hasWatchMemo({ err: null, memo: '[23] longtail:watch:v1:bonk' }));
  assert.ok(!hasWatchMemo({ err: null, memo: '[30] spam longtail:watch:v1:scam' }));
});

test('cached shares in-flight loads and retries after a failure', async () => {
  let calls = 0;
  const load = () => {
    calls += 1;
    return calls === 1 ? Promise.reject(new Error('boom')) : Promise.resolve(calls);
  };
  await assert.rejects(cached('k', load), /boom/);
  const [a, b] = await Promise.all([cached('k', load), cached('k', load)]);
  assert.equal(a, 2);
  assert.equal(b, 2);
  assert.equal(calls, 2);
});

test('parseIds validates and dedupes CoinGecko ids', () => {
  assert.deepEqual(parseIds('jup, bonk,bonk'), { ids: ['bonk', 'jup'] });
  assert.ok(parseIds('').error);
  assert.ok(parseIds('bonk;drop').error);
  assert.ok(parseIds(Array.from({ length: 51 }, (_, i) => `t${i}`).join(',')).error);
});
