# Research: social context for "why did it move?"

Date: 2026-12-14. Deadline: 2026-12-15 23:59 UTC.

## Why every top mover says "no catalyst"

`src/catalyst/fetch.js` gathers evidence from six CoinGecko sources:

- the 15-minute candles (timing)
- `/news`
- `/insights`
- the coin's sector (category)
- exchange venues
- GeckoTerminal token info

`src/catalyst/link.js` names a cause only for:

- a news or insight headline that names the token
- a launch or bonding-curve graduation in the last 72h
- a sector move of 5% or more

Long-tail memecoins almost never get published news, are rarely in an active sector, and most are older than 72h. So nearly every one falls through to `fallback()` and gets the "flow" verdict: "No published catalyst in CoinGecko news or insights…".

On 2026-12-14 the top 8 movers came back as 6 × `flow` and 2 × `venue`. The logic is correct; it just has no source for where memecoin moves actually start: X posts, Telegram, paid DexScreener promotion and community takeovers.

## Probe results on today's movers (free sources, no new keys)

Script: `node --env-file=.env /private/tmp/claude-501/s/812653082982/scratchpad/probe/social.mjs`

### 1. GeckoTerminal token info, which we already call and mostly discard

`/onchain/networks/solana/tokens/{mint}/info` already returns:

- `twitter_handle`
- `telegram_handle`
- `websites`
- `description`
- `gt_score`

`tokenProfile()` keeps only the holder and authority fields.

| Token | X | Telegram | Description / site |
|---|---|---|---|
| TWO | imadvay | TwoStrangers_Updates | — |
| ETCHY | EtchydotFun | — | "Bitcoin Runes at Solana speed." |
| RIZZMAS | OGRizzmas | OGRizzmas | Christmas token |
| AGENC | a_g_e_n_c | agenc_community | "Privacy-preserving AI agent coordination protocol…" |
| SNOWBALL | — | — | site is an X Community; "first token that uses the pumpfun creator fees to…" |

Cost: zero extra calls, it is already fetched. It gives each card "what this token says it is" plus links to its X and Telegram.

### 2. DexScreener paid orders: timestamped promotion events (free, no key)

`GET https://api.dexscreener.com/orders/v1/solana/{mint}` lists every paid order with a `paymentTimestamp`:

- token profile
- community takeover (CTO)
- ads
- boosts (with amount)

The limit is 60 requests a minute.

| Token | Event | Time (UTC) | Sharpest leg | Gap |
|---|---|---|---|---|
| SNOWBALL | community takeover approved | 2026-12-13 20:23 | 20:30, +670% in 60 min | **7 min before** |
| SNOWBALL | 50× boost | 23:53 | — | 3.4 h after (promotion riding the pump) |
| RIZZMAS | 10× boost | 2026-12-13 23:59 | — | — |
| TWO | profile + 10× boost | ~4 days ago | — | stale context |

This fits the existing linker directly: a dated event, a gap to the leg, and a confidence rule.

- A paid order in the window before the leg is a possible catalyst ("paid promotion").
- A paid order after the leg is coverage: "the team paid to promote it after it moved".

Pair info (`/latest/dex/tokens/{mint}`) also has socials. For OPCAT that is a single specific tweet (udiWertheimer's status), which is the narrative source.

### 3. pump.fun replies: dead end

`frontend-api-v3.pump.fun/replies/{mint}` returns 404 now. The API is undocumented and unofficial. Skip it.

## X: the real social source. Options and costs

The best search key on X is the **mint address**: it is unique, unlike tickers such as RUNE or TWO.

| Option | What you get | Cost | Notes |
|---|---|---|---|
| **X API, pay-per-use** (default since Feb 2026) | recent search by mint or cashtag; the project's own timeline | ~$0.005 per post read | Official and clean. 20 posts × a token view ≈ $0.10. Needs caching and an on-demand-only design. |
| **xAI API `x_search` tool** (Grok) | searches X posts and threads, can return a cited summary | $5 per 1k posts + $10 per 1k profiles, billed per result since Sep 21 2026, plus model tokens | One call can answer "who posted this mint first, and what's the narrative". It is an LLM, so cited post URLs and times must be checked by our code. |
| twitterapi.io / SocialData | advanced search | ~$0.15–0.20 per 1k tweets | About 30× cheaper, but third-party scraping. ToS grey area, risky for a judged submission. |
| LunarCrush v4 | mentions, creators, Galaxy Score per topic | Free tier; paid $90–300/mo | Covers established coins well. Coverage of fresh pump.fun tokens is unconfirmed. |
| 1322.io (KOL X monitor) | contract addresses extracted from tracked KOL posts | from $250/mo | Overkill for now. |
| MadeOnSol API | KOL **wallets**: which tracked KOL bought first ("first touch") | free key, 5-minute delay | On-chain, not X. Pairs with our smart-money tape. |
| Farcaster via Neynar | cast search | free tier (200k compute units) | Small crypto audience. Low value for memecoins. |
| Telegram | channel posts | MTProto user session | Heavy, and needs a user account. Skip. |

Every new key follows the CoinGecko key rules: environment variable only, server-side only, never printed or committed.

Hackathon fit: CoinGecko must stay the core data source, and the "Data by CoinGecko API" credit stays. I found no rule that bans extra sources; worth confirming in the Superteam Earn FAQ.

## Feature candidates ranked by value ÷ time-to-deadline

1. **Paid-promotion catalyst** (DexScreener orders), about 2 h.
   - Adds a `promotion` kind to `link.js`, plus timeline entries for boosts and CTOs.
   - It would turn SNOWBALL from "flow-driven" into "A DexScreener community takeover was paid for 7 min before the +670% leg".
   - Free, no key, testable with fixtures.
2. **Token socials on the card** (GeckoTerminal fields we already fetch), about 1 h.
   - Shows the description, X and Telegram links and the GT score.
   - Gives the Ask answers "what this token claims to be".
3. **"Who posted it first" on X** (X API pay-per-use or xAI `x_search`), about 4–6 h plus a key you create.
   - Searches the mint from leg−12h to leg+1h.
   - Shows the earliest posts with follower counts and minutes before the leg.
   - Also reads the project's own account for announcements just before the leg.
   - Shown on demand on the token page, cached 30 min, to bound cost.
4. **Call-and-dump detector**, after the deadline.
   - Joins KOL wallets (MadeOnSol) with the KOL's X post time: bought at T, posted at T+6 min, sold at T+40 min.
   - Genuinely new, but needs careful wording (no accusations) and more data work than the deadline allows.

## Hackathon rules: checked 2026-12-14

Sources: the [AI Agents track listing](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/) and the [hackathon FAQ](https://superteam.fun/earn/hackathon/long-tail).

- **Other sources are explicitly allowed.** The eligibility section says: "Coingecko API data must be a core part of the product. Other APIs, data and infrastructure are welcome."
- The listing's own example idea is our product: a "Why did it move?" agent that combines price action with Coin Insights, category moves and new pool activity, and "posts a short note with sources".
- The track's judging lens is "does it act reliably on its own, and are its answers grounded in data?" Social evidence must be cited (post URL plus time), never paraphrased by a model.
- Disqualifiers: leaked keys or fabricated results. Any X or xAI key gets the CoinGecko key's rules.
- Submission checklist status:
  - **Present:**
    - live app
    - public repo
    - video of 3 minutes or less
    - `.env.example`
    - "How Coingecko API is used" and "How Solana is used" sections
    - "Data by CoinGecko API" credit linking to coingecko.com/en/api
  - **One mismatch:** the README shows 9 screenshots, and the checklist asks for "two to four screenshots or GIFs".
- Attribution: CoinGecko's guide asks for a linked credit, and we have one. GeckoTerminal data may also be credited as "Source: GeckoTerminal".

## Open questions

- Will you create an X or xAI developer key for the "who posted it first" feature?
- DexScreener API terms for display and attribution: check before shipping. Add a "Promotion data: DexScreener" credit line.

## KOL layer and call-and-dump: feasibility (checked 2026-12-14)

The blocker is identity: knowing which wallet belongs to which KOL.

- **CoinGecko has no KOL labels.** `top_traders?include_address_label=true` returned 0 labelled wallets out of 200 across SNOWBALL, TWO, AGENC and WIF.
- **CoinGecko `top_holders` is not on our plan:** it returns 401.
- **MadeOnSol:**
  - 1,069 curated KOL wallets with names and X handles, plus "first touch" (which KOL bought a token first).
  - Free key, signed up with email or a Solana wallet.
  - Limits: 200 calls a day, 10 a minute.
  - Every endpoint returns 401 without a key, so you must create the account.
- **Solana Tracker / Kolscan:** a KOL leaderboard with identity (name, X handle). Paid key.
- **Vybe:** 10k+ labelled accounts, KOLs included. Paid.
- **Scraped lists** (for example the nirholas/kol-quest repo): ToS grey area and stale. Not for a judged entry.

The design that fits the limits: pull the KOL roster once a day behind the edge cache, then join it to the `top_traders` and `trades` data we already fetch from CoinGecko. Per token, CoinGecko gives each wallet's:

- total bought and sold (USD)
- average buy and sell price
- realized and unrealized PnL
- current balance

So all per-token numbers stay CoinGecko data. The roster only adds names.

What each layer needs:

| Layer | Needs | Est. |
|---|---|---|
| KOLs on this token: who, bought/sold, PnL, still holding | MadeOnSol key + CoinGecko | ~4 h |
| KOL badges on tape trades, and a radar flag "2 known KOLs bought in the last 5 min" | same | +1 h |
| "In early, out early" pattern: bought below the leg, sold into it (wallet facts only) | same | +1 h |
| The "call" timestamp: KOL posted about the mint at T | X or xAI key | +3–4 h |
| Cross-token knowledge base (KOL → every token they touched, history) | storage (Vercel KV/Blob) + more API calls than 200/day | after the deadline |

Wording rule: state wallet facts ("bought $4.2K at an average of $0.0001, sold 100% within 38 min at $0.0008"), never intent ("dumped on followers"). A wrong accusation against a named person is both a fabricated result and a defamation risk.
