# Why did it move? · Solana token mover agent

**Live demo: https://solana-long-tail-mover-agent.vercel.app** (wallet saves are real Solana mainnet transactions, about 0.000005 SOL each)

Solana tokens move double digits in a day and the reason is buried in raw charts. This agent scans the Solana ecosystem on CoinGecko, ranks the most unusual 24h moves, and explains each one in plain language. Save a token to your watchlist by signing a Solana memo transaction: the watchlist is read back from your wallet's on-chain history, not from a local bookmark.

Built for the Solana Long Tail hackathon (Superteam × CoinGecko API), AI Agents track.

| Movers and the agent's verdict | Why it moved: evidence and confidence |
|---|---|
| ![Mover list](docs/screenshots/1-movers.png) | ![Why it moved panel](docs/screenshots/2-why-it-moved.png) |
| **A move driven by centralized exchanges** | **On-chain DEX evidence** |
| ![CEX-driven move](docs/screenshots/3-cex-driven-move.png) | ![On-chain evidence](docs/screenshots/4-onchain-evidence.png) |

## What it does

1. **Mover list.** Pulls up to 1,000 Solana-ecosystem tokens (500 on the free API) from CoinGecko `/coins/markets?category=solana-ecosystem`, drops stablecoins, wrapped majors, staked SOL and tokenized funds, and ranks the rest by *mover score* = |24h % change| × log10(volume / $100K). Tokens under $500K daily volume are skipped as noise.
2. **Agent explanation card.** For each mover, a one-line verdict ("ETCHY jumped 47% while the market stayed flat") and a 2–3 sentence brief built only from market data:
   - **Token-specific or market-wide?** The move is compared with SOL and the median Solana-ecosystem token.
   - **Conviction.** 24h volume as a share of market cap (turnover).
   - **Timing.** Is it still moving in the last hour, and is today part of a bigger 7-day run? Otherwise, where price sits in its 24h range.

   It also lists what to watch next: the 24h high and low, whether volume holds, and how far price is from its all-time high. It makes no news or social claims the data cannot support.
3. **On-chain activity.** With a CoinGecko Pro/Analyst key, the agent also reads each mover's Solana DEX pools from CoinGecko's on-chain API. It reports:
   - buy vs sell trades, and whether buyers or sellers were in control
   - which pool and DEX led the volume
   - whether most of the move happened on centralized exchanges instead
   - whether the activity is recent (last 6 hours)
   - whether DEX liquidity is thin next to the volume
4. **Signed watchlist save.** Connect any Wallet Standard wallet (Phantom, Solflare, Backpack…) and save a token. The app builds a transaction with one SPL Memo instruction, `longtail:watch:v1:<coingecko-id>`, with your wallet as a required signer. You sign it and it confirms on Solana.
5. **Why it moved (catalyst engine).** For each mover the agent links every piece of evidence onto one timeline and says how sure it is (`src/catalyst/`):
   - **When:** the sharpest 15–60 min leg of the move and its volume spike, from 15-min on-chain OHLCV.
   - **Candidate causes:** CoinGecko news and insights (kept only if the headline names the token and points the same way as the move), a fresh pool or pump.fun graduation, a sector-wide move (only when the token is a small part of its sector), and the exchanges carrying the volume.
   - **Linking:** a story posted before the leg can be a cause; one posted after is shown as coverage, never as the cause. The verdict is rated *Strong evidence*, *Possible cause* or *No published catalyst*, and the timeline links every source.
6. **Watchlist view.** The app reads your wallet's signatures (`getSignaturesForAddress`), keeps only watch memos in transactions the wallet signed itself (so nobody can push tokens into your list), and shows each saved token with live CoinGecko data, its explanation and a link to the save transaction.

## Run it

```bash
npm install
cp .env.example .env    # optional: add COINGECKO_API_KEY
npm run dev             # http://localhost:5173
```

- `npm run movers`: CLI version that prints the top-10 cards and writes `data/movers.json`.
- `npm run build && npm start`: production build served by `server/index.js` on port 8787.
- `npm test`: unit tests for ranking, explanations, on-chain summaries, memo parsing, caching and input validation.
- `npm run smoke:devnet [coin-id]`: simulates the watchlist transaction against devnet. To send it for real, set `SOLANA_KEYPAIR=~/devnet.json` to a funded, throwaway devnet keypair (never a real wallet).

### CoinGecko key

The key is read only from `COINGECKO_API_KEY` on the server (`.env`, never committed). When it is set, requests go to `https://pro-api.coingecko.com/api/v3` with the `x-cg-pro-api-key` header. Without it the app uses the free public API and skips on-chain DEX data. Responses are cached for 60 s.

CoinGecko endpoints used:

| Endpoint | Used for |
|---|---|
| `/coins/markets?category=solana-ecosystem` (1h, 24h, 7d changes) | Scanning up to 1,000 Solana tokens, ranking, explanations |
| `/coins/markets?ids=…&sparkline=true` | 7-day sparklines for the movers and the watchlist |
| `/coins/list?include_platform=true` | Mapping CoinGecko ids to Solana mint addresses (cached 6 h) |
| `/onchain/networks/solana/tokens/{mint}/pools` | DEX buys/sells, top pool, liquidity, pool creation (Pro key) |
| `/onchain/networks/solana/tokens/{mint}/ohlcv/minute?aggregate=15` | When the move happened and its volume spike |
| `/onchain/networks/solana/tokens/{mint}/info` | Holder concentration, launchpad graduation |
| `/news?coin_id=`, `/insights?coin_id=` | Candidate catalysts |
| `/coins/{id}`, `/coins/categories` | Sector move |
| `/coins/{id}/tickers` | Exchanges carrying off-chain volume |

### Solana cluster

Saves go to **Solana mainnet** by default; a save costs the network fee, about 0.000005 SOL. Public mainnet RPC refuses browser requests, so the app talks to its own `/api/rpc` relay, which forwards only the six calls the app needs (`getLatestBlockhash`, `getBlockHeight`, `getSignatureStatuses`, `getSignaturesForAddress`, `getTransaction`, `sendTransaction`) to `SOLANA_RPC_URL` (default: the public mainnet endpoint). Set `SOLANA_RPC_URL` to a provider URL (e.g. Helius) for higher rate limits; it stays server-side. For a free test run, set `VITE_SOLANA_CLUSTER=devnet`, get devnet SOL at https://faucet.solana.com, and switch your wallet to devnet.

## How Coingecko API is used

Token markets, 1h/24h/7d price-change and volume data from the CoinGecko API drive the mover ranking and every explanation the agent generates. CoinGecko's on-chain DEX data adds who traded each move: buys vs sells, the leading pool, and liquidity. The catalyst engine adds CoinGecko news (`/news`), insights (`/insights`), 15-min OHLCV, token info (holders, launchpad graduation), categories and exchange tickers to explain *why* each move happened. Data by CoinGecko API is credited wherever it appears.

## How Solana is used

Users connect a Solana wallet and save a token to their watchlist by signing a memo transaction. The watchlist is read back from the wallet's on-chain transaction history: a real on-chain action, not a local bookmark.

## Layout

```
src/            CoinGecko client, mover ranking, on-chain DEX summary, explanation engine, CLI
server/         /api/movers and /api/tokens (key stays server-side) + static server
web/            React UI: mover list, explanation card, wallet connect, watchlist
web/src/lib/    memo format + Solana transaction/watchlist helpers
scripts/        devnet smoke test
test/           node:test unit tests
```

Data by [CoinGecko API](https://www.coingecko.com/en/api). Not financial advice.
