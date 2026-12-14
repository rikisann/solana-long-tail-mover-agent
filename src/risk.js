// "What can hurt you here": a risk checklist per token, built only from
// fetched data. It never says buy or sell; unknowns are shown as unknown.

const MAX_UNKNOWN_FOR_CLEAN = 2;

const LIMITS = {
  top10: 0.4,
  dev: { warn: 5, bad: 20 }, // percent of supply
  liquidityRatio: 0.25, // liquidity / 24h DEX volume: below this, flows swamp the pool
  liquidityUsd: { warn: 250_000, bad: 50_000 },
  impact: { warn: 1, bad: 5 }, // percent, for a $1,000 buy
};

const pct = (value, digits = 0) => `${value.toFixed(digits)}%`;
const usd = (value) => (value >= 1e6 ? `$${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `$${(value / 1e3).toFixed(1)}K` : `$${Math.round(value)}`);

// Some sound tokens keep an authority under a multisig, so active is a caution, not a verdict.
function authorityCheck(id, label, value, danger) {
  if (value === 'no') return { id, label, status: 'ok', detail: 'Revoked, per GeckoTerminal' };
  if (typeof value === 'string' && value && value !== 'unknown') return { id, label, status: 'warn', detail: danger };
  return { id, label, status: 'unknown', detail: 'Not reported' };
}

function honeypotCheck(value) {
  if (value === 'no') return { id: 'honeypot', label: 'Honeypot test', status: 'ok', detail: 'Passed: sells go through' };
  if (value === 'yes') return { id: 'honeypot', label: 'Honeypot test', status: 'bad', detail: 'Flagged: you may not be able to sell' };
  return { id: 'honeypot', label: 'Honeypot test', status: 'unknown', detail: 'Not tested by GeckoTerminal' };
}

function holdersCheck(profile) {
  const share = profile?.top10Share;
  if (!Number.isFinite(share)) return { id: 'holders', label: 'Top 10 holders', status: 'unknown', detail: 'Not reported' };
  // The top 10 includes pools, exchange and treasury wallets, so this is never proof of control.
  const status = share >= LIMITS.top10 ? 'warn' : 'ok';
  return { id: 'holders', label: 'Top 10 holders', status, detail: `${pct(share * 100)} of supply, pools and exchange wallets included` };
}

function devCheck(value) {
  const share = Number(value);
  if (!Number.isFinite(share)) return { id: 'dev', label: 'Developer holding', status: 'unknown', detail: 'Not reported' };
  const status = share >= LIMITS.dev.bad ? 'bad' : share >= LIMITS.dev.warn ? 'warn' : 'ok';
  return { id: 'dev', label: 'Developer holding', status, detail: `${pct(share, share < 1 ? 1 : 0)} of supply` };
}

function liquidityCheck(dex) {
  if (!(dex?.liquidity > 0)) return { id: 'liquidity', label: 'DEX liquidity', status: 'unknown', detail: 'No Solana DEX pools found' };
  const ratio = Number.isFinite(dex.volume24h) && dex.volume24h > 0 ? dex.liquidity / dex.volume24h : null;
  // Only a genuinely shallow pool is a red flag; busy-day churn is a caution.
  const churn = ratio !== null && ratio < LIMITS.liquidityRatio;
  const status = dex.liquidity < LIMITS.liquidityUsd.bad ? 'bad' : dex.liquidity < LIMITS.liquidityUsd.warn || churn ? 'warn' : 'ok';
  const versus = ratio === null ? '' : `, ${ratio.toFixed(2)}× its 24h DEX volume`;
  return { id: 'liquidity', label: 'DEX liquidity', status, detail: `${usd(dex.liquidity)}${versus}` };
}

function impactCheck(impact) {
  if (impact?.notTradable) return { id: 'impact', label: 'Price impact, $1,000 buy', status: 'warn', detail: 'Jupiter lists it as not tradable on Solana' };
  if (!Number.isFinite(impact?.pct)) return { id: 'impact', label: 'Price impact, $1,000 buy', status: 'unknown', detail: 'No Jupiter route quoted' };
  const value = Math.max(0, impact.pct);
  const status = value >= LIMITS.impact.bad ? 'bad' : value >= LIMITS.impact.warn ? 'warn' : 'ok';
  return { id: 'impact', label: 'Price impact, $1,000 buy', status, detail: `fills ${value < 0.1 ? 'under 0.1%' : pct(value, 1)} worse than a $10 buy (Jupiter quote)` };
}

/**
 * @param {{ profile?: object, dex?: object, impact?: {pct: number} }} input
 * @returns {{ level: 'high'|'caution'|'lower'|'unknown', summary: string, checks: object[] }}
 */
export function riskChecks({ profile = null, dex = null, impact = null } = {}) {
  const checks = [
    authorityCheck('mint', 'Mint authority', profile?.mintAuthority, 'Active: new supply can be minted'),
    authorityCheck('freeze', 'Freeze authority', profile?.freezeAuthority, 'Active: your tokens can be frozen'),
    // GeckoTerminal rarely runs its honeypot test on Solana: show it only when it did.
    ...(['yes', 'no'].includes(profile?.honeypot) ? [honeypotCheck(profile.honeypot)] : []),
    holdersCheck(profile),
    devCheck(profile?.devHolding),
    liquidityCheck(dex),
    impactCheck(impact),
  ];
  const bad = checks.filter((check) => check.status === 'bad').length;
  const warn = checks.filter((check) => check.status === 'warn').length;
  const unknown = checks.filter((check) => check.status === 'unknown').length;
  // A clean badge needs the checks that matter most: liquidity and price impact.
  const coreUnknown = checks.some((check) => ['liquidity', 'impact'].includes(check.id) && check.status === 'unknown');
  const level = bad > 0 ? 'high' : warn > 0 ? 'caution' : coreUnknown || unknown > MAX_UNKNOWN_FOR_CLEAN ? 'unknown' : 'lower';
  const parts = [bad && `${bad} red flag${bad > 1 ? 's' : ''}`, warn && `${warn} caution${warn > 1 ? 's' : ''}`, unknown && `${unknown} unknown`].filter(Boolean);
  return { level, summary: parts.length ? parts.join(', ') : 'No flags in these checks', checks };
}
