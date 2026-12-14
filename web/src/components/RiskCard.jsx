const LEVEL = {
  high: { label: 'Red flags', tone: 'bad' },
  caution: { label: 'Some cautions', tone: 'warn' },
  lower: { label: 'No flags found', tone: 'ok' },
  unknown: { label: 'Too little data', tone: 'neutral' },
};

const STATUS_TEXT = { ok: 'OK', warn: 'Caution', bad: 'Red flag', unknown: 'Unknown' };

const safeUrl = (url) => (typeof url === 'string' && url.startsWith('https://jup.ag/') ? url : null);

/** "What can hurt you here": contract, holder and liquidity checks before any trade. */
export default function RiskCard({ risk }) {
  if (!risk?.checks?.length) return null;
  const level = LEVEL[risk.level] ?? LEVEL.caution;
  const jupiter = safeUrl(risk.jupiterUrl);
  return (
    <section className="panel risk" aria-label="Risk checks">
      <div className="panel-head">
        <span className="panel-label">What can hurt you here</span>
        <span className={`badge ${level.tone}`}>{level.label}</span>
      </div>
      <p className="panel-summary">{risk.summary}</p>
      <ul className="checks">
        {risk.checks.map((check) => (
          <li key={check.id} className={`check ${check.status}`}>
            <span className="check-dot" aria-label={STATUS_TEXT[check.status]} />
            <span className="check-label">{check.label}</span>
            <span className="check-detail">{check.detail}</span>
          </li>
        ))}
      </ul>
      <p className="panel-foot">
        Sources: GeckoTerminal token data via CoinGecko, Jupiter quotes. Passing these checks does not make a token safe; Token-2022 extensions are not checked.
        {jupiter && (
          <>
            {' '}
            <a href={jupiter} target="_blank" rel="noreferrer">
              See the live route on Jupiter
            </a>
          </>
        )}
      </p>
    </section>
  );
}
