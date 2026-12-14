import { formatPct } from '../../../src/format.js';

const monthYear = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const tone = (value) => (value > 0 ? 'up' : value < 0 ? 'down' : '');

/** "What usually happened next": outcomes of past moves like this one. */
export default function TrackRecord({ track }) {
  if (!track?.stats) return null;
  const { stats, baseline } = track;
  const down = track.key.startsWith('down');
  const [lo, hi] = stats.interval ?? [null, null];
  const unclear = lo === null || (lo < 0 && hi > 0);
  const ratio = track.volumeRatio >= 50 ? 'over 50' : track.volumeRatio >= 10 ? Math.round(track.volumeRatio) : track.volumeRatio;
  const surge =
    track.surge === 'surge'
      ? `, on a volume surge (${ratio}× the prior week's daily volume)`
      : track.surge === 'calm'
        ? `, without a volume surge (${ratio}× the prior week's daily volume)`
        : '';
  return (
    <section className="panel track" aria-label="What usually happened next">
      <div className="panel-head">
        <span className="panel-label">What usually happened next</span>
        <span className="badge neutral">
          {stats.n} past moves · {stats.tokens} tokens · {stats.days} days
        </span>
      </div>
      <p className="panel-summary">
        Solana tokens {track.label}
        {surge}:
      </p>
      <div className="track-main">
        <div>
          <span className="track-k">Median next 24h</span>
          <strong className={`track-v ${unclear ? '' : tone(stats.median)}`}>{formatPct(stats.median)}</strong>
          <span className="track-sub">
            {lo === null ? 'Too few days to judge' : unclear ? 'No clear tendency' : 'Consistent tendency'}: 90% range {lo === null ? 'n/a' : `${formatPct(lo)} to ${formatPct(hi)}`}
          </span>
        </div>
        <div>
          <span className="track-k">Kept going</span>
          <strong className="track-v">{Math.round(stats.continued)}%</strong>
          <span className="track-sub">{down ? 'fell further' : 'rose further'} next 24h</span>
        </div>
        <div>
          <span className="track-k">{down ? 'Won back half' : 'Gave back half'}</span>
          <strong className="track-v">{Math.round(stats.gaveBackHalf)}%</strong>
          <span className="track-sub">or more of the {down ? 'drop' : 'gain'}</span>
        </div>
      </div>
      <p className="panel-foot">
        Half of these moves landed between {formatPct(stats.p25)} and {formatPct(stats.p75)}. Any 24h for these tokens: median{' '}
        {formatPct(baseline.median)}. From CoinGecko hourly prices, {monthYear(track.window.from)} to {monthYear(track.window.to)}.
        Past outcomes, not a forecast. Only tokens still listed today are included, so tokens that collapsed are missing:
        real outcomes were likely worse, and rebounds after drops look better than they were.
      </p>
    </section>
  );
}
