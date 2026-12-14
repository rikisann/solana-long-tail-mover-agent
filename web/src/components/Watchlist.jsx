import { useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { useEffect, useState } from 'react';
import { fetchTokens } from '../lib/api.js';
import { explorerTxUrl } from '../lib/solana.js';
import TokenCard from './TokenCard.jsx';

function useTokenData(ids) {
  const key = [...ids].sort().join(',');
  const [state, setState] = useState({ key: '', tokens: {}, error: null });

  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    fetchTokens(key.split(','))
      .then(({ tokens }) => {
        if (!cancelled) setState({ key, tokens: Object.fromEntries(tokens.map((t) => [t.id, t])), error: null });
      })
      .catch((error) => {
        if (!cancelled) setState({ key, tokens: {}, error: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return { ...state, loading: Boolean(key) && state.key !== key };
}

function SavedFooter({ entry }) {
  const when = entry.blockTime ? new Date(entry.blockTime * 1000).toLocaleString() : 'just now';
  return (
    <p className="saved-meta">
      Saved {when} ·{' '}
      <a href={explorerTxUrl(entry.signature)} target="_blank" rel="noreferrer">
        memo tx {entry.signature.slice(0, 8)}…
      </a>
    </p>
  );
}

export default function Watchlist({ watchlist }) {
  const { publicKey } = useWallet();
  const { entries, loading, error, refresh } = watchlist;
  const data = useTokenData(entries.map((entry) => entry.id));

  if (!publicKey) {
    return (
      <section className="empty">
        <h2>Your watchlist lives on Solana</h2>
        <p>Connect a wallet to read the tokens you saved. Each save is a memo transaction signed by your wallet.</p>
        <WalletMultiButton />
      </section>
    );
  }

  return (
    <section className="watchlist">
      <div className="watchlist-head">
        <div>
          <h2>Watchlist</h2>
          <p>Read from memo transactions signed by {publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}</p>
        </div>
        <button type="button" className="ghost" onClick={refresh} disabled={loading}>
          {loading ? 'Reading chain…' : 'Reload from chain'}
        </button>
      </div>
      {error && <p className="notice error">{error}</p>}
      {data.error && <p className="notice error">{data.error}</p>}
      {!loading && entries.length === 0 && (
        <p className="notice">No saves yet. Open Movers, pick a token, and save it with a signed memo transaction.</p>
      )}
      <div className="watch-grid">
        {entries.map((entry) => {
          const token = data.tokens[entry.id];
          if (!token) {
            return (
              <article key={entry.id} className="card compact placeholder">
                <h2>{entry.id}</h2>
                <p>{data.loading ? 'Loading market data…' : 'No CoinGecko market data for this token.'}</p>
                <SavedFooter entry={entry} />
              </article>
            );
          }
          return <TokenCard key={entry.id} token={token} compact footer={<SavedFooter entry={entry} />} />;
        })}
      </div>
    </section>
  );
}
