// Posts on X by the KOLs who traded a token, that name the token's mint (the server
// never searches a bare ticker: one ticker is shared by many tokens). Two sources:
// twitterapi.io (cheap, about $0.15 per 1k posts) and the official X API (pay-per-use,
// about $0.005 per post). The first one configured is tried first, the other is the
// fallback. Spend caps live in server/daily-budget.js; this module only searches.

const X_SEARCH = 'https://api.x.com/2/tweets/search/recent';
const TWITTERAPI_SEARCH = 'https://api.twitterapi.io/twitter/tweet/advanced_search';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_QUERY = 512; // the shortest query limit across both sources
const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // official recent search covers 7 days
const MAX_TEXT = 180;
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const CASHTAG = /^[A-Za-z][A-Za-z0-9]{0,11}$/;
const POST_ID = /^\d{1,20}$/;
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const list = (value) => (Array.isArray(value) ? value : []);

export class XError extends Error {
  /** @param {string} message @param {number | null} status HTTP status, null for network errors */
  constructor(message, status = null) {
    super(message);
    this.status = status;
  }
}

/** Worth trying the other source: the network or the upstream failed, not our request or account. */
export const shouldFallBack = (error) => !(error instanceof XError) || error.status === null || error.status >= 500;

/**
 * Search query: posts from these handles that name the mint (or the cashtag, if
 * given), then `exclude` (each source spells "no retweets" its own way). Adds
 * handles until the query would pass the length limit. Null when nothing to search.
 */
export function postsQuery({ handles, mint, symbol = null, exclude = '-is:retweet' }) {
  if (!MINT.test(mint ?? '')) return null;
  const terms = [mint, ...(CASHTAG.test(symbol ?? '') ? [`$${symbol}`] : [])];
  const tail = ` (${terms.join(' OR ')}) ${exclude}`;
  const froms = [];
  for (const handle of list(handles).filter((h) => HANDLE.test(h ?? ''))) {
    const next = [...froms, `from:${handle}`];
    if (`(${next.join(' OR ')})${tail}`.length > MAX_QUERY) break;
    froms.push(`from:${handle}`);
  }
  return froms.length === 0 ? null : `(${froms.join(' OR ')})${tail}`;
}

/** One post in the shape the panel shows, or null if any part fails validation. */
function toPost({ id, handle, createdAt, text }) {
  const at = Date.parse(createdAt ?? '');
  if (!POST_ID.test(id ?? '') || !HANDLE.test(handle ?? '') || !Number.isFinite(at)) return null;
  const clean = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return {
    id,
    handle,
    at: new Date(at).toISOString(),
    text: clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT - 1)}…` : clean,
    url: `https://x.com/${handle}/status/${id}`,
  };
}

const oldestFirst = (posts) => posts.filter(Boolean).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

/** Posts from an official X recent-search response, oldest first. */
export function postsFrom(response) {
  const users = new Map(list(response?.includes?.users).map((u) => [u?.id, u?.username]));
  return oldestFirst(
    list(response?.data).map((post) =>
      toPost({ id: post?.id, handle: users.get(post?.author_id), createdAt: post?.created_at, text: post?.text }),
    ),
  );
}

/** Posts from a twitterapi.io advanced-search response, oldest first; retweets dropped. */
export function postsFromTwitterApi(response) {
  return oldestFirst(
    list(response?.tweets)
      .filter((tweet) => tweet?.isRetweet !== true)
      .map((tweet) => toPost({ id: tweet?.id, handle: tweet?.author?.userName, createdAt: tweet?.createdAt, text: tweet?.text })),
  );
}

async function getJson(url, headers, label) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new XError(`${label} failed (HTTP ${response.status}).`, response.status);
  return response.json();
}

const windowStart = (now) => now - RECENT_WINDOW_MS + 5 * 60 * 1000;

/** twitterapi.io: one page (up to 20 posts) from the last 7 days. */
async function searchTwitterApi({ handles, mint, key, now }) {
  const since = Math.floor(windowStart(now) / 1000);
  const query = postsQuery({ handles, mint, exclude: `-filter:retweets since_time:${since}` });
  if (!query) return { posts: [], read: 0 };
  const params = new URLSearchParams({ query, queryType: 'Latest', cursor: '' });
  const body = await getJson(`${TWITTERAPI_SEARCH}?${params}`, { 'X-API-Key': key }, 'X search via twitterapi.io');
  return { posts: postsFromTwitterApi(body), read: list(body?.tweets).length };
}

/** Official X API recent search: up to 25 posts from the last 7 days. */
async function searchOfficialX({ handles, mint, key, now }) {
  const query = postsQuery({ handles, mint });
  if (!query) return { posts: [], read: 0 };
  const params = new URLSearchParams({
    query,
    max_results: '25',
    start_time: new Date(windowStart(now)).toISOString(),
    'tweet.fields': 'created_at,author_id',
    expansions: 'author_id',
    'user.fields': 'username',
  });
  const body = await getJson(`${X_SEARCH}?${params}`, { Authorization: `Bearer ${key}` }, 'X search');
  return { posts: postsFrom(body), read: list(body?.data).length };
}

const nonNegativeInt = (raw, fallback) => {
  const value = Number(raw);
  return raw !== undefined && raw !== '' && Number.isInteger(value) && value >= 0 ? value : fallback;
};

const SOURCES = {
  twitterapi: {
    keyEnv: 'TWITTERAPI_IO_KEY',
    perSearch: 20,
    capEnv: 'TWITTERAPI_DAILY_POST_CAP',
    defaultCap: 5000, // about $0.75 a day
    search: searchTwitterApi,
  },
  x: {
    keyEnv: 'X_BEARER_TOKEN',
    perSearch: 25,
    capEnv: 'X_DAILY_POST_CAP',
    defaultCap: 500, // about $2.50 a day
    search: searchOfficialX,
  },
};

/**
 * The post sources configured on this server, in the order to try them: the one
 * X_POSTS_SOURCE names first (twitterapi or x), else twitterapi.io, then the other.
 * @returns {{name: string, perSearch: number, dailyCap: number, search: (args: {handles: string[], mint: string, now?: number}) => Promise<{posts: object[], read: number}>}[]}
 */
export function postSources(env = process.env) {
  const preferred = env.X_POSTS_SOURCE === 'x' ? ['x', 'twitterapi'] : ['twitterapi', 'x'];
  return preferred
    .filter((name) => Boolean(env[SOURCES[name].keyEnv]))
    .map((name) => {
      const source = SOURCES[name];
      const key = env[source.keyEnv];
      return {
        name,
        perSearch: source.perSearch,
        dailyCap: nonNegativeInt(env[source.capEnv], source.defaultCap),
        search: ({ handles, mint, now = Date.now() }) => source.search({ handles, mint, key, now }),
      };
    });
}
