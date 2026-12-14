import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { CLUSTER } from '../lib/solana.js';

const TABS = [
  { id: 'movers', label: 'Movers' },
  { id: 'watchlist', label: 'Watchlist' },
];

export default function Header({ tab, onTab, watchCount }) {
  return (
    <header className="header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="28" height="28">
            <path d="M6 22l7-7 4 4 9-10" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div>
          <h1>Why did it move?</h1>
          <p>Solana token mover agent</p>
        </div>
      </div>
      <nav className="tabs" aria-label="Views">
        {TABS.map(({ id, label }) => (
          <button key={id} type="button" className={tab === id ? 'tab active' : 'tab'} onClick={() => onTab(id)}>
            {label}
            {id === 'watchlist' && watchCount > 0 && <span className="count">{watchCount}</span>}
          </button>
        ))}
      </nav>
      <div className="wallet">
        {CLUSTER !== 'mainnet-beta' && <span className="cluster">{CLUSTER}</span>}
        <WalletMultiButton />
      </div>
    </header>
  );
}
