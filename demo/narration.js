// Voiceover, built from the same movers snapshot the recording serves, so the
// voice and the screen always say the same numbers.
export const VOICE = 'en-US-AndrewNeural';
export const RATE = '+10%';

const words = (value) => Math.round(Math.abs(value)).toLocaleString('en-US');
const pct = (value) => `${words(value)} percent`;
const signedPct = (value) => (Math.abs(value) < 0.5 ? 'flat' : `${value < 0 ? 'minus ' : 'plus '}${pct(value)}`);
const spokenName = (token) => token.name.replace(/\s*\(.*\)$/, '');

/** Picks the tokens each scene talks about. */
export function pickTokens(snapshot) {
  const movers = snapshot.movers;
  const hero = movers.find((token) => token.catalyst && token.track && token.risk && token.dex?.address) ?? movers[0];
  const cex = movers.find((token) => token !== hero && token.catalyst?.kind === 'venue') ?? null;
  return { hero, cex };
}

function whyLine(hero) {
  const catalyst = hero.catalyst;
  if (catalyst.confidence === 'none' && catalyst.kind === 'flow') {
    return 'it found no published catalyst in CoinGecko news or insights, so it says so: this move was flow-driven, trading itself moved the price. It will not invent a reason.';
  }
  if (catalyst.confidence === 'strong') return `it found strong evidence: ${catalyst.verdict.replace(/^Likely catalyst: /, '')}`;
  return `its best lead: ${catalyst.verdict.replace(/^Likely catalyst: /, '')} It marks that as a possible cause, not a certainty.`;
}

function trackLine(hero) {
  const { stats, label, surge } = hero.track;
  const surgeText = surge === 'surge' ? ' on a volume surge' : surge === 'calm' ? ' without a volume surge' : '';
  const [lo, hi] = stats.interval ?? [null, null];
  const clear = lo !== null && lo * hi > 0;
  const result = clear
    ? `the median token ${stats.median < 0 ? 'fell' : 'rose'} ${pct(stats.median)} over the next day, and ${Math.round(stats.gaveBackHalf)} percent gave back half the move or more`
    : lo === null
      ? 'there is too little history to judge, and the card says exactly that'
      : 'there was no clear tendency either way, and the card says exactly that';
  return (
    `Then the question traders actually have: what usually happens next? The agent measured every move like this over the past four months. ` +
    `Tokens ${label}${surgeText}: ${stats.n} cases on ${stats.days} different days. ${result[0].toUpperCase()}${result.slice(1)}. ` +
    `It is history, not a forecast, with the uncertainty shown.`
  );
}

function riskLine(hero) {
  const flags = hero.risk.checks.filter((check) => check.status === 'bad' || check.status === 'warn');
  const named = flags.slice(0, 2).map((check) => check.label.toLowerCase().replace(/, \$1,000 buy/, ''));
  const flagText = named.length ? `Here it flags ${named.join(' and ')}.` : 'Here nothing is flagged, but it still shows every check.';
  return `Before anyone trades, it shows what can hurt you: mint and freeze authority, holder concentration, liquidity, and the price impact of a thousand-dollar buy, quoted live from Jupiter. ${flagText}`;
}

export function buildScenes(snapshot, { cluster = 'mainnet-beta' } = {}) {
  const { hero, cex } = pickTokens(snapshot);
  const context = snapshot.context;
  const network = cluster === 'mainnet-beta' ? 'on Solana mainnet' : `on Solana ${cluster} for this recording`;
  return [
    {
      id: 'intro',
      text: `Solana tokens can jump ${pct(hero.change24h)} in a day. Charts show you that it moved. They never tell you why, or what usually happens next. Meet the mover agent.`,
    },
    {
      id: 'market',
      text: `It ranks Solana moves on CoinGecko by size and real volume, against the backdrop: SOL is ${signedPct(context.solChange24h ?? 0)} today, and the median Solana token ${signedPct(context.medianChange24h ?? 0)}.`,
    },
    {
      id: 'why',
      text: `Take ${spokenName(hero)}, ${signedPct(hero.change24h)}. The agent pins down when the move happened from fifteen-minute candles, then checks news, insights, launches, sectors and holders against that moment. Here, ${whyLine(hero)}`,
    },
    { id: 'track', text: trackLine(hero) },
    { id: 'risk', text: riskLine(hero) },
    {
      id: 'tape',
      text: 'And who is trading it right now: a live tape of on-chain trades from CoinGecko, refreshed every ten seconds. The wallets that made the most money on this token are marked, and it warns when bots pad the trade count with dust.',
    },
    cex && {
      id: 'cex',
      text: `Now ${spokenName(cex)}: ${signedPct(cex.change24h)}, but almost none of its volume touched Solana DEX pools. The agent names the exchanges where the move actually happened.`,
    },
    {
      id: 'radar',
      text: 'A twenty-four hour list is after the fact. The radar catches moves as they start: Solana pools whose last five minutes outrun their last hour, refreshed every twenty seconds, with the traps flagged first. One-way flow that can mean a honeypot, brand-new pools, thin liquidity, and copycat tickers.',
    },
    {
      id: 'ask',
      text: 'And you can ask about any Solana token, by name, symbol or mint address. The answer comes from the same analysis, with the numbers to check it.',
    },
    {
      id: 'save',
      text: `Worth tracking? Save it with one signed memo transaction, ${network}, for a fraction of a cent.`,
    },
    { id: 'explorer', text: 'Here it is on Solana Explorer: a memo, signed by your wallet, naming the token.' },
    {
      id: 'watchlist',
      text: 'The watchlist lives on chain, not on our server: the app reads it back from transactions your wallet signed, so it follows you to any device.',
    },
    {
      id: 'outro',
      text: 'Why it moved, what usually happens next, what can hurt you, and what is starting now. Live, open source, with data by CoinGecko API.',
    },
  ].filter(Boolean);
}
