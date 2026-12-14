import { formatPrice } from '../../../src/format.js';
import ChangePill from './ChangePill.jsx';
import Sparkline from './Sparkline.jsx';
import TokenIcon from './TokenIcon.jsx';

export const ROW_HEIGHT = 58;

/** The rail: today's top movers, with an indicator that slides to the open token. */
export default function MoverList({ movers, selectedId, savedIds, onSelect }) {
  const index = movers.findIndex((token) => token.id === selectedId);
  return (
    <div className="mover-panel">
      <div className="rail-head">
        <h2>Top movers · 24h</h2>
        <span>size × volume</span>
      </div>
      <div className="rail-list">
        {index >= 0 && <span className="rail-ind" style={{ transform: `translateY(${index * ROW_HEIGHT}px)` }} aria-hidden="true" />}
        <ol className="mover-list" aria-label="Top movers by mover score">
          {movers.map((token, i) => (
            <li key={token.id} className="mover-item" style={{ '--i': i }}>
              <button
                type="button"
                className={token.id === selectedId ? 'mover-row selected' : 'mover-row'}
                aria-current={token.id === selectedId}
                onClick={() => onSelect(token.id)}
              >
                <TokenIcon token={token} size={30} />
                <span className="mover-name">
                  <strong>
                    {token.symbol}
                    {savedIds.has(token.id) && <span className="saved-tag">Saved</span>}
                  </strong>
                  <span>{formatPrice(token.price)}</span>
                </span>
                <Sparkline points={token.sparkline7d} width={48} height={22} />
                <ChangePill value={token.change24h} />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
