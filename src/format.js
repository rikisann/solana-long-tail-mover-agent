export function formatUsd(value) {
  if (!Number.isFinite(value)) return 'n/a';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

export function formatPrice(value) {
  if (!Number.isFinite(value)) return 'n/a';
  if (value === 0) return '$0';
  if (value >= 1000) return `$${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${value.toFixed(4)}`;
  // Three significant digits without scientific notation: $0.00000104
  const digits = Math.min(14, 2 - Math.floor(Math.log10(Math.abs(value))));
  return `$${value.toFixed(digits)}`;
}

export function formatPct(value, digits = 1) {
  if (!Number.isFinite(value)) return 'n/a';
  if (Math.abs(value) < 0.5 * 10 ** -digits) return `${(0).toFixed(digits)}%`;
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}%`;
}
