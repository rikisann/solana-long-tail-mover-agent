import { useEffect, useState } from 'react';
import { kolStory } from '../../../src/kol.js';
import { fetchKols } from '../lib/api.js';

const VISIBLE_KOLS = 8;

const STATUS = {
  holding: 'Holding, never sold',
  'cashed-out': 'Lifetime SOL out ≥ SOL in',
  trimmed: 'Partly sold',
  'no-buy': 'Sold without a tracked buy',
};

const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const sol = (value) => (value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString('en-US'));

/** Loads the KOL wallets for one mint, once per mint. */
export function useKols(mint) {
  const [state, setState] = useState({ kols: null, error: null, loading: Boolean(mint) });
  useEffect(() => {
    if (!mint) return undefined;
    let alive = true;
    setState({ kols: null, error: null, loading: true });
    fetchKols(mint)
      .then((kols) => alive && setState({ kols, error: null, loading: false }))
      .catch((error) => alive && setState({ kols: null, error: error instanceof Error ? error.message : 'KOL data unavailable', loading: false }));
    return () => {
      alive = false;
    };
  }, [mint]);
  return state;
}

/** wallet → short label, for marking KOL trades on the live tape. */
export function kolLabels(kols) {
  return new Map((kols?.kols ?? []).map((kol) => [kol.wallet, kol.handle ? `@${kol.handle}` : kol.name ?? 'KOL']));
}

function KolRow({ row }) {
  const who = row.name ?? short(row.wallet);
  return (
    <li className="kol-row">
      <div className="kol-who">
        <a href={row.solscanUrl} target="_blank" rel="noreferrer" title={row.wallet}>
          {who}
        </a>
        {row.xUrl && (
          <a className="kol-x" href={row.xUrl} target="_blank" rel="noreferrer nofollow">
            @{row.handle}
          </a>
        )}
      </div>
      <div className="kol-when">
        {row.rank && <span>#{row.rank} KOL in</span>}
        {row.relative && <span>first bought {row.relative}</span>}
      </div>
      <div className="kol-flow">
        <span className="up">in {sol(row.bought)} SOL</span>
        <span className="down">out {sol(row.sold)} SOL</span>
      </div>
      <div className="kol-tags">
        <span className={`kol-status ${row.status}`}>{STATUS[row.status]}</span>
      </div>
    </li>
  );
}

/** Which tracked KOL wallets traded this token, placed against the sharpest leg of the move. */
export default function KolPanel({ state, legStart, symbol }) {
  const { kols, error, loading } = state;
  // No key on this server: the panel is optional, so it stays out of the way.
  if (kols?.configured === false) return null;
  const story = kols ? kolStory(kols, legStart, symbol) : null;
  return (
    <section className="kols" aria-label="Known KOL wallets">
      <header className="tape-head">
        <span className="agent-label">Known KOL wallets</span>
        <span className="tape-updated">via MadeOnSol</span>
      </header>
      {loading && <p className="tape-empty">Checking tracked KOL wallets…</p>}
      {error && <p className="tape-empty">{error}</p>}
      {story && (
        <>
          <p className="tape-headline">{story.headline}</p>
          {story.rows.length > 0 && (
            <ol className="kol-list">
              {story.rows.slice(0, VISIBLE_KOLS).map((row) => (
                <KolRow key={row.wallet} row={row} />
              ))}
            </ol>
          )}
          <p className="tape-note">
            On-chain facts about wallets that MadeOnSol links to public KOL accounts: lifetime SOL in and out on this token, and when each
            first bought. Not advice, and not a claim about intent. A KOL may also trade from wallets that are not tracked.
          </p>
        </>
      )}
    </section>
  );
}
