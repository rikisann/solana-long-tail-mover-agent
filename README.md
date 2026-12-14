# Why did it move? · Solana token mover agent

Solana tokens move double digits in a day and the reason is buried in raw charts. This agent scans the Solana ecosystem on CoinGecko, ranks the most unusual 24h moves, and explains each one in plain language. Save a token to your watchlist by signing a Solana memo transaction: the watchlist is read back from your wallet's on-chain history, not from a local bookmark.

Built for the Solana Long Tail hackathon (Superteam × CoinGecko API), AI Agents track.

## What it does

1. **Mover list.** Pulls up to 500 Solana-ecosystem tokens from CoinGecko `/coins/markets?category=solana-ecosystem`, drops stablecoins, wrapped majors, staked SOL and tokenized funds, and ranks the rest by *mover score* = |24h % change| × log10(volume / $100K). Tokens under $500K daily volume are skipped as noise.
2. **Agent explanation card.** For each mover, a 2–3 sentence brief built only from market data:
   - **Token-specific or market-wide?** The move is compared with SOL and the median Solana-ecosystem token.
   - **Conviction.** 24h volume as a share of market cap (turnover).
   - **Follow-through.** Where price sits in its 24h range.

   It also lists what to watch next: the 24h high and low, whether volume holds, and how far price is from its all-time high. It makes no news or social claims the data cannot support.
3. **Signed watchlist save.** Connect any Wallet Standard wallet (Phantom, Solflare, Backpack…) and save a token. The app builds a transaction with one SPL Memo instruction, `longtail:watch:v1:<coingecko-id>`, with your wallet as a required signer. You sign it and it confirms on Solana.
4. **Watchlist view.** The app reads your wallet's signatures (`getSignaturesForAddress`), keeps only watch memos in transactions the wallet signed itself (so nobody can push tokens into your list), and shows each saved token with live CoinGecko data, its explanation and a link to the save transaction.

## Run it

```bash
npm install
cp .env.example .env    # optional: add COINGECKO_API_KEY
npm run dev             # http://localhost:5173
```

- `npm run movers`: CLI version that prints the top-10 cards and writes `data/movers.json`.
- `npm run build && npm start`: production build served by `server/index.js` on port 8787.
- `npm test`: unit tests for ranking, explanations, memo parsing and input validation.
- `npm run smoke:devnet [coin-id]`: simulates the watchlist transaction against devnet. To send it for real, set `SOLANA_KEYPAIR=~/devnet.json` to a funded, throwaway devnet keypair (never a real wallet).

### CoinGecko key

The key is read only from `COINGECKO_API_KEY` on the server (`.env`, never committed). When it is set, requests go to `https://pro-api.coingecko.com/api/v3` with the `x-cg-pro-api-key` header. Without it the app uses the free public API. Responses are cached for 60 s.

### Solana cluster

Saves go to **devnet** by default, so no real funds are needed. Get devnet SOL at https://faucet.solana.com and switch your wallet to devnet. Set `VITE_SOLANA_CLUSTER=mainnet-beta` (and optionally `VITE_SOLANA_RPC_URL`) to use mainnet; a save costs about 0.000005 SOL.

## CoinGecko usage

Token markets, 24h price-change and volume data from the CoinGecko API drive the mover ranking and every explanation the agent generates. CoinGecko is credited wherever its data appears.

## Solana usage

Users connect a Solana wallet and save a token to their watchlist by signing a memo transaction. The watchlist is read back from the wallet's on-chain transaction history: a real on-chain action, not a local bookmark.

## Layout

```
src/            CoinGecko client, mover ranking, explanation engine, CLI
server/         /api/movers and /api/tokens (key stays server-side) + static server
web/            React UI: mover list, explanation card, wallet connect, watchlist
web/src/lib/    memo format + Solana transaction/watchlist helpers
scripts/        devnet smoke test
test/           node:test unit tests
```

Market data powered by [CoinGecko](https://www.coingecko.com). Not financial advice.
