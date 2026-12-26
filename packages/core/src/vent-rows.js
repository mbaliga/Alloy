// The vent rows a design makes (features marked `auto`), kept across a redesign. The enclosure remembers what it generated (spec.vents), so a later design can tell a
// value a person changed from one it wrote itself: a changed width, length, count or place is carried over, and a row that was deleted, or left out on request, stays out.
import { fieldValue } from './expr.js';
import { YOURS } from './yours.js';

const FIELDS = ['length', 'width', 'h', 'patN'];
const GENERATED_WIDTH = '2.4';
const OTHER = YOURS.row.yours.filter((k) => !FIELDS.includes(k) && !['id', 'name', 'suppressed', 'locked', 'pos', 'patD', 'body'].includes(k)); // written the same every time: any other value is the person's
const WORDS = { rot: 'its turn', mirror: 'its mirror copy', anchor: 'its anchor', op: 'what it does' };
const r2 = (v) => String(+(+v).toFixed(2));
const LABEL = { width: 'width', length: 'length', h: 'depth', patN: 'count' };

/** The generated rows of a document: [{ key: 'top' | 'low', f }]. A row is known by its `row` mark (whatever it is called or has become since), else by the generated name. */
export function autoRows(P) {
  const out = [];
  for (const f of (P.features || [])) {
    const key = f.row || (f.type === 'slot' && f.auto && /^Vents/.test(f.name || '') ? (/low/i.test(f.name) ? 'low' : 'top') : null);
    if (key && !out.some((x) => x.key === key)) out.push({ key, f });
  }
  return out;
}

/** What to remember about the rows a design made. `off`: they were left out on request; `gone`: the records of rows a person deleted. */
export function recordRows(made, off = false, gone = {}) {
  if (off) return { off: true, rows: {} };
  return { rows: { ...gone, ...Object.fromEntries(made.map(({ key, gen }) => [key, { pos: gen.pos.slice(), patD: gen.patD.slice(), body: gen.body, ...Object.fromEntries(FIELDS.map((k) => [k, String(gen[k])])) }])) } };
}

/**
 * Fit the rows a design just generated to what a person did to the ones before: rows [{ key, f }] in, { rows, said: [string], gone } out.
 * `locked(f)` says a row may not be touched: it stays exactly as it is.
 */
export function keepRows(P, rows, old, rec, locked = () => false) {
  const out = [], said = [], gone = {};
  for (const { key, f: gen } of rows) {
    const o = old.find((x) => x.key === key), was = rec && rec.rows && rec.rows[key];
    if (!o) { if (was) { said.push(`the ${key} row of vents stays out, as you left it`); gone[key] = was; continue; } out.push({ key, gen, f: gen }); continue; }
    if (o.f.type !== 'slot' || locked(o.f)) { out.push({ key, gen: { ...gen, id: o.f.id }, f: o.f }); said.push(`"${o.f.name}" stays as it is${locked(o.f) ? ' (locked)' : ''}`); continue; }
    const f = { ...gen, id: o.f.id, name: o.f.name, suppressed: !!o.f.suppressed }, did = [], g0 = { ...gen, id: o.f.id };
    const diff = (k) => (was ? String(o.f[k]) !== was[k] : k === 'width' && String(o.f[k]) !== GENERATED_WIDTH);
    for (const k of FIELDS) if (diff(k) && String(o.f[k]) !== String(gen[k])) { f[k] = o.f[k]; did.push(`${LABEL[k]} ${o.f[k]}${k === 'patN' ? '' : ' mm'}`); }
    for (const k of OTHER) if (k in o.f && JSON.stringify(o.f[k]) !== JSON.stringify(gen[k])) { f[k] = o.f[k]; const w = WORDS[k] || 'its pattern'; if (!did.includes(w)) did.push(w); }
    if (was && was.body && o.f.body !== was.body) { f.body = o.f.body; did.push(`the body ${o.f.body}`); }
    if (was) {
      if (o.f.patD.some((v, i) => i && String(v) !== String(was.patD[i]))) f.patD = o.f.patD.slice();
      if (String(o.f.patD[0]) !== was.patD[0]) { f.patD = o.f.patD.slice(); did.push(`spacing ${o.f.patD[0]} mm`); }
      // the row is centred where the new one is centred, moved by what it was moved by
      const val = (e) => fieldValue(P, e, 0), mid = (r) => val(r.pos[0]) + val(r.patD[0]) * (Math.round(val(r.patN)) - 1) / 2, moved = [mid(o.f) - mid({ ...o.f, ...was, pos: was.pos, patD: was.patD }), 0, val(o.f.pos[2]) - val(was.pos[2])];
      const recount = f.patN !== gen.patN || f.patD !== gen.patD, same = was.patN === String(o.f.patN) && was.patD[0] === String(o.f.patD[0]);
      if (Math.abs(moved[0]) > 0.005 && same || Math.abs(moved[2]) > 0.005) did.push('its place');
      if (recount || Math.abs(moved[0]) > 0.005 || Math.abs(moved[2]) > 0.005) f.pos = [r2(mid(gen) + moved[0] - val(f.patD[0]) * (Math.round(val(f.patN)) - 1) / 2), gen.pos[1], r2(val(gen.pos[2]) + moved[2])];
    }
    out.push({ key, gen: g0, f });
    if (did.length) said.push(`"${f.name}" keeps ${did.join(', ')}`);
  }
  return { rows: out, said, gone };
}
