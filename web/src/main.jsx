import './polyfills.js';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import '@solana/wallet-adapter-react-ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { RPC_ENDPOINT } from './lib/solana.js';
import './styles.css';
import './explorer.css';

// Empty list: wallets that implement the Wallet Standard (Phantom, Solflare,
// Backpack, ...) are detected automatically.
const WALLETS = [];

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ConnectionProvider endpoint={RPC_ENDPOINT}>
      <WalletProvider wallets={WALLETS} autoConnect>
        <WalletModalProvider>
          <App />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  </StrictMode>,
);
