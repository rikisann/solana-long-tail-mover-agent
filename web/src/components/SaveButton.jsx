import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { useEffect, useRef, useState } from 'react';
import { explorerTxUrl, saveToWatchlist } from '../lib/solana.js';
import { MEMO_PREFIX } from '../lib/memo.js';

const LABELS = {
  idle: 'Save to watchlist',
  signing: 'Approve in your wallet…',
  confirming: 'Confirming on Solana…',
};

function friendlyError(error) {
  const message = error?.message ?? String(error);
  if (error?.name === 'WalletSignTransactionError' || /user rejected|rejected the request|declined/i.test(message)) {
    return 'You declined the signature. Nothing was saved.';
  }
  if (/insufficient (funds|lamports)|attempt to debit an account/i.test(message)) {
    return 'Not enough SOL for the network fee (about 0.000005 SOL).';
  }
  return `Save failed: ${message}`;
}

export default function SaveButton({ token, saved, onSaved }) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, wallet, connecting } = useWallet();
  const { visible, setVisible } = useWalletModal();
  const [status, setStatus] = useState('idle');
  // Clicking save while disconnected opens the wallet picker, then continues the save once connected.
  const [pendingSave, setPendingSave] = useState(false);
  const saveRef = useRef(null);
  const [result, setResult] = useState({ tokenId: null, signature: null, error: null });

  const own = result.tokenId === token.id ? result : { signature: null, error: null };
  const busy = status !== 'idle';

  async function save() {
    if (!publicKey) {
      setPendingSave(true);
      setVisible(true);
      return;
    }
    setStatus('signing');
    setResult({ tokenId: token.id, signature: null, error: null });
    try {
      const signature = await saveToWatchlist({
        connection,
        publicKey,
        sendTransaction: async (...args) => {
          const sig = await sendTransaction(...args);
          setStatus('confirming');
          return sig;
        },
        coinId: token.id,
      });
      setResult({ tokenId: token.id, signature, error: null });
      onSaved({ id: token.id, signature, blockTime: Math.floor(Date.now() / 1000) });
    } catch (error) {
      setResult({ tokenId: token.id, signature: error?.signature ?? null, error: friendlyError(error) });
    } finally {
      setStatus('idle');
    }
  }

  saveRef.current = save;

  useEffect(() => {
    if (!pendingSave) return;
    if (publicKey) {
      setPendingSave(false);
      saveRef.current();
    } else if (!visible && !wallet && !connecting) {
      setPendingSave(false); // picker closed without choosing a wallet
    }
  }, [pendingSave, publicKey, visible, wallet, connecting]);

  // A pending save belongs to the token it was clicked on.
  useEffect(() => {
    setPendingSave(false);
  }, [token.id]);

  return (
    <div className="save">
      <button type="button" className="primary" onClick={save} disabled={busy}>
        {publicKey ? (saved && status === 'idle' ? 'Save again' : LABELS[status]) : 'Connect wallet to save'}
      </button>
      <p className="save-hint">
        Signs a Solana memo transaction: <code>{MEMO_PREFIX}{token.id}</code>
      </p>
      {own.signature && !own.error && (
        <p className="save-ok">
          Saved on-chain ·{' '}
          <a href={explorerTxUrl(own.signature)} target="_blank" rel="noreferrer">
            view transaction {own.signature.slice(0, 8)}…
          </a>
        </p>
      )}
      {own.error && (
        <p className="save-error">
          {own.error}
          {own.signature && (
            <>
              {' '}
              <a href={explorerTxUrl(own.signature)} target="_blank" rel="noreferrer">
                Check the transaction
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
