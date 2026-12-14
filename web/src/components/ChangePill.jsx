/** "↗ 47.0%" pill, tinted green or red. */
export default function ChangePill({ value, label, size = 'md' }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const flat = Math.abs(value) < 0.05;
  const up = value >= 0;
  const tone = flat ? 'flat' : up ? 'up' : 'down';
  return (
    <span className={`pill ${tone} ${size}`}>
      {label && <span className="pill-label">{label}</span>}
      {!flat && <span aria-hidden="true">{up ? '↗' : '↘'}</span>}
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}
