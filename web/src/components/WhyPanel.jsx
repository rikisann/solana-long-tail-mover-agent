const CONFIDENCE = {
  strong: { label: 'Strong evidence', tone: 'strong' },
  possible: { label: 'Possible cause', tone: 'possible' },
  none: { label: 'No published catalyst', tone: 'none' },
};

const ROLE = {
  cause: 'Cause',
  lead: 'Lead',
  move: 'Move',
  coverage: 'Coverage',
  context: 'Context',
};

function stamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${day}, ${date.toISOString().slice(11, 16)} UTC`;
}

const safeUrl = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : null);

function Timeline({ entries }) {
  if (!entries?.length) return null;
  return (
    <ol className="timeline" aria-label="Evidence timeline">
      {entries.map((entry, index) => {
        const url = safeUrl(entry.url);
        return (
          <li key={`${index}-${entry.at}`} className={`t-${entry.role}`}>
            <span className="t-dot" aria-hidden="true" />
            <div className="t-body">
              <div className="t-meta">
                <span className="t-role">{ROLE[entry.role] ?? entry.role}</span>
                <time dateTime={entry.at}>{stamp(entry.at)}</time>
                {entry.relative && <span className="t-rel">{entry.relative}</span>}
                {entry.note && <span className="t-note">{entry.note}</span>}
              </div>
              <p className="t-label">
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer">
                    {entry.label}
                  </a>
                ) : (
                  entry.label
                )}
                {entry.source && <span className="t-source"> · {entry.source}</span>}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The agent's answer to "why": verdict, confidence, amplifiers and the evidence timeline. */
export default function WhyPanel({ catalyst, compact = false }) {
  if (!catalyst) return null;
  const confidence = CONFIDENCE[catalyst.confidence] ?? CONFIDENCE.none;
  return (
    <section className="agent why" aria-label="Why it moved">
      <div className="why-head">
        <span className="agent-label">
          <span className="agent-dot" aria-hidden="true" /> Why it moved
        </span>
        <span className={`confidence ${confidence.tone}`}>{confidence.label}</span>
      </div>
      <p className="why-verdict">{catalyst.verdict}</p>
      {!compact && catalyst.timing && <p className="why-timing">{catalyst.timing}</p>}
      {!compact && catalyst.amplifiers?.length > 0 && (
        <ul className="why-amplifiers">
          {catalyst.amplifiers.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {!compact && <Timeline entries={catalyst.timeline} />}
      {!compact && catalyst.checked?.length > 0 && <p className="why-checked">Checked: {catalyst.checked.join(' · ')}</p>}
    </section>
  );
}
