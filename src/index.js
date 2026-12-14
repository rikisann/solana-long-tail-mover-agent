import { mkdir, writeFile } from 'node:fs/promises';
import { coingeckoClient } from './coingecko.js';
import { formatPct, formatPrice } from './format.js';
import { buildMoversReport } from './report.js';

const OUT_FILE = new URL('../data/movers.json', import.meta.url);

function printCard(token, index) {
  console.log(`\n#${index + 1}  ${token.name} (${token.symbol})  ${formatPrice(token.price)}  ${formatPct(token.change24h)}  score ${token.score}`);
  console.log(`    ${token.explanation.headline}`);
  console.log(`    ${token.explanation.brief}`);
  for (const line of token.explanation.onchain ?? []) console.log(`    ⛓ ${line}`);
  for (const point of token.explanation.watch) console.log(`    · ${point}`);
}

async function main() {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: use the free public API.
  }
  const client = coingeckoClient();
  console.log(`Fetching Solana-ecosystem markets from CoinGecko (${client.tier} API)…`);
  const report = await buildMoversReport({ client });
  const { solChange24h, medianChange24h, sampleSize } = report.context;
  console.log(`SOL ${formatPct(solChange24h)} · ecosystem median ${formatPct(medianChange24h)} across ${sampleSize} tokens`);
  report.movers.forEach(printCard);
  await mkdir(new URL('../data/', import.meta.url), { recursive: true });
  await writeFile(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`);
  console.log('\nWrote data/movers.json · Data: CoinGecko (https://www.coingecko.com)');
}

main().catch((error) => {
  console.error(`movers failed: ${error.message}`);
  process.exitCode = 1;
});
