import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coingeckoClient } from '../src/coingecko.js';
import { explainMove } from '../src/explain.js';
import { isExcluded, marketContext, rankMovers } from '../src/movers.js';
import { cached, parseIds } from '../server/api.js';
import { decodeBase58, isWatchlistTransaction } from '../server/memo-tx.js';
import { rpcUpstream, takeBudget, validateRpcBody } from '../server/rpc.js';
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

test('the RPC relay forwards only the calls the app needs', () => {
  const call = (method, params = []) => ({ jsonrpc: '2.0', id: 1, method, params });
  assert.ok(validateRpcBody(JSON.stringify(call('getLatestBlockhash'))).body);
  assert.ok(validateRpcBody(JSON.stringify([call('getTransaction'), call('getTransaction')])).body);
  assert.equal(validateRpcBody(JSON.stringify(call('requestAirdrop'))).error, 'Method not allowed');
  assert.equal(validateRpcBody(JSON.stringify([call('getTransaction'), call('getProgramAccounts')])).error, 'Method not allowed');
  assert.equal(validateRpcBody(JSON.stringify([])).error, 'Send 1 to 25 calls');
  assert.equal(validateRpcBody(JSON.stringify(Array(26).fill(call('getTransaction')))).error, 'Send 1 to 25 calls');
  assert.equal(validateRpcBody(JSON.stringify(call('getSignaturesForAddress', ['x', { limit: 5000 }]))).error, 'limit too large');
  const cleaned = validateRpcBody(JSON.stringify({ ...call('getBlockHeight'), extra: 'dropped' })).body;
  assert.deepEqual(Object.keys(cleaned).sort(), ['id', 'jsonrpc', 'method', 'params']);
  assert.equal(validateRpcBody('not json').error, 'Body must be JSON-RPC');
  assert.equal(rpcUpstream({}), 'https://api.mainnet-beta.solana.com');
  assert.equal(rpcUpstream({ SOLANA_RPC_URL: 'https://rpc.example' }), 'https://rpc.example');
});

// Builds a one-signer legacy transaction calling `program` with `data`.
function legacyTx(program, data) {
  const payer = Buffer.alloc(32, 7);
  const shortvec = (n) => Buffer.from([n]);
  const message = Buffer.concat([
    Buffer.from([1, 0, 1]),
    shortvec(2), payer, decodeBase58(program),
    Buffer.alloc(32, 9),
    shortvec(1), Buffer.from([1]), shortvec(1), Buffer.from([0]), shortvec(data.length), Buffer.from(data),
  ]);
  return Buffer.concat([shortvec(1), Buffer.alloc(64), message]);
}

test('the relay only broadcasts watchlist memo transactions', () => {
  const memo = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
  assert.ok(isWatchlistTransaction(legacyTx(memo, 'longtail:watch:v1:bonk')));
  assert.ok(!isWatchlistTransaction(legacyTx(memo, 'gm')));
  assert.ok(!isWatchlistTransaction(legacyTx('11111111111111111111111111111111', 'longtail:watch:v1:bonk')));
  assert.ok(!isWatchlistTransaction(Buffer.from([1, 2, 3])));
  const send = (tx) => validateRpcBody(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [tx.toString('base64'), { encoding: 'base64' }] }));
  assert.ok(send(legacyTx(memo, 'longtail:watch:v1:bonk')).body);
  assert.equal(send(legacyTx('11111111111111111111111111111111', 'x')).error, 'only watchlist memo transactions can be sent');
});

test('takeBudget limits calls per IP per minute', () => {
  const now = 1_000_000;
  assert.ok(takeBudget('1.2.3.4', 200, now));
  assert.ok(!takeBudget('1.2.3.4', 50, now + 1000));
  assert.ok(takeBudget('5.6.7.8', 50, now + 1000));
  assert.ok(takeBudget('1.2.3.4', 50, now + 61_000));
});
