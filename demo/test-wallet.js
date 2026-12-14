import { readFileSync } from 'node:fs';

// A minimal Wallet Standard wallet for scripted recordings. It signs with a
// throwaway keypair read at run time from a git-ignored file; the key never
// lives in this repo. Never point it at a wallet that holds real savings.

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58(bytes) {
  let value = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
  let out = '';
  while (value > 0n) {
    out = BASE58[Number(value % 58n)] + out;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');

export function loadTestKeypair(path) {
  const secret = Uint8Array.from(JSON.parse(readFileSync(path, 'utf8')));
  if (secret.length !== 64) throw new Error('Expected a 64-byte Solana keypair file');
  return { d: b64url(secret.slice(0, 32)), x: b64url(secret.slice(32)), address: base58(secret.slice(32)) };
}

/** Runs in the page: registers the wallet with any Wallet Standard app. */
function installWallet({ d, x, address, name, connectDelayMs }) {
  const chains = ['solana:mainnet', 'solana:devnet'];
  const pub = Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const keyPromise = crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', d, x, ext: false }, { name: 'Ed25519' }, false, ['sign']);
  const listeners = {};
  const emit = (event, arg) => (listeners[event] || []).forEach((listener) => listener(arg));

  // Legacy wire format: shortvec signature count, signatures, then the message.
  async function sign(bytes) {
    const tx = new Uint8Array(bytes);
    let count = 0;
    let offset = 0;
    let shift = 0;
    let byte;
    do {
      byte = tx[offset++];
      count |= (byte & 0x7f) << shift;
      shift += 7;
    } while (byte & 0x80);
    const message = tx.slice(offset + 64 * count);
    const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', await keyPromise, message));
    tx.set(signature, offset);
    return tx;
  }

  const account = { address, publicKey: pub, chains, features: ['solana:signTransaction'], label: name };
  const icon = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#9945ff"/><path d="M9 11h14M9 16h14M9 21h14" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>')}`;
  const wallet = {
    version: '1.0.0',
    name,
    icon,
    chains,
    accounts: [],
    features: {
      'standard:connect': {
        version: '1.0.0',
        connect: async () => {
          await new Promise((resolve) => setTimeout(resolve, connectDelayMs));
          wallet.accounts = [account];
          emit('change', { accounts: wallet.accounts });
          return { accounts: wallet.accounts };
        },
      },
      'standard:disconnect': {
        version: '1.0.0',
        disconnect: async () => {
          wallet.accounts = [];
          emit('change', { accounts: [] });
        },
      },
      'standard:events': {
        version: '1.0.0',
        on: (event, listener) => {
          (listeners[event] ||= []).push(listener);
          return () => {
            listeners[event] = listeners[event].filter((other) => other !== listener);
          };
        },
      },
      'solana:signTransaction': {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy'],
        signTransaction: async (...inputs) =>
          Promise.all(inputs.map(async ({ transaction }) => ({ signedTransaction: await sign(transaction) }))),
      },
    },
  };
  const register = ({ register: add }) => add(wallet);
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => register(detail));
  window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register }));
}

/** Script text for page.addInitScript / evaluate. */
export function testWalletScript(keypair, { name = 'Demo Wallet', connectDelayMs = 500 } = {}) {
  const options = { d: keypair.d, x: keypair.x, address: keypair.address, name, connectDelayMs };
  return `(${installWallet.toString()})(${JSON.stringify(options)});`;
}
