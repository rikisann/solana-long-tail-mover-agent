const ROWS = 8;

export default function Skeleton() {
  return (
    <div className="movers-layout" aria-busy="true" aria-label="Scanning Solana-ecosystem markets on CoinGecko">
      <div className="mover-panel">
        {Array.from({ length: ROWS }, (_, index) => (
          <div key={index} className="skeleton-row">
            <span className="sk sk-circle" />
            <span className="sk sk-line" />
            <span className="sk sk-short" />
          </div>
        ))}
      </div>
      <div className="card">
        <span className="sk sk-title" />
        <span className="sk sk-block" />
        <span className="sk sk-line" />
        <span className="sk sk-line" />
      </div>
    </div>
  );
}
