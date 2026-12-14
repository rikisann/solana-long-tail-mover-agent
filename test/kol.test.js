import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kolStory, kolView } from '../src/kol.js';

const LEG = '2026-12-13T20:30:00.000Z';
const W1 = 'AEeJUPCiGR3yCoukTh1G58o4LYsUEyzrXtfmfMc2kJMX';
const W2 = '87rRdssFiTJKY4MGARa4G5vQ31hmR7MxSmhzeaJ5AAxJ';
const W3 = '69z4qTgQ5DBRTJvnQzx2h8jZhNsv5UgADotEwwKUm2JS';
const W4 = 'EYzAM5aoRjdt6aBFAAvPNxtSw3TzDo78wEBFv2bRp2t9';

const summary = {
  summary: { kol_count: 4, total_bought_sol: 300, total_sold_sol: 150, net_flow_sol: 150, signal: 'accumulating' },
  kols: [
    // In before the leg, took out more SOL than they put in, after the leg.
    { name: 'Damian', wallet: W1, buy_count: 3, sell_count: 2, total_bought: 20, total_sold: 45, first_trade: '2026-12-13T18:00:00+00:00', last_trade: '2026-12-13T22:00:00+00:00' },
    // In before the leg, still holding.
    { name: 'Dior100x', wallet: W2, buy_count: 2, sell_count: 0, total_bought: 50, total_sold: 0, first_trade: '2026-12-13T20:10:00+00:00', last_trade: '2026-12-13T20:12:00+00:00' },
    // In after the leg, partly sold.
    { name: 'King', wallet: W3, buy_count: 48, sell_count: 3, total_bought: 121, total_sold: 30, first_trade: '2026-12-14T09:22:43+00:00', last_trade: '2026-12-14T13:24:28+00:00' },
    { name: '', wallet: W4, buy_count: 1, sell_count: 0, total_bought: 0.1, total_sold: 0, first_trade: '2026-12-13T19:00:00+00:00', last_trade: '2026-12-13T19:00:00+00:00' },
    { name: 'Broken', wallet: 'not-a-wallet', buy_count: 1, sell_count: 0, total_bought: 1, total_sold: 0, first_trade: 'x', last_trade: 'x' },
  ],
};

const entries = {
  entries: [
    { rank: 1, kol_name: 'Damian', kol_twitter: 'https://x.com/DamianProsa', wallet: W1, first_buy_at: '2026-12-13T18:00:00+00:00', winrate_30d: 26.1 },
    { rank: 2, kol_name: '', kol_twitter: null, wallet: W4, first_buy_at: '2026-12-13T19:00:00+00:00' },
    { rank: 3, kol_name: 'Dior100x', kol_twitter: 'https://x.com/bad handle', wallet: W2, first_buy_at: '2026-12-13T20:10:00+00:00' },
    { rank: 4, kol_name: 'King', kol_twitter: 'https://x.com/thekryptoking_', wallet: W3, first_buy_at: '2026-12-14T09:22:43+00:00' },
  ],
};

test('kolView merges totals with entry order and validates what it shows', () => {
  const view = kolView(summary, entries);
  assert.equal(view.count, 4);
  assert.equal(view.netSol, 150);
  assert.equal(view.signal, 'accumulating');
  assert.deepEqual(view.kols.map((k) => k.wallet), [W3, W2, W1, W4], 'largest buyers first, junk wallets dropped');
  const king = view.kols[0];
  assert.equal(king.handle, 'thekryptoking_');
  assert.equal(king.xUrl, 'https://x.com/thekryptoking_');
  assert.equal(king.rank, 4);
  assert.equal(king.status, 'trimmed');
  assert.equal(view.kols[1].handle, null, 'a malformed X link is dropped');
  assert.equal(view.kols[1].status, 'holding');
  assert.equal(view.kols[2].status, 'cashed-out');
  assert.equal(view.kols[3].name, null);
  const received = kolView({ kols: [{ name: 'ree', wallet: W4, buy_count: 0, sell_count: 4, total_bought: 0, total_sold: 107 }] }, null);
  assert.equal(received.kols[0].status, 'no-buy', 'tokens that arrived by transfer are not "took out more than put in"');
  assert.equal(view.kols[3].solscanUrl, `https://solscan.io/account/${W4}`);
});

test('kolView handles an empty or missing response', () => {
  assert.deepEqual(kolView(null, null), { count: 0, netSol: 0, signal: null, kols: [] });
  assert.equal(kolView({ summary: {}, kols: 'x' }, { entries: null }).kols.length, 0);
});

test('kolStory places each KOL against the sharpest leg, as facts only', () => {
  const story = kolStory(kolView(summary, entries), LEG, 'SNOWBALL');
  assert.equal(story.beforeLeg, 3);
  assert.equal(story.headline, '4 tracked KOL wallets traded SNOWBALL: net buying of 150 SOL. Of these, 3 first bought before the sharpest leg.');
  assert.doesNotMatch(story.headline, /dump|scam|rug|took out|cashed/i, 'no claim about when or why they sold');
  const damian = story.rows.find((row) => row.wallet === W1);
  assert.equal(damian.relative, '2 h 30 min before the leg');
  assert.equal('earlyOut' in damian, false, 'no sell timing in the data, so no "out after the leg" claim');
  assert.equal(story.rows.find((row) => row.wallet === W3).relative, '13 h after the leg');
});

test('kolStory counts over the rows shown when the list is capped', () => {
  const view = { ...kolView(summary, entries), count: 12 };
  assert.match(kolStory(view, LEG, 'SNOWBALL').headline, /12 tracked KOL wallets .* Of the 4 that put in the most SOL, 3 first bought before the sharpest leg\./);
});

test('kolStory without a leg, and with no KOLs', () => {
  const story = kolStory(kolView(summary, entries), null, 'SNOWBALL');
  assert.equal(story.beforeLeg, null);
  assert.equal(story.rows[0].relative, null);
  assert.doesNotMatch(story.headline, /leg/);
  assert.equal(kolStory(kolView(null, null), LEG, 'X').headline, 'None of the tracked KOL wallets has traded X.');
});

test('fetchKols without a key reports the panel as not configured, without calling out', async () => {
  const { fetchKols } = await import('../src/kol.js');
  const result = await fetchKols('Gbu7JAKhTVtGyRryg8cYPiKNhonXpUqbrZuCDjfUpump', '');
  assert.deepEqual(result, { mint: 'Gbu7JAKhTVtGyRryg8cYPiKNhonXpUqbrZuCDjfUpump', configured: false });
});
