import { formatPct, formatPrice, formatUsd } from '../../../src/format.js';
import CoinGeckoCredit from './CoinGeckoCredit.jsx';
import SaveButton from './SaveButton.jsx';
import TokenIcon from './TokenIcon.jsx';

function RangeBar({ token }) {
  if (token.rangePosition === null) return null;
  return (
    <div className="range" aria-label="Position in 24h range">
      <div className="range-track">
        <span className="range-dot" style={{ left: `${token.rangePosition * 100}%` }} />
      </div>
      <div className="range-labels">
        <span>24h low {formatPrice(token.low24h)}</span>
        <span>24h high {formatPrice(token.high24h)}</span>
      </div>
    </div>
  );
}

function Metrics({ token }) {
  const items = [
    ['Price', formatPrice(token.price)],
    ['24h volume', formatUsd(token.volume24h)],
    ['Market cap', formatUsd(token.marketCap)],
    ['Turnover', token.turnover === null ? 'n/a' : `${Math.round(token.turnover * 100)}%`],
  ];
  return (
    <dl className="metrics">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function TokenCard({ token, rank, saved, onSaved, compact = false, footer = null }) {
  const { explanation } = token;
  return (
    <article className={compact ? 'card compact' : 'card'}>
      <header className="card-head">
        <TokenIcon token={token} size={compact ? 32 : 44} />
        <div className="card-title">
          <h2>
            {token.name} <span>{token.symbol}</span>
          </h2>
          <p>
            {rank ? `#${rank} mover · score ${token.score}` : `Market cap rank ${token.marketCapRank ?? 'n/a'}`}
          </p>
        </div>
        <strong className={`big-change ${token.change24h >= 0 ? 'up' : 'down'}`}>{formatPct(token.change24h)}</strong>
      </header>

      <section className="agent" aria-label="Agent explanation">
        <span className="agent-label">Why it moved</span>
        <p className="headline">{explanation.headline}</p>
        <p className="brief">{explanation.brief}</p>
        {!compact && (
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

      {!compact && <Metrics token={token} />}
      {!compact && <RangeBar token={token} />}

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
