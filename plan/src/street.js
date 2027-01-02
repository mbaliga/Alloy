// A named street is many pieces, and the map draws each one whichever way its mapper went. Here they are put in line, so that "one way" or
// "a lane more" means the same way along the whole street.
import { hyp, nearest, cumLength, along, bounds } from './geo.js';
import { CLASSES } from './osm.js';

const GAP = 60, LINE = 450, KEYS = new WeakMap(), TWINS = new WeakMap(); // metres between two pieces that are still one street: a roundabout or a wide junction in between, or the other side of a divided road. A block may be missing where the two point at each other
/** Which street each piece belongs to, as a Map of id to key: the pieces of one name that hang together. Two streets a district apart may share a name. */
export function streetKeys(roads) {
  let out = KEYS.get(roads); if (out) return out; KEYS.set(roads, (out = new Map())); const by = new Map(); for (const r of roads) if (!r.ring) { const k = r.name || r.id, l = by.get(k); if (l) l.push(r); else by.set(k, [r]); }
  const ends = (r) => [[r.pts[0], r.pts[1]], [r.pts[r.pts.length - 1], r.pts[r.pts.length - 2]]], at = ([p, q], [s]) => { const d = hyp(p, s), l = hyp(p, q) || 1; return ((p[0] - q[0]) * (s[0] - p[0]) + (p[1] - q[1]) * (s[1] - p[1])) / (d * l || 1) > 0.94; }; // looks along its street at the other end
  const touch = (a, b) => ends(a).some(([p]) => nearest(b.pts, ...p).d < GAP) || ends(b).some(([p]) => nearest(a.pts, ...p).d < GAP) || (!!a.name && ends(a).some((e) => ends(b).some((o) => hyp(e[0], o[0]) < LINE && at(e, o) && at(o, e))));
  for (const [k, l] of by) { const left = [...l]; for (let n = 0; left.length; n++) { const part = [left.shift()]; for (let i = 0; i < part.length; i++) for (let j = left.length - 1; j >= 0; j--) if (touch(part[i], left[j])) part.push(...left.splice(j, 1)); for (const r of part) out.set(r.id, n ? `${k}~${part.map((q) => q.id).sort()[0]}` : k); } }
  return out;
}
/** All pieces of the street a piece is on. */
export const piecesOf = (roads, id) => { const K = streetKeys(roads), k = K.get(id); return k == null ? roads.filter((r) => r.id === id) : roads.filter((r) => K.get(r.id) === k); };
/** A name no street here has yet: "New street", then "New street 2". */
export function freshName(roads, name = 'New street') { const on = new Set(roads.map((r) => r.name)); let t = name; for (let i = 2; on.has(t); i++) t = `${name} ${i}`; return t; }

/**
 * A divided road is drawn as two one-way lines side by side, one for each direction. To whoever speaks of it that is one street. This finds
 * the halves on the map as it came: id to { of: the ids of the other side, the longest run beside it first, many: true where more than two
 * lines run abreast }. An option that turns one side round leaves it a half, so what a plan does to the lanes does not count here.
 */
export function twins(roads) {
  let out = TWINS.get(roads); if (out) return out; TWINS.set(roads, (out = new Map())); const by = new Map();
  for (const r of roads) { if (r.b !== 0 || !(r.f > 0) || r.round || r.ring || r.slip || r.pts.length < 2 || (!r.name && CLASSES[r.cls].rank < 4)) continue; const k = r.name || `?${r.cls}`, e = { r, c: cumLength(r.pts), b: bounds(r.pts), near: new Map(), n: 0, with: 0, many: 0 }, l = by.get(k); if (l) l.push(e); else by.set(k, [e]); }
  for (const l of by.values()) for (const e of l) {
    const far = e.r.name ? 45 : 30, L = e.c[e.c.length - 1], close = l.filter((q) => q !== e && q.b[0] < e.b[2] + far && q.b[2] > e.b[0] - far && q.b[1] < e.b[3] + far && q.b[3] > e.b[1] - far); if (!close.length) continue;
    for (let s = Math.min(5, L / 2); s < L; s += 10) { e.n++; const p = along(e.r.pts, e.c, s); let k = 0; for (const q of close) { const h = nearest(q.r.pts, p.x, p.y), dx = h.x - p.x, dy = h.y - p.y; if (h.d > far || Math.abs(dx * p.ux + dy * p.uy) > 12) continue; const o = along(q.r.pts, q.c, h.s); if (o.ux * p.ux + o.uy * p.uy < -0.7) { k++; e.near.set(q.r.id, (e.near.get(q.r.id) || 0) + 1); } } if (k) e.with++; if (k > 1) e.many++; }
  }
  const all = [...by.values()].flat(), half = (e) => { if (!out.has(e.r.id)) out.set(e.r.id, { of: [...e.near].sort((a, b) => b[1] - a[1]).map(([id]) => id), ...(e.many > e.n / 2 ? { many: true } : {}) }); };
  for (const e of all) if (e.n && e.with >= e.n / 2) { half(e); const o = all.find((q) => q.r.id === out.get(e.r.id).of[0]); if (!o.near.size) o.near.set(e.r.id, 1); half(o); } return out;
}
/** The other side of a divided road among these pieces, or null: one side by itself is a street like any other. */
export const mateOf = (r, pieces) => { for (const id of r.half?.of || []) { const q = pieces.find((x) => x.id === id); if (q) return q; } return null; };
/** Which way all of a street goes, seen along its first piece: 1, -1, or 0 when it goes both ways, on one line or on the two of a divided road. */
export function goesOne(pieces) { const s = inLine(pieces), w = new Set(pieces.flatMap((r) => (r.f && r.b ? [1, -1] : [s.get(r.id) * (r.f ? 1 : -1)]))); return w.size === 1 ? [...w][0] : 0; }

const dir = (r, i) => { const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(r.pts.length - 1, i + 1)], l = hyp(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
/** For each piece: 1 where it is drawn the same way along the street as the first one, -1 where it is drawn against it. */
export function inLine(pieces) {
  const sign = new Map(), at = new Map(); if (!pieces.length) return sign; for (const r of pieces) r.nodes.forEach((n, i) => { const l = at.get(n); if (l) l.push([r, i]); else at.set(n, [[r, i]]); });
  const end = (r, i) => (i === 0 ? -1 : i === r.nodes.length - 1 ? 1 : 0), dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const spread = (r0, s0) => { const part = [r0], st = [r0]; sign.set(r0.id, s0); while (st.length) { const r = st.pop(), s = sign.get(r.id); r.nodes.forEach((n, i) => { for (const [q, k] of at.get(n)) { if (sign.has(q.id)) continue; const a = end(r, i), b = end(q, k), d = dot(dir(r, i), dir(q, k)); sign.set(q.id, s * (r.half?.of.includes(q.id) ? -1 : a && b ? -a * b : d < 0 ? -1 : 1)); part.push(q); st.push(q); } }); } return part; };
  const run = (part) => part.reduce((v, r) => { const a = r.pts[0], b = r.pts[r.pts.length - 1], s = sign.get(r.id); return [v[0] + s * (b[0] - a[0]), v[1] + s * (b[1] - a[1])]; }, [0, 0]), first = spread(pieces[0], 1), way = run(first);
  for (const r of pieces) if (!sign.has(r.id)) { const part = spread(r, 1); if (dot(run(part), way) < 0) for (const q of part) sign.set(q.id, -sign.get(q.id)); } // a part that does not touch the rest goes the same way overall
  return sign;
}
/** Which way the whole street runs, as [x, y], the way its first piece is drawn. */
export function headingOf(pieces) { const s = inLine(pieces); return pieces.reduce((v, r) => { const a = r.pts[0], b = r.pts[r.pts.length - 1], k = s.get(r.id); return [v[0] + k * (b[0] - a[0]), v[1] + k * (b[1] - a[1])]; }, [0, 0]); }
/** Only what is not so already, or all of it when everything is. */
const changing = (pieces, list) => { const l = list.filter(([, set], i) => pieces[i].f !== set.f || pieces[i].b !== set.b); return steps(l.length ? l : list); };
const steps = (list) => { const by = new Map(); for (const [id, set] of list) { const k = JSON.stringify(set), e = by.get(k); if (e) e.ids.push(id); else by.set(k, { op: 'set_street', ids: [id], set }); } return [...by.values()]; };
/** Every piece one-way, on all the lanes it has: `along` true for the way the first piece is drawn, false for the other. On a divided road that turns one side round. */
export function oneWay(pieces, along = true) { const s = inLine(pieces), all = pieces.map((r) => { const k = r.shared ? 1 : Math.max(1, Math.min(6, r.f + r.b)); return [r.id, (s.get(r.id) > 0) === along ? { f: k, b: 0 } : { f: 0, b: k }]; }); return changing(pieces, all); }
/** Both ways again: the lanes a piece had before it was made one-way in this plan, else what it has shared out. The sides of a divided road each go their own way again. */
export function twoWay(pieces) { const s = inLine(pieces); return changing(pieces, pieces.map((r) => { if (mateOf(r, pieces)) return [r.id, { f: r.f + r.b, b: 0 }]; if (r.two && !(r.f && r.b)) return [r.id, { f: r.two[0], b: r.two[1] }]; const k = r.f + r.b, up = Math.max(1, Math.ceil(k / 2)), down = Math.max(1, Math.floor(k / 2)); return [r.id, s.get(r.id) > 0 ? { f: up, b: down } : { f: down, b: up }]; })); }
const ACROSS = { foot: [1.5, 0, 12], cycle: [0, 0, 5], park: [0, 0, 6], laneW: [3, 2.2, 5] }; // what a width is where the map does not say, and the least and most that set_street takes
/** `by` metres more (or less) of one thing on every piece, each from its own width. Pieces at the end of what is possible stay there; with none left that can change, the step that says why. */
export function widerBy(pieces, k, by) {
  const [usual, lo, hi] = ACROSS[k], all = pieces.map((r) => { const own = r[k] ?? usual, v = Math.round((own + by) * 100) / 100; return [r.id, { [k]: lo ? v : Math.max(0, v) }, own]; }), able = all.filter(([, s, own]) => s[k] >= lo && s[k] <= hi && s[k] !== own); return steps(able.length ? able : all.filter(([, s, own]) => s[k] !== own).slice(0, 1));
}
/** `by` lanes more (or fewer) on every piece, on the side that is `k` ('f' or 'b') of the first. Each keeps its own count; pieces that differ from the first in having that side at all are left as they are. Of a divided road it is the side that goes that way. */
export function moreLanes(pieces, k, by) {
  const s = inLine(pieces), r0 = pieces[0], none = r0[k] === 0 && !mateOf(r0, pieces), out = [];
  for (const r of pieces) {
    if (!r.b && mateOf(r, pieces)) { if ((s.get(r.id) > 0) !== (k === 'f')) continue; const v = r.f + by; if (v < 1 || v > 6) { if (!out.length) return [{ op: 'set_street', ids: [r.id], set: { f: v } }]; continue; } out.push([r.id, { f: v }]); continue; }
    const q = s.get(r.id) > 0 ? k : k === 'f' ? 'b' : 'f', v = r[q] + by; if ((r[q] === 0) !== none || v < 0 || v > 6 || v + r[q === 'f' ? 'b' : 'f'] < 1) { if (r === r0) return [{ op: 'set_street', ids: [r.id], set: { [q]: v } }]; continue; } out.push([r.id, { [q]: v }]); } return steps(out); // the first alone when it cannot change, so that the reason is said
}
