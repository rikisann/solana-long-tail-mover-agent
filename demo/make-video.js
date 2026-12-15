import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { buildScenes, heroCandidates, pickTokens, RATE, VOICE } from './narration.js';
import { overlayScript } from './overlay.js';
import { loadTestKeypair, testWalletScript } from './test-wallet.js';
import { renderVoice } from './tts.js';

// Records the demo video end to end: builds the app, serves it locally with a
// frozen movers snapshot (so the voiceover's numbers match the screen), drives
// it with Playwright, and assembles a 1080p MP4 with ffmpeg.
//
//   DEMO_CLUSTER=mainnet-beta|devnet  EDGE_TTS=/path/to/edge-tts  node make-video.js
// The CoinGecko key stays in the server process; it never reaches the page.

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = new URL('./out/', import.meta.url).pathname;
const FRAMES = join(OUT, 'frames');
const CLUSTER = process.env.DEMO_CLUSTER || 'mainnet-beta';
const PORT = 8799;
const APP = `http://localhost:${PORT}`;
const VIEW = { width: 1440, height: 810 };
const SCALE = 4 / 3; // 1440x810 CSS px -> 1920x1080 frames
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildApp() {
  execFileSync('npx', ['vite', 'build'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, VITE_SOLANA_CLUSTER: CLUSTER } });
}

async function startServer() {
  const server = spawn('node', ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => String(chunk).includes('Mover agent on') && resolve());
    server.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
  return server;
}

async function snapshot() {
  const file = join(OUT, 'movers.json');
  if (process.env.DEMO_REUSE_SNAPSHOT && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const res = await fetch(`${APP}/api/movers`);
  if (!res.ok) throw new Error(`/api/movers returned ${res.status}`);
  const data = await res.json();
  writeFileSync(file, JSON.stringify(data));
  return data;
}

/** First hero candidate whose KOL panel has rows; each check spends MadeOnSol quota, so at most a few. */
async function heroWithKols(data) {
  for (const token of heroCandidates(data).slice(0, 4)) {
    const res = await fetch(`${APP}/api/kols?mint=${token.dex.address}`);
    const kols = res.ok ? await res.json() : null;
    if (kols?.count > 0) return { heroMint: token.dex.address, kols };
  }
  return { heroMint: null, kols: null };
}

/** CDP screencast: sharp frames with real timestamps, written as they arrive. */
async function startScreencast(page) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(FRAMES, `${String(frames.length).padStart(6, '0')}.jpg`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, at: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  return { frames, stop: () => cdp.send('Page.stopScreencast') };
}

function makeDirector(page, voice, timeline) {
  const demo = (fn, ...args) => page.evaluate(({ fn, args }) => window.__demo[fn](...args), { fn, args });
  const box = async (locator) => {
    await locator.waitFor({ state: 'visible', timeout: 20000 });
    const b = await locator.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  return {
    demo,
    async moveTo(locator) {
      const { x, y } = await box(locator);
      await page.mouse.move(x, y, { steps: 28 });
    },
    async click(locator) {
      const { x, y } = await box(locator);
      await page.mouse.move(x, y, { steps: 28 });
      await sleep(180);
      await page.mouse.down();
      await sleep(70);
      await page.mouse.up();
    },
    async show(selector, { ring = true, block = 'center' } = {}) {
      await page.evaluate(({ selector, block }) => document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block }), { selector, block });
      await sleep(900);
      if (ring) await demo('ring', selector);
    },
    /** Runs one narrated scene: voice + captions start now; lasts at least as long as the voice. */
    async scene(id, actions = async () => {}) {
      const track = voice[id];
      if (!track) return;
      const started = Date.now();
      timeline.push({ id, at: started / 1000, audio: track.audio });
      await demo('playCues', track.cues);
      await actions();
      const left = track.duration * 1000 + 450 - (Date.now() - started);
      if (left > 0) await sleep(left);
      await demo('clearRings');
      await demo('caption', '');
    },
  };
}

// Every past save must be verified on a cold read, and devnet rate-limits that. Verify them in a
// side tab first: the verified-signature cache is shared through localStorage, so on camera only
// the new save needs checking. The wallet is then forgotten so the save scene connects on screen.
async function warmWatchlist(context) {
  const warm = await context.newPage();
  await warm.goto(APP, { waitUntil: 'networkidle' });
  await warm.locator('.wallet-adapter-button-trigger').click();
  await warm.locator('.wallet-adapter-modal-list button', { hasText: 'Demo Wallet' }).click();
  await warm.locator('.tabs button', { hasText: 'Watchlist' }).click();
  const ready = await warm.locator('.watch-grid .card').first().waitFor({ timeout: 240000 }).then(() => true, () => false);
  console.log(ready ? 'Watchlist cache warmed' : 'Watchlist warm-up timed out');
  await warm.evaluate(() => localStorage.removeItem('walletName'));
  await warm.close();
}

async function record(scenes, voice, data, heroMint) {
  const { hero, cex } = pickTokens(data, { heroMint });
  const keypair = loadTestKeypair(join(ROOT, '.keys/devnet-test.json'));
  const browser = await chromium.launch({ args: ['--hide-scrollbars'] });
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE, colorScheme: 'dark' });
  await context.addInitScript(overlayScript);
  await context.addInitScript(testWalletScript(keypair, { name: 'Demo Wallet' }));
  await context.route('**/api/movers', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
  await warmWatchlist(context);
  const page = await context.newPage();
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.locator('.mover-list button').first().waitFor();
  await page.evaluate(() => window.__demo.card({ kicker: 'Solana Long Tail · AI agent', title: 'Why did it move?', text: 'Explains Solana token moves with evidence, what usually happens next, and what can hurt you.', meta: ['CoinGecko API', 'Jupiter', 'Solana memo watchlist'] }));
  await sleep(600);

  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  const cast = await startScreencast(page);
  const timeline = [];
  const d = makeDirector(page, voice, timeline);
  const row = (token) => page.locator('.mover-list button', { hasText: token.symbol }).first();

  await d.scene('intro', async () => {
    await sleep(Math.max(0, voice.intro.duration * 1000 - 900));
    await d.demo('hideCard');
  });
  await d.scene('market', async () => {
    await sleep(300);
    await d.demo('ring', '.mover-panel');
    await d.moveTo(row(data.movers[2]));
    await sleep(Math.max(0, voice.market.duration * 1000 - 4200));
    await d.demo('clearRings');
    await d.demo('ring', '.strip');
  });
  await d.scene('why', async () => {
    await d.click(row(hero));
    await sleep(700);
    await d.show('.why', { ring: false, block: 'start' });
    await d.demo('zoom', '.why', 1.35);
    await sleep(voice.why.duration * 1000 - 3200);
    await d.demo('unzoom');
  });
  await d.scene('track', async () => {
    await d.show('.track');
    await sleep(1500);
    await d.demo('zoom', '.track', 1.4);
    await sleep(Math.max(0, voice.track.duration * 1000 - 4500));
    await d.demo('unzoom');
  });
  await d.scene('risk', async () => {
    await d.show('.risk');
    await sleep(1200);
    await d.demo('zoom', '.risk', 1.4);
    await sleep(Math.max(0, voice.risk.duration * 1000 - 4000));
    await d.demo('unzoom');
  });
  await d.scene('tape', async () => {
    await d.show('.tape', { ring: false, block: 'start' });
    await page.locator('.tape-list').waitFor({ timeout: 20000 }).catch(() => {});
    await sleep(600);
    await d.demo('ring', '.tape');
  });
  await d.scene('kols', async () => {
    await d.show('.kols', { ring: false, block: 'start' });
    await page.locator('.kols .tape-headline').waitFor({ timeout: 30000 }).catch(() => {});
    await sleep(600);
    await d.demo('ring', '.kols');
  });
  if (cex) {
    await d.scene('cex', async () => {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await sleep(600);
      await d.click(row(cex));
      await sleep(800);
      await d.show('.why', { block: 'start' });
    });
  }
  await d.scene('radar', async () => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await d.click(page.locator('.tabs button', { hasText: 'Radar' }));
    await page.locator('.rd-row').first().waitFor({ timeout: 30000 });
    await sleep(1200);
    await d.demo('ring', '.radar-meta');
    await sleep(2500);
    await d.demo('clearRings');
    await page.evaluate(() => document.querySelector('.rd-row:has(.rd-flags li.bad), .rd-row:has(.rd-flags)')?.setAttribute('id', 'demo-flagged'));
    await d.show('#demo-flagged');
  });
  await d.scene('ask', async () => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await d.click(page.locator('.ask-bar input'));
    await page.keyboard.type('is WIF safe?', { delay: 70 });
    await page.keyboard.press('Enter');
    await page.locator('.ask-a:not(.loading)').first().waitFor({ timeout: 30000 });
    await sleep(500);
    await d.demo('ring', '.ask-a');
  });
  let signature = null;
  await d.scene('save', async () => {
    await page.keyboard.press('Escape');
    await d.click(page.locator('.tabs button', { hasText: 'Movers' }));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await sleep(500);
    await d.click(row(hero));
    await sleep(600);
    await d.show('.save', { ring: false });
    await d.click(page.locator('.save button.primary'));
    const walletOption = page.locator('.wallet-adapter-modal-list button', { hasText: 'Demo Wallet' });
    await d.click(walletOption);
    await page.locator('.save-ok a, .save-error').first().waitFor({ timeout: 90000 });
    await d.demo('ring', '.save');
    const link = page.locator('.save-ok a');
    signature = (await link.count()) ? await link.getAttribute('href') : null;
  });
  if (!signature) throw new Error(`Save failed: ${await page.locator('.save-error').textContent()}`);
  // Same tab, so the screencast and overlay carry over; captions start once it has loaded.
  await page.goto(signature, { waitUntil: 'domcontentloaded' });
  const memo = page.getByText(/longtail:watch:v1/).first();
  const found = await memo.waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  if (found) {
    await memo.evaluate((el) => {
      const box = el.closest('tr') ?? el;
      box.id = 'demo-memo';
      box.scrollIntoView({ block: 'center' });
    });
    await sleep(400);
  }
  await d.scene('explorer', async () => {
    if (!found) return;
    await d.moveTo(memo);
    await d.demo('ring', '#demo-memo');
  });
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.locator('.tabs button', { hasText: 'Watchlist' }).waitFor();
  await d.scene('watchlist', async () => {
    await d.click(page.locator('.tabs button', { hasText: 'Watchlist' }));
    await page.locator('.watch-grid .card').first().waitFor({ timeout: 30000 }).catch(() => {});
    await sleep(800);
    await d.demo('ring', '.watchlist');
  });
  await d.scene('outro', async () => {
    await d.demo('card', { kicker: 'Live now · open source', title: 'Why did it move?', text: 'solana-long-tail-mover-agent.vercel.app', meta: ['Data by CoinGecko API', 'Built on Solana'] });
  });
  await sleep(800);
  await cast.stop();
  const end = Date.now() / 1000;
  await browser.close();
  return { frames: cast.frames.sort((a, b) => a.at - b.at), timeline, end };
}

function assemble({ frames, timeline, end }) {
  const t0 = frames[0].at;
  const list = frames.map((frame, i) => `file '${frame.file}'\nduration ${((frames[i + 1]?.at ?? end) - frame.at).toFixed(4)}`).join('\n');
  writeFileSync(join(OUT, 'frames.txt'), `${list}\nfile '${frames.at(-1).file}'\n`);
  const video = join(OUT, 'video-only.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(OUT, 'frames.txt'), '-vf', 'scale=1920:1080:flags=lanczos,format=yuv420p', '-r', '30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', video]);
  const inputs = timeline.flatMap((entry) => ['-i', entry.audio]);
  const delays = timeline.map((entry, i) => `[${i + 1}:a]adelay=${Math.max(0, Math.round((entry.at - t0) * 1000))}:all=1[a${i}]`);
  const mix = `${delays.join(';')};${timeline.map((_, i) => `[a${i}]`).join('')}amix=inputs=${timeline.length}:normalize=0,loudnorm=I=-16:TP=-1.5[aout]`;
  const final = join(OUT, 'demo.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, ...inputs, '-filter_complex', mix, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', final]);
  return final;
}

mkdirSync(OUT, { recursive: true });
buildApp();
const server = await startServer();
try {
  const data = await snapshot();
  const { heroMint, kols } = await heroWithKols(data);
  console.log(kols ? `Hero with ${kols.count} KOL wallets` : 'No candidate has KOL rows; skipping the KOL scene');
  const scenes = buildScenes(data, { cluster: CLUSTER, heroMint, kols });
  writeFileSync(join(OUT, 'narration.txt'), scenes.map((scene) => `[${scene.id}] ${scene.text}`).join('\n\n'));
  mkdirSync(join(OUT, 'voice'), { recursive: true });
  const voice = await renderVoice(scenes, { voice: VOICE, rate: RATE, outDir: join(OUT, 'voice') });
  const total = Object.values(voice).reduce((sum, track) => sum + track.duration, 0);
  console.log(`Voiceover: ${scenes.length} scenes, ${total.toFixed(1)}s`);
  const recording = await record(scenes, voice, data, heroMint);
  const file = assemble(recording);
  console.log(`Video: ${file}`);
} finally {
  server.kill();
}
