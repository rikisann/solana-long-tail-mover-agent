import { explainOnchain, momentumSentence } from './explain-flow.js';
import { formatPct, formatPrice, formatUsd } from './format.js';

// Every sentence here is derived from the CoinGecko market data passed in.
// No news, no social claims: nothing the numbers cannot support.

const TOKEN_SPECIFIC_GAP_PCT = 5;
const BIG_MOVE_PCT = 20;
const FLAT_MARKET_PCT = 2;

const baselineOf = ({ solChange24h = null, medianChange24h = null } = {}) => medianChange24h ?? solChange24h;

/** One plain sentence, e.g. "ETCHY jumped 47% while the market stayed flat". */
export function moveTitle(coin, context = {}) {
  const change = coin.price_change_percentage_24h;
  const big = Math.abs(change) >= BIG_MOVE_PCT;
  const verb = change >= 0 ? (big ? 'jumped' : 'rose') : big ? 'plunged' : 'fell';
  const subject = `${(coin.symbol ?? '').toUpperCase()} ${verb} ${Math.abs(change).toFixed(Math.abs(change) < 10 ? 1 : 0)}%`;
  const baseline = baselineOf(context);
  if (baseline === null) return `${subject} in 24 hours`;
  if (Math.abs(change - baseline) < TOKEN_SPECIFIC_GAP_PCT) return `${subject}, in step with the market`;
  if (Math.abs(baseline) < FLAT_MARKET_PCT) return `${subject} while the market stayed flat`;
  if ((baseline >= 0) !== (change >= 0)) return `${subject} against the market`;
  return change > baseline ? `${subject}, well ahead of the market` : `${subject}, well behind the market`;
}
const NEAR_ATH_PCT = -20;

function relativeSentence(coin, { solChange24h = null, medianChange24h = null } = {}) {
  const change = coin.price_change_percentage_24h;
  const opening = `${coin.name} is ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% over 24 hours`;
  const benchmarks = [
    solChange24h === null ? null : `SOL moved ${formatPct(solChange24h)}`,
    medianChange24h === null ? null : `the median Solana-ecosystem token moved ${formatPct(medianChange24h)}`,
  ].filter(Boolean);
  if (benchmarks.length === 0) return `${opening}.`;

  const baseline = baselineOf({ solChange24h, medianChange24h });
  const tokenSpecific = Math.abs(change - baseline) >= TOKEN_SPECIFIC_GAP_PCT;
  const verdict = tokenSpecific
    ? 'so this looks token-specific rather than market-wide'
    : 'so it is largely moving with the broader market';
  return `${opening}, while ${benchmarks.join(' and ')}, ${verdict}.`;
}

export function turnoverRatio(coin) {
  if (!Number.isFinite(coin.market_cap) || coin.market_cap <= 0) return null;
  return coin.total_volume / coin.market_cap;
}

function volumeSentence(coin) {
  const volume = formatUsd(coin.total_volume);
  const turnover = turnoverRatio(coin);
  if (turnover === null) return `It traded ${volume} in the last 24 hours.`;

  const share = `${Math.round(turnover * 100)}% of its ${formatUsd(coin.market_cap)} market cap`;
  if (turnover >= 0.5) return `It traded ${volume}, ${share}: unusually heavy turnover, so a lot of money is behind the move.`;
  if (turnover >= 0.15) return `It traded ${volume}, ${share}: heavy turnover, so the move has real trading behind it.`;
  if (turnover >= 0.05) return `It traded ${volume}, ${share}: moderate turnover.`;
  return `It traded ${volume}, only ${share}: light turnover, so the move came on thin trading and is easier to reverse.`;
}

export function rangePosition(coin) {
  const { high_24h: high, low_24h: low, current_price: price } = coin;
  if (![high, low, price].every(Number.isFinite) || high <= low) return null;
  return Math.min(1, Math.max(0, (price - low) / (high - low)));
}

function rangeSentence(coin) {
  const position = rangePosition(coin);
  if (position === null) return '';
  const range = `${formatPrice(coin.low_24h)}–${formatPrice(coin.high_24h)}`;
  if (coin.price_change_percentage_24h >= 0) {
    if (position >= 0.75) return `Price is holding near the top of its 24h range (${range}), so the gain has stuck so far.`;
    if (position <= 0.35) return `Price has given back much of the gain and sits low in its 24h range (${range}).`;
    return `Price sits mid-range (${range}) after pulling back from the high.`;
  }
  if (position <= 0.25) return `Price is still near the bottom of its 24h range (${range}), with no bounce yet.`;
  if (position >= 0.65) return `Price has bounced back toward the top of its 24h range (${range}).`;
  return `Price sits mid-range (${range}) after bouncing off the low.`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function athSetWithin24h(coin, now) {
  const athTime = Date.parse(coin.ath_date ?? '');
  return Number.isFinite(coin.ath) && Number.isFinite(athTime) && now - athTime <= DAY_MS;
}

function watchPoints(coin, now) {
  const points = [];
  const high = formatPrice(coin.high_24h);
  const low = formatPrice(coin.low_24h);
  if (Number.isFinite(coin.high_24h) && Number.isFinite(coin.low_24h)) {
    points.push(
      coin.price_change_percentage_24h >= 0
        ? `A push above the 24h high of ${high} extends the move; a drop below ${low} erases it.`
        : `Whether the 24h low of ${low} holds; reclaiming ${high} would undo the drop.`,
    );
  }
  points.push(`Whether volume stays near ${formatUsd(coin.total_volume)}: if it dries up, the move has less behind it.`);
  if (athSetWithin24h(coin, now)) {
    points.push(`It set a new all-time high of ${formatPrice(coin.ath)} in the last 24 hours: no earlier price level sits above it.`);
  } else if (Number.isFinite(coin.ath_change_percentage) && coin.ath_change_percentage > NEAR_ATH_PCT) {
    points.push(`It is ${Math.abs(coin.ath_change_percentage).toFixed(0)}% below its all-time high of ${formatPrice(coin.ath)}.`);
  }
  return points;
}

/**
 * @param coin   CoinGecko /coins/markets row (with 1h/7d changes when available)
 * @param context market backdrop from marketContext()
 * @param options.dex  summarizeDex() result, or null without on-chain data
 */
export function explainMove(coin, context = {}, { now = Date.now(), dex = null } = {}) {
  const symbol = (coin.symbol ?? '').toUpperCase();
  if (!Number.isFinite(coin.price_change_percentage_24h)) {
    return {
      title: `${symbol}: no 24h price data yet`,
      headline: `${symbol} has no 24h price change on CoinGecko right now`,
      brief: 'CoinGecko has no 24-hour price change for this token at the moment, so there is no move to explain yet.',
      onchain: null,
      watch: [],
    };
  }
  const timing = momentumSentence(coin) || rangeSentence(coin);
  return {
    title: moveTitle(coin, context),
    headline: `${symbol} ${formatPct(coin.price_change_percentage_24h)} in 24h on ${formatUsd(coin.total_volume)} volume`,
    brief: [relativeSentence(coin, context), volumeSentence(coin), timing].filter(Boolean).join(' '),
    onchain: explainOnchain(coin, dex),
    watch: watchPoints(coin, now),
  };
}
