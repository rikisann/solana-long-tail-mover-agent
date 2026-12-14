import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRadar, flagsOf, phaseOf, poolView, summaryOf } from '../src/radar.js';

const NOW = Date.parse('2026-12-14T04:00:00Z');

const tx = (buys, sells, buyers, sellers) => ({ buys, sells, buyers, sellers });
const rawPool = (over = {}) => ({
  id: 'solana_Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
  attributes: {
    address: 'Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
    name: 'SNOW / SOL',
    base_token_price_usd: '0.0002',
    pool_created_at: '2026-12-14T03:06:00Z',
    fdv_usd: '200000',
    market_cap_usd: null,
    reserve_in_usd: '143450',
    price_change_percentage: { m5: '6.48', m15: '21.2', m30: '20.9', h1: '21.0', h6: '393', h24: '393' },
    transactions: { m5: tx(413, 273, 160, 20), m15: tx(1891, 1231, 680, 20), h1: tx(4416, 1231, 2497, 20), h24: tx(24483, 10727, 2937, 31) },
    volume_usd: { m5: '301510', m15: '1364941', h1: '1364985', h24: '11839840' },
    ...over,
  },
  relationships: { base_token: { data: { id: 'solana_MINT1' } }, quote_token: { data: { id: 'solana_So11111111111111111111111111111111111111112' } }, dex: { data: { id: 'pumpswap' } } },
});
const tokens = new Map([['solana_MINT1', { address: 'MINT1', symbol: 'SNOW', name: 'Snow', image_url: 'https://assets.geckoterminal.com/x.png', coingecko_coin_id: null }]]);

test('poolView normalizes numbers, age and the base token', () => {
  const view = poolView(rawPool(), tokens, NOW);
  assert.equal(view.symbol, 'SNOW');
  assert.equal(view.mint, 'MINT1');
  assert.equal(view.dex, 'pumpswap');
  assert.equal(view.ageMinutes, 54);
  assert.equal(view.change.m5, 6.48);
  assert.equal(view.volume.m5, 301510);
  assert.equal(view.liquidity, 143450);
  assert.equal(view.coinId, null);
  assert.equal(view.url, 'https://www.geckoterminal.com/solana/pools/Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1');
});

test('poolView drops pools whose base token is SOL or a stablecoin', () => {
  const wsol = new Map([['solana_MINT1', { address: 'So11111111111111111111111111111111111111112', symbol: 'SOL' }]]);
  assert.equal(poolView(rawPool(), wsol, NOW), null);
});

test('phaseOf: starting needs a fresh 5-minute push on accelerating volume', () => {
  const base = { change: { m5: 4, m15: 6, h1: 8, h24: 10 }, volume: { m5: 30000, h1: 60000 } };
  assert.equal(phaseOf(base), 'starting');
  assert.equal(phaseOf({ ...base, volume: { m5: 5000, h1: 60000 } }), 'running');
  assert.equal(phaseOf({ ...base, change: { m5: -6, m15: -8, h1: -5 } }), 'dumping');
  assert.equal(phaseOf({ ...base, change: { m5: -1.5, m15: 2, h1: 30 } }), 'cooling');
  assert.equal(phaseOf({ ...base, change: { m5: 0.2, m15: 0.4, h1: 1 } }), 'quiet');
});

test('flagsOf catches one-way flow, fresh pools and thin liquidity', () => {
  const view = poolView(rawPool(), tokens, NOW);
  const ids = flagsOf(view).map((flag) => flag.id);
  assert.deepEqual(ids, ['one-way', 'new']);
  assert.match(flagsOf(view)[0].text, /2,497 buyers but only 20 sellers/);
  const thin = { ...view, liquidity: 9000, ageMinutes: 600, tx: { ...view.tx, h1: tx(10, 10, 10, 10) } };
  assert.deepEqual(flagsOf(thin).map((flag) => flag.id), ['thin']);
});

test('buildRadar ranks starting moves first and attaches CoinGecko ids from the address book', () => {
  const calm = rawPool({ address: 'Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2', price_change_percentage: { m5: '0.1', m15: '0.2', h1: '0.5', h24: '1' }, volume_usd: { m5: '100', m15: '300', h1: '1200', h24: '9000' } });
  const response = {
    data: [{ ...calm, id: 'solana_Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2', relationships: { ...calm.relationships, base_token: { data: { id: 'solana_MINT2' } } } }, rawPool()],
    included: [
      { id: 'solana_MINT1', type: 'token', attributes: { address: 'MINT1', symbol: 'SNOW', name: 'Snow', coingecko_coin_id: null } },
      { id: 'solana_MINT2', type: 'token', attributes: { address: 'MINT2', symbol: 'CALM', name: 'Calm', coingecko_coin_id: null } },
    ],
  };
  const book = new Map([['calm-coin', 'MINT2']]);
  const radar = buildRadar([response], book, NOW);
  assert.deepEqual(radar.map((row) => row.symbol), ['SNOW', 'CALM']);
  assert.equal(radar[1].coinId, 'calm-coin');
  assert.equal(radar[0].phase, 'starting');
});

test('buildRadar keeps one row per token, the most active pool', () => {
  const twin = rawPool({ address: 'Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3', volume_usd: { m5: '10', m15: '20', h1: '40', h24: '100' } });
  const response = { data: [{ ...twin, id: 'solana_Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3' }, rawPool()], included: [{ id: 'solana_MINT1', attributes: { address: 'MINT1', symbol: 'SNOW' } }] };
  const radar = buildRadar([response], new Map(), NOW);
  assert.equal(radar.length, 1);
  assert.equal(radar[0].pool, 'Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1');
});

test('buildRadar flags different mints trending under one symbol', () => {
  const clone = { ...rawPool({ address: 'Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9' }), id: 'solana_Poo1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9', relationships: { ...rawPool().relationships, base_token: { data: { id: 'solana_MINT9' } } } };
  const response = {
    data: [rawPool(), clone],
    included: [
      { id: 'solana_MINT1', attributes: { address: 'MINT1', symbol: 'SNOW' } },
      { id: 'solana_MINT9', attributes: { address: 'MINT9', symbol: 'snow' } },
    ],
  };
  const radar = buildRadar([response], new Map(), NOW);
  assert.equal(radar.length, 2);
  for (const row of radar) assert.match(row.flags.find((flag) => flag.id === 'clone').text, /2 different tokens named SNOW/);
});

test('summaryOf states the 5-minute move, its pace and the flow', () => {
  const row = { ...poolView(rawPool(), tokens, NOW) };
  assert.equal(summaryOf(row), '+6.5% in 5 min on 2.7x the hour\'s trading pace. 160 buyers and 20 sellers in those 5 min.');
});
