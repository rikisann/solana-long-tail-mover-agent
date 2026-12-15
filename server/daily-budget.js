import { sharedGet, sharedSet } from './shared-cache.js';

// Daily spend caps for paid upstreams (X posts, Grok). Each call reserves its
// estimate before it runs, then settles to what it cost. The count is shared by every
// instance through the Runtime Cache (functions run in one region), and each instance
// also keeps its own, so a cache outage cannot lift the cap. Calls on one instance
// see each other's reservations at once; two instances racing can overshoot by one
// estimate each.

const KEEP_S = 2 * 24 * 60 * 60;

export class BudgetError extends Error {}

const local = new Map();
const dayOf = (now) => new Date(now).toISOString().slice(0, 10);

function pruneOtherDays(day) {
  for (const key of [...local.keys()]) if (!key.endsWith(day)) local.delete(key);
}

/** Adds `delta` to the shared and local counts. */
async function add(key, delta) {
  if (delta === 0) return;
  local.set(key, Math.max(0, (local.get(key) ?? 0) + delta));
  const shared = Number(await sharedGet(key)) || 0;
  await sharedSet(key, Math.max(0, shared + delta, local.get(key)), KEEP_S);
}

/**
 * Runs `run` only if today's spend on `name` plus `estimate` stays within `cap`,
 * then records what it cost: `actual(result)`, or `onError` when it throws.
 * @template T
 * @param {string} name
 * @param {{cap: number, estimate: number, run: () => Promise<T>, actual?: (result: T) => number, onError?: number, message?: string, now?: number}} options
 * @returns {Promise<T>}
 */
export async function withinDailyBudget(name, { cap, estimate, run, actual = () => estimate, onError = 0, message, now = Date.now() }) {
  const day = dayOf(now);
  const key = `budget:${name}:${day}`;
  const shared = Number(await sharedGet(key)) || 0;
  // From here to the reservation there is no await: calls on this instance cannot interleave.
  pruneOtherDays(day);
  const spent = Math.max(shared, local.get(key) ?? 0);
  if (spent + estimate > cap) throw new BudgetError(message ?? 'Daily budget reached. Try again tomorrow.');
  local.set(key, spent + estimate);
  await sharedSet(key, spent + estimate, KEEP_S);
  let cost = onError;
  try {
    const result = await run();
    cost = Math.max(0, Number(actual(result)) || 0);
    return result;
  } finally {
    await add(key, cost - estimate);
  }
}

/** For tests: forget the per-instance counts. */
export const resetLocalBudgets = () => local.clear();
