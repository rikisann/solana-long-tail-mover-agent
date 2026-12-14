import { useEffect, useRef, useState } from 'react';
import { formatPct, formatPrice, formatUsd } from '../../../src/format.js';
import { fetchRadar } from '../lib/api.js';
import LiveTape from './LiveTape.jsx';
import TokenIcon from './TokenIcon.jsx';

const POLL_MS = 20_000;
const PHASE = {
  starting: 'Starting now',
  dumping: 'Dumping',
  running: 'Running',
  cooling: 'Cooling off',
  quiet: 'Quiet',
};

const age = (minutes) => {
  if (minutes === null) return 'age n/a';
  if (minutes < 60) return `${minutes} min old`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h old`;
  return `${Math.round(minutes / 1440)} d old`;
};
const tone = (value) => (value > 0 ? 'up' : value < 0 ? 'down' : '');

/** Polls the shared radar while the tab is open and the page is visible. */
function useRadar() {
  const [state, setState] = useState({ data: null, error: null, at: 0 });
  const seen = useRef(new Set());
  const [fresh, setFresh] = useState(new Set());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const data = await fetchRadar();
        if (!alive) return;
        const pools = data.rows.map((row) => row.pool);
        setFresh(seen.current.size ? new Set(pools.filter((pool) => !seen.current.has(pool))) : new Set());
        seen.current = new Set(pools);
        setState({ data, error: null, at: Date.now() });
      } catch (error) {
        if (alive) setState((prev) => ({ ...prev, error: error instanceof Error ? error.message : 'Radar unavailable' }));
      }
    };
    load();
    const timer = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  return { ...state, fresh };
}

function useSecondsSince(at) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return at ? Math.max(0, Math.round((now - at) / 1000)) : null;
}

function FlowBar({ tx }) {
  const total = tx.buyers + tx.sellers;
  const share = total ? (tx.buyers / total) * 100 : 50;
  return (
    <div className="rd-flow" aria-label={`${tx.buyers} buyers and ${tx.sellers} sellers in 5 minutes`}>
      <div className="flow-track">
        <span className="flow-buys" style={{ width: `${share}%` }} />
      </div>
      <span>
        {tx.buyers} buyers · {tx.sellers} sellers
      </span>
    </div>
  );
}

function RadarRow({ row, fresh, index, onAsk }) {
  const token = { image: row.image, symbol: row.symbol };
  const [tape, setTape] = useState(false);
  return (
    <li className={fresh ? 'rd-row fresh' : 'rd-row'} style={{ '--i': index }}>
      <div className="rd-main">
        <TokenIcon token={token} size={36} />
        <div className="rd-name">
          <strong>
            {row.symbol}
            <span className={`rd-phase ${row.phase}`}>{PHASE[row.phase]}</span>
          </strong>
          <span>
            {row.name} · {row.dex ?? 'DEX'} · {age(row.ageMinutes)}
          </span>
        </div>
        <div className="rd-move">
          <strong className={tone(row.change.m5)}>{formatPct(row.change.m5)}</strong>
          <span>5 min</span>
        </div>
      </div>
      <dl className="rd-stats">
        <div>
          <dt>15 min</dt>
          <dd className={tone(row.change.m15)}>{formatPct(row.change.m15)}</dd>
        </div>
        <div>
          <dt>1 hour</dt>
          <dd className={tone(row.change.h1)}>{formatPct(row.change.h1)}</dd>
        </div>
        <div>
          <dt>5-min volume</dt>
          <dd>{formatUsd(row.volume.m5)}</dd>
        </div>
        <div>
          <dt>Liquidity</dt>
          <dd>{formatUsd(row.liquidity)}</dd>
        </div>
        <div>
          <dt>Price</dt>
          <dd>{formatPrice(row.price)}</dd>
        </div>
      </dl>
      <FlowBar tx={row.tx.m5} />
      <p className="rd-summary">{row.summary}</p>
      {row.flags.length > 0 && (
        <ul className="rd-flags">
          {row.flags.map((flag) => (
            <li key={flag.id} className={flag.level}>
              {flag.text}
            </li>
          ))}
        </ul>
      )}
      {tape && <LiveTape mint={row.mint} compact />}
      <div className="rd-actions">
        <button type="button" className="ghost" aria-expanded={tape} onClick={() => setTape((open) => !open)}>
          {tape ? 'Hide trades' : 'Live trades'}
        </button>
        {row.coinId ? (
          <button type="button" className="ghost" onClick={() => onAsk(`Why is ${row.symbol} moving?`, row.coinId)}>
            Ask the agent
          </button>
        ) : (
          <span className="rd-unlisted">Not on CoinGecko's coin list yet</span>
        )}
        <a href={row.url} target="_blank" rel="noreferrer">
          Pool on GeckoTerminal ↗
        </a>
      </div>
    </li>
  );
}

/** "Move starting now": Solana pools whose last 5 minutes outrun their hour. */
export default function Radar({ onAsk }) {
  const { data, error, at, fresh } = useRadar();
  const ago = useSecondsSince(at);
  const starting = data?.rows.filter((row) => row.phase === 'starting').length ?? 0;
  return (
    <section className="radar" aria-label="Live radar">
      <header className="radar-head">
        <div>
          <h2>
            <span className="live-dot" aria-hidden="true" /> Move starting now
          </h2>
          <p>
            Solana pools whose last 5 minutes are outrunning their last hour, from CoinGecko on-chain trending pools. Refreshes every 20
            seconds. Catch a move before it reaches the 24h list, and see the traps first.
          </p>
        </div>
        <div className="radar-meta">
          <strong>{data ? starting : '—'}</strong>
          <span>starting now</span>
          <span className="radar-ago">{ago === null ? 'Loading…' : `updated ${ago}s ago`}</span>
        </div>
      </header>
      {error && !data && <p className="notice error">{error}</p>}
      {!data && !error && <div className="sk sk-block" />}
      {data && (
        <ol className="rd-list">
          {data.rows.map((row, index) => (
            <RadarRow key={row.pool} row={row} index={index} fresh={fresh.has(row.pool)} onAsk={onAsk} />
          ))}
        </ol>
      )}
      <p className="card-source">Data: CoinGecko on-chain API (trending pools, 5 min and 1 h). New pools are risky. Not financial advice.</p>
    </section>
  );
}
