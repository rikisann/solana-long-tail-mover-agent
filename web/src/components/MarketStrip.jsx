import { formatPct } from '../../../src/format.js';
import CoinGeckoCredit from './CoinGeckoCredit.jsx';

function Stat({ label, value, tone }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ?? ''}`}>{value}</span>
    </div>
  );
}

const pct = (value) => (value === null || value === undefined ? '—' : formatPct(value));
const tone = (value) => (value > 0 ? 'up' : value < 0 ? 'down' : '');

export default function MarketStrip({ report, loading, onRefresh }) {
  const context = report?.context;
  const updated = report ? new Date(report.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
  return (
    <section className="strip" aria-label="Market backdrop">
      <Stat label="SOL 24h" value={pct(context?.solChange24h)} tone={tone(context?.solChange24h)} />
      <Stat label="Ecosystem median" value={pct(context?.medianChange24h)} tone={tone(context?.medianChange24h)} />
      <Stat label="Tokens scanned" value={context?.sampleSize ?? '—'} />
      <Stat label={<><span className="live-dot" aria-hidden="true" />Updated</>} value={updated} />
      <div className="strip-end">
        <CoinGeckoCredit compact />
        <button type="button" className="ghost" onClick={onRefresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    </section>
  );
}
