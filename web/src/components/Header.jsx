import { useState } from 'react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { CLUSTER } from '../lib/solana.js';

const TABS = [
  { id: 'movers', label: 'Movers' },
  { id: 'radar', label: 'Radar', live: true },
  { id: 'watchlist', label: 'Watchlist' },
];

function AskBar({ onAsk }) {
  const [draft, setDraft] = useState('');
  return (
    <form
      className="ask-bar"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(draft.trim());
        setDraft('');
      }}
    >
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <input
        value={draft}
        maxLength={160}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="Ask about any Solana token: why did BONK move?"
        aria-label="Ask about any Solana token"
      />
      <kbd>↵</kbd>
    </form>
  );
}

export default function Header({ tab, onTab, watchCount, onAsk }) {
  return (
    <header className="header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="20" height="20">
            <path d="M6 22l7-7 4 4 9-10" stroke="#fff" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div>
          <h1>Why did it move?</h1>
          <p>Solana mover agent · CoinGecko API</p>
        </div>
      </div>
      <nav className="tabs" aria-label="Views">
        {TABS.map(({ id, label, live }) => (
          <button key={id} type="button" className={tab === id ? 'tab active' : 'tab'} onClick={() => onTab(id)}>
            {live && <span className="live-dot" aria-hidden="true" />}
            {label}
            {id === 'watchlist' && watchCount > 0 && <span className="count">{watchCount}</span>}
          </button>
        ))}
      </nav>
      <AskBar onAsk={onAsk} />
      <div className="wallet">
        <button type="button" className="ask-toggle" onClick={() => onAsk('')}>
          <span className="agent-dot" aria-hidden="true" /> Ask
        </button>
        {CLUSTER !== 'mainnet-beta' && <span className="cluster">{CLUSTER}</span>}
        <WalletMultiButton />
      </div>
    </header>
  );
}
