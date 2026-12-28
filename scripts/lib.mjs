// Lógica pura: convierte las respuestas de las fuentes en los datos de la web.

const perMillion = (v) => Math.round(Number(v) * 1e6 * 1e4) / 1e4;

/** "Claude Opus 5.6 (High)" y "claude-opus-5-6" acaban siendo la misma clave. */
export const nameKey = (name) =>
  name.replace(/\([^)]*\)/g, '').toLowerCase().replaceAll('+', 'plus').replace(/[^a-z0-9]/g, '');

export const baseName = (name) => name.replace(/\s*\([^)]*\)\s*$/, '').trim();

/** Precio de referencia: 3 tokens de entrada por cada 1 de salida. */
export const blended = (m) => (m.in == null ? null : (3 * m.in + m.out) / 4);

export function parseModels(raw, today = new Date().toISOString().slice(0, 10)) {
  // Algunos nombres llegan sin fabricante: se toma de otro modelo del mismo catálogo.
  const makers = new Map(raw.filter((m) => m.name.includes(': ') && !m.id.startsWith('~'))
    .map((m) => [m.id.split('/')[0], m.name.slice(0, m.name.indexOf(': '))]));
  const makerOf = (id) => {
    const slug = id.split('/')[0];
    return makers.get(slug) ?? slug[0].toUpperCase() + slug.slice(1);
  };
  return raw
    // Fuera variantes (:free, :batch...), alias (~...) y enrutadores (precio -1).
    .filter((m) => !m.id.startsWith('~') && !m.id.includes(':'))
    .filter((m) => m.architecture?.tokenizer !== 'Router')
    .filter((m) => !m.expiration_date || m.expiration_date.slice(0, 10) >= today)
    .filter((m) => Number(m.pricing?.prompt) >= 0 && Number(m.pricing?.completion) >= 0)
    .filter((m) => m.architecture?.output_modalities?.includes('text'))
    .map((m) => {
      const cut = m.name.indexOf(': ');
      const input = perMillion(m.pricing.prompt);
      const output = perMillion(m.pricing.completion);
      // 0/0 significa que se cobra de otra forma (por canción, por imagen...).
      const priced = input > 0 || output > 0;
      const aa = m.benchmarks?.artificial_analysis ?? {};
      return {
        id: m.id,
        name: cut > 0 ? m.name.slice(cut + 2) : m.name,
        maker: cut > 0 ? m.name.slice(0, cut) : makerOf(m.id),
        date: new Date(m.created * 1000).toISOString().slice(0, 10),
        in: priced ? input : null,
        out: priced ? output : null,
        surchargeFrom: m.pricing.overrides?.[0]?.min_prompt_tokens ?? null,
        retires: m.expiration_date?.slice(0, 10) ?? null,
        context: m.context_length ?? null,
        open: Boolean(m.is_open_weight),
        general: aa.intelligence_index ?? null,
        code: aa.coding_agent_index ?? null,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

/** Un modelo por fila: Arena lista el mismo modelo con varios niveles de esfuerzo. */
export function parseArena(rows, models) {
  // "GPT-4o" debe enlazar con "GPT-4o", no con "GPT-4o (2024-05-13)", que cuesta otra cosa.
  const byKey = new Map();
  const dated = (m) => Number(m.name.includes('('));
  for (const m of [...models].sort((a, b) => dated(a) - dated(b))) {
    if (!byKey.has(nameKey(m.name))) byKey.set(nameKey(m.name), m);
  }
  const seen = new Set();
  return [...rows]
    .sort((a, b) => b.rating - a.rating)
    .filter((r) => {
      const key = nameKey(r.model_name);
      return seen.has(key) ? false : seen.add(key);
    })
    .map((r) => {
      const m = byKey.get(nameKey(r.model_name));
      return {
        id: m?.id ?? null,
        name: baseName(r.model_name),
        maker: m?.maker ?? r.organization,
        score: Math.round(r.rating),
        margin: Math.round((r.rating_upper - r.rating_lower) / 2),
        votes: Math.round(r.vote_count),
        in: m?.in ?? null,
        out: m?.out ?? null,
      };
    });
}

const price = (m) => blended(m) ?? Infinity;
const entry = (m, score) => ({
  id: m.id, name: m.name, maker: m.maker, score, in: m.in, out: m.out,
});

/** A igualdad de puntos gana el más barato. */
function rankBy(models, field) {
  return models
    .filter((m) => m[field] != null)
    .sort((a, b) => b[field] - a[field] || price(a) - price(b))
    .map((m) => entry(m, m[field]));
}

export const VALUE_THRESHOLD = 0.8;

export function buildRankings(models, arena, size = 10) {
  const general = rankBy(models, 'general');
  const floor = (general[0]?.score ?? 0) * VALUE_THRESHOLD;
  const value = general
    .filter((m) => m.score >= floor && m.in != null)
    .sort((a, b) => price(a) - price(b) || b.score - a.score);
  return {
    general: general.slice(0, size),
    code: rankBy(models, 'code').slice(0, size),
    people: arena.slice(0, size),
    value: value.slice(0, size),
  };
}

/** Una entrada por día; si se ejecuta dos veces el mismo día, sustituye. */
export function updateHistory(history, date, rankings) {
  const top = Object.fromEntries(
    Object.entries(rankings).map(([k, list]) => [k, list.slice(0, 3).map((m) => m.name)]),
  );
  return [{ date, top }, ...history.filter((h) => h.date !== date)]
    .sort((a, b) => b.date.localeCompare(a.date));
}
