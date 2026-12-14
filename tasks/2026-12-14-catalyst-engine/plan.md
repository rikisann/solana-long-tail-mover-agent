# Catalyst engine: explain *why* a token moved, not just *what* happened

Approved in chat on 2026-12-14 ("Yes, build it"). Deadline: Dec 15 23:59 UTC.

## Problem
Cards describe the move (size, vs market, turnover, DEX flow) but never name a cause.
CoinGecko news tagging is noisy (a Google TPU story is tagged `tensor`), insights are
often stale, and long-tail tokens usually have no coverage, so a naive "latest news"
link would put false causes on cards.

## Approach: link evidence on one timeline, score it, say how sure we are
1. **Pin the move** — 15-min on-chain OHLCV (`/onchain/networks/solana/tokens/{mint}/ohlcv/minute?aggregate=15`):
   the 15–60 min window with the largest move in the 24h direction, and its volume vs the day's median candle.
2. **Gather candidates** (all CoinGecko):
   - `/news?coin_id=` and `/insights?coin_id=` — kept only if the headline names the token
     (name, `$SYMBOL`, or an all-caps symbol that is not a common word).
   - Pool creation (`pool_created_at` from the pools we already fetch) — fresh pools / pump.fun graduations.
   - Sector: `/coins/{id}` categories + `/coins/categories` 24h change.
   - Venue: `/coins/{id}/tickers` when most volume is off Solana DEXs.
3. **Link and score** (pure function, unit-tested):
   - A matching story posted up to 12h before the move window (or within 30 min after its start) is a *lead*;
     posted later it is *coverage* (shown, never called the cause).
   - A pool opened within 72h before the move is a *launch* catalyst.
   - A sector moving ≥5% the same way is a *sector* catalyst.
   - Confidence: **strong** (named in headline + before the spike + ≥3× volume, or pool ≤12h before),
     **possible** (weaker link), **none** ("No published catalyst… looks flow-driven", with the on-chain evidence).
4. **Show it** — "Why it likely moved" section on the card: verdict, confidence badge, and a timeline with
   UTC times and source links. The existing brief becomes "What happened".

## Cost
~4–5 calls per mover (OHLCV, news, insights, coin categories, tickers only when CEX-driven), cached 10 min
per coin; categories list cached 10 min; coin categories cached 6h. Pro tier only.

## Todo
- [x] `src/catalyst/timing.js` — move window from OHLCV
- [x] `src/catalyst/match.js` — headline ↔ token matching
- [x] `src/catalyst/link.js` — scoring + verdict + timeline
- [x] `src/catalyst/fetch.js` — CoinGecko fetchers with caching
- [x] pool creation data in `summarizeDex`
- [x] wire into `report.js` (movers + watchlist tokens)
- [x] tests for timing, matching, linking
- [x] UI: `WhyPanel` timeline, "What happened" label
- [ ] README screenshots (2–4); headings + attribution done
- [ ] reviewer agents on the catalyst diff (not run yet)
