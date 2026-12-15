# Why did it move? · Solana token mover agent

**Live demo: https://solana-long-tail-mover-agent.vercel.app** (wallet saves are real Solana mainnet transactions, about 0.000005 SOL each)

Solana tokens move double digits in a day and the reason is buried in raw charts. This agent scans the Solana ecosystem on CoinGecko, ranks the most unusual 24h moves, and answers the three questions a trader has before acting: **why did it move** (evidence linked on a timeline, with a confidence rating), **what usually happens next** (outcomes of 1,000+ similar past moves, with uncertainty shown), and **what can hurt me here** (contract, holder and liquidity checks plus a live Jupiter price-impact quote). Every claim links back to CoinGecko so it can be checked in one click. Live on top of that: a **radar** of Solana moves starting in the last five minutes (with honeypot, fresh-pool and copycat traps flagged), a **live trade tape** that marks the wallets that made the most money on a token, an **Ask** panel that explains any Solana token by name, symbol or mint, and a **Known KOL wallets** panel showing which tracked KOLs traded a token, how much SOL went in and out, whether they were in before the move, and what they sold after it. Every live tape marks tracked KOL wallets as they trade. Memecoin moves rarely make the news, so the agent also checks **paid DexScreener promotion** (boosts, community takeovers) as a dated catalyst. Save a token to your watchlist by signing a Solana memo transaction: the watchlist is read back from your wallet's on-chain history, not from a local bookmark.

Built for the Solana Long Tail hackathon (Superteam × CoinGecko API), AI Agents track.

| Movers and the agent's verdict | Why it moved: evidence and confidence |
|---|---|
| ![Mover list](docs/screenshots/1-movers.png) | ![Why it moved panel](docs/screenshots/2-why-it-moved.png) |
| **Radar: moves starting now** | **What usually happened next · What can hurt you here** |
| ![Radar](docs/screenshots/8-radar.png) | ![Track record and risk card](docs/screenshots/4-next-and-risk.png) |

More screenshots (live trade tape, Ask panel, on-chain evidence, CEX-driven moves, verify links) are in [`docs/screenshots/`](docs/screenshots/).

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
   - **Candidate causes:** CoinGecko news and insights (kept only if the headline names the token and points the same way as the move), a fresh pool or pump.fun graduation, paid DexScreener promotion (a boost, ad or community takeover paid for shortly before an up-leg; never *Strong*, since a paid push is not proof it caused the move), a sector-wide move (only when the token is a small part of its sector), and the exchanges carrying the volume.
   - **What the project says it is:** the token's own description and its X, Telegram and website links, from CoinGecko's on-chain token info.
   - **Linking:** a story posted before the leg can be a cause; one posted after is shown as coverage, never as the cause. The verdict is rated *Strong evidence*, *Possible cause* or *No published catalyst*, and the timeline links every source.
6. **What usually happened next (track record).** The agent measured every 24h move of 20% or more across ~700 Solana-ecosystem tokens over four months, from CoinGecko hourly price and volume history (`scripts/backfill-outcomes.js` → `src/track/outcomes-data.js`). Each of today's movers is matched to its closest group (direction, size, and whether volume surged vs the prior week) and the card shows the median next-24h return, its 90% interval, how often the move kept going, and how often half of it was given back, next to the all-days baseline.
   - **No look-ahead:** moves are observed on a 6-hourly grid using only data up to that hour; one observation per token per 24h so outcomes never overlap.
   - **Honest uncertainty:** intervals resample whole days (moves cluster on market-wide days). When the interval spans zero the card says *No clear tendency*. `scripts/audit-outcomes.js` checks that each result holds in both halves of the window.
   - **Known bias, stated on the card:** tokens delisted from CoinGecko are missing, so real outcomes were likely worse.
7. **What can hurt you here (risk card).** Mint and freeze authority, honeypot test (when GeckoTerminal ran one), top-10 holder share, developer holding, DEX liquidity, and the price impact of a $1,000 buy versus a $10 buy from Jupiter's quote API (`src/risk.js`, `src/jupiter.js`). Missing data shows as *unknown*, never as a pass; with too many unknowns the card says *Too little data*. A link opens the live route on Jupiter.
8. **Verify on CoinGecko.** Each card links its claims to their source: the coin page, price history, the sector's category page, the exchanges named in a CEX verdict, and the top pool on GeckoTerminal, plus a *Built from CoinGecko API* line naming the endpoints behind that answer.
9. **Watchlist view.** The app reads your wallet's signatures (`getSignaturesForAddress`), keeps only watch memos in transactions the wallet signed itself (so nobody can push tokens into your list), and shows each saved token with live CoinGecko data, its explanation and a link to the save transaction.
10. **Radar: moves starting now** (`src/radar.js`). The 24h list is after the fact, so the radar reads CoinGecko's on-chain trending Solana pools (5-minute and 1-hour) every 20 seconds and keeps one row per token. Each gets a phase from its last 5 minutes against the hour's pace (*starting now* needs a fresh push on at least 2× the hour's trading rate; also *running*, *cooling off*, *dumping*) and trap flags:
    - **One-way flow:** many buyers and almost no sellers in the last hour, the signature of a honeypot where sells fail.
    - **Fresh pool** (under 90 minutes) and **thin liquidity** (under $25K).
    - **Copycat ticker:** several different mints trending under the same symbol at once.

    Listed tokens open in the Ask panel; every row links its pool on GeckoTerminal and can expand its live trades.
11. **Live trade tape** (`src/tape.js`). The latest on-chain trades of a token, refreshed every 10 seconds, from CoinGecko token trades. Wallets with the highest realized profit on that token (CoinGecko top traders) are marked *#n PnL*, outsized trades are marked *Big*, and the headline leads with what the smart money just did ("The #2 most profitable wallet on this token sold $4.2K"). It warns when sub-dollar trades pad the activity, a common bot trick to reach trending lists. When the latest 300 trades cover less than 5 minutes, the window shrinks to what the data actually spans.
12. **Ask about any token** (`src/ask.js`, `src/answer.js`). Type a question in the header (*why did BONK move?*, *is WIF safe?*, *what usually happens next for JUP?*, *who is buying POPCAT?*, or a pasted mint). The question picks a token, through CoinGecko `/search` or the mint-to-coin map, and an angle (why, risk, what next, on-chain). The answer comes from the same analysis as the cards, not from a language model, with "Not it?" alternatives and a button to open the full analysis.
13. **Known KOL wallets** (`src/kol.js`). Which of the ~1,300 KOL wallets tracked by [MadeOnSol](https://madeonsol.com) traded a token: SOL in and out, the order they got in, when each first traded relative to the sharpest leg, how much each sold after the leg and when, and realized profit where CoinGecko's top traders list the wallet. The roster (3 calls) is held for under 24 hours in Vercel's Runtime Cache, as MadeOnSol's terms allow, and marks KOL trades on every live tape, radar rows included, without per-token calls. With an optional X source (twitterapi.io, with the official X API as fallback), the panel also shows each KOL's recent posts naming the token's mint, and flags a wallet whose on-chain order was: traded before the leg, posted, then sold after it. Only CoinGecko-listed tokens are looked up, which keeps the free 200-calls-a-day quota safe. The wording states facts and their order only, never intent: a wrong accusation would name a real person.
14. **What X is saying** (`src/grok.js`). On request, Grok (xAI's X Search) reads posts about the token from the day before its sharpest leg and returns up to 5 short points. The server, not the model, enforces the guardrails: a point is kept only if every post it links is one Grok actually fetched, it is worded as what posts say, and it accuses no one. Summaries are cached an hour per token and capped by a daily dollar budget. Optional, and off on the live deployment (no `XAI_API_KEY`), so the panel is hidden there.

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
| `/coins/{id}/market_chart/range` (hourly, 4 months) | Track-record backfill: past moves and what happened next |
| `/coins/{id}/market_chart?days=9` | Today's volume surge vs the prior week, measured like the backfill |

Outside CoinGecko:

- Jupiter's free quote API (`lite-api.jup.ag/swap/v1/quote`, no key) for the price-impact check.
- DexScreener's public orders API (`api.dexscreener.com/orders/v1/solana/{mint}`, no key) for paid promotion.
- MadeOnSol (`/kol/wallets`, `/kol/tokens/{mint}`, `/kol/tokens/{mint}/trades`) for KOL wallets. Optional: set `MADEONSOL_API_KEY` (free key at madeonsol.com/developer, 200 calls a day). It is server-side only; the roster is cached under 24 h and each token 30 min. Without it the panel and tape marks are hidden.
- X posts by KOLs naming a token's mint, from twitterapi.io advanced search (`TWITTERAPI_IO_KEY`) or the official X API recent search (`X_BEARER_TOKEN`); with both set, the second is the fallback. Optional. Each search is shared for 30 min, and each source has a daily cap on posts read (`TWITTERAPI_DAILY_POST_CAP`, `X_DAILY_POST_CAP`).
- xAI Responses API with the X Search tool for "What X is saying". Optional: set `XAI_API_KEY`. Runs only on request, cached an hour per token, capped by `GROK_DAILY_USD_CAP` (default $10).

### Solana cluster

Saves go to **Solana mainnet** by default; a save costs the network fee, about 0.000005 SOL. Public mainnet RPC refuses browser requests, so the app talks to its own `/api/rpc` relay, which forwards only the six calls the app needs (`getLatestBlockhash`, `getBlockHeight`, `getSignatureStatuses`, `getSignaturesForAddress`, `getTransaction`, `sendTransaction`) to `SOLANA_RPC_URL` (default: the public mainnet endpoint). Set `SOLANA_RPC_URL` to a provider URL (e.g. Helius) for higher rate limits; it stays server-side. For a free test run, set `VITE_SOLANA_CLUSTER=devnet`, get devnet SOL at https://faucet.solana.com, and switch your wallet to devnet.

## How Coingecko API is used

Token markets, 1h/24h/7d price-change and volume data from the CoinGecko API drive the mover ranking and every explanation the agent generates. CoinGecko's on-chain DEX data adds who traded each move: buys vs sells, the leading pool, and liquidity. The catalyst engine adds CoinGecko news (`/news`), insights (`/insights`), 15-min OHLCV, token info (holders, launchpad graduation), categories and exchange tickers to explain *why* each move happened. Four months of CoinGecko hourly price and volume history power the *what usually happened next* track record, and GeckoTerminal token security data (mint/freeze authority, holders, developer share) feeds the risk card. The live layer adds CoinGecko on-chain trending pools (5m and 1h) for the radar, token trades and top traders for the trade tape, and `/search` to resolve any token a user asks about. Every card ends with *Verify on CoinGecko* links (coin page, price history, category, exchanges, GeckoTerminal pool), so users go to CoinGecko to check the agent's work. Data by CoinGecko API is credited wherever it appears.

## How Solana is used

Users connect a Solana wallet and save a token to their watchlist by signing a memo transaction on mainnet. The watchlist is read back from the wallet's on-chain transaction history: a real on-chain action, not a local bookmark. Solana on-chain data drives the analysis too: DEX pools, trades and holder data for every mover, and a live Jupiter quote for the price impact of a $1,000 buy, with a link to the route on Jupiter.

## Layout

```
src/            CoinGecko client, mover ranking, on-chain DEX summary, explanation engine, CLI
src/catalyst/   why it moved: move timing, headline matching, evidence linking
src/track/      what usually happened next: outcome measurement + generated history
src/risk.js     risk checklist; src/jupiter.js price impact; src/decision.js wires both
server/         /api/movers, /api/tokens, /api/ask, /api/radar, /api/tape, /api/kols (keys stay server-side) + static server
src/radar.js    moves starting now: phases and trap flags from trending pools
src/tape.js     live trades, smart-money marks, dust warning
src/ask.js      question parsing and token resolution; src/answer.js composes the reply
web/            React UI: mover list, explanation card, wallet connect, watchlist
web/src/lib/    memo format + Solana transaction/watchlist helpers
scripts/        devnet smoke test, track-record backfill and audit
test/           node:test unit tests
```

Data by [CoinGecko API](https://www.coingecko.com/en/api). Not financial advice.
