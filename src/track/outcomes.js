// "What usually happened next": past Solana moves like today's, measured from
// CoinGecko's hourly price and volume history. Pure functions shared by the
// backfill script and the live server, so history and today are measured on
// the same aggregated price the mover list uses.

const HOUR = 3600;
const DAY_HOURS = 24;
const PRIOR_DAYS = 7;
export const MIN_MOVE_PCT = 20;
export const SURGE_RATIO = 3; // 24h volume vs the prior week's average 24h volume
export const MIN_EVENT_VOLUME_USD = 500_000; // same floor as the live mover list
export const MIN_BUCKET = 30;
const GRID_HOURS = 6; // observe like a user checking in four times a day

/**
 * CoinGecko market_chart ({prices, total_volumes}, ms timestamps; volume is a
 * rolling 24h figure) -> continuous hourly points, forward-filled, oldest first.
 */
export function hourlySeries(chart) {
  const toHour = (ms) => Math.floor(ms / 1000 / HOUR) * HOUR;
  const valid = (rows) => (Array.isArray(rows) ? rows : []).filter((row) => Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[1]));
  const prices = new Map(valid(chart?.prices).filter((row) => row[1] > 0).map(([ms, value]) => [toHour(ms), value]));
  const volumes = new Map(valid(chart?.total_volumes).map(([ms, value]) => [toHour(ms), value]));
  if (prices.size === 0) return [];
  const hours = [...prices.keys()].sort((a, b) => a - b);
  const series = [];
  let close = prices.get(hours[0]);
  let volume = volumes.get(hours[0]) ?? 0;
  for (let ts = hours[0]; ts <= hours.at(-1); ts += HOUR) {
    close = prices.get(ts) ?? close;
    volume = volumes.get(ts) ?? volume;
    series.push({ ts, close, volume24h: volume });
  }
  return series;
}

/** 24h change and volume surge at hour index i, using only data up to i. */
export function featuresAt(series, i) {
  if (i < DAY_HOURS * (PRIOR_DAYS + 1) || i >= series.length) return null;
  const change = (series[i].close / series[i - DAY_HOURS].close - 1) * 100;
  const dayVolume = series[i].volume24h;
  let prior = 0;
  for (let day = 1; day <= PRIOR_DAYS; day += 1) prior += series[i - DAY_HOURS * day].volume24h;
  prior /= PRIOR_DAYS;
  return { change, dayVolume, volumeRatio: prior > 0 ? dayVolume / prior : null };
}

export function band(change) {
  if (change >= 100) return 'up100';
  if (change >= 50) return 'up50';
  if (change >= MIN_MOVE_PCT) return 'up20';
  if (change <= -35) return 'down35';
  if (change <= -MIN_MOVE_PCT) return 'down20';
  return null;
}

export const BAND_LABEL = {
  up100: 'up 100% or more in 24h',
  up50: 'up 50–100% in 24h',
  up20: 'up 20–50% in 24h',
  down35: 'down 35% or more in 24h',
  down20: 'down 20–35% in 24h',
};

const surgeKey = (ratio) => (Number.isFinite(ratio) ? (ratio >= SURGE_RATIO ? 'surge' : 'calm') : null);

/**
 * Every qualifying move for one token, observed on a 6-hourly grid with no
 * look-ahead; after a move is taken, its 24h outcome window is skipped so no
 * two observations of a token overlap.
 * @returns {{at: number, change: number, volumeRatio: number|null, next24: number, retrace: number}[]}
 */
export function findEvents(series) {
  const events = [];
  for (let i = 0; i + DAY_HOURS < series.length; i += 1) {
    if (series[i].ts % (GRID_HOURS * HOUR) !== 0) continue;
    const features = featuresAt(series, i);
    if (!features || !band(features.change) || features.dayVolume < MIN_EVENT_VOLUME_USD) continue;
    const start = series[i - DAY_HOURS].close;
    const now = series[i].close;
    const later = series[i + DAY_HOURS].close;
    events.push({
      at: series[i].ts,
      change: features.change,
      volumeRatio: features.volumeRatio,
      next24: (later / now - 1) * 100,
      // Share of the move undone 24h later: 1 = back to where it started.
      retrace: (now - later) / (now - start),
    });
    i += DAY_HOURS - 1;
  }
  return events;
}

/** Unconditional next-24h return on the same grid: the comparison baseline. */
export function baselineReturns(series) {
  const out = [];
  for (let i = DAY_HOURS * (PRIOR_DAYS + 1); i + DAY_HOURS < series.length; i += DAY_HOURS) {
    if (featuresAt(series, i).dayVolume >= MIN_EVENT_VOLUME_USD) out.push((series[i + DAY_HOURS].close / series[i].close - 1) * 100);
  }
  return out;
}

const quantile = (sorted, q) => {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

const round1 = (value) => (value === null ? null : Math.round(value * 10) / 10);

/**
 * 90% interval for the median, resampling whole days: moves cluster on
 * market-wide days, so days, not moves, are the independent units.
 * Seeded, so the same history always gives the same interval.
 */
export function medianInterval(events, rounds = 1000) {
  const days = new Map();
  for (const event of events) {
    const day = Math.floor(event.at / 86400);
    days.set(day, [...(days.get(day) ?? []), event.next24]);
  }
  const groups = [...days.values()];
  if (groups.length < 5) return null;
  // mulberry32: a small, full-period seeded generator.
  let seed = 42;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const medians = [];
  for (let r = 0; r < rounds; r += 1) {
    const sample = [];
    for (let k = 0; k < groups.length; k += 1) sample.push(...groups[Math.floor(rand() * groups.length)]);
    medians.push(quantile(sample.sort((a, b) => a - b), 0.5));
  }
  medians.sort((a, b) => a - b);
  return [round1(quantile(medians, 0.05)), round1(quantile(medians, 0.95))];
}

/** Outcome statistics for a set of events. */
export function summarize(events) {
  const next = events.map((event) => event.next24).sort((a, b) => a - b);
  return {
    n: events.length,
    tokens: new Set(events.map((event) => event.token)).size,
    // Moves cluster on market-wide days: distinct days show how independent they are.
    days: new Set(events.map((event) => Math.floor(event.at / 86400))).size,
    median: round1(quantile(next, 0.5)),
    p25: round1(quantile(next, 0.25)),
    p75: round1(quantile(next, 0.75)),
    continued: round1((100 * events.filter((event) => Math.sign(event.next24) === Math.sign(event.change)).length) / Math.max(1, events.length)),
    gaveBackHalf: round1((100 * events.filter((event) => event.retrace >= 0.5).length) / Math.max(1, events.length)),
    interval: events.every((event) => Number.isFinite(event.at)) ? medianInterval(events) : null,
  };
}

/** Groups events by direction band, with and without the volume-surge split. */
export function buildTable(events) {
  const groups = new Map();
  const add = (key, event) => groups.set(key, [...(groups.get(key) ?? []), event]);
  for (const event of events) {
    const b = band(event.change);
    add(b, event);
    const surge = surgeKey(event.volumeRatio);
    if (surge) add(`${b}:${surge}`, event);
  }
  return Object.fromEntries([...groups].map(([key, list]) => [key, summarize(list)]));
}

/**
 * Picks the most specific bucket with enough history for today's move.
 * @returns {null | {key: string, label: string, surge: string|null, stats: object}}
 */
export function matchTrack(table, { change, volumeRatio }) {
  const b = band(change);
  if (!b || !table) return null;
  const surge = surgeKey(volumeRatio);
  for (const key of surge ? [`${b}:${surge}`, b] : [b]) {
    const stats = table[key];
    if (stats && stats.n >= MIN_BUCKET) {
      const withSurge = key.includes(':');
      return { key, label: BAND_LABEL[b], surge: withSurge ? surge : null, stats };
    }
  }
  return null;
}
