import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kolStory, kolView, rosterEntries } from '../src/kol.js';
import { buildTape } from '../src/tape.js';
import { postsFrom, postsQuery } from '../src/xposts.js';

const LEG = '2026-12-13T20:30:00.000Z';
const W1 = 'AEeJUPCiGR3yCoukTh1G58o4LYsUEyzrXtfmfMc2kJMX';
const W2 = '87rRdssFiTJKY4MGARa4G5vQ31hmR7MxSmhzeaJ5AAxJ';
const W3 = '69z4qTgQ5DBRTJvnQzx2h8jZhNsv5UgADotEwwKUm2JS';
const W4 = 'EYzAM5aoRjdt6aBFAAvPNxtSw3TzDo78wEBFv2bRp2t9';
const MINT = 'Gbu7JAKhTVtGyRryg8cYPiKNhonXpUqbrZuCDjfUpump';

const roster = new Map(
  rosterEntries([
    {
      wallets: [
        { wallet_address: W1, name: 'Damian', twitter_url: 'https://x.com/DamianProsa', twitter_followers: 12000 },
        { wallet_address: W2, name: 'Dior100x', twitter_url: 'https://x.com/bad handle', twitter_followers: null },
        { wallet_address: W3, name: 'King', twitter_url: 'https://x.com/thekryptoking_', twitter_followers: 50000 },
        { wallet_address: 'junk', name: 'Nope', twitter_url: 'https://x.com/nope' },
      ],
    },
  ]),
);

const tokenResponse = {
  summary: { kol_count: 4, total_bought_sol: 300, total_sold_sol: 150, net_flow_sol: 150, signal: 'accumulating' },
  kols: [
    { name: 'Damian', wallet: W1, buy_count: 3, sell_count: 2, total_bought: 20, total_sold: 45, first_trade: '2026-12-13T18:00:00+00:00', last_trade: '2026-12-13T22:00:00+00:00' },
    { name: 'Dior100x', wallet: W2, buy_count: 2, sell_count: 0, total_bought: 50, total_sold: 0, first_trade: '2026-12-13T20:10:00+00:00', last_trade: '2026-12-13T20:12:00+00:00' },
    { name: 'King', wallet: W3, buy_count: 48, sell_count: 3, total_bought: 121, total_sold: 30, first_trade: '2026-12-14T09:22:43+00:00', last_trade: '2026-12-14T13:24:28+00:00' },
    { name: '', wallet: W4, buy_count: 0, sell_count: 2, total_bought: 0, total_sold: 107, first_trade: '2026-12-13T19:00:00+00:00', last_trade: '2026-12-13T21:00:00+00:00' },
    { name: 'Broken', wallet: 'not-a-wallet', total_bought: 1 },
  ],
};

const sellsResponse = {
  has_more: false,
  trades: [
    { wallet: W1, action: 'sell', sol_amount: 30, traded_at: '2026-12-13T21:10:00+00:00' },
    { wallet: W1, action: 'sell', sol_amount: 15, traded_at: '2026-12-13T20:49:00+00:00' },
    { wallet: W3, action: 'sell', sol_amount: 30, traded_at: '2026-12-14T13:00:00+00:00' },
    { wallet: W3, action: 'buy', sol_amount: 99, traded_at: '2026-12-14T13:01:00+00:00' },
    { wallet: 'junk', action: 'sell', sol_amount: 1, traded_at: '2026-12-14T13:00:00+00:00' },
  ],
};

const traders = { data: { attributes: { traders: [{ address: W1, realized_pnl_usd: '4210.5' }, { address: W2, realized_pnl_usd: null }] } } };

const SINCE = '2026-12-07T12:00:00.000Z';
const view = (sells = sellsResponse) => kolView({ tokenResponse, sellsResponse: sells, roster, traders, sellsSince: SINCE });

test('rosterEntries keeps valid wallets and X handles only', () => {
  assert.equal(roster.size, 3);
  assert.deepEqual(roster.get(W1), { name: 'Damian', handle: 'DamianProsa', followers: 12000 });
  assert.equal(roster.get(W2).handle, null, 'a malformed X link is dropped');
});

test('kolView joins totals, roster handles, recent sells and CoinGecko profit', () => {
  const v = view();
  assert.equal(v.sells.length, 3, 'buys and junk wallets dropped from the sells');
  assert.equal(v.sellsFrom, SINCE, 'a complete page covers the whole window');
  assert.equal(view({ ...sellsResponse, has_more: true }).sellsFrom, '2026-12-13T20:49:00.000Z', 'a partial page covers from its oldest sell');
  assert.equal(kolView({ tokenResponse }).sellsFrom, null);
  assert.equal(v.count, 4);
  assert.equal(v.netSol, 150);
  assert.deepEqual(v.kols.map((k) => k.wallet), [W3, W2, W1, W4], 'largest buyers first, junk wallets dropped');
  const damian = v.kols.find((k) => k.wallet === W1);
  assert.equal(damian.handle, 'DamianProsa');
  assert.equal(damian.xUrl, 'https://x.com/DamianProsa');
  assert.equal(damian.rank, 1, 'entry order by first trade across all KOLs');
  assert.equal(damian.pnlUsd, 4210.5);
  assert.equal(damian.status, 'cashed-out');
  assert.equal(v.kols.find((k) => k.wallet === W3).status, 'trimmed');
  assert.equal(v.kols.find((k) => k.wallet === W2).pnlUsd, null);
  assert.equal(v.kols.find((k) => k.wallet === W2).status, 'holding');
  assert.equal(v.kols.find((k) => k.wallet === W4).status, 'no-buy', 'tokens that arrived by transfer');
  assert.equal(v.kols.find((k) => k.wallet === W4).solscanUrl, `https://solscan.io/account/${W4}`);
});

test('kolView handles missing responses', () => {
  const v = kolView();
  assert.equal(v.count, 0);
  assert.deepEqual(v.kols, []);
  assert.equal(kolView({ tokenResponse: { kols: 'x' } }).kols.length, 0);
});

const posts = [{ id: '1', handle: 'damianprosa', at: '2026-12-13T20:20:00.000Z', text: '$SNOWBALL looks ready', url: 'https://x.com/DamianProsa/status/1' }];

test('kolStory places trades and posts against the leg, as facts only', () => {
  const story = kolStory(view(), LEG, 'SNOWBALL', posts);
  assert.equal(story.beforeLeg, 3);
  assert.equal(story.sequences, 1);
  assert.equal(story.sellsCovered, true);
  assert.equal(
    story.headline,
    '4 tracked KOL wallets traded SNOWBALL: net buying of 150 SOL. Of these, 3 first traded it before the sharpest leg. 2 sold some after the leg. 1 posted about it on X in the window checked. 1 wallet shows this order: traded before the leg, posted about it, then sold after the leg.',
  );
  assert.doesNotMatch(story.headline, /dump|scam|rug|shill|insider/i);
  const damian = story.rows.find((row) => row.wallet === W1);
  assert.equal(damian.relative, '2 h 30 min before the leg');
  assert.equal(damian.posts[0].relative, '10 min before the leg', 'handles match case-insensitively');
  assert.deepEqual(damian.sellsAfter, { count: 2, sol: 45, firstAt: '2026-12-13T20:49:00.000Z', lastAt: '2026-12-13T21:10:00.000Z' });
  assert.deepEqual(damian.sellWindow, { from: '19 min after the leg', to: '40 min after the leg' });
  assert.equal(story.rows.find((row) => row.wallet === W3).sellsAfter.count, 1);
  assert.equal(damian.sequence, true);
  assert.equal(story.rows.find((row) => row.wallet === W2).sequence, false, 'no post, no sell: no sequence');
});

test('kolStory hides sells and sequences when the sells do not reach back to the leg', () => {
  const partial = view({ ...sellsResponse, has_more: true }); // oldest sell 20:49, after the 20:30 leg
  const story = kolStory(partial, LEG, 'SNOWBALL', posts);
  assert.equal(story.sellsCovered, false);
  assert.equal(story.sequences, 0);
  assert.ok(story.rows.every((row) => row.sellsAfter === null && row.sellWindow === null));
  assert.doesNotMatch(story.headline, /sold|order/);
  assert.equal(kolStory(partial, '2026-12-13T21:00:00Z', 'SNOWBALL', posts).sellsCovered, true, 'a later leg is covered');
});

test('kolStory without posts never claims a sequence', () => {
  const story = kolStory(view(), LEG, 'SNOWBALL');
  assert.equal(story.sequences, 0);
  assert.doesNotMatch(story.headline, /posted|order/);
});

test('kolStory counts over the rows shown when the list is capped', () => {
  const capped = { ...view(), count: 12 };
  assert.match(kolStory(capped, LEG, 'SNOWBALL').headline, /12 tracked KOL wallets .* Of the 4 that put in the most SOL, 3 first traded it before the sharpest leg\./);
});

test('kolStory without a leg, and with no KOLs', () => {
  const story = kolStory(view(), null, 'SNOWBALL');
  assert.equal(story.beforeLeg, null);
  assert.equal(story.rows[0].relative, null);
  assert.doesNotMatch(story.headline, /leg/);
  assert.equal(kolStory(kolView(), LEG, 'X').headline, 'None of the tracked KOL wallets has traded X.');
});

test('postsQuery searches the mint and cashtag from these handles, within X length limits', () => {
  assert.equal(postsQuery({ handles: ['a_b', 'c'], mint: MINT, symbol: 'SNOW' }), `(from:a_b OR from:c) (${MINT} OR $SNOW) -is:retweet`);
  assert.equal(postsQuery({ handles: ['bad handle!', 'ok'], mint: MINT, symbol: '$$' }), `(from:ok) (${MINT}) -is:retweet`);
  assert.equal(postsQuery({ handles: [], mint: MINT, symbol: 'X' }), null);
  assert.equal(postsQuery({ handles: ['a'], mint: 'nope', symbol: 'X' }), null);
  const many = Array.from({ length: 60 }, (_, i) => `handle_${String(i).padStart(7, '0')}`);
  assert.ok(postsQuery({ handles: many, mint: MINT, symbol: 'SNOWBALL' }).length <= 512);
});

test('postsFrom keeps valid posts with their author, oldest first', () => {
  const response = {
    data: [
      { id: '200', author_id: 'u1', created_at: '2026-12-13T21:00:00.000Z', text: 'second\n\npost' },
      { id: '100', author_id: 'u1', created_at: '2026-12-13T20:00:00.000Z', text: 'x'.repeat(400) },
      { id: 'abc', author_id: 'u1', created_at: '2026-12-13T20:00:00.000Z', text: 'bad id' },
      { id: '300', author_id: 'ghost', created_at: '2026-12-13T20:00:00.000Z', text: 'no author' },
    ],
    includes: { users: [{ id: 'u1', username: 'DamianProsa' }] },
  };
  const out = postsFrom(response);
  assert.deepEqual(out.map((p) => p.id), ['100', '200']);
  assert.equal(out[1].text, 'second post');
  assert.equal(out[1].url, 'https://x.com/DamianProsa/status/200');
  assert.ok(out[0].text.length <= 180);
  assert.deepEqual(postsFrom(null), []);
});

test('the tape marks roster KOL trades and sums them for the window', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  const trade = (id, wallet, side, usd, secondsAgo) => ({
    id,
    attributes: {
      to_token_address: side === 'buy' ? MINT : 'SOL',
      from_token_address: side === 'buy' ? 'SOL' : MINT,
      block_timestamp: new Date(now - secondsAgo * 1000).toISOString(),
      volume_in_usd: String(usd),
      tx_from_address: wallet,
      tx_hash: `h${id}`,
    },
  });
  const tape = buildTape({ data: [trade('1', W3, 'buy', 1200, 30), trade('2', W1, 'sell', 800, 60), trade('3', W2, 'buy', 50, 90), trade('4', W4, 'buy', 10, 30)] }, null, MINT, now, roster);
  assert.deepEqual(tape.trades.find((t) => t.id === '1').kol, { label: '@thekryptoking_', name: 'King' });
  assert.deepEqual(tape.trades.find((t) => t.id === '3').kol, { label: 'Dior100x', name: 'Dior100x' }, 'no handle: the name');
  assert.equal(tape.trades.find((t) => t.id === '4').kol, null);
  assert.equal(tape.kolLine, 'Tracked KOLs in the last 5 min: @thekryptoking_ bought $1.2K, @DamianProsa sold $800, Dior100x bought $50.');
  assert.equal(buildTape({ data: [trade('9', W4, 'buy', 10, 30)] }, null, MINT, now, null).kolLine, null);
});
