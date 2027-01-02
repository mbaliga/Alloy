// What is within a walk: times along the footways and streets to the nearest place of each kind.
import { hyp, centroid, Grid, nearest } from './geo.js';
import { heap } from './sim.js';
import { living, EMPTY } from './people.js';

export const WALK = 1.33; // m/s, about 4.8 km/h
const PART = 300; // metres of ways that make a part worth keeping
export function walkGraph(view) {
  const id = new Map(), P = [], E = []; const node = (k, p) => { let i = id.get(k); if (i === undefined) { id.set(k, i = P.length); P.push(p); E.push([]); } return i; };
  const lines = []; const add = (nodes, pts) => { for (let i = 1; i < pts.length; i++) { const a = node(nodes[i - 1], pts[i - 1]), b = node(nodes[i], pts[i]), d = hyp(pts[i - 1], pts[i]); E[a].push(b, d); E[b].push(a, d); lines.push([a, b]); } };
  for (const r of view.roads) if (r.cls !== 'motorway' && !r.nowalk) add(r.nodes, r.pts); for (const w of view.walks) add(w.nodes, w.pts);
  // every part of some size, so that both sides of a road nobody can cross count, and a stray path still does not swallow a school
  const comp = new Int32Array(P.length).fill(-1); const size = []; let k = 0;
  for (let i = 0; i < P.length; i++) if (comp[i] < 0) { const st = [i]; comp[i] = k; let m = 0; while (st.length) { const a = st.pop(); for (let e = 0; e < E[a].length; e += 2) { m += E[a][e + 1] / 2; if (comp[E[a][e]] < 0) { comp[E[a][e]] = k; st.push(E[a][e]); } } } size[k++] = m; }
  const big = Math.max(...size, 0), kept = size.map((m) => m >= PART || m === big);
  const grid = new Grid(80); lines.forEach(([a, b], i) => { if (kept[comp[a]]) grid.add(i, [Math.min(P[a][0], P[b][0]), Math.min(P[a][1], P[b][1]), Math.max(P[a][0], P[b][0]), Math.max(P[a][1], P[b][1])]); });
  return { P, E, lines, grid };
}
/** Nearest way to a point: { a, b, da, db, d }. */
function snap(g, x, y, max = 160) { let best = null; for (const r of [60, max]) { for (const i of g.grid.near(x, y, r)) { const [a, b] = g.lines[i], q = nearest([g.P[a], g.P[b]], x, y); if (q.d <= max && (!best || q.d < best.d)) best = { a, b, da: q.s, db: hyp(g.P[a], g.P[b]) - q.s, d: q.d }; } if (best && best.d <= r) break; } return best; }
/** Walking seconds from every point of the graph to the nearest of these places. */
export function walkTimes(g, places) {
  const T = new Float64Array(g.P.length).fill(Infinity), H = heap(); const seed = (i, d) => { if (d / WALK < T[i]) { T[i] = d / WALK; H.push(T[i], i); } };
  for (const p of places) { const pts = p.ring ? p.ring.filter((_, i, a) => a.length < 12 || i % Math.ceil(a.length / 12) === 0) : [[p.x, p.y]]; for (const [x, y] of pts) { const s = snap(g, x, y, 120); if (s) { seed(s.a, s.d + s.da); seed(s.b, s.d + s.db); } } }
  while (H.size) { const [t, i] = H.pop(); if (t > T[i]) continue; const e = g.E[i]; for (let k = 0; k < e.length; k += 2) { const q = t + e[k + 1] / WALK; if (q < T[e[k]]) { T[e[k]] = q; H.push(q, e[k]); } } }
  return T;
}
/** For each kind of place: the share of the people living here who are within 5, 10 and 15 minutes' walk, and each building's time. */
export function walkReport(view, facts = []) {
  const g = walkGraph(view), homes = [];
  for (const b of view.buildings) { if (EMPTY.has(b.use)) continue; const c = centroid(b.ring), s = snap(g, c[0], c[1]); homes.push({ id: b.id, s, w: living(b).people }); }
  for (const [p, f] of facts) if (f.homes || f.jobs) { const s = snap(g, f.x, f.y); homes.push({ id: p.id, s, w: f.people }); }
  const kinds = {};
  for (const kind of ['transit', 'food', 'school', 'health', 'park']) {
    const at = view.places.filter((p) => p.kind === kind), T = walkTimes(g, at), time = new Map(); let n5 = 0, n10 = 0, n15 = 0, n = 0;
    for (const h of homes) { const t = h.s ? Math.min(T[h.s.a] + h.s.da / WALK, T[h.s.b] + h.s.db / WALK) + h.s.d / WALK : Infinity; time.set(h.id, t); n += h.w; if (t <= 300) n5 += h.w; if (t <= 600) n10 += h.w; if (t <= 900) n15 += h.w; }
    kinds[kind] = { places: at.length, share5: n ? n5 / n : 0, share10: n ? n10 / n : 0, share15: n ? n15 / n : 0, time, T };
  }
  return { graph: g, kinds, buildings: homes.length, people: homes.reduce((a, h) => a + h.w, 0) };
}
