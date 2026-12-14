// Watchlist saves are memo transactions: the memo text records which
// CoinGecko token the wallet saved. Reading them back is a scan of the
// wallet's own transaction history, so the watchlist lives on-chain.

export const MEMO_PREFIX = 'longtail:watch:v1:';
const ID_PATTERN = /^[a-z0-9-]{1,100}$/;
// RPC joins a transaction's memos as "[len] text; [len] text". Only a memo that
// is exactly our format counts, not our prefix buried inside other text.
const MEMO_PATTERN = /(?:^|; )\[\d+\] longtail:watch:v1:([a-z0-9-]{1,100})(?=;|$)/g;

export function watchMemo(coinId) {
  if (!ID_PATTERN.test(coinId)) throw new Error(`Not a CoinGecko coin id: ${coinId}`);
  return `${MEMO_PREFIX}${coinId}`;
}

function watchIds(memo) {
  return typeof memo === 'string' ? [...memo.matchAll(MEMO_PATTERN)].map((match) => match[1]) : [];
}

export function hasWatchMemo(info) {
  return !info.err && watchIds(info.memo).length > 0;
}

/**
 * Turns RPC signature entries into one entry per saved coin, newest save first.
 */
export function parseWatchlist(signatureInfos) {
  const saves = new Map();
  for (const info of signatureInfos) {
    if (info.err) continue;
    for (const id of watchIds(info.memo)) {
      const previous = saves.get(id);
      if (!previous || (info.blockTime ?? 0) > (previous.blockTime ?? 0)) {
        saves.set(id, { id, signature: info.signature, blockTime: info.blockTime ?? null });
      }
    }
  }
  return [...saves.values()].sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0));
}
