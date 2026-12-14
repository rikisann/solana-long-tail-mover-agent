import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerFor, causeLabel } from '../src/answer.js';

const token = {
  symbol: 'SNOW',
  change24h: 120,
  explanation: { title: 'SNOW jumped 120% while the market stayed flat', brief: 'brief', onchain: ['900 trades.', 'Thin liquidity.'] },
  catalyst: { kind: 'flow', confidence: 'none', verdict: 'Trading itself moved it.', timing: 'Sharpest leg at 20:30.', amplifiers: ['Top 10 hold 57%.'] },
  track: {
    key: 'up100:surge',
    label: 'up 100% or more in 24h',
    surge: 'surge',
    stats: { n: 47, median: -24.5, continued: 31.9, gaveBackHalf: 31.9 },
    baseline: { median: -0.4 },
  },
  risk: {
    level: 'caution',
    summary: '2 cautions',
    checks: [
      { label: 'Mint authority', status: 'ok', detail: 'Revoked' },
      { label: 'Top 10 holders', status: 'warn', detail: '57% of supply' },
      { label: 'DEX liquidity', status: 'warn', detail: '$108K' },
    ],
  },
};

test('why leads with the move and gives the verdict and timing', () => {
  const { lead, points } = answerFor(token, 'why');
  assert.equal(lead, 'SNOW jumped 120% while the market stayed flat.');
  assert.deepEqual(points, ['Trading itself moved it.', 'Sharpest leg at 20:30.', 'Top 10 hold 57%.']);
});

test('next reports the past-move median, and says so when there is no group', () => {
  assert.match(answerFor(token, 'next').lead, /up 100% or more in 24h on a volume surge, the median next 24h was -24\.5%, across 47/);
  assert.match(answerFor(token, 'next').points[0], /^32% kept rising; 32% gave back half/);
  const small = { ...token, change24h: 3, track: null };
  assert.match(answerFor(small, 'next').lead, /under the 20% threshold/);
});

test('risk lists only flagged checks plus the caveat', () => {
  const { lead, points } = answerFor(token, 'risk');
  assert.equal(lead, 'Some cautions for SNOW: 2 cautions.');
  assert.deepEqual(points, ['Top 10 holders: 57% of supply.', 'DEX liquidity: $108K.', 'Passing these checks does not make a token safe.']);
  assert.match(answerFor({ ...token, risk: null }, 'risk').lead, /No risk checks/);
});

test('onchain uses the DEX lines, or says there were none', () => {
  assert.deepEqual(answerFor(token, 'onchain'), { lead: '900 trades.', points: ['Thin liquidity.'] });
  assert.match(answerFor({ ...token, explanation: { title: 't' } }, 'onchain').lead, /no active Solana DEX pools/);
});

test('unknown intents fall back to why', () => {
  assert.equal(answerFor(token, 'weather').lead, answerFor(token, 'why').lead);
});

test('causeLabel names the driver, or nothing when no cause was found', () => {
  assert.equal(causeLabel(token.catalyst), 'Flow-driven');
  assert.equal(causeLabel({ kind: 'venue' }), 'Exchange-driven');
  assert.equal(causeLabel({ kind: 'news', confidence: 'strong' }), 'News-linked');
  assert.equal(causeLabel({ kind: 'unchecked', confidence: 'none' }), null);
  assert.equal(causeLabel(null), null);
});
