import { causeLabel } from '../../../src/answer.js';
import { formatPct, formatPrice, formatUsd } from '../../../src/format.js';
import ChangePill from './ChangePill.jsx';
import KolPanel, { kolLabels, useKols } from './KolPanel.jsx';
import CoinGeckoCredit from './CoinGeckoCredit.jsx';
import CoinGeckoLinks from './CoinGeckoLinks.jsx';
import LiveTape from './LiveTape.jsx';
import OnchainPanel from './OnchainPanel.jsx';
import PriceChart from './PriceChart.jsx';
import RiskCard from './RiskCard.jsx';
import SaveButton from './SaveButton.jsx';
import Sparkline from './Sparkline.jsx';
import TokenIcon from './TokenIcon.jsx';
import TrackRecord from './TrackRecord.jsx';
import WhyPanel from './WhyPanel.jsx';

function RangeBar({ token }) {
  if (token.rangePosition === null) return null;
  return (
    <div className="range" aria-label={`Price sits at ${Math.round(token.rangePosition * 100)}% of its 24h range`}>
      <div className="range-labels">
        <span>24h low {formatPrice(token.low24h)}</span>
        <span>24h high {formatPrice(token.high24h)}</span>
      </div>
      <div className="range-track">
        <span className="range-dot" style={{ left: `${token.rangePosition * 100}%` }} />
      </div>
    </div>
  );
}

function Stats({ token }) {
  const items = [
    ['Market cap', formatUsd(token.marketCap)],
    ['24h volume', formatUsd(token.volume24h)],
    ['Turnover', token.turnover === null ? 'n/a' : `${Math.round(token.turnover * 100)}%`],
    ['DEX liquidity', token.dex?.liquidity ? formatUsd(token.dex.liquidity) : 'n/a'],
    ['Market cap rank', token.marketCapRank ? `#${token.marketCapRank}` : 'n/a'],
    ['Mover score', token.score ?? 'n/a'],
  ];
  return (
    <dl className="stats">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AgentBrief({ explanation, compact, secondary }) {
  return (
    <section className={secondary ? 'agent what' : 'agent'} aria-label="What happened">
      <span className="agent-label">
        {!secondary && <span className="agent-dot" aria-hidden="true" />} What happened
      </span>
      <p className="agent-title">{explanation.title}</p>
      <p className="brief">{explanation.brief}</p>
      {!compact && explanation.watch.length > 0 && (
        <>
          <span className="agent-label">What to watch</span>
          <ul className="watch">
            {explanation.watch.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Source({ token }) {
  const promoted = token.catalyst?.checked?.includes('DexScreener promotions');
  return (
    <p className="card-source">
      <CoinGeckoCredit compact /> ·{' '}
      <a href={token.coingeckoUrl} target="_blank" rel="noreferrer">
        {token.symbol} on CoinGecko
      </a>
      {promoted && ' · Promotion data: DexScreener'}
    </p>
  );
}

const httpsOnly = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : null);

/** What the project says it is, and where it talks: from GeckoTerminal token info. */
function ProjectLine({ project }) {
  const links = (project?.links ?? []).filter((link) => httpsOnly(link.url));
  if (!project?.description && links.length === 0) return null;
  return (
    <p className="tv-project">
      {project.description && <span className="tv-project-desc">{project.description}</span>}
      {links.map((link) => (
        <a key={link.url} className="tv-project-link" href={link.url} target="_blank" rel="noreferrer nofollow">
          {link.label}
        </a>
      ))}
    </p>
  );
}

/** Watchlist card: the essentials at a glance. */
function CompactCard({ token, footer }) {
  return (
    <article className="card compact">
      <header className="card-head">
        <div className="card-id">
          <TokenIcon token={token} size={32} />
          <div className="card-title">
            <h2>
              {token.name} <span>{token.symbol}</span>
            </h2>
            <p>Market cap rank {token.marketCapRank ?? 'n/a'}</p>
          </div>
        </div>
        <div className="card-price">
          <strong>{formatPrice(token.price)}</strong>
          <ChangePill value={token.change24h} label="24h" />
        </div>
      </header>
      {token.sparkline7d && (
        <div className="chart">
          <Sparkline points={token.sparkline7d} width={600} height={56} area label="7-day price chart" />
          <span className="chart-label">7 days</span>
        </div>
      )}
      <WhyPanel catalyst={token.catalyst} compact />
      <AgentBrief explanation={token.explanation} compact secondary={Boolean(token.catalyst)} />
      {footer}
      <Source token={token} />
    </article>
  );
}

/** Live trades and the KOL wallets on this token, sharing one KOL lookup. */
function TradesAndKols({ token }) {
  const mint = token.dex?.address;
  const kols = useKols(mint);
  if (!mint) return null;
  const legStart = token.catalyst?.timeline?.find((entry) => entry.type === 'move')?.at ?? null;
  return (
    <>
      <LiveTape mint={mint} kols={kols.kols ? kolLabels(kols.kols) : null} />
      <KolPanel state={kols} legStart={legStart} symbol={token.symbol} />
    </>
  );
}

/** The full token view: price and chart, the agent's answer beside it, then the evidence. */
export default function TokenCard({ token, rank, saved, onSaved, context = null, compact = false, footer = null }) {
  if (compact) return <CompactCard token={token} footer={footer} />;
  const cause = causeLabel(token.catalyst);
  const sector = token.catalyst?.refs?.sector?.name;
  return (
    <article className="card token-view">
      <header className="tv-head">
        <TokenIcon token={token} size={48} />
        <div className="tv-name">
          <h2>
            {token.name} <span>{token.symbol}</span>
          </h2>
          <p>{rank ? `#${rank} mover today` : `Market cap rank ${token.marketCapRank ?? 'n/a'}`}</p>
          <ProjectLine project={token.catalyst?.project} />
        </div>
        <div className="tv-chips">
          {sector && <span className="chip">{sector}</span>}
          {cause && <span className={`chip cause ${token.catalyst.kind}`}>{cause}</span>}
        </div>
      </header>

      <div className="tv-grid">
        <section className="tv-top" aria-label="Price">
          <strong className="tv-price">{formatPrice(token.price)}</strong>
          <div className="tv-delta">
            <ChangePill value={token.change24h} label="24h" />
            <ChangePill value={token.change1h} label="1h" size="sm" />
            <ChangePill value={token.change7d} label="7d" size="sm" />
            {context && (
              <span className="tv-market">
                SOL {formatPct(context.solChange24h)} · median Solana token {formatPct(context.medianChange24h)}
              </span>
            )}
          </div>
          <PriceChart points={token.sparkline7d} end={token.lastUpdated} />
        </section>

        <aside className="tv-side" aria-label="The agent's answer">
          <WhyPanel catalyst={token.catalyst} />
          <SaveButton token={token} saved={saved} onSaved={onSaved} />
        </aside>

        <div className="tv-body">
          <TradesAndKols token={token} />
          <AgentBrief explanation={token.explanation} secondary={Boolean(token.catalyst)} />
          {(token.track || token.risk) && (
            <div className="decide">
              <TrackRecord track={token.track} />
              <RiskCard risk={token.risk} />
            </div>
          )}
          <OnchainPanel token={token} />
          <Stats token={token} />
          <RangeBar token={token} />
          <CoinGeckoLinks token={token} />
          <Source token={token} />
        </div>
      </div>
    </article>
  );
}
