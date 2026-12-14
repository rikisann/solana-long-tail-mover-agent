const PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The key is read only from the server-side environment. Without it we fall
 * back to the free public API.
 */
export function coingeckoClient(apiKey = process.env.COINGECKO_API_KEY) {
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (key) {
    return { base: PRO_BASE, headers: { 'x-cg-pro-api-key': key }, tier: 'pro' };
  }
  return { base: PUBLIC_BASE, headers: {}, tier: 'public' };
}

export async function cgGet(path, params = {}, client = coingeckoClient()) {
  const url = new URL(client.base + path);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, String(value));
  }
  const res = await fetch(url, {
    headers: { accept: 'application/json', ...client.headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    // Status only: never echo request headers (they carry the key).
    const hint = res.status === 429 ? ' (rate limited, try again shortly)' : '';
    throw new Error(`CoinGecko ${path} returned HTTP ${res.status}${hint}`);
  }
  return res.json();
}
