import { explainMove, rangePosition, turnoverRatio } from './explain.js';
import { fetchMarketsByIds, fetchSolanaMarkets, marketContext, moverScore, rankMovers } from './movers.js';

export const SOURCE = { name: 'CoinGecko', url: 'https://www.coingecko.com' };

export function toTokenView(coin, context, score = moverScore(coin)) {
  return {
    id: coin.id,
    symbol: (coin.symbol ?? '').toUpperCase(),
    name: coin.name,
    image: coin.image,
    marketCapRank: coin.market_cap_rank ?? null,
    price: coin.current_price,
    change24h: coin.price_change_percentage_24h,
    volume24h: coin.total_volume,
    marketCap: coin.market_cap,
    high24h: coin.high_24h,
    low24h: coin.low_24h,
    turnover: turnoverRatio(coin),
    rangePosition: rangePosition(coin),
    score: Number.isFinite(score) ? Number(score.toFixed(2)) : null,
    lastUpdated: coin.last_updated,
    explanation: explainMove(coin, context),
    coingeckoUrl: `https://www.coingecko.com/en/coins/${coin.id}`,
  };
}

export async function buildMoversReport({ limit = 10, client } = {}) {
  const markets = await fetchSolanaMarkets({ client });
  const context = marketContext(markets);
  const movers = rankMovers(markets, { limit }).map(({ coin, score }) => toTokenView(coin, context, score));
  return { source: SOURCE, generatedAt: new Date().toISOString(), context, movers };
}

export async function buildTokensReport(ids, context, { client } = {}) {
  const coins = await fetchMarketsByIds(ids, { client });
  return { source: SOURCE, generatedAt: new Date().toISOString(), tokens: coins.map((coin) => toTokenView(coin, context)) };
}
