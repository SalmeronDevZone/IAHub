// Descarga las fuentes y regenera docs/data/. Sin dependencias ni claves.
import { readFile, writeFile } from 'node:fs/promises';
import { parseModels, parseArena, buildRankings, updateHistory } from './lib.mjs';

const DATA = new URL('../docs/data/', import.meta.url);
const OPENROUTER = 'https://openrouter.ai/api/v1/models';
const ARENA = 'https://datasets-server.huggingface.co/filter?' + new URLSearchParams({
  dataset: 'lmarena-ai/leaderboard-dataset',
  config: 'text',
  split: 'latest',
  where: `"category"='overall'`,
  orderby: '"rating" DESC',
  length: '100',
});

async function getJson(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} en ${new URL(url).host}`);
      return await res.json();
    } catch (err) {
      if (i >= tries) throw err;
      await new Promise((r) => setTimeout(r, i * 5000));
    }
  }
}

const readData = async (name, fallback) => {
  try {
    return JSON.parse(await readFile(new URL(name, DATA), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
};

const previous = await readData('latest.json', null);
const history = await readData('history.json', []);

const now = new Date();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);
const models = parseModels((await getJson(OPENROUTER)).data, today);
const scored = models.filter((m) => m.general != null).length;
// Mejor fallar y conservar los datos de ayer que publicar una tabla vacía.
if (models.length < 50 || scored < 10) {
  throw new Error(`Datos sospechosos: ${models.length} modelos, ${scored} con nota`);
}

let arena, arenaDate;
try {
  const rows = (await getJson(ARENA)).rows.map((r) => r.row);
  if (rows.length < 10) throw new Error(`Arena solo devolvió ${rows.length} filas`);
  arena = parseArena(rows, models);
  arenaDate = rows[0].leaderboard_publish_date;
} catch (err) {
  if (!previous) throw err;
  console.warn(`::warning::Arena no disponible, se mantiene la última copia: ${err.message}`);
  arena = previous.rankings.people;
  arenaDate = previous.arenaDate;
}

const rankings = buildRankings(models, arena);

await writeFile(new URL('latest.json', DATA),
  JSON.stringify({ updated: now.toISOString(), date: today, arenaDate, rankings, models }, null, 1) + '\n');
await writeFile(new URL('history.json', DATA),
  JSON.stringify(updateHistory(history, today, rankings), null, 1) + '\n');

console.log(`${today}: ${models.length} modelos, ${scored} con nota`);
for (const [k, list] of Object.entries(rankings)) {
  console.log(`  ${k}: ${list.slice(0, 3).map((m) => `${m.name} (${m.score})`).join(' > ')}`);
}
