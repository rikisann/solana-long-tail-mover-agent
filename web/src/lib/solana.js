import { Buffer } from 'buffer';
import { clusterApiUrl, PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { hasWatchMemo, parseWatchlist, watchMemo } from './memo.js';

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

const CLUSTERS = new Set(['devnet', 'mainnet-beta', 'testnet']);
const requested = import.meta.env?.VITE_SOLANA_CLUSTER;
export const CLUSTER = CLUSTERS.has(requested) ? requested : 'mainnet-beta';

// Public mainnet RPC rejects browser requests, so mainnet goes through the
// app's own /api/rpc relay; other clusters talk to their public endpoint.
function defaultEndpoint() {
  if (CLUSTER !== 'mainnet-beta') return clusterApiUrl(CLUSTER);
  const origin = typeof window === 'undefined' ? 'http://localhost:5173' : window.location.origin;
  return `${origin}/api/rpc`;
}
export const RPC_ENDPOINT = import.meta.env?.VITE_SOLANA_RPC_URL || defaultEndpoint();

const HISTORY_LIMIT = 1000;
const MAX_VERIFIED = 25; // the /api/rpc relay accepts batches of up to 25 calls
const CONFIRM_POLL_MS = 1500;

export function explorerTxUrl(signature) {
  const suffix = CLUSTER === 'mainnet-beta' ? '' : `?cluster=${CLUSTER}`;
  return `https://explorer.solana.com/tx/${signature}${suffix}`;
}

export function buildWatchTransaction(owner, coinId) {
  const instruction = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    // Listing the owner as a signer makes the memo program verify the signature.
    keys: [{ pubkey: owner, isSigner: true, isWritable: false }],
    data: Buffer.from(watchMemo(coinId), 'utf8'),
  });
  return new Transaction().add(instruction);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isLanded = (status) => ['confirmed', 'finalized'].includes(status?.confirmationStatus);

/**
 * Polls the signature status until it lands, fails, or its blockhash expires.
 * Polling over HTTP works through the /api/rpc relay, unlike websocket
 * subscriptions.
 */
async function waitForConfirmation(connection, signature, lastValidBlockHeight) {
  for (;;) {
    const { value } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const status = value[0];
    if (status?.err) return { err: status.err };
    if (isLanded(status)) return { err: null };
    if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) {
      throw new Error('the transaction expired before it landed');
    }
    await sleep(CONFIRM_POLL_MS);
  }
}

/**
 * Signs with the connected wallet, sends, and waits for confirmation. If the
 * confirmation wait fails after sending, the error carries the signature so
 * the UI can still link to it.
 */
export async function saveToWatchlist({ connection, publicKey, sendTransaction, coinId }) {
  const transaction = buildWatchTransaction(publicKey, coinId);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  transaction.feePayer = publicKey;
  transaction.recentBlockhash = blockhash;
  const signature = await sendTransaction(transaction, connection);
  let result;
  try {
    result = await waitForConfirmation(connection, signature, lastValidBlockHeight);
  } catch (error) {
    throw Object.assign(new Error(`Could not confirm the transaction: ${error.message}`), { signature });
  }
  if (result.err) throw Object.assign(new Error('The transaction failed on-chain.'), { signature });
  return signature;
}

/** True when `owner` signed the transaction (not just appears in it). */
function signedBy(parsed, owner) {
  const keys = parsed?.transaction?.message?.accountKeys ?? [];
  return keys.some((key) => key.signer && key.pubkey.equals(owner));
}

/**
 * Reads the wallet's history, keeps watch memos, and drops any transaction the
 * wallet did not sign itself (anyone can send a memo that mentions an address).
 */
export async function loadWatchlist(connection, publicKey) {
  const infos = await withBackoff(() => connection.getSignaturesForAddress(publicKey, { limit: HISTORY_LIMIT }, 'confirmed'));
  const candidates = infos.filter(hasWatchMemo).slice(0, MAX_VERIFIED);
  if (candidates.length === 0) return [];
  const owner = publicKey.toBase58();
  const known = readVerified(owner);
  const unknown = candidates.filter((info) => !(info.signature in known));
  for (let i = 0; i < unknown.length; i += TX_CHUNK) {
    const chunk = unknown.slice(i, i + TX_CHUNK).map((info) => info.signature);
    const parsed = await withBackoff(() => connection.getParsedTransactions(chunk, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }));
    // A transaction not found yet is left unknown, so it is checked again next time.
    chunk.forEach((signature, index) => {
      if (parsed[index]) known[signature] = signedBy(parsed[index], publicKey);
    });
  }
  writeVerified(owner, known);
  return parseWatchlist(candidates.filter((info) => known[info.signature] === true));
}

// A confirmed transaction never changes, so each one is verified once and the
// result kept in this browser. Only the signer check is cached: the list itself
// is always rebuilt from the chain.
const verifiedKey = (owner) => `longtail:verified:${CLUSTER}:${owner}`;

function readVerified(owner) {
  try {
    const value = JSON.parse(window.localStorage.getItem(verifiedKey(owner)) ?? '{}');
    return value && typeof value === 'object' ? { ...value } : {};
  } catch {
    return {};
  }
}

function writeVerified(owner, known) {
  try {
    window.localStorage.setItem(verifiedKey(owner), JSON.stringify(known));
  } catch {
    // Storage full or blocked: verification just runs again next time.
  }
}

// Public RPCs reject big bursts of one method, so transactions are read a few at a time.
const TX_CHUNK = 5;
const BACKOFF_MS = [1000, 2500, 5000, 9000];
const isRateLimited = (error) => /429|too many requests/i.test(String(error?.message ?? error));

async function withBackoff(task) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      if (!isRateLimited(error) || attempt >= BACKOFF_MS.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, BACKOFF_MS[attempt]));
    }
  }
}
