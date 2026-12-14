import { formatUsd } from '../../../src/format.js';

const count = (n) => Math.round(n).toLocaleString('en-US');

function FlowBar({ buys, sells }) {
  const total = buys + sells;
  if (total === 0) return null;
  const buyShare = (buys / total) * 100;
  return (
    <div className="flow" aria-label={`${count(buys)} buys and ${count(sells)} sells in 24 hours`}>
      <div className="flow-track">
        <span className="flow-buys" style={{ width: `${buyShare}%` }} />
      </div>
      <div className="flow-labels">
        <span className="up">{count(buys)} buys</span>
        <span className="down">{count(sells)} sells</span>
      </div>
    </div>
  );
}

export default function OnchainPanel({ token }) {
  const { dex, explanation } = token;
  if (!dex || !explanation.onchain) return null;
  return (
    <section className="onchain" aria-label="On-chain activity">
      <span className="agent-label">On-chain activity · top Solana DEX pools, 24h</span>
      <FlowBar buys={dex.buys} sells={dex.sells} />
      <ul className="onchain-notes">
        {explanation.onchain.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <dl className="onchain-stats">
        <div>
          <dt>DEX volume</dt>
          <dd>{dex.volume24h === null ? 'n/a' : formatUsd(dex.volume24h)}</dd>
        </div>
        <div>
          <dt>Liquidity</dt>
          <dd>{formatUsd(dex.liquidity)}</dd>
        </div>
        <div>
          <dt>Pools checked</dt>
          <dd>{dex.poolCount}</dd>
        </div>
        {dex.topPool?.name && (
          <div>
            <dt>Top pool</dt>
            <dd>
              {dex.geckoterminalUrl ? (
                <a href={dex.geckoterminalUrl} target="_blank" rel="noreferrer">
                  {dex.topPool.name}
                </a>
              ) : (
                dex.topPool.name
              )}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
