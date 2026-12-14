import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { answerFor } from '../../../src/answer.js';
import { formatPrice } from '../../../src/format.js';
import { askAgent } from '../lib/api.js';
import ChangePill from './ChangePill.jsx';
import TokenIcon from './TokenIcon.jsx';

const SUGGESTIONS = ['Why did BONK move today?', 'Is WIF safe?', 'What usually happens next for JUP?', 'Who is buying POPCAT?'];
const MAX_CHARS = 160;

function Answer({ turn, onOpen, onAsk }) {
  if (turn.status === 'loading') {
    return (
      <div className="ask-a loading" aria-live="polite">
        <span className="ask-typing" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        Reading CoinGecko data…
      </div>
    );
  }
  if (turn.status === 'error') return <div className="ask-a error">{turn.error}</div>;
  const { token, intent, others } = turn.data;
  const { lead, points } = answerFor(token, intent);
  return (
    <div className="ask-a">
      <div className="ask-token">
        <TokenIcon token={token} size={28} />
        <span className="ask-token-name">
          <strong>{token.symbol}</strong>
          <span>{formatPrice(token.price)}</span>
        </span>
        <ChangePill value={token.change24h} label="24h" size="sm" />
      </div>
      <p className="ask-lead">{lead}</p>
      {points.length > 0 && (
        <ul className="ask-points">
          {points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
      <div className="ask-actions">
        <button type="button" className="ghost" onClick={() => onOpen(token)}>
          Open full analysis
        </button>
        {others.length > 0 && (
          <span className="ask-others">
            Not it?{' '}
            {others.map((other) => (
              <button key={other.id} type="button" className="link" onClick={() => onAsk(turn.question, other.id)}>
                {other.symbol?.toUpperCase() ?? other.id}
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

/** Side panel: ask about any Solana token, answered from the same analysis as the cards. */
export default function AskPanel({ open, onClose, onOpenToken, pending, onPendingDone }) {
  const [turns, setTurns] = useState([]);
  const [draft, setDraft] = useState('');
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const seq = useRef(0);
  const consumed = useRef(null);

  const ask = async (question, coinId = null) => {
    const text = question.trim();
    if (!text) return;
    seq.current += 1;
    const id = seq.current;
    setTurns((prev) => [...prev, { id, question: text, status: 'loading' }]);
    setDraft('');
    try {
      const data = await askAgent(text, coinId);
      setTurns((prev) => prev.map((turn) => (turn.id === id ? { ...turn, status: 'done', data } : turn)));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong. Try again.';
      setTurns((prev) => prev.map((turn) => (turn.id === id ? { ...turn, status: 'error', error: message } : turn)));
    }
  };

  useEffect(() => {
    // StrictMode runs effects twice in development: ask each request once.
    if (pending && consumed.current !== pending) {
      consumed.current = pending;
      ask(pending.question, pending.id);
      onPendingDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Portalled to <body>: a transformed ancestor would otherwise become the panel's containing
  // block, and the closed (off-screen) panel would widen the page.
  return createPortal(
    <aside className={open ? 'ask-panel open' : 'ask-panel'} aria-label="Ask the agent" inert={!open}>
      <header className="ask-head">
        <div>
          <span className="agent-label">
            <span className="agent-dot" aria-hidden="true" /> Ask the agent
          </span>
          <p>Any Solana token on CoinGecko, by name, symbol or mint.</p>
        </div>
        <button type="button" className="ask-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>

      <div className="ask-log">
        {turns.length === 0 && (
          <div className="ask-empty">
            <p>Ask why a token moved, whether it looks risky, what usually happened next, or who traded it.</p>
            <div className="ask-suggest">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className="ask-turn">
            <p className="ask-q">{turn.question}</p>
            <Answer turn={turn} onOpen={onOpenToken} onAsk={ask} />
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form
        className="ask-form"
        onSubmit={(event) => {
          event.preventDefault();
          ask(draft);
        }}
      >
        <input
          ref={inputRef}
          value={draft}
          maxLength={MAX_CHARS}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Is WIF safe? · paste a mint…"
          aria-label="Ask about a Solana token"
        />
        <button type="submit" className="primary" disabled={!draft.trim()}>
          Ask
        </button>
      </form>
      <p className="ask-note">Answers come from CoinGecko market data, not a language model. Not financial advice.</p>
    </aside>,
    document.body,
  );
}
