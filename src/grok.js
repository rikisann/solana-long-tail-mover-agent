// "What is X saying?" for one token: Grok (xAI) searches X and returns short points,
// each tied to the posts it came from. Guardrails, enforced here and not left to the
// model: a point survives only if every post it cites is one Grok actually fetched
// (its citations), it is worded as what posts say, and it makes no accusation.

const XAI_RESPONSES = 'https://api.x.ai/v1/responses';
const FETCH_TIMEOUT_MS = 50_000;
const DEFAULT_MODEL = 'grok-4.7';
const MAX_TURNS = 3;
const MAX_POINTS = 5;
const MAX_POSTS_PER_POINT = 3;
const MAX_POINT_TEXT = 280;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_WINDOW_DAYS = 7;
const DEFAULT_LOOKBACK_DAYS = 3;
// xAI prices: X Search $5 per 1k posts and $10 per 1k profiles; grok-4.7 tokens $2 in, $6 out per 1M.
const USD = { post: 0.005, profile: 0.01, inputToken: 2 / 1e6, outputToken: 6 / 1e6 };
export const GROK_ESTIMATE_USD = 0.5;

const STATUS_URL = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15}|i)\/status\/(\d{1,20})(?:[/?#].*)?$/;
// A point must open as what posts say, or as what one cited author posted.
const ATTRIBUTION = /^(?:posts (?:say|claim)\b|@([A-Za-z0-9_]{1,15}) posted\b)/i;
const MENTION = /@([A-Za-z0-9_]{1,15})/g;
// Accusations of intent stay out, even attributed: a wrong one names and defames someone.
const ACCUSATION =
  /\b(scam\w*|rug\w*|fraud\w*|ponzi|honeypot\w*|fake\w*|stole|steal\w*|theft|thie\w*|dump\w*|exit liquidity|insiders?|manipulat\w*|wash[- ]?trad\w*|bundl\w*|drain\w*|hack\w*|exploit\w*|shill\w*|cabal\w*|snip(?:e|er|ers|ed|ing)\b|launder\w*|criminal\w*|lie[ds]?|liars?|mislead\w*|deceiv\w*|devs? sold|sold (?:on|into) (?:holders|buyers|retail))/i;

const list = (value) => (Array.isArray(value) ? value : []);

export class XaiError extends Error {}

export const xaiKey = () => process.env.XAI_API_KEY ?? '';
export const xaiModel = () => process.env.XAI_MODEL || DEFAULT_MODEL;

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Days to search (to is exclusive): from the day before the sharpest leg, at most 7 days back. */
export function searchWindow(legStart, now = Date.now()) {
  const leg = Date.parse(legStart ?? '');
  const earliest = now - MAX_WINDOW_DAYS * DAY_MS;
  const from = Number.isFinite(leg) ? Math.max(leg - DAY_MS, earliest) : now - DEFAULT_LOOKBACK_DAYS * DAY_MS;
  return { from: isoDay(Math.min(from, now)), to: isoDay(now + DAY_MS) };
}

const SYSTEM = [
  'You summarize what posts on X say about one Solana token, for a tool that explains price moves.',
  'Use only posts that contain the token mint address, or that clearly mean this exact token (its name with its ticker, or a link to its chart).',
  'Ignore posts about other tokens that share the ticker.',
  'Look for what posts say could explain the move: listings, launches, partnerships, product news, known accounts calling it, memes or trends.',
  'Reply with JSON only, no prose and no markdown: {"points":[{"text":"...","posts":["https://x.com/<handle>/status/<id>"]}]}.',
  `At most ${MAX_POINTS} points. Each text is one sentence that starts with "Posts say", "Posts claim" or "@handle posted" (handle being the author of a post it cites), mentions no other accounts, and cites 1 to ${MAX_POSTS_PER_POINT} post URLs you retrieved.`,
  'Never repeat accusations of scams, rugs, fraud, insider trading, manipulation or dumping against any person, project or wallet.',
  'No advice and no price predictions. If no relevant posts exist, reply {"points":[]}.',
].join(' ');

/** Request body for the xAI Responses API with the X Search tool. */
export function grokRequest({ name, symbol, mint, window, model = xaiModel() }) {
  const user = `Token: ${name} ($${symbol}). Solana mint address: ${mint}. What do posts on X between ${window.from} and ${window.to} say about it?`;
  return {
    model,
    input: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: user },
    ],
    tools: [{ type: 'x_search', from_date: window.from, to_date: window.to }],
    max_turns: MAX_TURNS,
  };
}

const statusOf = (url) => {
  const match = typeof url === 'string' ? STATUS_URL.exec(url.trim()) : null;
  return match ? { handle: match[1] === 'i' ? null : match[1], id: match[2] } : null;
};

/** Every X post Grok saw while answering, by post id: the only posts a point may cite. */
function citedPosts(body) {
  const urls = [
    ...list(body?.citations).map((c) => (typeof c === 'string' ? c : c?.url)),
    ...list(body?.output)
      .flatMap((item) => list(item?.content))
      .flatMap((part) => list(part?.annotations))
      .map((a) => a?.url),
  ];
  const byId = new Map();
  for (const status of urls.map(statusOf).filter(Boolean)) {
    if (!byId.get(status.id)?.handle) byId.set(status.id, status);
  }
  return byId;
}

function outputText(body) {
  if (typeof body?.output_text === 'string') return body.output_text;
  return list(body?.output)
    .filter((item) => item?.type === 'message')
    .flatMap((item) => list(item.content))
    .filter((part) => part?.type === 'output_text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

function parsePoints(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(parsed?.points) ? parsed.points : null;
  } catch {
    return null;
  }
}

/**
 * One point, kept only if every author it names is a verified author of a post it
 * cites, it is attributed, it makes no accusation, and it cites at least one post
 * Grok fetched. Authors come from Grok's citations, never from the model's text.
 */
function checkedPoint(point, cited) {
  const text = typeof point?.text === 'string' ? point.text.replace(/\s+/g, ' ').trim() : '';
  if (!text || text.length > MAX_POINT_TEXT || ACCUSATION.test(text)) return null;
  const posts = [];
  for (const status of list(point?.posts).map(statusOf).filter(Boolean)) {
    const seen = cited.get(status.id);
    if (!seen || posts.some((p) => p.id === status.id)) continue;
    posts.push({ id: status.id, handle: seen.handle, url: `https://x.com/${seen.handle ?? 'i'}/status/${status.id}` });
  }
  if (posts.length === 0) return null;
  const authors = new Set(posts.map((p) => p.handle?.toLowerCase()).filter(Boolean));
  const opening = ATTRIBUTION.exec(text);
  if (!opening || (opening[1] && !authors.has(opening[1].toLowerCase()))) return null;
  if ([...text.matchAll(MENTION)].some(([, handle]) => !authors.has(handle.toLowerCase()))) return null;
  return { text, posts: posts.slice(0, MAX_POSTS_PER_POINT) };
}

/** What a response cost in USD, from its usage block; the estimate if usage is missing. */
export function grokCost(body) {
  const usage = body?.usage;
  if (!usage) return GROK_ESTIMATE_USD;
  const tools = usage.server_side_tool_usage_details ?? {};
  const n = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const tokens = n(usage.input_tokens) * USD.inputToken + n(usage.output_tokens) * USD.outputToken;
  // Without the X Search counts the posts bill is unknown: never count it as free.
  if (!Number.isFinite(Number(tools.x_posts_fetched))) return Math.max(tokens, GROK_ESTIMATE_USD);
  return n(tools.x_posts_fetched) * USD.post + n(tools.x_users_fetched) * USD.profile + tokens;
}

/**
 * The checked summary from a Responses API body.
 * @returns {{points: {text: string, posts: {id: string, handle: string | null, url: string}[]}[], dropped: number, postsFetched: number}}
 */
export function grokSummaryFrom(body) {
  const raw = parsePoints(outputText(body));
  if (raw === null) throw new XaiError('Grok did not return a readable summary.');
  const cited = citedPosts(body);
  const points = raw.slice(0, MAX_POINTS).map((point) => checkedPoint(point, cited)).filter(Boolean);
  const fetched = Number(body?.usage?.server_side_tool_usage_details?.x_posts_fetched);
  return { points, dropped: Math.min(raw.length, MAX_POINTS) - points.length, postsFetched: Number.isFinite(fetched) ? fetched : cited.size };
}

/** Asks Grok about one token. Returns the checked summary and what it cost. */
export async function fetchGrokSummary({ name, symbol, mint, legStart, key = xaiKey(), now = Date.now() }) {
  if (!key) throw new XaiError('X summaries are not enabled on this deployment.');
  const window = searchWindow(legStart, now);
  const response = await fetch(XAI_RESPONSES, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(grokRequest({ name, symbol, mint, window })),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new XaiError(`Grok request failed (HTTP ${response.status}).`);
  const body = await response.json();
  return { ...grokSummaryFrom(body), window, costUsd: grokCost(body), model: xaiModel() };
}
