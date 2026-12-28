// Un auditor que nunca falla no sirve: aquí se rompen los datos a propósito.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auditData, auditPage, contrast } from '../scripts/audit.mjs';

const now = new Date('2026-01-02T08:00:00Z');
function sample() {
  const models = Array.from({ length: 60 }, (_, i) => ({
    id: `a/m${i}`, name: `M${i}`, maker: 'A', date: '2026-01-01', in: 1 + i, out: 2 + i, retires: null, general: 60 - i,
  }));
  const top = () => models.slice(0, 3).map((m) => ({ id: m.id, name: m.name, score: m.general, in: m.in, out: m.out }));
  return {
    latest: { updated: '2026-01-02T05:00:00Z', date: '2026-01-02', arenaDate: '2026-01-01', models,
      rankings: { general: top(), code: top(), people: top(), value: top() } },
    history: [{ date: '2026-01-02' }, { date: '2026-01-01' }],
  };
}
const errors = (s, opts) => auditData(s.latest, s.history, { now, ...opts }).filter((f) => f.level === 'error').map((f) => f.msg).join('\n');

test('datos correctos: sin errores', () => assert.equal(errors(sample()), ''));

const breakages = {
  'mal ordenado': (s) => s.latest.rankings.code.reverse(),
  'precio imposible': (s) => { s.latest.models[9].in = -1; },
  'no cuadra con la tabla': (s) => { s.latest.rankings.people[0].in = 99; },
  'ya está retirado': (s) => { s.latest.models[9].retires = '2025-12-31'; },
  'id repetido': (s) => { s.latest.models[9].id = 'a/m8'; },
  'caducados': (s) => { s.latest.updated = '2025-12-30T05:00:00Z'; },
  'Historial desordenado': (s) => { s.history[1].date = '2026-01-02'; },
  'no es el modelo con mejor nota': (s) => { s.latest.models[9].general = 99; },
};
for (const [expected, breakIt] of Object.entries(breakages)) {
  test(`detecta: ${expected}`, () => {
    const s = sample();
    breakIt(s);
    assert.match(errors(s), new RegExp(expected));
  });
}

test('detecta un catálogo que se desploma', () => {
  const s = sample();
  assert.match(errors(s, { previous: { models: Array(200).fill({}) } }), /catálogo cae/);
});

test('la página pasa y se detectan recursos de terceros, ids rotos y poco contraste', () => {
  const [html, css, js] = ['index.html', 'style.css', 'app.js'].map((f) => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8'));
  assert.deepEqual(auditPage(html, css, js), []);
  const msgs = auditPage(html.replace('id="winner"', 'id="otro"') + '<script src="https://x.test/a.js"></script>',
    css.replace(/--soft: light-dark\(#\w+/, '--soft: light-dark(#cccccc'), js).map((f) => f.msg).join('\n');
  assert.match(msgs, /#winner/);
  assert.match(msgs, /terceros/);
  assert.match(msgs, /modo claro: soft/);
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
});
