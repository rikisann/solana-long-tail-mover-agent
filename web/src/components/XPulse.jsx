import { useEffect, useState } from 'react';
import { fetchFeatures, fetchXSummary } from '../lib/api.js';

const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const lastDay = (iso) => day(new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));

function useXSummaryEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchFeatures().then((features) => alive && setEnabled(Boolean(features.xSummary)));
    return () => {
      alive = false;
    };
  }, []);
  return enabled;
}

function Points({ summary }) {
  if (summary.points.length === 0) {
    return <p className="tape-empty">Grok found no posts it could cite about this token in that window.</p>;
  }
  return (
    <ul className="xpulse-points">
      {summary.points.map((point, index) => (
        <li key={`${index}-${point.posts[0].id}`}>
          <span>{point.text}</span>
          <span className="xpulse-sources">
            {point.posts.map((post) => (
              <a key={post.id} href={post.url} target="_blank" rel="noreferrer nofollow">
                {post.handle ? `@${post.handle}` : 'post on X'}
              </a>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "What is X saying?": a Grok summary of posts about this token, fetched only on request. */
export default function XPulse({ id }) {
  const enabled = useXSummaryEnabled();
  // The request belongs to one token: a slow answer for an earlier token is ignored.
  const [request, setRequest] = useState({ id: null, run: 0 });
  const [state, setState] = useState({ id: null, summary: null, error: null });
  useEffect(() => {
    if (!request.id || request.id !== id) return undefined;
    let alive = true;
    fetchXSummary(id)
      .then((summary) => alive && setState({ id, summary, error: null }))
      .catch((error) => alive && setState({ id, summary: null, error: error instanceof Error ? error.message : 'X summary unavailable' }));
    return () => {
      alive = false;
    };
  }, [id, request]);
  if (!enabled || !id) return null;

  const current = state.id === id ? state : { summary: null, error: null };
  const loading = request.id === id && state.id !== id;
  const load = () => {
    setState({ id: null, summary: null, error: null });
    setRequest((previous) => ({ id, run: previous.run + 1 }));
  };

  const { summary, error } = current;
  return (
    <section className="xpulse" aria-label="What X is saying">
      <header className="tape-head">
        <span className="agent-label">What X is saying</span>
        <span className="tape-updated">Grok · X Search</span>
      </header>
      {!summary && !loading && (
        <div className="xpulse-ask">
          <p className="tape-empty">{error ?? 'Ask Grok to read recent posts about this token and cite the ones that explain the move.'}</p>
          <button type="button" className="ghost" onClick={load}>
            {error ? 'Try again' : 'Summarize X posts'}
          </button>
        </div>
      )}
      {loading && <p className="tape-empty">Grok is reading posts on X… this can take up to a minute.</p>}
      {summary?.configured === false && <p className="tape-empty">X summaries are not enabled on this deployment.</p>}
      {summary?.configured && (
        <>
          <Points summary={summary} />
          <p className="tape-note">
            AI summary by Grok of X posts from {day(summary.window.from)} to {lastDay(summary.window.to)}. Each line links the posts it is
            based on, and any line that cited a post Grok did not fetch, or that makes an accusation, was removed. Read the posts before
            relying on it. What posts say is not verified, and not advice.
          </p>
        </>
      )}
    </section>
  );
}
