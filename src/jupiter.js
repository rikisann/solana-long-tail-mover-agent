// Price impact of buying with USDC, from Jupiter's free quote API (no key).
// Impact = how much worse a $1,000 buy fills than a $10 buy, so fees that
// scale with size cancel out and only the pool's depth shows.

const QUOTE_URL = 'https://lite-api.jup.ag/swap/v1/quote';
const USDC_DECIMALS = 6;
const REFERENCE_USD = 10;
const SIZE_USD = 1000;
const TIMEOUT_MS = 5000;

class NotTradable extends Error {
  constructor() {
    super('Jupiter reports the token as not tradable');
    this.notTradable = true;
  }
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One retry: the free quote API has brief hiccups. */
async function withRetry(task) {
  try {
    return await task();
  } catch (error) {
    // Not tradable, or rate limited: retrying would not help.
    if (error.notTradable || /HTTP 429/.test(error.message)) throw error;
    await pause(600);
    return task();
  }
}

async function tokensOut(inputMint, outputMint, usd) {
  const url = new URL(QUOTE_URL);
  url.searchParams.set('inputMint', inputMint);
  url.searchParams.set('outputMint', outputMint);
  url.searchParams.set('amount', String(usd * 10 ** USDC_DECIMALS));
  url.searchParams.set('slippageBps', '100');
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (body?.errorCode === 'TOKEN_NOT_TRADABLE') throw new NotTradable();
  if (!res.ok) throw new Error(`Jupiter quote returned HTTP ${res.status}${body?.errorCode ? ` ${body.errorCode}` : ''}`);
  const out = Number(body?.outAmount);
  if (!Number.isFinite(out) || out <= 0) throw new Error('Jupiter returned no route');
  return out;
}

/** Percent by which a $1,000 buy fills worse than a $10 buy. */
export function impactFromQuotes(referenceOut, sizeOut, referenceUsd = REFERENCE_USD, sizeUsd = SIZE_USD) {
  if (!(referenceOut > 0 && sizeOut > 0)) return null;
  const referenceRate = referenceOut / referenceUsd;
  const sizeRate = sizeOut / sizeUsd;
  return (1 - sizeRate / referenceRate) * 100;
}

/** @returns {Promise<{pct: number|null, sizeUsd: number, notTradable?: boolean}>} */
export async function buyImpact(usdcMint, tokenMint) {
  try {
    const [referenceOut, sizeOut] = await Promise.all([
      withRetry(() => tokensOut(usdcMint, tokenMint, REFERENCE_USD)),
      withRetry(() => tokensOut(usdcMint, tokenMint, SIZE_USD)),
    ]);
    return { pct: impactFromQuotes(referenceOut, sizeOut), sizeUsd: SIZE_USD };
  } catch (error) {
    if (error.notTradable) return { pct: null, sizeUsd: SIZE_USD, notTradable: true };
    throw error;
  }
}
