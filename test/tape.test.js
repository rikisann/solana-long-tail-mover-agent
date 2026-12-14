import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTape, smartWallets, tradeView } from '../src/tape.js';

const MINT = 'MINTaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SOL = 'So11111111111111111111111111111111111111112';
const NOW = Date.parse('2026-12-14T07:10:00Z');

const trade = (i, { side = 'buy', usd = 100, wallet = `W${i}`, at = NOW - i * 20_000 } = {}) => ({
  id: `t${i}`,
  attributes: {
    tx_hash: `tx${i}`,
    tx_from_address: wallet,
    block_timestamp: new Date(at).toISOString(),
    pool_dex: 'pumpswap',
    kind: side, // pool-relative; the token addresses below are what decide the side
    from_token_address: side === 'buy' ? SOL : MINT,
    to_token_address: side === 'buy' ? MINT : SOL,
    price_from_in_usd: side === 'buy' ? '58' : '0.00002',
    price_to_in_usd: side === 'buy' ? '0.00002' : '58',
    volume_in_usd: String(usd),
  },
});

const traders = {
  data: {
    attributes: {
      traders: [
        { address: 'SMART1', realized_pnl_usd: '52000', unrealized_pnl_usd: '100', label: null },
        { address: 'SMART2', realized_pnl_usd: '8000', unrealized_pnl_usd: '0', label: 'Raydium LP' },
        { address: 'LOSER', realized_pnl_usd: '-900', unrealized_pnl_usd: '0', label: null },
      ],
    },
  },
};

test('tradeView reads the side from which token the wallet received', () => {
  const buy = tradeView(trade(1, { side: 'buy', usd: 250 }), MINT);
  assert.equal(buy.side, 'buy');
  assert.equal(buy.usd, 250);
  assert.equal(buy.price, 0.00002);
  assert.equal(buy.url, 'https://solscan.io/tx/tx1');
  assert.equal(tradeView(trade(2, { side: 'sell' }), MINT).side, 'sell');
  const other = trade(3);
  other.attributes.to_token_address = 'OTHER';
  other.attributes.from_token_address = SOL;
  assert.equal(tradeView(other, MINT), null);
});

test('smartWallets keeps profitable traders, ranked, without labelled pools', () => {
  const smart = smartWallets(traders);
  assert.deepEqual([...smart.keys()], ['SMART1']);
  assert.deepEqual(smart.get('SMART1'), { rank: 1, pnl: 52000 });
  assert.equal(smartWallets(null).size, 0);
});

test('buildTape marks smart and big trades and sums the last five minutes', () => {
  const raw = {
    data: [
      trade(1, { side: 'sell', usd: 4200, wallet: 'SMART1' }),
      trade(2, { side: 'buy', usd: 300 }),
      trade(3, { side: 'buy', usd: 100 }),
      trade(4, { side: 'buy', usd: 120 }),
      trade(5, { side: 'buy', usd: 6000 }),
      trade(30, { side: 'buy', usd: 9999, at: NOW - 30 * 60_000 }),
      // Typical small trades from earlier, outside the 5-minute window.
      ...Array.from({ length: 10 }, (_, k) => trade(40 + k, { usd: 80, at: NOW - (10 + k) * 60_000 })),
    ],
  };
  const tape = buildTape(raw, traders, MINT, NOW);
  assert.equal(tape.trades[0].smart.rank, 1);
  assert.equal(tape.trades[0].big, true);
  assert.equal(tape.trades[4].big, true);
  assert.equal(tape.trades[1].big, false);
  assert.deepEqual(tape.window, { minutes: 5, buyUsd: 6520, sellUsd: 4200, trades: 5, wallets: 5 });
  assert.equal(tape.smartFlow.sellUsd, 4200);
  assert.match(tape.headline, /The #1 most profitable wallet on this token sold \$4\.2K/);
});

test('buildTape headline falls back to net flow, and handles no trades', () => {
  const tape = buildTape({ data: [trade(1, { usd: 500 }), trade(2, { side: 'sell', usd: 200 })] }, null, MINT, NOW);
  assert.equal(tape.headline, 'Net buying of $300 in the last 5 min across 2 wallets.');
  assert.equal(tape.smartTracked, false);
  const empty = buildTape({ data: [] }, null, MINT, NOW);
  assert.equal(empty.trades.length, 0);
  assert.equal(empty.headline, 'No trades in the last 5 min.');
});

test('buildTape ignores small smart trades in the headline and shrinks a window the data does not cover', () => {
  const small = buildTape({ data: [trade(1, { usd: 28, wallet: 'SMART1' }), trade(2, { usd: 500 })] }, traders, MINT, NOW);
  assert.match(small.headline, /^Net buying/);
  const busy = { data: Array.from({ length: 300 }, (_, k) => trade(k, { usd: 10, at: NOW - k * 500 })) };
  const tape = buildTape(busy, null, MINT, NOW);
  assert.equal(tape.window.minutes, 2);
  assert.match(tape.headline, /in the last 2 min/);
});

test('buildTape warns when dust trades pad the counts', () => {
  const dusty = { data: Array.from({ length: 40 }, (_, k) => trade(k, { usd: k % 2 ? 0.2 : 50, at: NOW - k * 5_000 })) };
  assert.match(buildTape(dusty, null, MINT, NOW).warning, /^50% of the last 40 trades were under \$1/);
  const clean = { data: Array.from({ length: 40 }, (_, k) => trade(k, { usd: 50, at: NOW - k * 5_000 })) };
  assert.equal(buildTape(clean, null, MINT, NOW).warning, null);
});
