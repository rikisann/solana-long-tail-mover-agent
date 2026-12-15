import { GROK_ESTIMATE_USD, XaiError, fetchGrokSummary, xaiKey } from '../src/grok.js';
import { BudgetError, withinDailyBudget } from './daily-budget.js';
import { sharedCached } from './shared-cache.js';

// Grok summaries run only when a visitor asks, once per token an hour (shared by
// every instance), under a daily dollar cap. Each costs roughly $0.15 to $0.40.

const SUMMARY_TTL_S = 60 * 60;
const DEFAULT_DAILY_USD_CAP = 10;

export { BudgetError, XaiError };

const dailyUsdCap = () => {
  const cap = Number(process.env.GROK_DAILY_USD_CAP);
  return process.env.GROK_DAILY_USD_CAP && Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_DAILY_USD_CAP;
};

export const xSummaryEnabled = () => Boolean(xaiKey());

/**
 * The X summary for one token, from the cache or a new Grok call.
 * @param {{id: string, name: string, symbol: string, mint: string, legStart: string | null}} token
 */
export async function getXSummary(token) {
  if (!xSummaryEnabled()) return { id: token.id, configured: false };
  const summary = await sharedCached(`xsummary:${token.mint}`, SUMMARY_TTL_S, async () => {
    const result = await withinDailyBudget('grok-usd', {
      cap: dailyUsdCap(),
      estimate: GROK_ESTIMATE_USD,
      run: () => fetchGrokSummary(token),
      actual: (r) => r.costUsd,
      onError: GROK_ESTIMATE_USD,
      message: 'X summaries reached today’s budget. Try again tomorrow.',
    });
    console.info(`[xsummary] ${token.id}: ${result.points.length} points, ${result.dropped} dropped, ~$${result.costUsd.toFixed(3)}`);
    const { costUsd, ...shown } = result;
    return { ...shown, generatedAt: new Date().toISOString() };
  });
  return { id: token.id, mint: token.mint, configured: true, ...summary };
}
