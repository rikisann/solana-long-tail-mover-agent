import { cgGet, coingeckoClient } from './coingecko.js';
import { solanaAddresses } from './onchain.js';

// "Ask about any token": turns a plain question into a Solana coin the agent can analyze.
// No language model: the question picks a token and an angle, and the answer is the same
// market-data analysis the mover list shows.

export const MAX_QUESTION_CHARS = 160;
const MAX_TERM_WORDS = 3;
const MAX_ALTERNATIVES = 3;
const MINT_IN_TEXT = /[1-9A-HJ-NP-Za-km-z]{32,44}/;

const STOP_WORDS = new Set(
  `a about after all am an and any are as at be been bounce buy buyers buying can could coin continue did do does doing down dump dumped
  dumping else for from go going gone happen happened happening has have history historically honeypot how hurt i if in into is it its
  jump jumped just keep last let liquidity me move moved moves moving my next now of on onchain on-chain or pool price pump pumped pumping
  risk risky rug safe scam sell selling sellers should so solana spike spiked tell that the their there this to today token trades
  up usually was we were what whales when where which who why will with would yesterday you holders holder authority odds revert slippage
  impact dex whale ok okay please`.split(/\s+/),
);

/** Which part of the analysis the question is after. */
export function intentOf(text) {
  const t = text.toLowerCase();
  if (/\b(safe|risk|risky|rug|scam|honeypot|hurt|liquidity|holders?|authority|slippage|impact)\b/.test(t)) return 'risk';
  if (/\b(next|after|usually|history|historically|continue|keep going|bounce|revert|odds)\b/.test(t)) return 'next';
  if (/\b(who|buying|selling|buyers|sellers|trades|whales?|on-?chain|dex|pools?)\b/.test(t)) return 'onchain';
  return 'why';
}

/** { intent, address } or { intent, term }; { error } when there is no token to look up. */
export function parseQuestion(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return { error: 'Ask about a Solana token by name, symbol or mint address.' };
  if (raw.length > MAX_QUESTION_CHARS) return { error: `Keep the question under ${MAX_QUESTION_CHARS} characters.` };
  const intent = intentOf(raw);
  const address = raw.match(MINT_IN_TEXT)?.[0];
  if (address) return { intent, address };
  // A word written as a ticker ($SAFE, or PUMP in an otherwise lower-case question)
  // is kept even when it is also a common word.
  const shouting = raw === raw.toUpperCase();
  const words = raw
    .replace(/[^A-Za-z0-9$.\s-]/g, ' ')
    .split(/\s+/)
    .map((word) => ({ ticker: word.startsWith('$') || (!shouting && /^[A-Z0-9]{2,}$/.test(word) && /[A-Z]/.test(word)), word: word.replace(/^\$/, '').replace(/[.-]+$/, '').toLowerCase() }))
    .filter(({ word, ticker }) => word && (ticker || !STOP_WORDS.has(word)))
    .map(({ word }) => word);
  if (words.length === 0) return { intent, error: 'Which token? Name it, or paste its Solana mint address.' };
  return { intent, term: words.slice(0, MAX_TERM_WORDS).join(' ') };
}

const brief = (coin) => ({ id: coin.id, symbol: coin.symbol, name: coin.name });

/**
 * Picks from CoinGecko's /search results (ranked by market cap) the coin that lives
 * on Solana, preferring an exact symbol, name or id match. Pure.
 */
export function pickSolanaCoin(searchCoins, addressBook, term) {
  const solana = (searchCoins ?? []).filter((coin) => addressBook.has(coin.id));
  const t = term.toLowerCase();
  const exact = solana.find((coin) => [coin.symbol, coin.name, coin.id].some((v) => v?.toLowerCase() === t));
  const coin = exact ?? solana[0] ?? null;
  return { coin, others: solana.filter((c) => c !== coin).slice(0, MAX_ALTERNATIVES).map(brief) };
}

const defaultDeps = (client) => ({
  addresses: () => solanaAddresses(client),
  search: (term) => cgGet('/search', { query: term }, client),
});

/** Resolves a parsed question to a CoinGecko coin id on Solana, or { error }. */
export async function resolveToken(question, deps = defaultDeps(coingeckoClient())) {
  const book = await deps.addresses();
  if (question.address) {
    for (const [id, address] of book) if (address === question.address) return { id, others: [] };
    return { error: 'That mint is not listed on CoinGecko, so there is no market data to explain it with.' };
  }
  let { coins } = await deps.search(question.term);
  let { coin, others } = pickSolanaCoin(coins, book, question.term);
  const first = question.term.split(' ')[0];
  if (!coin && first !== question.term) {
    // Extra words ("bonk tomorrow") can sink a search: try the first word alone.
    ({ coins } = await deps.search(first));
    ({ coin, others } = pickSolanaCoin(coins, book, first));
  }
  if (!coin) {
    return {
      error: coins?.length
        ? `"${question.term}" is not a Solana token on CoinGecko. This agent covers Solana tokens only.`
        : `CoinGecko has no token matching "${question.term}".`,
    };
  }
  return { id: coin.id, others };
}

export const resolverDeps = defaultDeps;
