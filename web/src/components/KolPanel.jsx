import { useEffect, useState } from 'react';
import { kolStory } from '../../../src/kol.js';
import { formatUsd } from '../../../src/format.js';
import { fetchKols } from '../lib/api.js';

const VISIBLE_KOLS = 8;
const VISIBLE_POSTS = 2;

const STATUS = {
  holding: 'Holding, never sold',
  'cashed-out': 'Lifetime SOL out ≥ SOL in',
  trimmed: 'Partly sold',
  'no-buy': 'Sold without a tracked buy',
};

const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const sol = (value) => (value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString('en-US'));
const followers = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K` : String(n));

/** Loads the KOL view for one mint, once per mint. */
function useKols(mint) {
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

function KolPosts({ posts }) {
  if (posts.length === 0) return null;
  return (
    <ul className="kol-posts">
      {posts.slice(0, VISIBLE_POSTS).map((post) => (
        <li key={post.id}>
          <a href={post.url} target="_blank" rel="noreferrer nofollow">
            Posted {post.relative ?? new Date(post.at).toUTCString().slice(5, 22)}
          </a>
          <q>{post.text}</q>
        </li>
      ))}
    </ul>
  );
}

function KolRow({ row }) {
  const who = row.name ?? short(row.wallet);
  return (
    <li className={row.sequence ? 'kol-row sequence' : 'kol-row'}>
      <div className="kol-who">
        <a href={row.solscanUrl} target="_blank" rel="noreferrer" title={row.wallet}>
          {who}
        </a>
        {row.xUrl && (
          <a className="kol-x" href={row.xUrl} target="_blank" rel="noreferrer nofollow">
            @{row.handle}
            {row.followers ? ` · ${followers(row.followers)}` : ''}
          </a>
        )}
      </div>
      <div className="kol-when">
        {row.rank && <span>#{row.rank} KOL in</span>}
        {row.relative && <span>first traded {row.relative}</span>}
        {row.sellWindow && (
          <span>
            sold {sol(row.sellsAfter.sol)} SOL {row.sellWindow.from === row.sellWindow.to ? row.sellWindow.from : `from ${row.sellWindow.from} to ${row.sellWindow.to.replace(' the leg', '')}`}
          </span>
        )}
      </div>
      <div className="kol-flow">
        <span className="up">in {sol(row.bought)} SOL</span>
        <span className="down">out {sol(row.sold)} SOL</span>
        {row.pnlUsd !== null && (
          <span className={row.pnlUsd >= 0 ? 'up' : 'down'} title="Realized profit on this token, from CoinGecko top traders">
            {row.pnlUsd >= 0 ? '+' : '−'}
            {formatUsd(Math.abs(row.pnlUsd))} realized
          </span>
        )}
      </div>
      <div className="kol-tags">
        {row.sequence && <span className="kol-status sequence">Traded, posted, then sold after the leg</span>}
        <span className={`kol-status ${row.status}`}>{STATUS[row.status]}</span>
      </div>
      <KolPosts posts={row.posts} />
    </li>
  );
}

function xNote(kols) {
  if (!kols.x?.configured) return 'X posts are not checked on this deployment.';
  if (kols.x.error) return kols.x.error;
  const via = { twitterapi: ' (via twitterapi.io)', x: ' (via the X API)' }[kols.x.source] ?? '';
  return `X posts${via}: posts from these KOLs in the last 7 days that contain the token’s mint address.`;
}

/** Which tracked KOL wallets traded this token, placed against the sharpest leg of the move. */
export default function KolPanel({ mint, legStart, symbol }) {
  const { kols, error, loading } = useKols(mint);
  // No key on this server: the panel is optional, so it stays out of the way.
  if (kols?.configured === false) return null;
  const story = kols ? kolStory(kols, legStart, symbol, kols.posts ?? []) : null;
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
            On-chain facts about wallets that MadeOnSol links to public KOL accounts: lifetime SOL in and out, sells after the leg, and realized
            profit where CoinGecko lists the wallet.{' '}
            {legStart && !story.sellsCovered && story.rows.length > 0
              ? 'Sells after the leg are not shown: the KOL sells available here do not reach back to the leg. '
              : ''}
            {xNote(kols)} Not advice, and not a claim about intent. A KOL may also trade from wallets that are not tracked.
          </p>
        </>
      )}
    </section>
  );
}
