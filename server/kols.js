import { KolError, fetchKolToken, fetchRoster, kolKey, kolView } from '../src/kol.js';
import { fetchTopTraders } from '../src/tape.js';
import { XError, fetchKolPosts, xDailyCap, xToken } from '../src/xposts.js';
import { userCached } from './cache.js';
import { sharedCached, sharedGet, sharedSet } from './shared-cache.js';

// Everything here is keyed by mint alone: nothing a caller sends changes what is
// fetched, so no query string can spend the MadeOnSol quota or the X budget.

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
// MadeOnSol's terms: transient caching for up to 24 hours, never a stored dataset.
const ROSTER_TTL_S = 23 * 60 * 60;
const KOL_TOKEN_TTL_S = 30 * 60;
const POSTS_TTL_S = 30 * 60;
const TRADERS_TTL_MS = 5 * MIN;
const MAX_POST_HANDLES = 12;
const POSTS_PER_SEARCH = 25;

export { KolError };

// The roster, shared across instances by the Runtime Cache and kept in memory only
// while it is under 24 h old (its age counts from the original fetch).
let roster = { fetchedAt: 0, map: null, pending: null };
export async function getRoster() {
  if (!kolKey()) return null;
  if (roster.map && Date.now() - roster.fetchedAt < DAY) return roster.map;
  roster.pending ??= sharedCached('kol-roster:v1', ROSTER_TTL_S, async () => ({ fetchedAt: Date.now(), entries: await fetchRoster() }))
    .then(({ fetchedAt, entries }) => {
      roster = { fetchedAt, map: new Map(entries), pending: null };
      return roster.map;
    })
    .catch((error) => {
      roster = { ...roster, pending: null };
      throw error;
    });
  return roster.pending;
}

/** Roster for marking the tape: never blocks or breaks the tape. */
export const rosterForTape = () =>
  getRoster().catch((error) => {
    console.error(`[kols] roster: ${error.message}`);
    return null;
  });

const tradersFor = (mint) =>
  userCached(`traders:${mint}`, () => fetchTopTraders(mint), TRADERS_TTL_MS).catch((error) => {
    console.error(`[kols] top traders ${mint}: ${error.message}`);
    return null;
  });

// X bills per post read: the daily count is shared by every instance, on top of
// the per-instance cap inside fetchKolPosts.
async function searchWithinBudget(handles, mint) {
  const key = `xspend:${new Date().toISOString().slice(0, 10)}`;
  const spent = Number(await sharedGet(key)) || 0;
  if (spent + POSTS_PER_SEARCH > xDailyCap()) throw new XError('X search reached its daily budget.');
  const posts = await fetchKolPosts({ handles, mint });
  await sharedSet(key, spent + POSTS_PER_SEARCH, 2 * 24 * 60 * 60);
  return posts;
}

async function postsFor(mint, kols) {
  const handles = kols.map((kol) => kol.handle).filter(Boolean).slice(0, MAX_POST_HANDLES);
  if (!xToken() || handles.length === 0) return { posts: [], error: null };
  try {
    const posts = await sharedCached(`xposts:${mint}`, POSTS_TTL_S, () => searchWithinBudget(handles, mint));
    return { posts, error: null };
  } catch (error) {
    console.error(`[kols] x posts ${mint}: ${error.message}`);
    return { posts: [], error: error instanceof XError ? error.message : 'X posts are unavailable right now.' };
  }
}

/**
 * Everything the KOL panel shows for one token. Costs at most 2 MadeOnSol calls per
 * token per 30 min (shared by every instance), plus at most one X search.
 */
export async function getKols(mint) {
  if (!kolKey()) return { mint, configured: false };
  const [map, raw, traders] = await Promise.all([
    getRoster().catch((error) => {
      console.error(`[kols] roster: ${error.message}`);
      return null;
    }),
    sharedCached(`kol-token:${mint}`, KOL_TOKEN_TTL_S, () => fetchKolToken(mint)),
    tradersFor(mint),
  ]);
  const view = kolView({ ...raw, roster: map, traders });
  const x = await postsFor(mint, view.kols);
  return {
    mint,
    configured: true,
    generatedAt: new Date().toISOString(),
    ...view,
    posts: x.posts,
    x: { configured: Boolean(xToken()), error: x.error },
  };
}
