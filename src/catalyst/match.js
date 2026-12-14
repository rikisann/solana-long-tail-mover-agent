// Decides whether a headline is really about a token. CoinGecko's coin tags
// are noisy (a Google TPU story is tagged "tensor"), so a story only counts
// when the headline itself names the token.

// Tickers that are also everyday words: an all-caps match alone proves nothing.
const COMMON_WORDS = new Set(
  ('ALL AND ANY ARE BIG BOT BUY CAT DOG FOR GET HAS HOT KEY LOW MAN MAY MEN NEW NOT NOW ONE OUT RUN SEE SET SUN TOP TWO USE WAR WAY WHO WIN YES ' +
    'AI APE ART BEAR BULL CASH CEO COIN DATA DEFI EARN EDGE ETF FREE FUND GAME GOLD GOOD HOLD HOME HYPE JUST KING LIFE LIVE LOVE MEME META MOON NEWS NEXT ' +
    'OPEN PEPE PLAY PUMP REAL RICH SAFE SELL SEND STAR SWAP TECH TIME TRUMP WAVE WEB WILD WORK ZERO FLOAT PORTAL MOVE BANK BASE CORE LINK ' +
    'SEC FED USD USA ETH BTC SOL NFT CEO DEX CEX TVL APY IPO').split(' '),
);

const GENERIC_SUFFIX = /\s+(token|coin|protocol|network|finance|labs|dao|ai)$/i;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nameForms(name) {
  const clean = String(name ?? '').trim();
  const forms = new Set([clean, clean.replace(GENERIC_SUFFIX, '')]);
  return [...forms].filter((form) => form.length >= 4);
}

/**
 * How strongly a headline names the token:
 * - "ticker": $SYMBOL
 * - "name": the token's name (or the all-caps symbol, when it is not a common word)
 * - "weak": only a single common-word name, e.g. "Snowball", which could be English
 * - null: not about this token
 */
export function mentionStrength(headline, { name, symbol }) {
  const text = String(headline ?? '');
  const sym = String(symbol ?? '').toUpperCase();
  if (sym.length >= 2 && new RegExp(`\\$${escape(sym)}\\b`, 'i').test(text)) return 'ticker';

  const symbolHit = sym.length >= 3 && !COMMON_WORDS.has(sym) && new RegExp(`\\b${escape(sym)}\\b`).test(text);
  const nameHit = nameForms(name).find((form) => new RegExp(`\\b${escape(form)}\\b`, 'i').test(text));
  if (symbolHit) return 'name';
  if (!nameHit) return null;
  // A one-word, all-letter name ("Snowball", "Portal") can be an ordinary word.
  const ordinaryWord = /^[a-z]+$/i.test(nameHit) && !/\s/.test(nameHit);
  return ordinaryWord ? 'weak' : 'name';
}

const UP_WORDS = /\b(surges?|surged|surging|soar(s|ed|ing)?|rall(y|ies|ied|ying)|gains?|gained|jump(s|ed|ing)?|ris(e|es|ing)|rose|climb(s|ed|ing)?|spik(e|es|ed|ing)|rebound(s|ed|ing)?|breakout|list(s|ed|ing)|partners?|partnership|launch(es|ed)?|integrat(es|ed|ion)|approv(al|es|ed)|upgrade[sd]?|record high|all-time high)\b/i;
const DOWN_WORDS = /\b(plung(e|es|ed|ing)|drop(s|ped|ping)?|fall(s|ing)?|fell|crash(es|ed|ing)?|tumbl(e|es|ed|ing)|sink(s|ing)?|sank|slump(s|ed|ing)?|dump(s|ed|ing)?|delist(s|ed|ing)?|suspend(s|ed|ing)?|halt(s|ed)?|hack(s|ed)?|exploit(ed)?|drain(ed)?|rug(ged|pull)?|sell-off|selloff|liquidations?|outflows?|lawsuit|sued|token unlocks?|declin(e|es|ed|ing)|slid(e|es)?)\b/i;
// "denies hack", "recovers from exploit": the headline is not a clean signal.
const NEGATION = /\b(den(y|ies|ied)|recover(s|ed|ing)?|false|fake|rumou?r)\b/i;

/** +1 for a bullish headline, -1 for a bearish one, 0 when unclear or mixed. */
export function headlineDirection(headline) {
  const text = String(headline ?? '');
  if (NEGATION.test(text)) return 0;
  const up = UP_WORDS.test(text);
  const down = DOWN_WORDS.test(text);
  if (up === down) return 0;
  return up ? 1 : -1;
}
