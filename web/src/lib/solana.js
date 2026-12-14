import { Buffer } from 'buffer';
import { clusterApiUrl, PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { hasWatchMemo, parseWatchlist, watchMemo } from './memo.js';

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

const CLUSTERS = new Set(['devnet', 'mainnet-beta', 'testnet']);
const requested = import.meta.env?.VITE_SOLANA_CLUSTER;
export const CLUSTER = CLUSTERS.has(requested) ? requested : 'devnet';
export const RPC_ENDPOINT = import.meta.env?.VITE_SOLANA_RPC_URL || clusterApiUrl(CLUSTER);

const HISTORY_LIMIT = 1000;
const MAX_VERIFIED = 100;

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

async function landedOk(connection, signature) {
  const { value } = await connection.getSignatureStatus(signature, { searchTransactionHistory: true });
  return Boolean(value && !value.err && ['confirmed', 'finalized'].includes(value.confirmationStatus));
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
  try {
    const result = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
    if (!result.value.err) return signature;
  } catch (error) {
    if (await landedOk(connection, signature).catch(() => false)) return signature;
    throw Object.assign(new Error(`Could not confirm the transaction: ${error.message}`), { signature });
  }
  throw Object.assign(new Error('The transaction failed on-chain.'), { signature });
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
  const infos = await connection.getSignaturesForAddress(publicKey, { limit: HISTORY_LIMIT }, 'confirmed');
  const candidates = infos.filter(hasWatchMemo).slice(0, MAX_VERIFIED);
  if (candidates.length === 0) return [];
  const parsed = await connection.getParsedTransactions(
    candidates.map((info) => info.signature),
    { commitment: 'confirmed', maxSupportedTransactionVersion: 0 },
  );
  return parseWatchlist(candidates.filter((_, index) => signedBy(parsed[index], publicKey)));
}
