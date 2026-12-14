import { useId } from 'react';

/** Inline 7-day price line; green or red by the week's direction. */
export default function Sparkline({ points, width = 96, height = 32, area = false, label }) {
  const gradientId = useId();
  if (!points || points.length < 2) return <span className="spark-empty" style={{ width, height }} />;

  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const pad = 2;
  const coords = points.map((value, index) => [
    (index / (points.length - 1)) * width,
    pad + (1 - (value - min) / span) * (height - pad * 2),
  ]);
  const line = coords.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const up = points[points.length - 1] >= points[0];
  const color = up ? 'var(--up)' : 'var(--down)';

  return (
    <svg
      className="sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label ?? `7-day price trend ${up ? 'up' : 'down'}`}
    >
      {area && (
        <>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line} L${width},${height} L0,${height} Z`} fill={`url(#${gradientId})`} />
        </>
      )}
      <path d={line} fill="none" stroke={color} strokeWidth={area ? 2 : 1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
