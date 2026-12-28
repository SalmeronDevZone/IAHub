import test from 'node:test';
import assert from 'node:assert/strict';
import { parseModels, parseArena, buildRankings, updateHistory, nameKey } from '../scripts/lib.mjs';

const raw = (id, name, input, output, general, extra = {}) => ({
  id, name, created: 1798000000, context_length: 1000,
  pricing: { prompt: String(input / 1e6), completion: String(output / 1e6) },
  architecture: { output_modalities: ['text'] },
  benchmarks: { artificial_analysis: { intelligence_index: general } },
  ...extra,
});

test('descarta variantes, alias y enrutadores', () => {
  const out = parseModels([
    raw('a/x', 'A: X', 1, 2, 50),
    raw('a/x:free', 'A: X (free)', 0, 0, 50),
    raw('~a/latest', 'A: Latest', 1, 2, 50),
    raw('r/auto', 'Auto', -1e6, -1e6, null),
  ]);
  assert.deepEqual(out.map((m) => m.id), ['a/x']);
  assert.equal(out[0].maker, 'A');
  assert.equal(out[0].in, 1);
  assert.equal(out[0].out, 2);
});

test('precio 0/0 se trata como desconocido, no como gratis', () => {
  assert.equal(parseModels([raw('a/song', 'A: Song', 0, 0, null)])[0].in, null);
});

test('empate de puntos: primero el más barato', () => {
  const m = parseModels([raw('a/caro', 'A: Caro', 9, 9, 60), raw('a/barato', 'A: Barato', 1, 1, 60)]);
  assert.equal(buildRankings(m, []).general[0].name, 'Barato');
});

test('calidad-precio excluye lo barato que no llega al 80 % del líder', () => {
  const m = parseModels([
    raw('a/top', 'A: Top', 10, 10, 100), raw('a/bueno', 'A: Bueno', 2, 2, 80), raw('a/flojo', 'A: Flojo', 0.1, 0.1, 79),
  ]);
  assert.deepEqual(buildRankings(m, []).value.map((x) => x.name), ['Bueno', 'Top']);
});

test('Arena: un modelo por fila y con su precio', () => {
  const m = parseModels([raw('a/x-5', 'A: X 5', 1, 2, 50)]);
  const row = (model_name, rating) => ({ model_name, rating, rating_lower: rating - 5, rating_upper: rating + 5, vote_count: 10, organization: 'a' });
  const out = parseArena([row('X 5 (High)', 1490), row('X 5 (Max)', 1500), row('Z', 1400)], m);
  assert.deepEqual(out.map((x) => [x.name, x.score, x.in]), [['X 5', 1500, 1], ['Z', 1400, null]]);
  assert.equal(nameKey('Claude Opus 5.6 (High)'), nameKey('claude-opus-5-6'));
});

test('descarta enrutadores y modelos ya retirados', () => {
  const m = parseModels([
    raw('a/router', 'A: Router', 0, 0, null, { architecture: { output_modalities: ['text'], tokenizer: 'Router' } }),
    raw('a/viejo', 'A: Viejo', 1, 1, null, { expiration_date: '2026-01-01' }),
    raw('a/hoy', 'A: Hoy', 1, 1, null, { expiration_date: '2026-01-02' }),
  ], '2026-01-02');
  assert.deepEqual(m.map((x) => [x.name, x.retires]), [['Hoy', '2026-01-02']]);
});

test('unifica el fabricante cuando el nombre no lo trae', () => {
  const m = parseModels([raw('amazon/a', 'Amazon: A', 1, 1, null), raw('amazon/b', 'B', 1, 1, null)]);
  assert.deepEqual(m.map((x) => x.maker), ['Amazon', 'Amazon']);
});

test('Arena no confunde versiones con precios distintos', () => {
  const m = parseModels([raw('o/4o', 'O: GPT-4o', 2.5, 10, null), raw('o/4o-old', 'O: GPT-4o (2024-05-13)', 5, 15, null)]);
  const row = { model_name: 'GPT-4o', rating: 1, rating_lower: 0, rating_upper: 2, vote_count: 1, organization: 'o' };
  assert.equal(parseArena([row], m)[0].in, 2.5);
  assert.notEqual(nameKey('Command A'), nameKey('Command A+'));
});

test('el historial guarda una sola entrada por día', () => {
  const r = (name) => ({ general: [{ name }] });
  let h = updateHistory([], '2026-01-01', r('A'));
  h = updateHistory(h, '2026-01-02', r('B'));
  h = updateHistory(h, '2026-01-02', r('C'));
  assert.deepEqual(h.map((x) => [x.date, x.top.general[0]]), [['2026-01-02', 'C'], ['2026-01-01', 'A']]);
});
