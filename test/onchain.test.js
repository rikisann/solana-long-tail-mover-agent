import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explainOnchain, momentumSentence } from '../src/explain-flow.js';
import { explainMove, moveTitle } from '../src/explain.js';
import { formatPct, formatPrice } from '../src/format.js';
import { compactSparkline } from '../src/movers.js';
import { SOLANA_ADDRESS, summarizeDex } from '../src/onchain.js';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const pool = ({ base = MINT, buys, sells, vol24, vol6 = vol24 / 4, reserve, name = 'TKN / SOL', dex = 'raydium' }) => ({
  attributes: {
    name,
    address: '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9',
    reserve_in_usd: String(reserve),
    volume_usd: { h24: String(vol24), h6: String(vol6) },
    transactions: { h24: { buys, sells, buyers: buys / 2, sellers: sells / 2 } },
  },
  relationships: { base_token: { data: { id: `solana_${base}` } }, dex: { data: { id: dex } } },
});

test('summarizeDex keeps only pools where the token is the base asset', () => {
  const summary = summarizeDex(
    {
      data: [
        pool({ buys: 300, sells: 100, vol24: 60_000, reserve: 50_000, name: 'TKN / SOL', dex: 'meteora' }),
        pool({ buys: 100, sells: 100, vol24: 20_000, reserve: 30_000, name: 'TKN / USDC', dex: 'orca' }),
        pool({ base: 'OtherMint', buys: 999, sells: 999, vol24: 1e9, reserve: 1e9, name: 'SOL / TKN' }),
      ],
    },
    MINT,
  );
  assert.equal(summary.buys, 400);
  assert.equal(summary.sells, 200);
  assert.equal(summary.volume24h, 80_000);
  assert.equal(summary.liquidity, 80_000);
  assert.equal(summary.poolCount, 2);
  assert.equal(summary.topPool.name, 'TKN / SOL');
  assert.equal(summary.topPool.dex, 'Meteora');
  assert.equal(summary.topPool.volumeShare, 0.75);
  assert.equal(summarizeDex({ data: [] }, MINT), null);
});

const coin = (overrides) => ({
  symbol: 'tkn',
  name: 'Token',
  price_change_percentage_24h: 30,
  total_volume: 1_000_000,
  ...overrides,
});

const dex = (overrides) => ({
  buys: 3000,
  sells: 1000,
  volume24h: 900_000,
  volume6h: 200_000,
  liquidity: 400_000,
  topPool: { name: 'TKN / SOL', dex: 'Raydium', volumeShare: 0.8 },
  ...overrides,
});

test('explainOnchain reads trade flow and venue', () => {
  const [flow, venue] = explainOnchain(coin(), dex());
  assert.match(flow, /4,000 trades on Solana DEXs in 24h: 3,000 buys vs 1,000 sells, so buyers made most of the trades\./);
  assert.match(venue, /\$900\.0K traded on Solana DEXs, led by the TKN \/ SOL pool on Raydium \(80% of DEX volume\)/);
  const [sellerFlow] = explainOnchain(coin(), dex({ buys: 500, sells: 1500 }));
  assert.match(sellerFlow, /more sells than buys even as price rose, so fewer but larger buys may have driven the move/);
  assert.equal(explainOnchain(coin(), null), null);
});

test('explainOnchain flags centralized-exchange moves, recent bursts and thin liquidity', () => {
  const cex = explainOnchain(coin({ total_volume: 20_000_000 }), dex({ volume24h: 5_000 }));
  assert.ok(cex.some((line) => /most of this move traded elsewhere, likely on centralized exchanges/.test(line)));
  const burst = explainOnchain(coin(), dex({ volume6h: 700_000, liquidity: 100_000 }));
  assert.ok(burst.some((line) => /78% of the day's DEX volume came in the last 6 hours/.test(line)));
  assert.ok(burst.some((line) => /liquidity of \$100\.0K is thin/.test(line)));
});

test('on-chain claims are skipped when DEX volume is missing or zero', () => {
  const missing = explainOnchain(coin({ total_volume: 20_000_000 }), dex({ volume24h: null, volume6h: null }));
  assert.ok(!missing.some((line) => /centralized|traded on Solana DEXs|last 6 hours|thin/.test(line)));
  const zero = explainOnchain(coin(), dex({ volume24h: 0 }));
  assert.ok(!zero.some((line) => /\$0 traded/.test(line)));
  const noVolume = summarizeDex({ data: [{ ...pool({ buys: 1, sells: 1, vol24: 10, reserve: 10 }), attributes: { name: 'X', transactions: {} } }] }, MINT);
  assert.equal(noVolume.volume24h, null);
});

test('only valid base58 Solana addresses are accepted', () => {
  assert.ok(SOLANA_ADDRESS.test(MINT));
  assert.ok(!SOLANA_ADDRESS.test('../../coins/list?x='));
  assert.ok(!SOLANA_ADDRESS.test('0x1151cb3d861920e07a38e03eead12c32178567f6'));
});

test('momentumSentence reports the last hour and the week only when notable', () => {
  assert.equal(
    momentumSentence(coin({ price_change_percentage_1h_in_currency: 4, price_change_percentage_7d_in_currency: 80 })),
    'It is still moving (+4.0% in the last hour) and extends a +80.0% week.',
  );
  assert.equal(
    momentumSentence(coin({ price_change_percentage_1h_in_currency: -2, price_change_percentage_7d_in_currency: -40 })),
    'It has turned in the last hour (-2.0%) and cuts against a -40.0% week.',
  );
  assert.equal(momentumSentence(coin({ price_change_percentage_1h_in_currency: 0.4 })), '');
});

test('moveTitle states the move in one plain sentence', () => {
  assert.equal(moveTitle(coin({ price_change_percentage_24h: 47 }), { medianChange24h: 0.3 }), 'TKN jumped 47% while the market stayed flat');
  assert.equal(moveTitle(coin({ price_change_percentage_24h: -22 }), { medianChange24h: 4 }), 'TKN plunged 22% against the market');
  assert.equal(moveTitle(coin({ price_change_percentage_24h: 3.2 }), { medianChange24h: 2 }), 'TKN rose 3.2%, in step with the market');
  assert.equal(moveTitle(coin({ price_change_percentage_24h: -47 }), { medianChange24h: -10 }), 'TKN plunged 47%, well behind the market');
  assert.equal(moveTitle(coin({ price_change_percentage_24h: 30 }), { medianChange24h: 8 }), 'TKN jumped 30%, well ahead of the market');
});

test('explainMove handles a token with no 24h change', () => {
  const result = explainMove(coin({ price_change_percentage_24h: null }), { medianChange24h: 1 });
  assert.equal(result.title, 'TKN: no 24h price data yet');
  assert.ok(!/NaN/.test(JSON.stringify(result)));
});

test('formatting avoids scientific notation and signed zeros', () => {
  assert.equal(formatPrice(0.00000104), '$0.00000104');
  assert.equal(formatPrice(0.000442), '$0.000442');
  assert.equal(formatPrice(1.5), '$1.50');
  assert.equal(formatPrice(0), '$0');
  assert.equal(formatPct(0.04), '0.0%');
  assert.equal(formatPct(-3.21), '-3.2%');
});

test('compactSparkline downsamples and keeps the latest price', () => {
  const prices = Array.from({ length: 168 }, (_, i) => i + 1);
  const spark = compactSparkline(prices);
  assert.ok(spark.length <= 57);
  assert.equal(spark[0], 1);
  assert.equal(spark[spark.length - 1], 168);
  assert.equal(compactSparkline([1]), null);
  assert.equal(compactSparkline(undefined), null);
});
