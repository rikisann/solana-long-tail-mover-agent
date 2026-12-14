// Posts on X by the KOLs who traded a token, that name the token (its mint, or a
// cashtag if the caller passes one; the server searches the mint only, since a
// ticker is shared by many tokens). Optional: runs only with X_BEARER_TOKEN set. X bills per post read on
// pay-per-use, so every search is capped per day and shared through the cache.

const X_SEARCH = 'https://api.x.com/2/tweets/search/recent';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_RESULTS = 25;
const MAX_QUERY = 512; // the shortest query limit across X API tiers
const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // recent search covers 7 days
const DEFAULT_DAILY_POST_CAP = 500; // ~$2.50 a day at $0.005 per post read
const MAX_TEXT = 180;
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const CASHTAG = /^[A-Za-z][A-Za-z0-9]{0,11}$/;
const POST_ID = /^\d{1,20}$/;
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const list = (value) => (Array.isArray(value) ? value : []);

export const xToken = () => process.env.X_BEARER_TOKEN ?? '';

/**
 * Search query: posts from these handles that name the mint or the cashtag, no retweets.
 * Adds handles until the query would pass X's length limit. Null when nothing to search.
 */
export function postsQuery({ handles, mint, symbol }) {
  if (!MINT.test(mint ?? '')) return null;
  const terms = [mint, ...(CASHTAG.test(symbol ?? '') ? [`$${symbol}`] : [])];
  const tail = ` (${terms.join(' OR ')}) -is:retweet`;
  const froms = [];
  for (const handle of list(handles).filter((h) => HANDLE.test(h ?? ''))) {
    const next = [...froms, `from:${handle}`];
    if (`(${next.join(' OR ')})${tail}`.length > MAX_QUERY) break;
    froms.push(`from:${handle}`);
  }
  return froms.length === 0 ? null : `(${froms.join(' OR ')})${tail}`;
}

/** Posts from an X recent-search response: id, author handle, time, clipped text, link. */
export function postsFrom(response) {
  const users = new Map(list(response?.includes?.users).filter((u) => HANDLE.test(u?.username ?? '')).map((u) => [u.id, u.username]));
  return list(response?.data)
    .filter((post) => POST_ID.test(post?.id ?? '') && users.has(post.author_id) && Number.isFinite(Date.parse(post.created_at)))
    .map((post) => {
      const handle = users.get(post.author_id);
      const text = typeof post.text === 'string' ? post.text.replace(/\s+/g, ' ').trim() : '';
      return {
        id: post.id,
        handle,
        at: new Date(Date.parse(post.created_at)).toISOString(),
        text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text,
        url: `https://x.com/${handle}/status/${post.id}`,
      };
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export class XError extends Error {}

// Per-instance daily cap on posts read: the bill has a ceiling whatever the traffic.
let spent = { day: '', posts: 0 };
export const xDailyCap = () => {
  const cap = Number(process.env.X_DAILY_POST_CAP);
  return Number.isInteger(cap) && cap >= 0 ? cap : DEFAULT_DAILY_POST_CAP;
};

/**
 * KOL posts about a token since `since` (clamped to X's 7-day window).
 * @returns {Promise<{id: string, handle: string, at: string, text: string, url: string}[]>}
 */
export async function fetchKolPosts({ handles, mint, symbol = null, since = null, token = xToken(), now = Date.now() }) {
  if (!token) return [];
  const query = postsQuery({ handles, mint, symbol });
  if (!query) return [];
  const day = new Date(now).toISOString().slice(0, 10);
  if (spent.day !== day) spent = { day, posts: 0 };
  if (spent.posts + MAX_RESULTS > xDailyCap()) throw new XError('X search reached its daily budget.');
  const earliest = now - RECENT_WINDOW_MS + 5 * 60 * 1000;
  const start = Math.max(Date.parse(since ?? '') || earliest, earliest);
  const params = new URLSearchParams({
    query,
    max_results: String(MAX_RESULTS),
    start_time: new Date(start).toISOString(),
    'tweet.fields': 'created_at,author_id',
    expansions: 'author_id',
    'user.fields': 'username',
  });
  const response = await fetch(`${X_SEARCH}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new XError(`X search failed (HTTP ${response.status}).`);
  const body = await response.json();
  const posts = postsFrom(body);
  spent = { day, posts: spent.posts + list(body?.data).length };
  return posts;
}
