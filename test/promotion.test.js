import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkCatalysts } from '../src/catalyst/link.js';
import { promotionEvents } from '../src/catalyst/promotion.js';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const LEG = NOW - 6 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const MINT = 'Gbu7JAKhTVtGyRryg8cYPiKNhonXpUqbrZuCDjfUpump';

const coin = (overrides = {}) => ({ id: 'tok', symbol: 'tkn', name: 'Token Labs', price_change_percentage_24h: 600, market_cap: 1_000_000, total_volume: 2_000_000, ...overrides });
const timing = { start: iso(LEG), minutes: 60, change: 670, volumeMultiple: 32 };
const dex = { address: MINT, buys: 10_000, sells: 9_000, pools: [] };

const orders = (overrides = {}) => ({
  orders: [
    { type: 'communityTakeover', status: 'approved', paymentTimestamp: LEG - 7 * MIN },
    { type: 'communityTakeover', status: 'cancelled', paymentTimestamp: LEG - 20 * MIN },
    { type: 'tokenProfile', status: 'approved', paymentTimestamp: NOW - 300 * 24 * HOUR },
  ],
  boosts: [{ amount: 50, paymentTimestamp: LEG + 3 * HOUR }],
  ...overrides,
});

test('promotionEvents keeps approved orders and boosts, newest first', () => {
  const events = promotionEvents(orders(), MINT);
  assert.deepEqual(events.map((e) => e.kind), ['boost', 'takeover', 'profile']);
  assert.equal(events[0].label, 'Paid 50× DexScreener boost');
  assert.equal(events[1].label, 'Paid DexScreener community takeover');
  assert.equal(events[1].at, iso(LEG - 7 * MIN));
  assert.equal(events[1].url, `https://dexscreener.com/solana/${MINT}`);
});

test('promotionEvents ignores junk', () => {
  assert.deepEqual(promotionEvents(null, MINT), []);
  assert.deepEqual(promotionEvents({ orders: 'x', boosts: [{ amount: 5, paymentTimestamp: 'soon' }, null] }, MINT), []);
  assert.deepEqual(promotionEvents({ orders: [{ type: 'tokenAd', status: 'approved', paymentTimestamp: NOW }] }, 'not-a-mint'), []);
});

test('a paid takeover just before the leg is named as the possible catalyst', () => {
  const result = linkCatalysts({ coin: coin(), timing, dex, promotions: promotionEvents(orders(), MINT), now: NOW });
  assert.equal(result.kind, 'promotion');
  assert.equal(result.confidence, 'possible');
  assert.match(result.verdict, /^Possible catalyst: .*community takeover/);
  assert.match(result.verdict, /7 min before the sharpest leg/);
  const cause = result.timeline.find((entry) => entry.role === 'cause');
  assert.equal(cause.label, 'Paid DexScreener community takeover');
  const after = result.timeline.find((entry) => entry.label === 'Paid 50× DexScreener boost');
  assert.equal(after.role, 'coverage');
  assert.ok(result.checked.includes('DexScreener promotions'));
  assert.ok(!result.timeline.some((entry) => entry.label === 'Paid DexScreener token profile'), 'year-old orders stay off the timeline');
});

test('promotion does not explain a drop, and news outranks it', () => {
  const drop = linkCatalysts({ coin: coin({ price_change_percentage_24h: -40 }), timing: { ...timing, change: -40 }, dex, promotions: promotionEvents(orders(), MINT), now: NOW });
  assert.notEqual(drop.kind, 'promotion');
  assert.doesNotMatch(drop.verdict, /no paid DexScreener promotion/, 'never deny a promotion the timeline shows');
  const before = drop.timeline.find((entry) => entry.label === 'Paid DexScreener community takeover');
  assert.equal(before.role, 'context');
  assert.match(before.note, /before a drop/);
  const news = [{ title: 'Token Labs (TKN) lists on Binance', posted_at: iso(LEG - 30 * MIN), source_name: 'Wire', url: 'https://example.com/a' }];
  const withNews = linkCatalysts({ coin: coin(), timing, dex, news, promotions: promotionEvents(orders(), MINT), now: NOW });
  assert.equal(withNews.kind, 'news');
});

test('the flow verdict says promotions were checked too', () => {
  const result = linkCatalysts({ coin: coin(), timing, dex, promotions: [], now: NOW });
  assert.equal(result.kind, 'flow');
  assert.match(result.verdict, /no paid DexScreener promotion/);
  const unknown = linkCatalysts({ coin: coin(), timing, dex, unavailable: ['promotion'], now: NOW });
  assert.doesNotMatch(unknown.verdict, /DexScreener/);
});

test('project links come from the token profile, validated', () => {
  const profile = {
    twitter: 'LetsSnowball',
    telegram: 'bad handle!',
    websites: ['https://snowball.fun', 'http://insecure.example', 'javascript:alert(1)'],
    description: 'x'.repeat(400),
  };
  const result = linkCatalysts({ coin: coin(), timing, dex, profile, now: NOW });
  assert.deepEqual(result.project.links, [
    { label: 'X', url: 'https://x.com/LetsSnowball' },
    { label: 'snowball.fun', url: 'https://snowball.fun' },
  ]);
  assert.ok(result.project.description.length <= 220);
  assert.equal(linkCatalysts({ coin: coin(), timing, dex, now: NOW }).project, null);
});
