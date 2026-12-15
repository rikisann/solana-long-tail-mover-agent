// Same-origin relay to a Solana RPC node. Public mainnet RPC refuses browser
// requests (403), and a keyed provider URL must not ship to the browser, so the
// app talks to /api/rpc and only the calls it needs are forwarded.

import { isWatchlistTransaction } from './memo-tx.js';

const DEFAULT_UPSTREAM = 'https://api.mainnet-beta.solana.com';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const MAX_BATCH = 25;
const MAX_SIGNATURES_LIMIT = 1000;
const UPSTREAM_TIMEOUT_MS = 20_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_CALLS = 240;

export const ALLOWED_METHODS = new Set([
  'getLatestBlockhash',
  'getBlockHeight',
  'getSignatureStatuses',
  'getSignaturesForAddress',
  'getTransaction',
  'sendTransaction',
]);

export function rpcUpstream(env = process.env) {
  return env.SOLANA_RPC_URL || DEFAULT_UPSTREAM;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Method-specific checks on params; returns an error string or null. */
function paramsError(method, params) {
  if (method === 'getSignaturesForAddress') {
    const limit = isObject(params[1]) ? params[1].limit : undefined;
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0 && limit <= MAX_SIGNATURES_LIMIT)) return 'limit too large';
  }
  if (method === 'sendTransaction') {
    const options = isObject(params[1]) ? params[1] : {};
    if (typeof params[0] !== 'string' || options.encoding !== 'base64') return 'transactions must be base64';
    if (!isWatchlistTransaction(Buffer.from(params[0], 'base64'))) return 'only watchlist memo transactions can be sent';
  }
  return null;
}

/**
 * Parses a JSON-RPC body, accepts only allow-listed calls (single or batch),
 * and rebuilds each call so no extra fields reach the upstream node.
 */
export function validateRpcBody(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { error: 'Body must be JSON-RPC' };
  }
  const batch = Array.isArray(body);
  const calls = batch ? body : [body];
  if (calls.length === 0 || calls.length > MAX_BATCH) return { error: `Send 1 to ${MAX_BATCH} calls` };
  const clean = [];
  for (const call of calls) {
    if (!isObject(call) || call.jsonrpc !== '2.0' || !ALLOWED_METHODS.has(call.method)) return { error: 'Method not allowed' };
    if (!['string', 'number'].includes(typeof call.id)) return { error: 'Invalid id' };
    const params = call.params ?? [];
    if (!Array.isArray(params)) return { error: 'params must be an array' };
    const problem = paramsError(call.method, params);
    if (problem) return { error: problem };
    clean.push({ jsonrpc: '2.0', id: call.id, method: call.method, params });
  }
  return { body: batch ? clean : clean[0], calls: clean.length };
}

// Per-instance, per-IP budget of forwarded calls. Serverless instances do not
// share it, so it blunts bursts rather than enforcing a global quota.
const budgets = new Map();

export function takeBudget(ip, calls, now = Date.now()) {
  for (const [key, entry] of budgets) {
    if (now - entry.start >= RATE_WINDOW_MS) budgets.delete(key);
  }
  const entry = budgets.get(ip) ?? { start: now, used: 0 };
  if (entry.used + calls > RATE_MAX_CALLS) return false;
  budgets.set(ip, { ...entry, used: entry.used + calls });
  return true;
}

/** On Vercel the edge sets x-real-ip; elsewhere forwarded headers are client-controlled, so use the socket. */
export function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (process.env.VERCEL && typeof real === 'string' && real.trim()) return rateKey(real.trim());
  return rateKey(req.socket?.remoteAddress || 'unknown');
}

/** One budget per IPv4 address, or per IPv6 /64: one host usually holds a whole /64. */
export function rateKey(ip) {
  if (!ip.includes(':') || /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) return ip.replace(/^::ffff:/i, '');
  const [head, tail = ''] = ip.split('%')[0].toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = ip.includes('::') && tail ? tail.split(':') : [];
  const full = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${full.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** Browsers send Sec-Fetch-Site; anything but our own origin is refused. */
function foreignOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  return typeof site === 'string' && !['same-origin', 'none'].includes(site);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function forward(body) {
  const upstream = await fetch(rpcUpstream(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  const text = await upstream.text();
  if (upstream.status >= 500 || text.length > MAX_RESPONSE_BYTES) return { status: 502 };
  return { status: upstream.status, text };
}

/** Handles POST /api/rpc. */
export async function handleRpc(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed' });
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    return reply(res, 415, { error: 'Send application/json' });
  }
  if (foreignOrigin(req)) return reply(res, 403, { error: 'Cross-site requests are not allowed' });
  try {
    const text = await readBody(req);
    if (text === null) return reply(res, 413, { error: 'Request too large' });
    const { body, calls, error } = validateRpcBody(text);
    if (error) return reply(res, 400, { error });
    if (!takeBudget(clientIp(req), calls)) return reply(res, 429, { error: 'Too many requests. Try again in a minute.' });
    const result = await forward(body);
    if (result.status === 502) return reply(res, 502, { error: 'Solana RPC is unavailable. Try again in a moment.' });
    return reply(res, result.status, result.text);
  } catch (cause) {
    // Never log the upstream URL: a provider URL can carry an API key.
    console.error(`[rpc] request failed: ${cause.name}`);
    return reply(res, 502, { error: 'Solana RPC is unavailable. Try again in a moment.' });
  }
}

