async function getJson(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export const fetchMovers = () => getJson('/api/movers');

export const fetchTokens = (ids) => getJson(`/api/tokens?ids=${encodeURIComponent(ids.join(','))}`);

export const askAgent = (question, id = null) =>
  getJson(`/api/ask?q=${encodeURIComponent(question)}${id ? `&id=${encodeURIComponent(id)}` : ''}`);

export const fetchRadar = () => getJson('/api/radar');

export const fetchTape = (mint) => getJson(`/api/tape?mint=${encodeURIComponent(mint)}`);

export const fetchKols = (mint) => getJson(`/api/kols?mint=${encodeURIComponent(mint)}`);
