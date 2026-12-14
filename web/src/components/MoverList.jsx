import { formatPrice, formatUsd } from '../../../src/format.js';
import ChangePill from './ChangePill.jsx';
import Sparkline from './Sparkline.jsx';
import TokenIcon from './TokenIcon.jsx';

export default function MoverList({ movers, selectedId, savedIds, onSelect }) {
  return (
    <div className="mover-panel">
      <div className="mover-panel-head">
        <h2>Top movers</h2>
        <span>Ranked by 24h move × volume</span>
      </div>
      <div className="mover-cols" aria-hidden="true">
        <span>Token</span>
        <span>7d</span>
        <span>24h</span>
      </div>
      <ol className="mover-list" aria-label="Top movers by mover score">
        {movers.map((token, index) => (
          <li key={token.id} className="mover-item" style={{ '--i': index }}>
            <button
              type="button"
              className={token.id === selectedId ? 'mover-row selected' : 'mover-row'}
              aria-current={token.id === selectedId}
              onClick={() => onSelect(token.id)}
            >
              <span className="rank">{index + 1}</span>
              <TokenIcon token={token} />
              <span className="mover-name">
                <strong>
                  {token.symbol}
                  {savedIds.has(token.id) && <span className="saved-tag">Saved</span>}
                </strong>
                <span>
                  {formatPrice(token.price)} · {formatUsd(token.volume24h)} vol
                </span>
              </span>
              <Sparkline points={token.sparkline7d} width={64} height={26} />
              <ChangePill value={token.change24h} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
