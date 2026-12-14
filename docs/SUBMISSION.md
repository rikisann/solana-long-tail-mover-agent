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

## How Solana is used

- Wallet connect (Wallet Standard), plus watchlist saves as signed SPL Memo transactions on mainnet, read back from the wallet's on-chain history.
- Solana DEX data for every mover, and live Jupiter quotes for price impact.
- A locked-down `/api/rpc` relay that only forwards memo transactions.

## Judging criteria, mapped

- **Usefulness:** the three questions before a trade, answered with evidence. A trader would use it again next week.
- **CoinGecko data drives it:** 10+ endpoints, and every claim links back to CoinGecko to verify.
- **Reliable, grounded agent (AI track):** it never invents a cause. It says "no published catalyst" or "no clear tendency" when the data says so, and the methodology is published (`scripts/audit-outcomes.js` checks stability).
- **Solana integration:** signed mainnet memo watchlist, Jupiter routes, Solana DEX data.
- **Execution:** live on Vercel, 40+ unit tests, reviewed for security (the key never reaches the browser; the RPC relay is allowlisted and memo-only).

## Before you submit (checklist)

- [ ] Upload `demo/out/demo.mp4` and paste the link above and in the form.
- [ ] Open the live app once to check it loads.
- [ ] Submit on Superteam Earn before **Dec 15 2026, 23:59 UTC**.
