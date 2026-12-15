import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BudgetError, resetLocalBudgets, withinDailyBudget } from '../server/daily-budget.js';
import { GROK_ESTIMATE_USD, grokCost, grokRequest, grokSummaryFrom, searchWindow } from '../src/grok.js';
import { rateKey } from '../server/rpc.js';
import { XError, postSources, postsFromTwitterApi, postsQuery, shouldFallBack } from '../src/xposts.js';

const MINT = 'Gbu7JAKhTVtGyRryg8cYPiKNhonXpUqbrZuCDjfUpump';

afterEach(() => resetLocalBudgets());

test('twitterapi.io posts: valid, not retweets, oldest first, linked by handle', () => {
  const out = postsFromTwitterApi({
    tweets: [
      { id: '22', createdAt: 'Sun Dec 13 21:00:00 +0000 2026', text: 'later', author: { userName: 'Ansem' } },
      { id: '11', createdAt: 'Sun Dec 13 20:00:00 +0000 2026', text: 'first\npost', author: { userName: 'Ansem' } },
      { id: '33', createdAt: 'Sun Dec 13 20:30:00 +0000 2026', text: 'rt', author: { userName: 'Ansem' }, isRetweet: true },
      { id: 'x1', createdAt: 'Sun Dec 13 20:30:00 +0000 2026', text: 'bad id', author: { userName: 'Ansem' } },
      { id: '44', createdAt: 'not a date', text: 'bad date', author: { userName: 'Ansem' } },
      { id: '55', createdAt: 'Sun Dec 13 20:30:00 +0000 2026', text: 'bad handle', author: { userName: 'no spaces!' } },
    ],
  });
  assert.deepEqual(out.map((p) => p.id), ['11', '22']);
  assert.equal(out[0].at, '2026-12-13T20:00:00.000Z');
  assert.equal(out[0].text, 'first post');
  assert.equal(out[0].url, 'https://x.com/Ansem/status/11');
  assert.deepEqual(postsFromTwitterApi(null), []);
});

test('postsQuery takes each source’s own exclusion and stays within 512 characters', () => {
  const tail = '-filter:retweets since_time:1765000000';
  assert.equal(postsQuery({ handles: ['a'], mint: MINT, exclude: tail }), `(from:a) (${MINT}) ${tail}`);
  const many = Array.from({ length: 60 }, (_, i) => `handle_${String(i).padStart(7, '0')}`);
  assert.ok(postsQuery({ handles: many, mint: MINT, exclude: tail }).length <= 512);
});

test('post sources: twitterapi.io first, the X API as fallback, X_POSTS_SOURCE flips the order', () => {
  assert.deepEqual(postSources({}), []);
  assert.deepEqual(postSources({ TWITTERAPI_IO_KEY: 'k', X_BEARER_TOKEN: 't' }).map((s) => s.name), ['twitterapi', 'x']);
  assert.deepEqual(postSources({ TWITTERAPI_IO_KEY: 'k', X_BEARER_TOKEN: 't', X_POSTS_SOURCE: 'x' }).map((s) => s.name), ['x', 'twitterapi']);
  assert.deepEqual(postSources({ X_BEARER_TOKEN: 't' }).map((s) => s.name), ['x']);
  const [cheap, official] = postSources({ TWITTERAPI_IO_KEY: 'k', X_BEARER_TOKEN: 't', X_DAILY_POST_CAP: '100' });
  assert.equal(cheap.dailyCap, 5000);
  assert.equal(official.dailyCap, 100);
  assert.equal(postSources({ TWITTERAPI_IO_KEY: 'k', TWITTERAPI_DAILY_POST_CAP: 'lots' })[0].dailyCap, 5000);
});

test('daily budget: stops before the cap, charges what was spent, resets each day', async () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  const spend = (amount, at = now) => withinDailyBudget('test-a', { cap: 50, estimate: 20, run: async () => amount, actual: (n) => n, now: at });
  assert.equal(await spend(20), 20);
  assert.equal(await spend(25), 25);
  await assert.rejects(spend(1), BudgetError);
  assert.equal(await spend(20, now + 24 * 60 * 60 * 1000), 20);
});

test('daily budget: a failed call is charged its onError amount and rethrown', async () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  const fail = () =>
    withinDailyBudget('test-b', { cap: 1, estimate: 0.5, onError: 0.5, now, run: async () => Promise.reject(new Error('upstream down')) });
  await assert.rejects(fail(), /upstream down/);
  await assert.rejects(fail(), /upstream down/);
  await assert.rejects(fail(), BudgetError);
});

test('search window: from the day before the leg, at most 7 days back, to tomorrow (exclusive)', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  assert.deepEqual(searchWindow('2026-12-13T20:30:00Z', now), { from: '2026-12-12', to: '2026-12-15' });
  assert.deepEqual(searchWindow('2026-11-01T00:00:00Z', now), { from: '2026-12-07', to: '2026-12-15' });
  assert.deepEqual(searchWindow(null, now), { from: '2026-12-11', to: '2026-12-15' });
});

test('grok request uses X Search on those dates and names the mint', () => {
  const body = grokRequest({ name: 'Snowball', symbol: 'SNOW', mint: MINT, window: { from: '2026-12-12', to: '2026-12-15' }, model: 'grok-4.7' });
  assert.equal(body.model, 'grok-4.7');
  assert.deepEqual(body.tools, [{ type: 'x_search', from_date: '2026-12-12', to_date: '2026-12-15' }]);
  assert.ok(body.input[1].content.includes(MINT));
  assert.ok(body.max_turns > 0);
});

const answer = (points, citations) => ({
  output: [
    { type: 'custom_tool_call', call_id: 'xs_1' },
    { type: 'message', content: [{ type: 'output_text', text: `\`\`\`json\n${JSON.stringify({ points })}\n\`\`\``, annotations: [] }] },
  ],
  citations,
  usage: { input_tokens: 20_000, output_tokens: 1_000, server_side_tool_usage_details: { x_posts_fetched: 30, x_users_fetched: 2 } },
});

test('grok summary keeps only attributed points that cite posts Grok fetched', () => {
  const body = answer(
    [
      { text: 'Posts say Snowball was listed on a new exchange.', posts: ['https://x.com/snowdev/status/111', 'https://x.com/made_up/status/999'] },
      { text: '@bigcaller posted a chart of SNOW before the move.', posts: ['https://twitter.com/bigcaller/status/222?s=20'] },
      { text: 'Posts say the dev rugged holders.', posts: ['https://x.com/snowdev/status/111'] },
      { text: 'Snowball is going to 10x.', posts: ['https://x.com/snowdev/status/111'] },
      { text: 'Posts claim a partnership.', posts: ['https://x.com/someone/status/999'] },
    ],
    ['https://x.com/snowdev/status/111', { url: 'https://x.com/bigcaller/status/222' }],
  );
  const summary = grokSummaryFrom(body);
  assert.deepEqual(
    summary.points.map((p) => [p.text, p.posts.map((post) => post.url)]),
    [
      ['Posts say Snowball was listed on a new exchange.', ['https://x.com/snowdev/status/111']],
      ['@bigcaller posted a chart of SNOW before the move.', ['https://x.com/bigcaller/status/222']],
    ],
  );
  assert.equal(summary.dropped, 3);
  assert.equal(summary.postsFetched, 30);
});

test('grok summary: empty is fine, unreadable output is an error', () => {
  assert.deepEqual(grokSummaryFrom(answer([], [])).points, []);
  assert.throws(() => grokSummaryFrom({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'Sorry, no.' }] }] }), /readable/);
});

test('grok cost comes from usage: posts, profiles and tokens', () => {
  const cost = grokCost(answer([], []));
  assert.ok(Math.abs(cost - (30 * 0.005 + 2 * 0.01 + 20_000 * 2e-6 + 1_000 * 6e-6)) < 1e-9);
  assert.equal(grokCost({}), GROK_ESTIMATE_USD);
});

test('grok authors come from citations: an unverified @handle is dropped, a bare post keeps no handle', () => {
  const body = answer(
    [
      { text: '@someone_else posted that SNOW listed.', posts: ['https://x.com/someone_else/status/333'] },
      { text: 'Posts say SNOW listed, per @someone_else.', posts: ['https://x.com/snowdev/status/111'] },
      { text: 'Posts say SNOW trended on X.', posts: ['https://x.com/someone_else/status/333'] },
      { text: 'Posts say holders were dumped on.', posts: ['https://x.com/snowdev/status/111'] },
      { text: 'Posts confirm a partnership.', posts: ['https://x.com/snowdev/status/111'] },
    ],
    ['https://x.com/snowdev/status/111', 'https://x.com/i/status/333'],
  );
  const { points } = grokSummaryFrom(body);
  assert.deepEqual(points, [
    { text: 'Posts say SNOW trended on X.', posts: [{ id: '333', handle: null, url: 'https://x.com/i/status/333' }] },
  ]);
});

test('grok cost never counts an unknown X Search bill as free', () => {
  assert.equal(grokCost({ usage: { input_tokens: 1000, output_tokens: 100 } }), GROK_ESTIMATE_USD);
});

test('daily budget: concurrent calls see each other\'s reservations', async () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const call = () => withinDailyBudget('test-c', { cap: 1, estimate: 0.5, now, run: () => gate.then(() => 0.5) });
  const results = await Promise.allSettled([call(), call(), call(), (async () => release())()]);
  assert.deepEqual(results.slice(0, 3).map((r) => r.status).sort(), ['fulfilled', 'fulfilled', 'rejected']);
});

test('post sources fall back only on outages, not on quota or credit errors', () => {
  assert.equal(shouldFallBack(new XError('down', 503)), true);
  assert.equal(shouldFallBack(new XError('network', null)), true);
  assert.equal(shouldFallBack(new TypeError('fetch failed')), true);
  assert.equal(shouldFallBack(new XError('no credit', 402)), false);
  assert.equal(shouldFallBack(new XError('rate limited', 429)), false);
});

test('rate limits key IPv4 by address and IPv6 by /64', () => {
  assert.equal(rateKey('203.0.113.7'), '203.0.113.7');
  assert.equal(rateKey('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(rateKey('2001:db8:0:12:abcd::1'), '2001:db8:0:12::/64');
  assert.equal(rateKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(rateKey('2001:db8:0:12:1:2:3:4'), rateKey('2001:0db8:0000:0012:ffff::9'));
});
