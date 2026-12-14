import { formatPrice, formatUsd } from '../../../src/format.js';
import ChangePill from './ChangePill.jsx';
import CoinGeckoCredit from './CoinGeckoCredit.jsx';
import CoinGeckoLinks from './CoinGeckoLinks.jsx';
import OnchainPanel from './OnchainPanel.jsx';
import RiskCard from './RiskCard.jsx';
import SaveButton from './SaveButton.jsx';
import Sparkline from './Sparkline.jsx';
import TokenIcon from './TokenIcon.jsx';
import TrackRecord from './TrackRecord.jsx';
import WhyPanel from './WhyPanel.jsx';

function RangeBar({ token }) {
  if (token.rangePosition === null) return null;
  return (
    <div className="range" aria-label={`Price sits at ${Math.round(token.rangePosition * 100)}% of its 24h range`}>
      <div className="range-labels">
        <span>24h low {formatPrice(token.low24h)}</span>
        <span>24h high {formatPrice(token.high24h)}</span>
      </div>
      <div className="range-track">
        <span className="range-dot" style={{ left: `${token.rangePosition * 100}%` }} />
      </div>
    </div>
  );
}

function Stats({ token }) {
  const items = [
    ['Market cap', formatUsd(token.marketCap)],
    ['24h volume', formatUsd(token.volume24h)],
    ['Turnover', token.turnover === null ? 'n/a' : `${Math.round(token.turnover * 100)}%`],
    ['Mover score', token.score ?? 'n/a'],
  ];
  return (
    <dl className="stats">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PriceHeader({ token, rank, compact }) {
  return (
    <header className="card-head">
      <div className="card-id">
        <TokenIcon token={token} size={compact ? 32 : 40} />
        <div className="card-title">
          <h2>
            {token.name} <span>{token.symbol}</span>
          </h2>
          <p>{rank ? `#${rank} mover today` : `Market cap rank ${token.marketCapRank ?? 'n/a'}`}</p>
        </div>
      </div>
      <div className="card-price">
        <strong>{formatPrice(token.price)}</strong>
        <span className="card-changes">
          <ChangePill value={token.change24h} label="24h" />
          {!compact && <ChangePill value={token.change1h} label="1h" size="sm" />}
          {!compact && <ChangePill value={token.change7d} label="7d" size="sm" />}
        </span>
      </div>
    </header>
  );
}

function AgentBrief({ explanation, compact, secondary }) {
  return (
    <section className={secondary ? 'agent what' : 'agent'} aria-label="What happened">
      <span className="agent-label">
        {!secondary && <span className="agent-dot" aria-hidden="true" />} What happened
      </span>
      <p className="agent-title">{explanation.title}</p>
      <p className="brief">{explanation.brief}</p>
      {!compact && explanation.watch.length > 0 && (
        <>
          <span className="agent-label">What to watch</span>
          <ul className="watch">
            {explanation.watch.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default function TokenCard({ token, rank, saved, onSaved, compact = false, footer = null }) {
  return (
    <article className={compact ? 'card compact' : 'card'}>
      <PriceHeader token={token} rank={rank} compact={compact} />
      {token.sparkline7d && (
        <div className="chart">
          <Sparkline points={token.sparkline7d} width={600} height={compact ? 56 : 96} area label="7-day price chart" />
          <span className="chart-label">7 days</span>
        </div>
      )}
      <WhyPanel catalyst={token.catalyst} compact={compact} />
      <AgentBrief explanation={token.explanation} compact={compact} secondary={Boolean(token.catalyst)} />
      {!compact && (token.track || token.risk) && (
        <div className="decide">
          <TrackRecord track={token.track} />
          <RiskCard risk={token.risk} />
        </div>
      )}
      {!compact && <OnchainPanel token={token} />}
      {!compact && <Stats token={token} />}
      {!compact && <RangeBar token={token} />}
      {!compact && <CoinGeckoLinks token={token} />}
      {footer ?? <SaveButton token={token} saved={saved} onSaved={onSaved} />}
      <p className="card-source">
        <CoinGeckoCredit compact /> ·{' '}
        <a href={token.coingeckoUrl} target="_blank" rel="noreferrer">
          {token.symbol} on CoinGecko
        </a>
      </p>
    </article>
  );
}
