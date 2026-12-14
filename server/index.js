import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.js';

try {
  process.loadEnvFile();
} catch {
  // No .env file: the pipeline uses the free public CoinGecko API.
}

const PORT = Number(process.env.PORT) || 8787;
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

function decodePath(pathname) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

async function resolveStatic(pathname) {
  const decoded = decodePath(pathname);
  if (decoded === null) return null;
  const candidate = normalize(join(DIST, decoded));
  if (!candidate.startsWith(DIST.endsWith(sep) ? DIST : DIST + sep)) return null;
  try {
    const info = await stat(candidate);
    return info.isFile() ? candidate : join(DIST, 'index.html');
  } catch {
    return join(DIST, 'index.html');
  }
}

async function serveStatic(req, res) {
  const file = await resolveStatic(new URL(req.url, 'http://localhost').pathname);
  if (!file) {
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  createReadStream(file)
    .on('error', () => {
      res.statusCode = 404;
      res.end('Run `npm run build` first.');
    })
    .pipe(res);
}

createServer(async (req, res) => {
  try {
    if (!(await handleApi(req, res))) await serveStatic(req, res);
  } catch (error) {
    console.error(`[server] ${req.method} ${req.url}: ${error.message}`);
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  }
}).listen(PORT, () => {
  console.log(`Mover agent on http://localhost:${PORT}`);
});
