import { formatPct } from '../format.js';
import { headlineDirection, mentionStrength } from './match.js';

// Links every piece of evidence about a move onto one timeline, picks the most
// likely cause, and says how sure it is. Pure: all inputs are already fetched.

const HOUR = 60 * 60 * 1000;
const LEAD_WINDOW_MS = 12 * HOUR; // a story up to 12h before the move can be its cause
const LEAD_GRACE_MS = 30 * 60 * 1000; // or break as the move starts
const STRONG_LEAD_MS = 2 * HOUR; // 'strong' needs the story shortly before the leg
const NEWS_LOOKBACK_MS = 48 * HOUR;
const INSIGHT_LOOKBACK_MS = 72 * HOUR;
const LAUNCH_WINDOW_MS = 72 * HOUR;
const FRESH_LAUNCH_MS = 12 * HOUR;
const MIN_LAUNCH_SHARE = 0.1;
const SECTOR_MIN_PCT = 5;
const STRONG_VOLUME_MULTIPLE = 3;
const MAX_SECTOR_WEIGHT = 0.3; // above this, the 'sector' move is mostly the token itself
const MAX_TIMELINE = 7;
const CONCENTRATED_TOP10 = 0.4;

const RANK = { strong: 2, possible: 1, none: 0 };
const RANK_STRENGTH = { ticker: 3, name: 2, weak: 1 };
const KIND_ORDER = ['launch', 'news', 'insight', 'promotion', 'sector'];
const PROMOTION_LOOKBACK_MS = 24 * HOUR;
const MAX_DESCRIPTION = 220;
const X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const TELEGRAM_HANDLE = /^[A-Za-z0-9_]{5,32}$/;

const time = (value) => {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

export function relativeSpan(ms) {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}

// Third-party text is capped before it reaches the API response or the page.
const clip = (text, max) => (typeof text === 'string' ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : '');

const utcClock = (ms) => `${new Date(ms).toISOString().slice(11, 16)} UTC`;

/** News + insights that name the token, with their timing relative to the move. */
function storyEvidence({ coin, news, insights, anchor, now }) {
  const moveDirection = Math.sign(coin.price_change_percentage_24h);
  const isItem = (item) => item !== null && typeof item === 'object';
  const stories = [
    ...news.filter(isItem).map((item) => ({ type: 'news', at: time(item.posted_at), title: item.title, source: clip(item.source_name, 60) || 'News', url: typeof item.url === 'string' && item.url.length <= 500 ? item.url : null, lookback: NEWS_LOOKBACK_MS })),
    ...insights.filter(isItem).map((item) => ({ type: 'insight', at: time(item.posted_at), title: item.title, source: 'CoinGecko Insights', url: `https://www.coingecko.com/en/coins/${coin.id}`, lookback: INSIGHT_LOOKBACK_MS })),
  ];
  return stories
    .filter((story) => story.at !== null && story.at <= now && now - story.at <= story.lookback && typeof story.title === 'string')
    .map((story) => ({ ...story, title: clip(story.title, 200), id: `${story.type}|${story.at}|${story.url ?? story.title}` }))
    .map((story) => ({ ...story, strength: mentionStrength(story.title, coin), direction: headlineDirection(story.title) }))
    .filter((story) => story.strength !== null)
    .map((story) => {
      // A bullish story cannot explain a drop (or vice versa): keep it as context.
      if (story.direction !== 0 && story.direction !== moveDirection) return { ...story, role: 'context', note: 'points the other way, not counted' };
      if (anchor === null) return { ...story, role: now - story.at <= 24 * HOUR ? 'lead' : 'context' };
      if (story.at > anchor + LEAD_GRACE_MS) return { ...story, role: 'coverage' };
      return { ...story, role: anchor - story.at <= LEAD_WINDOW_MS ? 'lead' : 'context' };
    });
}

function storyCandidate(stories, anchor, timing, now) {
  const leads = stories.filter((story) => story.role === 'lead');
  if (leads.length === 0) return null;
  // Closest to the move wins; prefer headlines that name the token outright.
  const best = [...leads].sort((a, b) => (RANK_STRENGTH[b.strength] - RANK_STRENGTH[a.strength]) || (b.at - a.at))[0];
  const before = anchor === null || best.at <= anchor;
  const spiky = (timing?.volumeMultiple ?? 0) >= STRONG_VOLUME_MULTIPLE;
  const aligned = best.direction !== 0;
  const close = anchor !== null && before && anchor - best.at <= STRONG_LEAD_MS;
  const confidence = best.strength !== 'weak' && aligned && close && spiky ? 'strong' : 'possible';
  const when =
    anchor === null ? `${relativeSpan(now - best.at)} ago` : before ? `${relativeSpan(anchor - best.at)} before the sharpest leg` : 'as the move began';
  const label = best.type === 'insight' ? `CoinGecko insight “${best.title}”` : `“${best.title}” (${best.source})`;
  return { kind: best.type, confidence, verdict: `Likely catalyst: ${label}, posted ${when}.`, story: best };
}

// Launches explain run-ups, not dumps; 'strong' also needs a volume spike.
const launchConfidence = (anchor, gap, timing) =>
  anchor !== null && gap <= FRESH_LAUNCH_MS && (timing?.volumeMultiple ?? 0) >= STRONG_VOLUME_MULTIPLE ? 'strong' : 'possible';

function graduationCandidate({ coin, profile, anchor, now, timing }) {
  if (!(coin.price_change_percentage_24h > 0)) return null;
  const reference = anchor ?? now;
  const graduated = time(profile?.graduatedAt);
  if (graduated === null || graduated > reference || reference - graduated > LAUNCH_WINDOW_MS) return null;
  const gap = reference - graduated;
  return {
    kind: 'launch',
    confidence: launchConfidence(anchor, gap, timing),
    verdict: `Likely catalyst: it graduated from its launchpad bonding curve to an open DEX pool ${relativeSpan(gap)} before ${anchor === null ? 'now' : 'the sharpest leg'}, opening it to all traders.`,
    pool: { name: 'Launchpad graduation', dex: 'DEX', createdAt: profile.graduatedAt },
    entryLabel: 'Graduates from launchpad to an open DEX pool',
  };
}

function launchCandidate({ coin, dex, anchor, now, timing }) {
  if (!(coin.price_change_percentage_24h > 0)) return null;
  const reference = anchor ?? now;
  const pools = (dex?.pools ?? []).filter((pool) => {
    const created = time(pool.createdAt);
    return created !== null && created <= reference && reference - created <= LAUNCH_WINDOW_MS && (pool.volumeShare ?? 0) >= MIN_LAUNCH_SHARE;
  });
  if (pools.length === 0) return null;
  const pool = [...pools].sort((a, b) => time(b.createdAt) - time(a.createdAt))[0];
  const gap = reference - time(pool.createdAt);
  const graduated = /pumpswap/i.test(pool.dex) && /pump$/.test(dex?.address ?? '');
  const tail = graduated ? ', consistent with a pump.fun token graduating to its first DEX pool' : '';
  return {
    kind: 'launch',
    confidence: launchConfidence(anchor, gap, timing),
    verdict: `Likely catalyst: the ${pool.name} pool on ${pool.dex} opened ${relativeSpan(gap)} before ${anchor === null ? 'now' : 'the sharpest leg'}${tail}.`,
    pool,
  };
}

/** Paid DexScreener promotion shortly before the leg: someone paid to push it. Never 'strong'. */
function promotionCandidate({ coin, promotions, anchor, now }) {
  if (!(coin.price_change_percentage_24h > 0) || !Array.isArray(promotions)) return null;
  const reference = anchor ?? now;
  const window = anchor === null ? PROMOTION_LOOKBACK_MS : LEAD_WINDOW_MS;
  const before = promotions.filter((event) => {
    const at = time(event.at);
    return at !== null && at <= reference + LEAD_GRACE_MS && reference - at <= window && event.kind !== 'profile';
  });
  if (before.length === 0) return null;
  const best = [...before].sort((a, b) => time(b.at) - time(a.at))[0];
  const gap = reference - time(best.at);
  const when =
    anchor === null ? `${relativeSpan(gap)} ago` : gap >= 0 ? `${relativeSpan(gap)} before the sharpest leg` : 'as the sharpest leg began';
  return {
    kind: 'promotion',
    confidence: 'possible',
    verdict: `Possible catalyst: someone paid for ${best.phrase} ${when}. Paid promotion puts a token in front of DexScreener's traders; it shows a push, not that the push caused the move.`,
    promotion: best,
  };
}

function sectorCandidate(coin, sector) {
  const change = coin.price_change_percentage_24h;
  if (!sector || !Number.isFinite(sector.change) || Math.abs(sector.change) < SECTOR_MIN_PCT) return null;
  if (Math.sign(sector.change) !== Math.sign(change)) return null;
  const weight = coin.market_cap > 0 && sector.marketCap > 0 ? coin.market_cap / sector.marketCap : null;
  if (weight === null || weight > MAX_SECTOR_WEIGHT) return null;
  // A sector move shows a tailwind, not this token's trigger: never 'strong'.
  return {
    kind: 'sector',
    confidence: 'possible',
    verdict: `Likely catalyst: its sector, ${sector.name}, moved ${formatPct(sector.change)} in 24h, so this rode a sector-wide move.`,
  };
}

function fallback({ dex, venues, newsChecked, promotionsChecked }) {
  const top = (venues ?? []).slice(0, 2);
  if (top.length > 0) {
    const where = top.map((venue) => `${venue.name} (${Math.round(venue.share * 100)}%)`).join(' and ');
    return {
      kind: 'venue',
      confidence: 'none',
      verdict: `${newsChecked ? 'No published catalyst found.' : 'CoinGecko news could not be checked right now.'} Most of the volume traded on ${where}, off Solana: the move played out on centralized exchanges.`,
    };
  }
  const trades = dex && dex.buys + dex.sells > 0 ? ` across ${(dex.buys + dex.sells).toLocaleString('en-US')} DEX trades` : '';
  if (!newsChecked) {
    return { kind: 'unchecked', confidence: 'none', verdict: `CoinGecko news and insights could not be checked right now, so no cause is named yet${trades ? `; the move came${trades}` : ''}.` };
  }
  return {
    kind: 'flow',
    confidence: 'none',
    verdict: `No published catalyst in CoinGecko news or insights${promotionsChecked ? ' and no paid DexScreener promotion before it' : ''}, so this looks flow-driven: trading itself moved the price${trades}, not a headline.`,
  };
}

/** Conditions that let a move run this far, whatever started it. */
function amplifiers({ profile }) {
  const lines = [];
  if (profile?.top10Share >= CONCENTRATED_TOP10) {
    const holders = profile.holders ? ` of ${profile.holders.toLocaleString('en-US')} holders` : '';
    lines.push(`Supply is concentrated: the top 10 wallets${holders} hold ${Math.round(profile.top10Share * 100)}%, counting pools and treasury wallets.`);
  }
  return lines;
}

function timingSentence(timing) {
  if (!timing) return null;
  const multiple = timing.volumeMultiple;
  const shown = multiple >= 50 ? 'over 50' : multiple >= 10 ? Math.round(multiple) : multiple?.toFixed(1);
  const volume = Number.isFinite(multiple) && multiple >= 1.5 ? `, on ${shown}× the day's typical volume` : '';
  return `Sharpest leg: ${formatPct(timing.change)} in ${timing.minutes} min from ${utcClock(time(timing.start))}${volume}.`;
}

/** Promotions near the move: before it they lead, after it they are coverage. */
function promotionEntries(promotions, anchor, now, causeAt, up) {
  if (!Array.isArray(promotions)) return [];
  const from = (anchor ?? now) - (anchor === null ? PROMOTION_LOOKBACK_MS : LEAD_WINDOW_MS);
  return promotions
    .filter((event) => {
      const at = time(event.at);
      return at !== null && at >= from && at <= now;
    })
    .map((event) => ({
      at: event.at,
      type: 'promotion',
      role: event.at === causeAt ? 'cause' : anchor !== null && time(event.at) > anchor + LEAD_GRACE_MS ? 'coverage' : up ? 'lead' : 'context',
      // Promotion pushes a price up: before a drop it is context, not a cause.
      note: !up && (anchor === null || time(event.at) <= anchor + LEAD_GRACE_MS) ? 'came before a drop, not counted' : null,
      label: event.label,
      source: 'DexScreener',
      url: event.url,
    }));
}

// A token controls its own website link: show the real hostname so a lookalike domain is visible.
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

/** The project's own description and links, from GeckoTerminal token info. Third-party text: validated and capped. */
function projectOf(profile) {
  if (!profile) return null;
  const links = [
    X_HANDLE.test(profile.twitter ?? '') ? { label: 'X', url: `https://x.com/${profile.twitter}` } : null,
    TELEGRAM_HANDLE.test(profile.telegram ?? '') ? { label: 'Telegram', url: `https://t.me/${profile.telegram}` } : null,
    ...(Array.isArray(profile.websites) ? profile.websites : [])
      .filter((url) => typeof url === 'string' && url.length <= 200 && /^https:\/\/[^\s]+$/.test(url))
      .slice(0, 2)
      .map((url) => ({ label: /^https:\/\/(x|twitter)\.com\//.test(url) ? 'X community' : hostOf(url), url }))
      .filter((link) => link.label),
  ].filter(Boolean);
  const description = clip(profile.description?.trim(), MAX_DESCRIPTION);
  if (links.length === 0 && !description) return null;
  return { description: description || null, links };
}

function buildTimeline({ timing, stories, launch, anchor, causeId, promotions = [] }) {
  const entries = [];
  if (timing) {
    entries.push({ at: timing.start, type: 'move', role: 'move', label: `Sharpest leg starts: ${formatPct(timing.change)} in ${timing.minutes} min` });
  }
  if (launch) {
    entries.push({ at: launch.pool.createdAt, type: 'pool', role: 'cause', label: launch.entryLabel ?? `${launch.pool.name} pool opens on ${launch.pool.dex}` });
  }
  for (const story of stories) {
    entries.push({
      at: new Date(story.at).toISOString(),
      type: story.type,
      role: story.id === causeId ? 'cause' : story.role,
      note: story.note ?? null,
      label: story.title,
      source: story.source,
      url: story.url,
    });
  }
  entries.push(...promotions);
  // Keep the move and the cited cause; fill the rest with the latest entries.
  const pinned = entries.filter((entry) => entry.role === 'move' || entry.role === 'cause');
  const rest = entries.filter((entry) => !pinned.includes(entry)).sort((a, b) => time(b.at) - time(a.at)).slice(0, Math.max(0, MAX_TIMELINE - pinned.length));
  return [...pinned, ...rest]
    .sort((a, b) => time(a.at) - time(b.at))
    .map((entry) => ({ ...entry, relative: anchor === null ? null : relativeOffset(time(entry.at) - anchor) }));
}

const relativeOffset = (ms) => (Math.abs(ms) < 60000 ? 'at the move' : `${relativeSpan(ms)} ${ms < 0 ? 'before' : 'after'}`);

/**
 * @returns {{confidence: 'strong'|'possible'|'none', kind: string, verdict: string, timing: string|null, amplifiers: string[], timeline: object[], checked: string[]}}
 */
export function linkCatalysts({ coin, timing = null, news = [], insights = [], dex = null, sector = null, venues = null, profile = null, promotions = null, unavailable = [], now = Date.now() }) {
  const anchor = timing ? time(timing.start) : null;
  const stories = storyEvidence({ coin, news: news ?? [], insights: insights ?? [], anchor, now });
  const launch = graduationCandidate({ coin, profile, anchor, now, timing }) ?? launchCandidate({ coin, dex, anchor, now, timing });
  const promotion = promotionCandidate({ coin, promotions, anchor, now });
  const candidates = [launch, storyCandidate(stories, anchor, timing, now), promotion, sectorCandidate(coin, sector)].filter(Boolean);
  const best = candidates.sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))[0];
  const newsChecked = !(unavailable.includes('news') && unavailable.includes('insights'));
  const promotionsChecked = Array.isArray(promotions) && !unavailable.includes('promotion');
  const up = coin.price_change_percentage_24h > 0;
  const nearby = promotionEntries(promotions, anchor, now, null, up);
  // Only claim "no promotion before it" when there truly was none in the window.
  const noPromotion = promotionsChecked && !nearby.some((entry) => entry.role !== 'coverage');
  const pick = best ?? fallback({ dex, venues, newsChecked, promotionsChecked: noPromotion });
  return {
    confidence: pick.confidence,
    kind: pick.kind,
    verdict: pick.verdict,
    timing: timingSentence(timing),
    // What the verdict leans on, so the UI can link each piece to CoinGecko.
    refs: {
      sector: sector?.id ? { id: sector.id, name: sector.name } : null,
      venues: pick.kind === 'venue' ? (venues ?? []).slice(0, 2).filter((venue) => venue.id).map(({ id, name }) => ({ id, name })) : [],
    },
    amplifiers: amplifiers({ profile }),
    project: projectOf(profile),
    timeline: buildTimeline({
      timing,
      stories,
      launch: pick.kind === 'launch' ? launch : null,
      anchor,
      causeId: pick.story?.id,
      promotions: promotionEntries(promotions, anchor, now, pick.kind === 'promotion' ? pick.promotion.at : null, up),
    }),
    checked: [
      ['news', 'CoinGecko news'],
      ['insights', 'CoinGecko insights'],
      ['timing', '15-min price and volume'],
      ['sector', 'sector moves'],
      ['profile', 'holders and launchpad'],
    ]
      .filter(([source]) => !unavailable.includes(source))
      .map(([, label]) => label)
      .concat(venues ? ['exchange volume'] : [])
      .concat(promotionsChecked ? ['DexScreener promotions'] : []),
  };
}
