import { formatPct, formatPrice, formatUsd } from '../../../src/format.js';
import TokenIcon from './TokenIcon.jsx';

export default function MoverList({ movers, selectedId, savedIds, onSelect }) {
  return (
    <ol className="mover-list" aria-label="Top movers by mover score">
      {movers.map((token, index) => (
        <li key={token.id}>
          <button
            type="button"
            className={token.id === selectedId ? 'mover-row selected' : 'mover-row'}
            aria-current={token.id === selectedId}
            onClick={() => onSelect(token.id)}
          >
            <span className="rank">{index + 1}</span>
            <TokenIcon token={token} />
            <span className="mover-name">
              <strong>{token.symbol}</strong>
              <span>{token.name}</span>
            </span>
            <span className="mover-nums">
              <strong className={token.change24h >= 0 ? 'up' : 'down'}>{formatPct(token.change24h)}</strong>
              <span>
                {formatPrice(token.price)} · {formatUsd(token.volume24h)} vol
              </span>
            </span>
            {savedIds.has(token.id) && <span className="saved-dot" title="On your watchlist" />}
          </button>
        </li>
      ))}
    </ol>
  );
}
