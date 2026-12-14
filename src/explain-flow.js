import { formatPct, formatUsd } from './format.js';

// Timing (1h / 7d) and on-chain flow sentences. Same rule as explain.js:
// every claim comes straight from the CoinGecko numbers passed in.

const HOUR_MOVE_PCT = 1.5;
const WEEK_MOVE_PCT = 5;
const FLOW_RATIO = 1.25;
const CEX_DOMINANT_SHARE = 0.1;
const RECENT_SHARE = 0.5;
const THIN_LIQUIDITY_RATIO = 0.25;

const count = (n) => Math.round(n).toLocaleString('en-US');
const share = (ratio) => `${ratio < 0.01 ? '<1' : Math.round(Math.min(ratio, 1) * 100)}%`;
const sameSign = (a, b) => (a >= 0) === (b >= 0);

/** "Is it still moving, and is today part of a bigger week?" or '' when nothing stands out. */
export function momentumSentence(coin) {
  const day = coin.price_change_percentage_24h;
  const hour = coin.price_change_percentage_1h_in_currency;
  const week = coin.price_change_percentage_7d_in_currency;
  const parts = [];
  if (Number.isFinite(hour) && Math.abs(hour) >= HOUR_MOVE_PCT) {
    parts.push(sameSign(hour, day) ? `is still moving (${formatPct(hour)} in the last hour)` : `has turned in the last hour (${formatPct(hour)})`);
  }
  if (Number.isFinite(week)) {
    if (sameSign(week, day) && Math.abs(week) >= Math.abs(day) + WEEK_MOVE_PCT) {
      parts.push(`extends a ${formatPct(week)} week`);
    } else if (!sameSign(week, day) && Math.abs(week) >= WEEK_MOVE_PCT) {
      parts.push(`cuts against a ${formatPct(week)} week`);
    }
  }
  return parts.length ? `It ${parts.join(' and ')}.` : '';
}

function flowSentence(coin, dex) {
  const { buys, sells } = dex;
  if (buys + sells === 0) return null;
  const trades = `${count(buys + sells)} trades on Solana DEXs in 24h: ${count(buys)} buys vs ${count(sells)} sells`;
  const ratio = sells > 0 ? buys / sells : Infinity;
  const up = coin.price_change_percentage_24h >= 0;
  if (ratio >= FLOW_RATIO) {
    return up ? `${trades}, so buyers made most of the trades.` : `${trades}: more buys than sells even as price fell, so fewer but larger sells may have driven the drop.`;
  }
  if (ratio <= 1 / FLOW_RATIO) {
    return up ? `${trades}: more sells than buys even as price rose, so fewer but larger buys may have driven the move.` : `${trades}, so sellers made most of the trades.`;
  }
  return `${trades}, roughly balanced.`;
}

function venueSentence(coin, dex) {
  if (!Number.isFinite(dex.volume24h) || dex.volume24h <= 0) return null;
  const dexShare = coin.total_volume > 0 ? dex.volume24h / coin.total_volume : null;
  if (dexShare !== null && dexShare < CEX_DOMINANT_SHARE) {
    return `Only ${share(dexShare)} of the ${formatUsd(coin.total_volume)} volume shows up in its main Solana DEX pools, so most of this move traded elsewhere, likely on centralized exchanges.`;
  }
  const { topPool } = dex;
  if (!topPool?.name) return null;
  const lead = topPool.volumeShare ? ` (${share(topPool.volumeShare)} of DEX volume)` : '';
  return `${formatUsd(dex.volume24h)} traded on Solana DEXs, led by the ${topPool.name} pool on ${topPool.dex}${lead}.`;
}

function detailSentences(dex) {
  const sentences = [];
  if (!Number.isFinite(dex.volume24h) || dex.volume24h <= 0) return sentences;
  if (Number.isFinite(dex.volume6h) && dex.volume6h / dex.volume24h >= RECENT_SHARE) {
    sentences.push(`${share(dex.volume6h / dex.volume24h)} of the day's DEX volume came in the last 6 hours, so the activity is recent.`);
  }
  if (dex.liquidity > 0 && dex.liquidity < dex.volume24h * THIN_LIQUIDITY_RATIO) {
    sentences.push(`DEX liquidity of ${formatUsd(dex.liquidity)} is thin next to that volume, so price moves easily in both directions.`);
  }
  return sentences;
}

/** On-chain section of the card, or null without DEX data. */
export function explainOnchain(coin, dex) {
  if (!dex) return null;
  const sentences = [flowSentence(coin, dex), venueSentence(coin, dex), ...detailSentences(dex)].filter(Boolean);
  return sentences.length ? sentences : null;
}
