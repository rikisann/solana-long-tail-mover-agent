import { useId, useMemo, useRef, useState } from 'react';
import { formatPrice } from '../../../src/format.js';

const W = 800;
const H = 260;
const PAD = 12;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const AXIS_TICKS = 5;

const dayLabel = (date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const timeLabel = (date) => `${dayLabel(date)}, ${date.toISOString().slice(11, 16)} UTC`;

/** 7-day price chart with a hover crosshair. Points are evenly spaced over the week ending at `end`. */
export default function PriceChart({ points, end }) {
  const gradientId = useId();
  const fillId = useId();
  const ref = useRef(null);
  const [hover, setHover] = useState(null);

  const chart = useMemo(() => {
    const values = (points ?? []).filter(Number.isFinite);
    if (values.length < 2) return null;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const xy = values.map((v, i) => [(i / (values.length - 1)) * W, PAD + (1 - (v - min) / span) * (H - PAD * 2)]);
    const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
    const last = Date.parse(end);
    const endMs = Number.isFinite(last) ? last : Date.now();
    const step = WEEK_MS / (values.length - 1);
    return { values, xy, line, area: `${line}L${W},${H}L0,${H}Z`, at: (i) => new Date(endMs - (values.length - 1 - i) * step), up: values.at(-1) >= values[0] };
  }, [points, end]);

  if (!chart) return null;

  const onMove = (event) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box?.width) return;
    const f = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setHover(Math.round(f * (chart.values.length - 1)));
  };

  const ticks = Array.from({ length: AXIS_TICKS }, (_, k) => dayLabel(chart.at(Math.round((k / (AXIS_TICKS - 1)) * (chart.values.length - 1)))));
  const point = hover === null ? null : chart.xy[hover];

  return (
    <figure className="price-chart">
      <div className="pc-plot" ref={ref} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg className="sparkline" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`7-day price, ${chart.up ? 'up' : 'down'} over the week`}>
          <defs>
            <linearGradient id={gradientId} x1="0" x2="1">
              <stop offset="0" stopColor="#9945ff" />
              <stop offset="1" stopColor={chart.up ? '#14f195' : '#ff6378'} />
            </linearGradient>
            <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#9945ff" stopOpacity="0.26" />
              <stop offset="1" stopColor="#9945ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={chart.area} fill={`url(#${fillId})`} />
          <path d={chart.line} fill="none" stroke={`url(#${gradientId})`} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        {point && (
          <>
            <span className="pc-x" style={{ left: `${(point[0] / W) * 100}%` }} aria-hidden="true" />
            <span className="pc-dot" style={{ left: `${(point[0] / W) * 100}%`, top: `${(point[1] / H) * 100}%` }} aria-hidden="true" />
            <span className="pc-tip" style={{ left: `${Math.min(86, Math.max(14, (point[0] / W) * 100))}%` }}>
              <b>{formatPrice(chart.values[hover])}</b> {timeLabel(chart.at(hover))}
            </span>
          </>
        )}
      </div>
      <figcaption className="pc-axis">
        {ticks.map((tick, k) => (
          <span key={`${tick}-${k}`}>{tick}</span>
        ))}
      </figcaption>
    </figure>
  );
}
