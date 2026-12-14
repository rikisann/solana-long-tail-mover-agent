import { useRef, useState } from 'react';
import Header from './components/Header.jsx';
import MarketStrip from './components/MarketStrip.jsx';
import MoverList from './components/MoverList.jsx';
import Skeleton from './components/Skeleton.jsx';
import TokenCard from './components/TokenCard.jsx';
import Watchlist from './components/Watchlist.jsx';
import CoinGeckoCredit from './components/CoinGeckoCredit.jsx';
import { useMovers, useWatchlist } from './hooks.js';

export default function App() {
  const [tab, setTab] = useState('movers');
  const [selectedId, setSelectedId] = useState(null);
  const cardRef = useRef(null);

  // On a phone the card sits below the list, so bring it into view on tap.
  const select = (id) => {
    setSelectedId(id);
    if (window.matchMedia('(max-width: 900px)').matches) {
      requestAnimationFrame(() => cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };
  const movers = useMovers();
  const watchlist = useWatchlist();

  const list = movers.report?.movers ?? [];
  const selected = list.find((token) => token.id === selectedId) ?? list[0] ?? null;
  const savedIds = new Set(watchlist.entries.map((entry) => entry.id));

  return (
    <div className="shell">
      <Header tab={tab} onTab={setTab} watchCount={watchlist.entries.length} />
      <main>
        {tab === 'movers' ? (
          <>
            <MarketStrip report={movers.report} loading={movers.loading} onRefresh={movers.refresh} />
            {movers.error && !movers.report && <p className="notice error">{movers.error}</p>}
            {!movers.report && movers.loading && <Skeleton />}
            {list.length > 0 && (
              <div className="movers-layout">
                <MoverList movers={list} selectedId={selected?.id} savedIds={savedIds} onSelect={select} />
                {selected && (
                  <div ref={cardRef} className="card-anchor">
                    <TokenCard
                      key={selected.id}
                      token={selected}
                      rank={list.indexOf(selected) + 1}
                      saved={savedIds.has(selected.id)}
                      onSaved={watchlist.addSaved}
                    />
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <Watchlist watchlist={watchlist} />
        )}
      </main>
      <footer className="footer">
        <CoinGeckoCredit />
        <span>Explanations are generated only from market data. Not financial advice.</span>
      </footer>
    </div>
  );
}
