// What a moved part lines up with: the middle of a gap, the edge or middle of another part, an opening above or across. Pure.
// Each returns { by, word, guides } : the corrected move, a few words that say why it caught, and the lines that show it.
import { sub, dot, cross, along } from './geom.js';
import { inLine } from './doc.js';

/** A wall moved sideways by `by` (to its left): in line with a parallel wall, or halfway between its two neighbours. */
export function wallLine(w, by, walls, tol) {
  const C = []; for (const x of walls) if (x.id !== w.id && !x.path?.arc && Math.abs(cross(x.u, w.u)) < 0.01) C.push({ f: dot(sub(x.a, w.a), w.n), word: `in line with ${inLine(x)}`, x });
  const same = C.filter((c) => c.x.lv === w.lv && (c.x.t || 0)), over = (c) => { const s = [dot(sub(c.x.a, w.a), w.u), dot(sub(c.x.b, w.a), w.u)].sort((a, b) => a - b); return Math.min(s[1], w.len) - Math.max(s[0], 0) > 200; }, up = same.filter((c) => c.f > 1 && over(c)).sort((a, b) => a.f - b.f)[0], dn = same.filter((c) => c.f < -1 && over(c)).sort((a, b) => b.f - a.f)[0]; if (up && dn) C.push({ f: (up.f - up.x.t / 2 + dn.f + dn.x.t / 2) / 2, word: 'in the middle', mid: true });
  const hit = C.filter((c) => Math.abs(c.f - by) < tol && Math.abs(c.f) > 1).sort((a, b) => Math.abs(a.f - by) - Math.abs(b.f - by))[0]; if (!hit) return null; const m = along(w.a, w.n, hit.f); return { by: Math.round(hit.f * 100) / 100, word: hit.word, guides: hit.x ? [[along(m, w.u, -1500), along(m, w.u, w.len + 1500)]] : [] };
}
/** An opening whose middle is moved to `at` along its wall. lo and hi: the clear stretch it is in. others: every other opening. */
export function openingLine(o, at, [lo, hi], others, tol) {
  const w = o.host, C = [{ f: w.len / 2, word: 'middle of the wall' }, { f: (lo + hi) / 2, word: 'same on both sides' }]; if (!w.path.arc) for (const x of others) if (x.id !== o.id && !x.host.path.arc && x.host !== w && Math.abs(cross(x.u, w.u)) < 0.01 && Math.abs(dot(sub(x.c, w.a), w.n)) < 15000) C.push({ f: dot(sub(x.c, w.a), w.u), word: `in line with ${inLine(x)}`, x });
  const hit = C.filter((c) => Math.abs(c.f - at) < tol && c.f - o.w / 2 >= lo - 1 && c.f + o.w / 2 <= hi + 1).sort((a, b) => Math.abs(a.f - at) - Math.abs(b.f - at))[0]; return hit ? { at: Math.round(hit.f * 10) / 10, word: hit.word, guides: hit.x ? [[hit.x.c, along(w.a, w.u, hit.f)]] : [] } : null;
}
/** A part moved freely. box and others: [{ id, min, max }]. Edges meet edges, middles meet middles, on each axis by itself. */
export function boxLine(box, by, others, tol) {
  const out = [...by], words = [], guides = []; for (const k of [0, 1]) { let best = null; const mine = [box.min[k], (box.min[k] + box.max[k]) / 2, box.max[k]].map((v) => v + by[k]); for (const o of others) { const T = [o.min[k], (o.min[k] + o.max[k]) / 2, o.max[k]]; mine.forEach((m, i) => T.forEach((t, j) => { if ((i === 1) !== (j === 1)) return; const d = t - m; if (Math.abs(d) < tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, t, o }; })); }
    if (best) { out[k] = Math.round((by[k] + best.d) * 100) / 100; if (best.o.id) words.push(best.o.id); const j = 1 - k, lo = Math.min(best.o.min[j], box.min[j] + by[j]), hi = Math.max(best.o.max[j], box.max[j] + by[j]), p = (v) => (k ? [v, best.t] : [best.t, v]); guides.push([p(lo), p(hi)]); } }
  return words.length || guides.length ? { by: out, word: words.length ? `in line with ${[...new Set(words)].join(' and ')}` : 'in line', guides } : null;
}
