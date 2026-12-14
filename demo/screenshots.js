import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// README screenshots of the live app: `node demo/screenshots.js [url]`.
const APP = process.argv[2] || 'https://solana-long-tail-mover-agent.vercel.app';
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' });
await page.goto(APP, { waitUntil: 'networkidle' });
await page.locator('.mover-list button').first().waitFor();
await page.waitForTimeout(800);

// 1. Overview: ranked movers and the selected token's "why".
await page.screenshot({ path: `${OUT}1-movers.png` });

// 2. The "Why it moved" panel for the top mover.
await page.locator('.why').screenshot({ path: `${OUT}2-why-it-moved.png` });

// 3. A CEX-driven move, if today's list has one (verdict names the exchanges).
const rows = page.locator('.mover-list button');
for (let i = 0; i < (await rows.count()); i += 1) {
  await rows.nth(i).click();
  await page.waitForTimeout(250);
  if (/off Solana/.test(await page.locator('.why-verdict').textContent())) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}3-cex-driven-move.png` });
    break;
  }
}

// 4. What usually happened next + what can hurt you, for the top mover.
await rows.first().click();
await page.waitForTimeout(250);
await page.locator('.decide').screenshot({ path: `${OUT}4-next-and-risk.png` });

// 5. Verify on CoinGecko + on-chain evidence.
await page.locator('.onchain').screenshot({ path: `${OUT}5-onchain-evidence.png` });
await page.locator('.verify').screenshot({ path: `${OUT}6-verify-on-coingecko.png` });

// 7. Live trade tape for the top mover.
await page.locator('.tape-list').waitFor({ timeout: 30000 });
await page.locator('.tape').screenshot({ path: `${OUT}7-live-tape.png` });

// 8. Radar: moves starting now.
await page.locator('.tabs button', { hasText: 'Radar' }).click();
await page.locator('.rd-row').first().waitFor({ timeout: 30000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}8-radar.png` });

// 9. Ask about any token.
await page.fill('.ask-bar input', 'is WIF safe?');
await page.press('.ask-bar input', 'Enter');
await page.locator('.ask-a:not(.loading)').first().waitFor({ timeout: 30000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}9-ask-any-token.png` });

await browser.close();
console.log(`Screenshots written to ${OUT}`);
