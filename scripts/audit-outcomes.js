import { readFileSync } from 'node:fs';
import { band, summarize } from '../src/track/outcomes.js';

// Stress-tests the track record: time-split stability, day-clustered bootstrap
// intervals and day concentration. Run after the backfill: node scripts/audit-outcomes.js

const events = JSON.parse(readFileSync(new URL('../data/outcome-events.json', import.meta.url), 'utf8'));
const DAY = 86400;
const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
let seed = 7;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const byBand = new Map();
for (const event of events) byBand.set(band(event.change), [...(byBand.get(band(event.change)) ?? []), event]);
const mid = median(events.map((event) => event.at));

console.log(`${events.length} events. Time split at ${new Date(mid * 1000).toISOString().slice(0, 10)}\n`);
console.log('band      n    median  | 1st half      | 2nd half      | 90% CI (day bootstrap) | top-3 days share');
for (const [key, list] of [...byBand].sort()) {
  const first = list.filter((event) => event.at < mid);
  const second = list.filter((event) => event.at >= mid);
  const days = new Map();
  for (const event of list) days.set(Math.floor(event.at / DAY), [...(days.get(Math.floor(event.at / DAY)) ?? []), event]);
  const dayLists = [...days.values()];
  const boots = Array.from({ length: 2000 }, () => {
    const sample = Array.from({ length: dayLists.length }, () => dayLists[Math.floor(rand() * dayLists.length)]).flat();
    return median(sample.map((event) => event.next24));
  }).sort((a, b) => a - b);
  const top3 = dayLists.map((day) => day.length).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0) / list.length;
  const fmt = (l) => `${String(summarize(l).median).padStart(6)}% n=${String(l.length).padEnd(4)}`;
  console.log(
    `${key.padEnd(8)} ${String(list.length).padStart(4)} ${String(summarize(list).median).padStart(7)}%  | ${fmt(first)} | ${fmt(second)} | ${boots[100].toFixed(1)}% to ${boots[1899].toFixed(1)}%`.padEnd(105) +
      `| ${(top3 * 100).toFixed(0)}%`,
  );
}
