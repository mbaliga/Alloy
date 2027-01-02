// Bollards and gates: corners in the middle of a street that cars cannot pass, kept in view.blocks. network.js cuts a street in two at such a
// corner while exactly two ends meet there. So whatever joins the street there, or takes the corner away, first moves the block along its arm.
import { hyp, cumLength, along, nearest } from './geo.js';

const OFF = 4, CLEAR = 8, ROOM = 6; // metres: a block stands this far from what it had to make way for, and this far from a junction; the shortest stretch that takes one
const usesOf = (roads) => { const U = new Map(); for (const r of roads) r.nodes.forEach((n, i) => U.set(n, (U.get(n) || 0) + (i && i < r.nodes.length - 1 ? 2 : 1))); return U; };
/** The blocks on these streets. */
export const blocksOn = (view, ids) => (view.blocks || []).filter((n) => (view.source || view.roads).some((r) => ids.includes(r.id) && r.nodes.includes(n)));
/** The same street with one more corner, s metres along it. */
function withCorner(r, s, id) { const c = cumLength(r.pts), k = Math.min(r.pts.length - 2, Math.max(0, c.findLastIndex((v) => v <= s))), p = along(r.pts, c, s); return { ...r, _c: undefined, nodes: [...r.nodes.slice(0, k + 1), id, ...r.nodes.slice(k + 1)], pts: [...r.pts.slice(0, k + 1), [p.x, p.y], ...r.pts.slice(k + 1)] }; }
/** Puts a block s metres along a street; the street as it was drawn (view.source) gets the corner too. */
function put(v, r, s, id) { const q = withCorner(r, s, id), p = q.pts[q.nodes.indexOf(id)]; v.roads = v.roads.map((x) => (x === r ? q : x)); if (v.source) v.source = v.source.map((x) => { if (x === r) return q; const h = x.id === r.id && nearest(x.pts, ...p); return h && h.d < 0.05 ? withCorner(x, h.s, id) : x; }); v.blocks = [...v.blocks, id]; }
/** How far it is along a street, from metre s on, to the next corner where it ends, meets another or is blocked. d: 1 or -1. */
function reach(r, s, d, U, blocks) { const c = cumLength(r.pts), last = c.length - 1; for (let i = d > 0 ? 0 : last; i >= 0 && i <= last; i += d) if ((c[i] - s) * d > 0.01 && (i === 0 || i === last || U.get(r.nodes[i]) > 2 || blocks.has(r.nodes[i]))) return Math.abs(c[i] - s); return 0; }
/** The two ways on from a corner: [street, its place there, 1 or -1]. */
const arms = (roads, n) => roads.flatMap((r) => r.nodes.flatMap((m, i) => (m === n ? [-1, 1].filter((d) => r.nodes[i + d] !== undefined).map((d) => [r, i, d]) : [])));

/** Something is about to join the street at a block: it stays between the two old arms, a little way along the shorter one. */
export function makeWay(v, n) {
  const U = usesOf(v.roads), blocks = new Set(v.blocks), l = arms(v.roads, n).map(([r, i, d]) => { const s = cumLength(r.pts)[i]; return { r, s, d, far: reach(r, s, d, U, blocks) }; }).sort((a, b) => a.far - b.far); v.blocks = v.blocks.filter((m) => m !== n); if (l.length < 2) return;
  const a = l[0]; put(v, a.r, a.s + a.d * Math.min(OFF, a.far / 2), `${n}~b`);
}
/** A roundabout takes in all that is inside a circle. What the blocks there kept apart from the junction in the middle stays so: each street that leaves the circle from behind one gets a block of its own there. inner: the corners of that junction. */
export function pushOut(v, C, R, inner) {
  const inside = (p) => hyp(p, C) < R, roads = v.roads.filter((r) => !r.bridge && !r.tunnel && !r.closed), mid = new Set(inner), all = new Set(v.blocks), within = new Set(), outs = new Map();
  for (const r of roads) r.nodes.forEach((n, i) => { if (all.has(n) && inside(r.pts[i])) within.add(n); }); if (!within.size) return;
  for (const n of within) for (const a of arms(roads, n)) { // all that can be driven to inside the circle on one side of it
    const out = [], seen = new Set(), todo = [a]; let middle = false; while (todo.length) { const [r, i, d] = todo.pop(), m = r.nodes[i + d]; if (!inside(r.pts[i + d])) out.push([r, i, d]); else if (mid.has(m)) middle = true; else if (!seen.has(m) && !all.has(m)) { seen.add(m); todo.push(...arms(roads, m)); } }
    if (!middle) for (const q of out) outs.set(`${q[0].nodes[q[1]]} ${q[0].nodes[q[1] + q[2]]}`, [...q, n]);
  }
  v.blocks = v.blocks.filter((n) => !within.has(n)); const U = usesOf(roads), ids = new Map();
  for (const [r, i, d, n] of outs.values()) {
    const now = v.roads.find((q) => q.id === r.id && q.nodes.includes(r.nodes[i]) && q.nodes.includes(r.nodes[i + d])), s = cumLength(now.pts)[now.nodes.indexOf(r.nodes[i])] + d * edge(r.pts[i], r.pts[i + d], C, R), far = reach(now, s, d, U, new Set(v.blocks)), k = ids.get(n) || 0; ids.set(n, k + 1); if (far) put(v, now, s + d * Math.min(OFF, far / 2), `${n}~b${k || ''}`);
  }
}
/** How far from p, inside a circle, the line to q leaves it. */
function edge(p, q, C, R) { const L = hyp(p, q), ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, x = p[0] - C[0], y = p[1] - C[1], b = x * ux + y * uy; return Math.min(L, -b + Math.sqrt(Math.max(0, b * b + R * R - x * x - y * y))); }

/** Where a new block goes on these streets: in the middle, or as near to `at` as a junction lets it be. Gives { ids: [the piece], x, y }. */
export function spotFor(view, ids, at = null) {
  const src = view.source || view.roads, U = usesOf(src), held = new Set(view.blocks), mine = src.filter((r) => ids.includes(r.id) && !r.ring); if (mine.length && mine.every((r) => r.closed)) throw new Error('That street is closed to cars already.'); if (mine.some((r) => r.half)) throw new Error('Plan cannot put bollards on a divided road. Close it to cars instead.');
  const l = mine.filter((r) => !r.closed).flatMap((r) => { const c = cumLength(r.pts), cuts = r.nodes.map((n, i) => i).filter((i) => i === 0 || i === c.length - 1 || U.get(r.nodes[i]) > 2); return cuts.slice(1).map((b, k) => { const a = cuts[k], s = (c[a] + c[b]) / 2, p = along(r.pts, c, s); return { r, a, b, c, s, x: p.x, y: p.y, len: c[b] - c[a] }; }); }).filter((q) => q.len >= ROOM); if (!l.length) throw new Error('There is no room for bollards there.');
  const sum = l.reduce((s, q) => s + q.len, 0), mid = [l.reduce((s, q) => s + q.x * q.len, 0) / sum, l.reduce((s, q) => s + q.y * q.len, 0) / sum]; for (const q of l) { const h = at && nearest(q.r.pts.slice(q.a, q.b + 1), ...at); q.d = h ? h.d : hyp([q.x, q.y], mid); if (h) q.s = q.c[q.a] + Math.max(Math.min(CLEAR, q.len / 2), Math.min(q.len - Math.min(CLEAR, q.len / 2), h.s)); }
  const q = l.reduce((m, e) => (e.d < m.d - 0.5 || (e.d < m.d + 0.5 && e.len > m.len) ? e : m)); if (q.r.nodes.slice(q.a, q.b + 1).some((n) => held.has(n))) throw new Error('Bollards or a gate stop cars there already.');
  const p = along(q.r.pts, q.c, q.s); return { ids: [q.r.id], x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
}
/** Takes the blocks on some streets out, or puts one where spotFor() said. */
export function setBlock(v, op) {
  if (!op.on) { const gone = new Set(blocksOn(v, op.ids)); v.blocks = v.blocks.filter((n) => !gone.has(n)); return; }
  const r = v.roads.find((q) => q.id === op.ids[0]); if (!r) return; const s = nearest(r.pts, op.x, op.y).s, c = cumLength(r.pts), U = usesOf(v.roads), i = c.findIndex((d, k) => k && k < c.length - 1 && Math.abs(d - s) < 0.5 && U.get(r.nodes[k]) === 2); if (i > 0) { if (!v.blocks.includes(r.nodes[i])) v.blocks = [...v.blocks, r.nodes[i]]; } else put(v, r, s, `${r.id}:b${Math.round(s)}`);
}
