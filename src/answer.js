import { formatPct } from './format.js';

// Turns a token analysis into a short reply to the question that was asked.
// Pure, so the Ask panel and the cards can never disagree.

const LEVEL = { high: 'Red flags', caution: 'Some cautions', lower: 'No flags found', unknown: 'Too little data' };

const KIND = { venue: 'Exchange-driven', flow: 'Flow-driven', sector: 'Sector move', launch: 'Launch', promotion: 'Paid promotion' };

/** Chip label for what drove a move, or null when nothing was named. */
export function causeLabel(catalyst) {
  if (!catalyst || catalyst.kind === 'unchecked') return null;
  return KIND[catalyst.kind] ?? (catalyst.confidence === 'none' ? null : 'News-linked');
}

const present = (lines) => lines.filter((line) => typeof line === 'string' && line.trim() !== '');

function why(token) {
  const { catalyst, explanation } = token;
  return {
    lead: explanation?.title ? `${explanation.title}.` : `${token.symbol} moved ${formatPct(token.change24h)} in 24h.`,
    points: present([catalyst?.verdict ?? explanation?.brief, catalyst?.timing, catalyst?.amplifiers?.[0]]),
  };
}

function next(token) {
  const { track } = token;
  if (!track?.stats) {
    return {
      lead: `${token.symbol} moved ${formatPct(token.change24h)} in 24h. That is under the 20% threshold, so there is no group of past moves to compare it with.`,
      points: present([token.explanation?.title && `${token.explanation.title}.`]),
    };
  }
  const { stats, baseline } = track;
  const down = track.key.startsWith('down');
  const surge = track.surge === 'surge' ? ' on a volume surge' : track.surge === 'calm' ? ' without a volume surge' : '';
  return {
    lead: `After Solana tokens moved ${track.label}${surge}, the median next 24h was ${formatPct(stats.median)}, across ${stats.n} past moves.`,
    points: [
      `${Math.round(stats.continued)}% ${down ? 'fell further' : 'kept rising'}; ${Math.round(stats.gaveBackHalf)}% ${down ? 'won back' : 'gave back'} half or more.`,
      `Any 24h for these tokens: median ${formatPct(baseline.median)}.`,
      'Past outcomes, not a forecast. Tokens that collapsed are missing, so real outcomes were likely worse.',
    ],
  };
}

function risk(token) {
  const { risk: card } = token;
  if (!card?.checks?.length) return { lead: `No risk checks are available for ${token.symbol} right now.`, points: [] };
  const flagged = card.checks.filter((check) => check.status === 'warn' || check.status === 'bad');
  return {
    lead: `${LEVEL[card.level] ?? 'Checked'} for ${token.symbol}: ${card.summary}.`,
    points: [
      ...(flagged.length ? flagged : card.checks).map((check) => `${check.label}: ${check.detail}.`),
      'Passing these checks does not make a token safe.',
    ],
  };
}

function onchain(token) {
  const lines = token.explanation?.onchain;
  if (!lines?.length) {
    return { lead: `CoinGecko lists no active Solana DEX pools for ${token.symbol}, so its trading happened off-chain or elsewhere.`, points: [] };
  }
  return { lead: lines[0], points: lines.slice(1) };
}

const BY_INTENT = { why, next, risk, onchain };

/** { lead, points[] } answering `intent` ('why' | 'next' | 'risk' | 'onchain') about `token`. */
export function answerFor(token, intent) {
  return (BY_INTENT[intent] ?? why)(token);
}
