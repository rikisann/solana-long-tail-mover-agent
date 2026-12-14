// Helpers shared by the five prototype directions. Plain browser JS, no build.
(function () {
  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const usd = (n) => {
    if (n == null || !Number.isFinite(n)) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${n.toFixed(2)}`;
  };

  const price = (n) => {
    if (n == null || !Number.isFinite(n)) return '—';
    if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;
    const digits = Math.max(2, -Math.floor(Math.log10(n)) + 2);
    return `$${n.toFixed(Math.min(digits, 10))}`;
  };

  const pct = (n, digits = 1) => {
    if (n == null || !Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : n < 0 ? '−' : '';
    return `${sign}${Math.abs(n).toFixed(digits)}%`;
  };

  // SVG path for a series inside a w×h box. Returns the line and a closed area.
  const sparkPath = (series, w, h, pad = 2) => {
    const pts = (series ?? []).filter(Number.isFinite);
    if (pts.length < 2) return { line: '', area: '', last: [w, h / 2] };
    const step = Math.max(1, Math.floor(pts.length / 120));
    const s = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const min = Math.min(...s);
    const max = Math.max(...s);
    const span = max - min || 1;
    const xy = s.map((v, i) => [
      (i / (s.length - 1)) * w,
      pad + (1 - (v - min) / span) * (h - pad * 2),
    ]);
    const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
    return { line, area: `${line}L${w},${h}L0,${h}Z`, last: xy[xy.length - 1], points: xy };
  };

  const kindLabel = (m) => (m.catalyst?.kind === 'venue' ? 'Exchange-driven' : m.catalyst?.kind === 'news' ? 'News-driven' : 'Flow-driven');
  const riskLabel = { high: 'High risk', caution: 'Some cautions', lower: 'Fewer flags', unknown: 'Not enough data' };

  // The engine's verdict, whole: its first clause says what was checked and found.
  const shortVerdict = (m) => m.catalyst?.verdict ?? '';

  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Counts a number up once, for a hero figure that changes on selection.
  const countUp = (el, to, format, ms = 420) => {
    if (!el) return;
    if (reduceMotion()) { el.textContent = format(to); return; }
    const from = Number(el.dataset.value ?? to * 0.92);
    const t0 = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 4);
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      el.textContent = format(from + (to - from) * ease(t));
      if (t < 1) requestAnimationFrame(tick);
    };
    el.dataset.value = String(to);
    requestAnimationFrame(tick);
  };

  window.P = { esc, usd, price, pct, sparkPath, kindLabel, riskLabel, shortVerdict, countUp, reduceMotion };
})();
