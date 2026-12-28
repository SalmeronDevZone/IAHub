const $ = (id) => document.getElementById(id);
const PAGE = 15;

const EXPLAIN = {
  general: 'Nota de Artificial Analysis: resume pruebas de razonamiento, conocimiento y tareas reales.',
  code: 'Nota de Artificial Analysis para agentes de programación.',
  people: 'Puntuación Elo de Arena: usuarios que votan entre dos respuestas sin saber de qué IA son. Diferencias menores que el margen (±) son un empate técnico. Las barras empiezan en 1.400.',
  value: 'El más barato entre los que alcanzan al menos el 80 % de la nota del líder general.',
};

const num = (n, max = 2) => n.toLocaleString('es-ES', { maximumFractionDigits: max, useGrouping: 'always' });
const usd = (n) => `${num(n, n < 0.1 ? 4 : 2)} $`;
const money = (n) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })} $`;
const day = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-ES', opts);
const tokens = (n) => (n == null ? '—' : n >= 1e6 ? `${num(n / 1e6, 1)} M` : `${num(n / 1e3, 0)} mil`);

// Los nombres vienen de fuera: siempre como texto, nunca como HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}
function bar(fraction) {
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
  const track = el('span', { className: 'track' }, fill);
  track.setAttribute('aria-hidden', 'true');
  return track;
}

let data;
let shown = PAGE;
const criterion = () => $('criterion').value;
const ranking = () => data.rankings[criterion()];

/** Avisa si alguien del top 3 empata a puntos con otro modelo. */
function tieNote() {
  if (!['general', 'code'].includes(criterion())) return '';
  const list = ranking();
  const notes = [...new Set(list.slice(0, 3).map((m) => m.score))]
    .map((score) => list.filter((m) => m.score === score))
    .filter((tied) => tied.length > 1)
    .map((tied) => ` Empatan a ${num(tied[0].score, 1)}: ${tied.map((m) => m.name).join(', ')}; va delante el más barato.`);
  return notes.join('');
}

function renderPodium() {
  const top = ranking().slice(0, 3);
  const people = criterion() === 'people';
  // Con Elo el cero no significa nada: la barra parte de 1.400.
  const zero = people ? 1400 : 0;
  const max = Math.max(...top.map((m) => m.score));
  $('winner').textContent = top[0].name;
  $('podium').replaceChildren(...top.map((m, i) => el('li', {},
    el('span', { className: 'pos', textContent: i + 1 }),
    el('span', { className: 'name' }, m.name, el('small', { textContent: m.maker })),
    el('span', { className: 'score' }, bar((m.score - zero) / (max - zero)),
      people ? `${num(m.score, 0)} ±${m.margin}` : `${num(m.score, 1)} puntos`),
    m.in == null
      ? el('span', { className: 'price' }, el('small', { textContent: 'sin precio publicado' }))
      : el('span', { className: 'price' }, `${usd(m.in)} / ${usd(m.out)}`,
        el('small', { textContent: 'entrada / salida' })),
  )));
  $('explain').textContent = `${EXPLAIN[criterion()]}${tieNote()} Precios por millón de tokens.`
    + (people ? ` Clasificación publicada el ${day(data.arenaDate)}.` : '');
}

function renderCost() {
  const amount = (id) => Math.max(0, Number($(id).value) || 0) / 1e6;
  const [tin, tout] = [amount('tin'), amount('tout')];
  const list = ranking().map((m) => ({ ...m, cost: m.in == null ? null : m.in * tin + m.out * tout }));
  const max = Math.max(...list.map((m) => m.cost ?? 0)) || 1;
  $('cost').replaceChildren(...list.map((m) => el('li', {},
    el('span', { textContent: m.name }),
    bar((m.cost ?? 0) / max),
    el('b', { textContent: m.cost == null ? 'sin precio' : money(m.cost) }),
  )));
}

const SORTS = {
  date: (a, b) => b.date.localeCompare(a.date),
  general: (a, b) => (b.general ?? -1) - (a.general ?? -1),
  price: (a, b) => (a.in == null ? Infinity : 3 * a.in + a.out) - (b.in == null ? Infinity : 3 * b.in + b.out) || 0,
};

function renderModels() {
  const words = $('q').value.toLowerCase().split(/\s+/).filter(Boolean);
  const list = data.models
    .filter((m) => words.every((w) => `${m.maker} ${m.name} ${m.id}`.toLowerCase().includes(w)))
    .sort(SORTS[$('sort').value]);
  $('rows').replaceChildren(...list.slice(0, shown).map((m) => el('tr', {},
    el('th', { scope: 'row' }, m.name, el('small', { textContent: m.maker + (m.open ? ' · pesos abiertos' : '')
      + (m.retires ? ` · se retira el ${day(m.retires)}` : '') })),
    el('td', { textContent: day(m.date) }),
    el('td', { className: 'n', textContent: m.in == null ? '—' : usd(m.in) + (m.surchargeFrom ? ' †' : '') }),
    el('td', { className: 'n', textContent: m.out == null ? '—' : usd(m.out) + (m.surchargeFrom ? ' †' : '') }),
    el('td', { className: 'n', textContent: tokens(m.context) }),
    el('td', { className: 'n', textContent: m.general == null ? 'sin nota' : num(m.general, 1) }),
  )));
  $('empty').hidden = list.length > 0;
  $('more').hidden = list.length <= shown;
}

function renderHistory(history) {
  // Une los días seguidos con el mismo líder: interesa cuándo cambió.
  const runs = [];
  for (const h of history) {
    const name = h.top[criterion()]?.[0];
    if (!name) continue;
    const last = runs.at(-1);
    if (last?.name === name) last.from = h.date;
    else runs.push({ name, from: h.date, to: h.date });
  }
  const first = history.at(-1)?.date;
  $('hist-note').textContent = first
    ? `Líder ${$('criterion').selectedOptions[0].text}, día a día desde el ${day(first)}.` : '';
  $('history').replaceChildren(...runs.slice(0, 20).map((r, i) => el('li', {},
    el('time', { dateTime: r.from, textContent: `${i ? 'Desde' : 'Ahora, desde'} ${day(r.from, { day: 'numeric', month: 'short' })}` }),
    el('strong', { textContent: r.name }),
  )));
}

async function load(name) {
  const res = await fetch(`data/${name}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

try {
  const [latest, history] = await Promise.all([load('latest.json'), load('history.json')]);
  data = latest;
  $('stamp').textContent = `Actualizado el ${new Date(data.updated).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' })}`;
  const age = Math.floor((Date.now() - new Date(data.updated)) / 864e5);
  if (age >= 2) {
    $('stale').textContent = `Estos datos tienen ${age} días: la actualización automática está fallando.`;
    $('stale').hidden = false;
  }

  const wanted = new URLSearchParams(location.search).get('criterio');
  if (wanted in data.rankings) $('criterion').value = wanted;
  const renderAll = () => { renderPodium(); renderCost(); renderHistory(history); };
  $('criterion').addEventListener('change', () => {
    window.history.replaceState(null, '', `?criterio=${criterion()}`);
    renderAll();
  });
  for (const id of ['tin', 'tout']) $(id).addEventListener('input', renderCost);
  for (const id of ['q', 'sort']) $(id).addEventListener('input', () => { shown = PAGE; renderModels(); });
  $('more').addEventListener('click', () => { shown += PAGE * 2; renderModels(); });
  renderAll();
  renderModels();
} catch (err) {
  console.error(err);
  $('winner').textContent = 'No se han podido cargar los datos';
  $('stamp').textContent = 'Recarga la página para volver a intentarlo';
}
