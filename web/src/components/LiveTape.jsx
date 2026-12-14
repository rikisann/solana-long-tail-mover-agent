import { useEffect, useRef, useState } from 'react';
import { formatPrice, formatUsd } from '../../../src/format.js';
import { fetchTape } from '../lib/api.js';

const POLL_MS = 10_000;
const VISIBLE_TRADES = 14;

const usd = (value) => (value < 1 ? '<$1' : formatUsd(value));
const short = (address) => (address ? `${address.slice(0, 4)}…${address.slice(-4)}` : 'unknown');
const ago = (iso, now) => {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m`;
};

/** Polls the tape for one mint while it is on screen and the page is visible. */
function useTape(mint) {
  const [state, setState] = useState({ tape: null, error: null });
  const seen = useRef(null);
  const [fresh, setFresh] = useState(new Set());

  useEffect(() => {
    let alive = true;
    seen.current = null;
    setState({ tape: null, error: null });
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const tape = await fetchTape(mint);
        if (!alive) return;
        const ids = tape.trades.map((trade) => trade.id);
        setFresh(seen.current ? new Set(ids.filter((id) => !seen.current.has(id))) : new Set());
        seen.current = new Set(ids);
        setState({ tape, error: null });
      } catch (error) {
        if (alive) setState((prev) => ({ ...prev, error: error instanceof Error ? error.message : 'Trades unavailable' }));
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
  }, [mint]);

  return { ...state, fresh };
}

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Live on-chain trades of a token, with its most profitable wallets marked. */
export default function LiveTape({ mint, compact = false }) {
  const { tape, error, fresh } = useTape(mint);
  const now = useNow();
  const { window: w, smartFlow } = tape ?? {};
  return (
    <section className={compact ? 'tape compact' : 'tape'} aria-label="Live trades">
      <header className="tape-head">
        <span className="agent-label">
          <span className="live-dot" aria-hidden="true" /> Live trades
        </span>
        {tape && (
          <span className={error ? 'tape-updated stale' : 'tape-updated'}>
            {error ? `paused: ${error}` : `updated ${ago(tape.generatedAt, now)} ago`}
          </span>
        )}
      </header>
      {error && !tape && <p className="tape-empty">{error}</p>}
      {!tape && !error && <p className="tape-empty">Loading on-chain trades…</p>}
      {tape && (
        <>
          <p className="tape-headline">{tape.headline}</p>
          {tape.warning && <p className="tape-warning">{tape.warning}</p>}
          {tape.kolLine && <p className="tape-kols">{tape.kolLine}</p>}
          <dl className="tape-sums">
            <div>
              <dt>Bought, {w.minutes} min</dt>
              <dd className="up">{formatUsd(w.buyUsd)}</dd>
            </div>
            <div>
              <dt>Sold, {w.minutes} min</dt>
              <dd className="down">{formatUsd(w.sellUsd)}</dd>
            </div>
            <div>
              <dt>Wallets</dt>
              <dd>{w.wallets}</dd>
            </div>
            {tape.smartTracked && (
              <div>
                <dt>Top-PnL wallets</dt>
                <dd>
                  {smartFlow.trades === 0 ? (
                    'quiet'
                  ) : (
                    <>
                      <span className="up">{formatUsd(smartFlow.buyUsd)}</span> / <span className="down">{formatUsd(smartFlow.sellUsd)}</span>
                    </>
                  )}
                </dd>
              </div>
            )}
          </dl>
          {tape.trades.length > 0 && (
            <ol className="tape-list">
              {tape.trades.slice(0, VISIBLE_TRADES).map((trade) => (
                <li key={trade.id} className={`tape-row ${trade.side}${fresh.has(trade.id) ? ' fresh' : ''}${trade.smart ? ' smart' : ''}`}>
                  <span className="tape-side">{trade.side === 'buy' ? 'Buy' : 'Sell'}</span>
                  <span className="tape-usd">{usd(trade.usd)}</span>
                  <span className="tape-price">{formatPrice(trade.price)}</span>
                  <span className="tape-wallet">
                    {trade.kol && (
                      <b className="kol" title={`Tracked KOL wallet${trade.kol.name ? `: ${trade.kol.name}` : ''} (MadeOnSol)`}>
                        {trade.kol.label}
                      </b>
                    )}
                    {trade.smart && <b title={`Realized profit ${formatUsd(trade.smart.pnl)} on this token`}>#{trade.smart.rank} PnL</b>}
                    {trade.big && <b className="big">Big</b>}
                    {trade.url ? (
                      <a href={trade.url} target="_blank" rel="noreferrer">
                        {short(trade.wallet)}
                      </a>
                    ) : (
                      short(trade.wallet)
                    )}
                  </span>
                  <span className="tape-ago">{ago(trade.at, now)}</span>
                </li>
              ))}
            </ol>
          )}
          <p className="tape-note">
            {tape.smartTracked
              ? '#n PnL marks the wallets with the highest realized profit on this token. '
              : 'Profit ranking is not available for this token (CoinGecko covers tokens created after Sep 2023). '}
            From CoinGecko on-chain trades, refreshed every 10 seconds.
          </p>
        </>
      )}
    </section>
  );
}
