// Checks the watchlist memo transaction against devnet.
//
//   node --experimental-require-module scripts/devnet-smoke.js [coin-id]
//     Simulates the exact transaction the app builds, with a funded devnet
//     account as the payer (no signature needed, nothing is sent).
//
//   SOLANA_KEYPAIR=~/devnet.json node --experimental-require-module scripts/devnet-smoke.js [coin-id]
//     Signs and sends it with that funded devnet keypair, then reads the
//     watchlist back from chain the way the app does.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { Connection, Keypair, clusterApiUrl } from '@solana/web3.js';
import { buildWatchTransaction, loadWatchlist, saveToWatchlist } from '../web/src/lib/solana.js';

const connection = new Connection(process.env.SOLANA_RPC_URL || clusterApiUrl('devnet'), 'confirmed');
const coinId = process.argv[2] || 'bonk';

async function findFundedPayer() {
  const slot = await connection.getSlot('confirmed');
  for (let offset = 0; offset < 20; offset += 1) {
    const block = await connection
      .getBlock(slot - offset, { maxSupportedTransactionVersion: 0, transactionDetails: 'accounts', rewards: false })
      .catch(() => null);
    for (const tx of block?.transactions ?? []) {
      const payer = tx.transaction.accountKeys[0]?.pubkey;
      if (payer && (await connection.getBalance(payer)) > 10_000_000) return payer;
    }
  }
  throw new Error('No funded devnet payer found in recent blocks');
}

async function simulate() {
  const payer = await findFundedPayer();
  const tx = buildWatchTransaction(payer, coinId);
  tx.feePayer = payer;
  tx.recentBlockhash = (await connection.getLatestBlockhash('confirmed')).blockhash;
  const { value } = await connection.simulateTransaction(tx.compileMessage(), undefined, false);
  console.log(`Simulated as ${payer.toBase58()}`);
  console.log(value.logs?.join('\n'));
  if (value.err) throw new Error(`Simulation failed: ${JSON.stringify(value.err)}`);
  console.log('OK: the memo program accepts the watchlist transaction.');
}

async function send(keypairPath) {
  const secret = JSON.parse(readFileSync(keypairPath.replace(/^~/, homedir()), 'utf8'));
  const wallet = Keypair.fromSecretKey(Uint8Array.from(secret));
  const signature = await saveToWatchlist({
    connection,
    publicKey: wallet.publicKey,
    coinId,
    sendTransaction: (tx, conn) => {
      tx.sign(wallet);
      return conn.sendRawTransaction(tx.serialize());
    },
  });
  console.log(`Memo tx confirmed: https://explorer.solana.com/tx/${signature}?cluster=devnet`);
  const entries = await loadWatchlist(connection, wallet.publicKey);
  console.log('Watchlist read back from chain:', entries);
  if (!entries.some((entry) => entry.id === coinId)) throw new Error('Saved token not found in on-chain history');
  console.log('OK');
}

const run = process.env.SOLANA_KEYPAIR ? send(process.env.SOLANA_KEYPAIR) : simulate();
run.catch((error) => {
  console.error(`devnet smoke failed: ${error.message}`);
  process.exitCode = 1;
});
