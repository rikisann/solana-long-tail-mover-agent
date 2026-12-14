import { useCallback, useRef, useState } from 'react';
import AskPanel from './components/AskPanel.jsx';
import CoinGeckoCredit from './components/CoinGeckoCredit.jsx';
import Header from './components/Header.jsx';
import MarketStrip from './components/MarketStrip.jsx';
import MoverList from './components/MoverList.jsx';
import Radar from './components/Radar.jsx';
import Skeleton from './components/Skeleton.jsx';
import TokenCard from './components/TokenCard.jsx';
import Watchlist from './components/Watchlist.jsx';
import { useMovers, useWatchlist } from './hooks.js';

const PHONE = '(max-width: 900px)';

export default function App() {
  const [tab, setTab] = useState('movers');
  const [selectedId, setSelectedId] = useState(null);
  // A token opened from the Ask panel; it replaces the rail selection until a mover is picked.
  const [focus, setFocus] = useState(null);
  const [askOpen, setAskOpen] = useState(false);
  const [pending, setPending] = useState(null);
  const cardRef = useRef(null);
  const movers = useMovers();
  const watchlist = useWatchlist();

  const reveal = () => {
    if (window.matchMedia(PHONE).matches) {
      requestAnimationFrame(() => cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const select = (id) => {
    setSelectedId(id);
    setFocus(null);
    reveal();
  };

  const ask = (question, id = null) => {
    setAskOpen(true);
    if (question) setPending({ question, id });
  };

  const openToken = (token) => {
    setTab('movers');
    setFocus(token);
    if (window.matchMedia(PHONE).matches) setAskOpen(false);
    reveal();
  };

  const closeAsk = useCallback(() => setAskOpen(false), []);
  const pendingDone = useCallback(() => setPending(null), []);

  const list = movers.report?.movers ?? [];
  const fromList = list.find((token) => token.id === selectedId) ?? list[0] ?? null;
  const selected = focus ?? fromList;
  const rank = focus ? list.findIndex((token) => token.id === focus.id) + 1 : list.indexOf(fromList) + 1;
  const savedIds = new Set(watchlist.entries.map((entry) => entry.id));

  return (
    <div className={askOpen ? 'shell asking' : 'shell'}>
      <Header tab={tab} onTab={setTab} watchCount={watchlist.entries.length} onAsk={ask} />
      <main>
        {tab === 'movers' ? (
          <>
            <MarketStrip report={movers.report} loading={movers.loading} onRefresh={movers.refresh} />
            {movers.error && !movers.report && <p className="notice error">{movers.error}</p>}
            {!movers.report && movers.loading && <Skeleton />}
            {list.length > 0 && (
              <div className="movers-layout">
                <MoverList movers={list} selectedId={focus ? focus.id : selected?.id} savedIds={savedIds} onSelect={select} />
                {selected && (
                  <div ref={cardRef} className="card-anchor">
                    <nav className="crumbs" aria-label="Breadcrumb">
                      <button type="button" className="link" onClick={() => select(list[0].id)}>
                        Movers
                      </button>
                      <span aria-hidden="true">›</span>
                      <span>{selected.symbol}</span>
                      {focus && rank === 0 && <span className="crumb-tag">from Ask</span>}
                    </nav>
                    <TokenCard
                      key={selected.id}
                      token={selected}
                      rank={rank > 0 ? rank : null}
                      context={movers.report?.context}
                      saved={savedIds.has(selected.id)}
                      onSaved={watchlist.addSaved}
                    />
                  </div>
                )}
              </div>
            )}
          </>
        ) : tab === 'radar' ? (
          <Radar onAsk={ask} />
        ) : (
          <Watchlist watchlist={watchlist} />
        )}
      </main>
      <footer className="footer">
        <CoinGeckoCredit />
        <span>Explanations are generated only from market data. Not financial advice.</span>
      </footer>
      <AskPanel open={askOpen} onClose={closeAsk} onOpenToken={openToken} pending={pending} onPendingDone={pendingDone} />
    </div>
  );
}
