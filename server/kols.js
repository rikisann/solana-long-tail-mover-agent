import { KolError, fetchKolToken, fetchRoster, kolKey, kolView } from '../src/kol.js';
import { fetchTopTraders } from '../src/tape.js';
import { XError, postSources, shouldFallBack } from '../src/xposts.js';
import { userCached } from './cache.js';
import { BudgetError, withinDailyBudget } from './daily-budget.js';
import { sharedCached } from './shared-cache.js';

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

// Each source bills per post read, so each has its own daily cap. Only an outage
// (network or 5xx) falls through to the next source: a source over its cap, out of
// credit or rate-limited does not, so spend never quietly moves to the dearer one.
async function searchSources(sources, handles, mint) {
  let lastError = null;
  for (const source of sources) {
    try {
      const { posts } = await withinDailyBudget(`posts-${source.name}`, {
        cap: source.dailyCap,
        estimate: source.perSearch,
        run: () => source.search({ handles, mint }),
        actual: (result) => Math.max(result.read, 1), // a search with no results is still billed
        message: 'X search reached its daily budget.',
      });
      return { posts, source: source.name };
    } catch (error) {
      if (error instanceof BudgetError || !shouldFallBack(error)) throw error;
      console.error(`[kols] x posts via ${source.name} ${mint}: ${error.message}`);
      lastError = error;
    }
  }
  throw lastError ?? new XError('No X source is configured.');
}

async function postsFor(mint, kols) {
  const sources = postSources();
  const handles = kols.map((kol) => kol.handle).filter(Boolean).slice(0, MAX_POST_HANDLES);
  if (sources.length === 0 || handles.length === 0) return { posts: [], source: null, error: null };
  try {
    const found = await sharedCached(`xposts:${mint}`, POSTS_TTL_S, () => searchSources(sources, handles, mint));
    return { ...found, error: null };
  } catch (error) {
    console.error(`[kols] x posts ${mint}: ${error.message}`);
    const known = error instanceof XError || error instanceof BudgetError;
    return { posts: [], source: null, error: known ? error.message : 'X posts are unavailable right now.' };
  }
}

/**
 * Everything the KOL panel shows for one token. Costs at most 2 MadeOnSol calls per
 * token per 30 min (shared by every instance), plus one X search (two if the first source fails).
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
    x: { configured: postSources().length > 0, source: x.source, error: x.error },
  };
}
