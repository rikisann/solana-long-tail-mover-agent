// Pins down *when* a move happened from 15-minute on-chain candles, so the
// linker can tell a cause (before the move) from coverage (after it).

const CANDLE_MINUTES = 15;
const MAX_WINDOW_CANDLES = 4; // look for the sharpest 15-60 minute leg
const DAY_SECONDS = 24 * 60 * 60;
// A leg smaller than this share of the day's move is noise, not 'the' move.
const MIN_LEG_SHARE = 0.25;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** GeckoTerminal OHLCV rows ([ts, o, h, l, c, v], any order) -> last 24h, oldest first. */
export function lastDayCandles(rows, now = Date.now()) {
  const cutoff = now / 1000 - DAY_SECONDS;
  const latest = now / 1000;
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => Array.isArray(row) && row.length >= 6 && row.slice(0, 6).every(Number.isFinite))
    .map(([ts, open, high, low, close, volume]) => ({ ts, open, high, low, close, volume }))
    .filter((candle) => candle.ts >= cutoff && candle.ts <= latest && candle.open > 0 && candle.close > 0)
    .sort((a, b) => a.ts - b.ts);
}

/**
 * Finds the sharpest 15-60 minute leg in the direction of the 24h move.
 * Returns null when there is no leg in that direction or too little data.
 */
export function moveTiming(rows, change24h, now = Date.now()) {
  const candles = lastDayCandles(rows, now);
  if (candles.length < 8 || !Number.isFinite(change24h) || change24h === 0) return null;
  const direction = Math.sign(change24h);

  let best = null;
  for (let i = 0; i < candles.length; i += 1) {
    for (let k = 1; k <= MAX_WINDOW_CANDLES && i + k - 1 < candles.length; k += 1) {
      const change = candles[i + k - 1].close / candles[i].open - 1;
      if (direction * change > 0 && (!best || direction * change > direction * best.change)) best = { i, k, change };
    }
  }
  if (!best) return null;
  // Compare in log terms so +900% days and -30% days are judged alike.
  const legLog = Math.abs(Math.log(1 + best.change));
  const dayLog = Math.abs(Math.log(1 + change24h / 100));
  if (dayLog > 0 && legLog < MIN_LEG_SHARE * dayLog) return null;

  const window = candles.slice(best.i, best.i + best.k);
  const typical = median(candles.map((candle) => candle.volume));
  const windowVolume = window.reduce((sum, candle) => sum + candle.volume, 0) / best.k;
  return {
    start: new Date(candles[best.i].ts * 1000).toISOString(),
    // Quiet candles are omitted, so measure the span from timestamps.
    minutes: Math.round((candles[best.i + best.k - 1].ts - candles[best.i].ts) / 60) + CANDLE_MINUTES,
    change: best.change * 100,
    volumeMultiple: typical > 0 ? windowVolume / typical : null,
  };
}
