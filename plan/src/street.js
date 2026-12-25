// A named street is many pieces, and the map draws each one whichever way its mapper went. Here they are put in line, so that "one way" or
// "a lane more" means the same way along the whole street.
import { hyp } from './geo.js';

const dir = (r, i) => { const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(r.pts.length - 1, i + 1)], l = hyp(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
/** For each piece: 1 where it is drawn the same way along the street as the first one, -1 where it is drawn against it. */
export function inLine(pieces) {
  const sign = new Map(), at = new Map(); if (!pieces.length) return sign; for (const r of pieces) r.nodes.forEach((n, i) => { const l = at.get(n); if (l) l.push([r, i]); else at.set(n, [[r, i]]); });
  const end = (r, i) => (i === 0 ? -1 : i === r.nodes.length - 1 ? 1 : 0), dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const spread = (r0, s0) => { const part = [r0], st = [r0]; sign.set(r0.id, s0); while (st.length) { const r = st.pop(), s = sign.get(r.id); r.nodes.forEach((n, i) => { for (const [q, k] of at.get(n)) { if (sign.has(q.id)) continue; const a = end(r, i), b = end(q, k), d = dot(dir(r, i), dir(q, k)); sign.set(q.id, s * (a && b ? -a * b : d < 0 ? -1 : 1)); part.push(q); st.push(q); } }); } return part; };
  const run = (part) => part.reduce((v, r) => { const a = r.pts[0], b = r.pts[r.pts.length - 1], s = sign.get(r.id); return [v[0] + s * (b[0] - a[0]), v[1] + s * (b[1] - a[1])]; }, [0, 0]), first = spread(pieces[0], 1), way = run(first);
  for (const r of pieces) if (!sign.has(r.id)) { const part = spread(r, 1); if (dot(run(part), way) < 0) for (const q of part) sign.set(q.id, -sign.get(q.id)); } // a part that does not touch the rest goes the same way overall
  return sign;
}
const steps = (list) => { const by = new Map(); for (const [id, set] of list) { const k = JSON.stringify(set), e = by.get(k); if (e) e.ids.push(id); else by.set(k, { op: 'set_street', ids: [id], set }); } return [...by.values()]; };
/** Every piece one-way: `along` true for the way the first piece is drawn, false for the other. */
export function oneWay(pieces, along = true) { const s = inLine(pieces); return steps(pieces.map((r) => { const k = Math.max(1, r.f, r.b); return [r.id, (s.get(r.id) > 0) === along ? { f: k, b: 0 } : { f: 0, b: k }]; })); }
/** Both ways again: the lanes a piece had before it was made one-way in this plan, else what it has shared out. */
export function twoWay(pieces) { const s = inLine(pieces); return steps(pieces.map((r) => { if (r.two && !(r.f && r.b)) return [r.id, { f: r.two[0], b: r.two[1] }]; const k = r.f + r.b, up = Math.max(1, Math.ceil(k / 2)), down = Math.max(1, Math.floor(k / 2)); return [r.id, s.get(r.id) > 0 ? { f: up, b: down } : { f: down, b: up }]; })); }
/** `by` lanes more (or fewer) on every piece, on the side that is `k` ('f' or 'b') of the first. Each keeps its own count; pieces that differ from the first in having that side at all are left as they are. */
export function moreLanes(pieces, k, by) {
  const s = inLine(pieces), r0 = pieces[0], out = [];
  for (const r of pieces) { const q = s.get(r.id) > 0 ? k : k === 'f' ? 'b' : 'f', v = r[q] + by; if ((r[q] === 0) !== (r0[k] === 0) || v < 0 || v > 6 || v + r[q === 'f' ? 'b' : 'f'] < 1) { if (r === r0) return [{ op: 'set_street', ids: [r.id], set: { [q]: v } }]; continue; } out.push([r.id, { [q]: v }]); } return steps(out); // the first alone when it cannot change, so that the reason is said
}
