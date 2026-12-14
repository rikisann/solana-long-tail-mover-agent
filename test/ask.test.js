import assert from 'node:assert/strict';
import { test } from 'node:test';
import { intentOf, parseQuestion, pickSolanaCoin, resolveToken } from '../src/ask.js';

test('intentOf routes risk, next, on-chain and why questions', () => {
  assert.equal(intentOf('Is WIF safe to buy?'), 'risk');
  assert.equal(intentOf('could BONK be a rug'), 'risk');
  assert.equal(intentOf('what usually happens next for JUP'), 'next');
  assert.equal(intentOf('who is buying POPCAT'), 'onchain');
  assert.equal(intentOf('why did BONK move today'), 'why');
  assert.equal(intentOf('bonk'), 'why');
});

test('parseQuestion pulls the token out of a question', () => {
  assert.deepEqual(parseQuestion('Why did $BONK pump today?'), { intent: 'why', term: 'bonk' });
  assert.deepEqual(parseQuestion('is dogwifhat safe'), { intent: 'risk', term: 'dogwifhat' });
  assert.deepEqual(parseQuestion('What happened to Jupiter?'), { intent: 'why', term: 'jupiter' });
});

test('parseQuestion prefers a mint address when one is pasted', () => {
  const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  assert.deepEqual(parseQuestion(`why did ${mint} move`), { intent: 'why', address: mint });
});

test('parseQuestion rejects empty, token-less and oversized input', () => {
  assert.ok(parseQuestion('').error);
  assert.ok(parseQuestion(42).error);
  assert.ok(parseQuestion('why did it move today?').error);
  assert.ok(parseQuestion('x'.repeat(500)).error);
});

const book = new Map([
  ['bonk', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
  ['dogwifcoin', 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'],
]);

test('pickSolanaCoin keeps Solana coins and prefers an exact symbol match', () => {
  const coins = [
    { id: 'bonk-eth', symbol: 'BONK', name: 'Bonk (ETH)' },
    { id: 'dogwifcoin', symbol: 'WIF', name: 'dogwifhat' },
    { id: 'bonk', symbol: 'BONK', name: 'Bonk' },
  ];
  const { coin, others } = pickSolanaCoin(coins, book, 'bonk');
  assert.equal(coin.id, 'bonk');
  assert.deepEqual(others.map((c) => c.id), ['dogwifcoin']);
});

test('pickSolanaCoin falls back to the best-ranked Solana coin', () => {
  const coins = [{ id: 'bonk-eth', symbol: 'BONK' }, { id: 'dogwifcoin', symbol: 'WIF', name: 'dogwifhat' }];
  assert.equal(pickSolanaCoin(coins, book, 'dog').coin.id, 'dogwifcoin');
  assert.equal(pickSolanaCoin([{ id: 'bonk-eth', symbol: 'BONK' }], book, 'bonk').coin, null);
});

test('resolveToken maps a mint back to its CoinGecko id without a search', async () => {
  const fetches = [];
  const deps = { addresses: async () => book, search: async (term) => (fetches.push(term), { coins: [] }) };
  assert.deepEqual(await resolveToken({ address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' }, deps), { id: 'bonk', others: [] });
  assert.equal(fetches.length, 0);
  assert.match((await resolveToken({ address: 'So11111111111111111111111111111111111111112' }, deps)).error, /not listed on CoinGecko/);
});

test('resolveToken explains when a match exists but is not on Solana', async () => {
  const deps = { addresses: async () => book, search: async () => ({ coins: [{ id: 'pepe', symbol: 'PEPE' }] }) };
  assert.match((await resolveToken({ term: 'pepe' }, deps)).error, /not a Solana token/);
  const none = { addresses: async () => book, search: async () => ({ coins: [] }) };
  assert.match((await resolveToken({ term: 'zzz' }, none)).error, /no token matching/);
});

test('parseQuestion keeps tickers that are also common words when written as tickers', () => {
  assert.deepEqual(parseQuestion('Why did PUMP move?'), { intent: 'why', term: 'pump' });
  assert.deepEqual(parseQuestion('is $SAFE a rug'), { intent: 'risk', term: 'safe' });
  assert.deepEqual(parseQuestion('WHY DID BONK MOVE'), { intent: 'why', term: 'bonk' });
});

test('resolveToken retries with the first word when the full term matches nothing', async () => {
  const searched = [];
  const deps = {
    addresses: async () => book,
    search: async (term) => {
      searched.push(term);
      return { coins: term === 'bonk' ? [{ id: 'bonk', symbol: 'BONK' }] : [] };
    },
  };
  assert.deepEqual(await resolveToken({ term: 'bonk tomorrow' }, deps), { id: 'bonk', others: [] });
  assert.deepEqual(searched, ['bonk tomorrow', 'bonk']);
});
