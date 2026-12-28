// Auditor de calidad: revisa datos, página y enlaces antes de publicar.
// Los errores detienen la publicación (código de salida 1); los avisos solo se informan.
import { readFile, appendFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { blended, VALUE_THRESHOLD } from './lib.mjs';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DOCS = join(ROOT, 'docs');
const CRITERIA = ['general', 'code', 'people', 'value'];
const error = (msg) => ({ level: 'error', msg });
const warn = (msg) => ({ level: 'aviso', msg });

// ---------- Datos ----------
export function auditData(latest, history, { now = new Date(), previous = null } = {}) {
  const out = [];
  const { models, rankings } = latest;
  const ids = new Map(models.map((m) => [m.id, m]));

  if (ids.size !== models.length) out.push(error('Hay modelos con el id repetido'));
  if (models.length < 50) out.push(error(`Solo hay ${models.length} modelos`));
  if (now - new Date(latest.updated) > 36 * 36e5) out.push(error(`Datos caducados: ${latest.updated}`));

  for (const m of models) {
    if (!m.name || !m.maker || !/^\d{4}-\d\d-\d\d$/.test(m.date)) out.push(error(`${m.id}: faltan datos básicos`));
    if (m.in != null && !(m.in >= 0 && m.out >= 0 && m.in < 1000 && m.out < 5000)) out.push(error(`${m.id}: precio imposible (${m.in} / ${m.out})`));
    if (m.retires && m.retires < latest.date) out.push(error(`${m.id}: ya está retirado`));
    if (new Date(m.date) - now > 864e5) out.push(error(`${m.id}: fecha futura ${m.date}`));
  }

  for (const key of CRITERIA) {
    const list = rankings[key] ?? [];
    if (list.length < 3) { out.push(error(`${key}: menos de 3 modelos`)); continue; }
    if (new Set(list.map((m) => m.name)).size !== list.length) out.push(error(`${key}: modelo repetido`));
    for (const m of list) {
      if (!Number.isFinite(m.score)) out.push(error(`${key}: ${m.name} sin puntuación`));
      const src = ids.get(m.id);
      if (src && (src.in !== m.in || src.out !== m.out)) out.push(error(`${key}: el precio de ${m.name} no cuadra con la tabla`));
    }
    const sorted = list.every((m, i) => !i || (key === 'value' ? blended(list[i - 1]) <= blended(m) : list[i - 1].score >= m.score));
    if (!sorted) out.push(error(`${key}: mal ordenado`));
    const noPrice = list.slice(0, 3).filter((m) => m.in == null);
    if (noPrice.length) out.push(warn(`${key}: sin precio en el top 3: ${noPrice.map((m) => m.name).join(', ')}`));
  }
  const best = Math.max(...models.map((m) => m.general ?? 0));
  if (rankings.general?.[0]?.score !== best) out.push(error('El líder general no es el modelo con mejor nota'));
  if (rankings.value?.some((m) => m.score < best * VALUE_THRESHOLD)) out.push(error('Calidad-precio incluye modelos por debajo del 80 %'));

  const arenaAge = Math.floor((now - new Date(latest.arenaDate)) / 864e5);
  if (!(arenaAge <= 21)) out.push(warn(`La clasificación de Arena tiene ${arenaAge} días`));

  if (history[0]?.date !== latest.date) out.push(error('Al historial le falta el día de hoy'));
  if (history.some((h, i) => i && history[i - 1].date <= h.date)) out.push(error('Historial desordenado o con días repetidos'));

  if (previous) {
    if (models.length < previous.models.length / 2) out.push(error(`El catálogo cae de ${previous.models.length} a ${models.length} modelos`));
    const before = new Map(previous.models.map((m) => [m.id, m]));
    for (const { id, name } of rankings.general ?? []) {
      const [a, b] = [before.get(id), ids.get(id)];
      if (a?.in && b?.in && (b.in / a.in > 2 || b.in / a.in < 0.5)) out.push(warn(`${name}: el precio pasa de ${a.in} a ${b.in} $`));
      if (a?.general && b && Math.abs(b.general - a.general) > 10) out.push(warn(`${name}: la nota pasa de ${a.general} a ${b.general}`));
    }
  }
  return out;
}

/** Vuelve a pedir la fuente y compara sin usar el código que generó los datos. */
async function auditSource(latest) {
  const res = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) return [warn(`No se pudo contrastar con OpenRouter (HTTP ${res.status})`)];
  const source = new Map((await res.json()).data.map((m) => [m.id, m]));
  const bad = latest.models.filter((m) => {
    const s = source.get(m.id);
    if (!s) return true;
    const near = (a, b) => Math.abs(a - Number(b) * 1e6) < 0.001;
    return (m.in != null && !(near(m.in, s.pricing.prompt) && near(m.out, s.pricing.completion)))
      || m.general !== (s.benchmarks?.artificial_analysis?.intelligence_index ?? null);
  });
  if (!bad.length) return [];
  const msg = `${bad.length} modelos no coinciden con OpenRouter: ${bad.slice(0, 5).map((m) => m.id).join(', ')}`;
  // Uno o dos pueden haber cambiado en el minuto que separa las dos consultas.
  return [bad.length > 3 ? error(msg) : warn(msg)];
}

// ---------- Página ----------
export function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export function auditPage(html, css, js) {
  const out = [];
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  if (new Set(ids).size !== ids.length) out.push(error('Hay ids repetidos en el HTML'));
  for (const [, id] of js.matchAll(/\$\('([\w-]+)'\)/g)) if (!ids.includes(id)) out.push(error(`app.js usa #${id}, que no existe`));
  for (const [, id] of html.matchAll(/(?:aria-labelledby|for)="([^"]+)"/g)) if (!ids.includes(id)) out.push(error(`Etiqueta que apunta a #${id}, que no existe`));
  if (!/<html lang="es">/.test(html)) out.push(error('Falta el idioma de la página'));
  if ((html.match(/<h1[\s>]/g) ?? []).length !== 1) out.push(error('Debe haber un único h1'));

  const external = [...html.matchAll(/<(?:script|img|iframe|link)[^>]+(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1])
    .concat([...css.matchAll(/url\(['"]?(https?:[^)'"]+)/g)].map((m) => m[1]));
  if (external.length) out.push(error(`Carga recursos de terceros: ${external.join(', ')}`));
  for (const [, file] of css.matchAll(/url\(['"]?([^)'":]+)['"]?\)/g)) {
    if (!existsSync(join(DOCS, file))) out.push(error(`Falta el archivo ${file}`));
  }

  const pair = (v) => css.match(new RegExp(`--${v}: light-dark\\((#\\w{6}), (#\\w{6})\\)`))?.slice(1);
  const flat = (v) => css.match(new RegExp(`--${v}: (#\\w{6});`))?.[1];
  for (const [fg, bg] of [['ink', 'bg'], ['ink', 'panel'], ['soft', 'bg'], ['soft', 'panel'], ['link', 'bg']]) {
    ['claro', 'oscuro'].forEach((mode, i) => {
      const [a, b] = [pair(fg)?.[i], pair(bg)?.[i]];
      if (!a || !b) out.push(error(`No se encuentra el color --${a ? bg : fg}`));
      else if (contrast(a, b) < 4.5) out.push(error(`Contraste bajo en modo ${mode}: ${fg} sobre ${bg}`));
    });
  }
  for (const fg of [flat('sun'), '#dfe6ff', '#ffffff']) {
    if (contrast(fg, flat('blue')) < 4.5) out.push(error(`Contraste bajo en la cabecera: ${fg}`));
  }
  return out;
}

const BROWSERS = [
  process.env.CHROME,
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

/** Abre la web en un navegador real y comprueba que enseña lo que dicen los datos. */
async function auditBrowser(latest) {
  const browser = BROWSERS.find((p) => p && existsSync(p));
  if (!browser) return [warn('No hay Chrome ni Edge: la página no se ha probado en un navegador')];
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      const body = await readFile(join(DOCS, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'text/html' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    return (await Promise.all(CRITERIA.map(async (key) => {
      const profile = await mkdtemp(join(tmpdir(), 'iahub-'));
      try {
        const { stdout: dom } = await run(browser, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`,
          '--virtual-time-budget=8000', '--dump-dom', `http://127.0.0.1:${server.address().port}/?criterio=${key}`],
        { timeout: 45_000, maxBuffer: 2e7 });
        const items = (id, tag) => (dom.match(new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</(?:ol|tbody)>`))?.[1].match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length;
        const winner = unescape(dom.match(/id="winner"[^>]*>([^<]*)</)?.[1] ?? '');
        const expected = latest.rankings[key][0].name;
        const found = [];
        if (winner !== expected) found.push(error(`Web (${key}): muestra "${winner}" y debería ser "${expected}"`));
        if (items('podium', 'li') !== 3) found.push(error(`Web (${key}): el top 3 no tiene 3 modelos`));
        if (items('cost', 'li') !== latest.rankings[key].length) found.push(error(`Web (${key}): la calculadora está incompleta`));
        if (items('rows', 'tr') !== 15) found.push(error(`Web (${key}): la tabla de modelos está incompleta`));
        if (/NaN|undefined|Invalid Date/.test(dom.replace(/<script[\s\S]*?<\/script>/g, ''))) found.push(error(`Web (${key}): aparecen valores rotos`));
        return found;
      } finally {
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
      }
    }))).flat();
  } finally { server.close(); }
}

async function auditLinks(html) {
  const urls = [...new Set([...html.matchAll(/<a [^>]*href="(https?:[^"]+)"/g)].map((m) => m[1]))];
  return (await Promise.all(urls.map(async (url) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'Mozilla/5.0' } });
      await res.body?.cancel();
      // 401, 403 y 429: el sitio existe pero no admite visitas automáticas.
      return res.ok || [401, 403, 429].includes(res.status) ? [] : [warn(`Enlace roto (${res.status}): ${url}`)];
    } catch { return [warn(`Enlace sin respuesta: ${url}`)]; }
  }))).flat();
}

// ---------- Informe ----------
async function main() {
  const text = (p) => readFile(join(DOCS, p), 'utf8');
  const [html, css, js, latest, history] = await Promise.all([
    text('index.html'), text('style.css'), text('app.js'),
    text('data/latest.json').then(JSON.parse), text('data/history.json').then(JSON.parse),
  ]);
  const previous = await run('git', ['show', 'HEAD:docs/data/latest.json'], { cwd: ROOT, maxBuffer: 2e7 })
    .then((r) => JSON.parse(r.stdout)).catch(() => null);

  const areas = {
    'Datos': async () => auditData(latest, history, { previous }),
    'Contraste con la fuente': () => auditSource(latest).catch((e) => [warn(`No se pudo contrastar: ${e.message}`)]),
    'Página y accesibilidad': async () => auditPage(html, css, js),
    'Navegador': () => auditBrowser(latest),
    'Enlaces': () => auditLinks(html),
  };
  const results = await Promise.all(Object.entries(areas).map(async ([name, check]) => {
    try { return [name, await check()]; } catch (e) { return [name, [error(`La revisión ha fallado: ${e.message}`)]]; }
  }));
  const all = results.flatMap(([, f]) => f);
  const errors = all.filter((f) => f.level === 'error').length;
  const report = ['## Auditoría de calidad', '',
    ...results.flatMap(([name, f]) => [`- **${name}:** ${f.length ? '' : 'correcto'}`, ...f.map((x) => `  - ${x.level}: ${x.msg}`)]),
    '', `${errors} errores, ${all.length - errors} avisos.${errors ? ' No se publica.' : ''}`].join('\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report + '\n');
  process.exitCode = errors ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
