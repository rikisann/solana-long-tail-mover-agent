# Submission pack: Solana Long Tail (Superteam × CoinGecko API), AI Agents track

Everything below is ready to paste into the Superteam Earn submission form.

## Links

- **Live app:** https://solana-long-tail-mover-agent.vercel.app
- **Code:** https://github.com/rikisann/solana-long-tail-mover-agent
- **Demo video (≤3 min):** _upload `demo/out/demo.mp4` (YouTube unlisted or Loom) and paste the link here_

## Project name

Why did it move? · Solana token mover agent

## One-liner

An AI agent that tells you why a Solana token moved, what usually happened next after moves like it, and what can hurt you before you trade, with every claim linked back to CoinGecko.

## Description

Solana tokens jump 50–800% in a day, and every chart shows *that* it moved, never *why*. This agent scans ~1,000 Solana-ecosystem tokens on the CoinGecko API, ranks the moves that matter (big price change backed by real volume), and answers the three questions a trader has before acting:

1. **Why did it move?** The catalyst engine pins down when the move happened from 15-minute on-chain candles, then links CoinGecko news, insights, pool launches and pump.fun graduations, sector moves, holder concentration and exchange tickers onto one evidence timeline. A story posted before the move can be a cause; one posted after is coverage. Every verdict carries a confidence rating (*Strong evidence*, *Possible cause*, *No published catalyst*). When nothing explains a move, it says so instead of inventing a reason.
2. **What usually happened next?** The agent measured 1,000+ past 24h moves of 20% or more across ~700 Solana tokens over four months of CoinGecko hourly history. Today's move is matched to the closest group (direction, size, volume surge). The card shows the median next-24h outcome with a 90% interval, how often moves kept going, and how often they gave back half. There's no look-ahead, uncertainty is shown, and it says "No clear tendency" when the data has none.
3. **What can hurt you here?** Mint and freeze authority, holder concentration, developer share, DEX liquidity, and the real price impact of a $1,000 buy, quoted live from Jupiter. Unknowns are shown as unknown, never as a pass.

Four live tools sit on top:

- **Radar: moves starting now.** Every 20 seconds it reads CoinGecko's 5-minute and 1-hour trending Solana pools and surfaces moves whose last 5 minutes outrun their hour, before they reach any 24h list. Traps are flagged first: one-way flow (thousands of buyers, a handful of sellers: the honeypot signature), pools opened minutes ago, thin liquidity, and copycat tickers trending under one symbol.
- **Live trade tape.** On-chain trades refreshed every 10 seconds, with the wallets that made the most realized profit on that token marked (CoinGecko top traders), so "the #2 most profitable wallet just sold $4.2K" is the headline. It warns when sub-dollar bot trades pad the activity.
- **Known KOL wallets.** Which of ~1,300 KOL wallets tracked by MadeOnSol traded the token: SOL in and out, who was in before the sharpest leg, who sold after it, realized profit from CoinGecko top traders, and their recent X posts naming the token's mint (via twitterapi.io). It states on-chain facts and their order only, never intent.
- **Ask about any Solana token.** Name, symbol or mint: *why did BONK move? is WIF safe? who is buying POPCAT?* The answer comes from the same evidence engine, not a chatbot guessing.

Every card ends with **Verify on CoinGecko**: one-click links to the coin page, price history, the sector's category page, the exchanges named in the verdict, and the pool on GeckoTerminal.

Users save tokens to a watchlist by signing a **Solana mainnet memo transaction**. The watchlist is read back from the wallet's own on-chain history, so it follows them to any device, with no server-side storage.

## How the CoinGecko API is used

CoinGecko data drives every part of the product (Analyst plan, key kept server-side):

- `/coins/markets` (Solana ecosystem): scanning and ranking ~1,000 tokens, plus the explanation.
- `/onchain/.../tokens/{mint}/pools`: buys vs sells, top pool, liquidity, pool launches.
- `/onchain/.../ohlcv/minute`: when the move happened and its volume spike.
- `/onchain/.../tokens/{mint}/info`: holders, launchpad graduation, mint and freeze authority, developer share.
- `/news` and `/insights`: candidate catalysts.
- `/coins/categories`: sector moves.
- `/coins/{id}/tickers`: which exchanges carried the volume.
- `/coins/{id}/market_chart/range`: four months of hourly history for the track record.
- `/onchain/networks/solana/trending_pools` (5m and 1h): the live radar.
- `/onchain/.../tokens/{mint}/trades` and `/top_traders`: the live trade tape and smart-money marks.
- `/search` and `/coins/list` (platforms): resolving any token a user asks about.

## How Solana is used

- Wallet connect (Wallet Standard), plus watchlist saves as signed SPL Memo transactions on mainnet, read back from the wallet's on-chain history.
- Solana DEX data for every mover, and live Jupiter quotes for price impact.
- A locked-down `/api/rpc` relay that only forwards memo transactions.

## Judging criteria, mapped

- **Usefulness:** the three questions before a trade, answered with evidence, plus a radar that catches moves as they start and flags the traps. For memecoins it also shows paid DexScreener promotion before a move and which tracked KOL wallets were in before it. A trader would keep it open.
- **CoinGecko data drives it:** 15+ endpoints, from 4 months of history down to trades from the last 10 seconds, and every claim links back to CoinGecko to verify.
- **Reliable, grounded agent (AI track):** it never invents a cause. It says "no published catalyst" or "no clear tendency" when the data says so, and the methodology is published (`scripts/audit-outcomes.js` checks stability).
- **Solana integration:** signed mainnet memo watchlist, Jupiter routes, Solana DEX data.
- **Execution:** live on Vercel with edge caching (one CoinGecko call serves every viewer), 110 unit tests, reviewed for security (the key never reaches the browser; the RPC relay is allowlisted and memo-only).

## Before you submit (checklist)

- [x] `MADEONSOL_API_KEY` and `TWITTERAPI_IO_KEY` set in Vercel Production; the KOL panel and its X posts are live.
- [ ] Upload `demo/out/demo.mp4` and paste the link above and in the form.
- [ ] Open the live app once to check it loads.
- [ ] Note for judges if asked: the demo video's save step runs on Solana devnet (the demo wallet holds no mainnet SOL); the live app saves on mainnet.
- [ ] Submit on Superteam Earn before **Dec 15 2026, 23:59 UTC**.
