// Decides whether a headline is really about a token. CoinGecko's coin tags
// are noisy (a Google TPU story is tagged "tensor"), so a story only counts
// when the headline itself names the token.

// Tickers that are also everyday words: an all-caps match alone proves nothing.
const COMMON_WORDS = new Set(
  ('ALL AND ANY ARE BIG BOT BUY CAT DOG FOR GET HAS HOT KEY LOW MAN MAY MEN NEW NOT NOW ONE OUT RUN SEE SET SUN TOP TWO USE WAR WAY WHO WIN YES ' +
    'AI APE ART BEAR BULL CASH CEO COIN DATA DEFI EARN EDGE ETF FREE FUND GAME GOLD GOOD HOLD HOME HYPE JUST KING LIFE LIVE LOVE MEME META MOON NEWS NEXT ' +
    'OPEN PEPE PLAY PUMP REAL RICH SAFE SELL SEND STAR SWAP TECH TIME TRUMP WAVE WEB WILD WORK ZERO FLOAT PORTAL MOVE BANK BASE CORE LINK').split(' '),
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

const UP_WORDS = /\b(surg\w*|soar\w*|rall\w*|gain\w*|jump\w*|ris(e|es|ing)|rose|climb\w*|spik\w*|rebound\w*|breakout|list(s|ed|ing)?|partner\w*|launch\w*|integrat\w*|approv\w*|upgrade\w*|record high|all-time high|ath)\b/i;
const DOWN_WORDS = /\b(plung\w*|drop\w*|fall(s|ing)?|fell|crash\w*|tumbl\w*|sink\w*|sank|slump\w*|dump\w*|delist\w*|suspend\w*|halt\w*|hack\w*|exploit\w*|drain\w*|rug\w*|sell-off|selloff|liquidat\w*|outflow\w*|lawsuit|sued|charges?|unlock\w*|decline\w*|slid(e|es)?)\b/i;

/** +1 for a bullish headline, -1 for a bearish one, 0 when unclear or mixed. */
export function headlineDirection(headline) {
  const text = String(headline ?? '');
  const up = UP_WORDS.test(text);
  const down = DOWN_WORDS.test(text);
  if (up === down) return 0;
  return up ? 1 : -1;
}
