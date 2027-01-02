// Cuts a map to the outline that was drawn. The hard part is the streets: Plan sends through traffic in wherever a street is cut, so
// each cut has to be a place where traffic really comes in. A street that runs along the outline, or dips over it and back, must not be
// chopped into a dozen false entrances. So the streets are cut a little outside the outline, a short dip is kept whole, and a stub
// between a junction and its cut is long enough to queue on.
import { cumLength, along, slice, nearest, inRing, bounds, centroid, area, cross, hyp, Grid } from '../geo.js';
import { besideTold } from '../osm.js';

export const EDGE = { over: 25, dip: 150, stub: 45, margin: 90 }; // metres: kept beyond the outline, a dip that stays whole, the least length to a cut, how much more map to ask for

const shut = (r) => [...r, r[0]];
/** Where along a line it is within `over` of the ring, as [from, to] in metres, with short dips outside filled in. */
export function stays(pts, ring, over = EDGE.over, dip = EDGE.dip) {
  const edge = shut(ring), c = cumLength(pts), L = c[c.length - 1], at = (s) => { const q = along(pts, c, s); return inRing([q.x, q.y], ring) || nearest(edge, q.x, q.y).d <= over; };
  const step = Math.max(2, Math.min(12, L / 2)), n = Math.max(1, Math.ceil(L / step)), out = []; let was = at(0), from = was ? 0 : -1, s0 = 0;
  for (let i = 1; i <= n; i++) { const s = (L * i) / n, now = at(s); if (now !== was) { let a = s0, b = s; for (let k = 0; k < 9; k++) { const m = (a + b) / 2; if (at(m) === was) a = m; else b = m; } const x = (a + b) / 2; if (now) from = x; else { out.push([from, x]); from = -1; } was = now; } s0 = s; }
  if (from >= 0) out.push([from, L]); const o = []; for (const r of out) { if (o.length && r[0] - o[o.length - 1][1] < dip) o[o.length - 1][1] = r[1]; else o.push([...r]); } return o.filter((r) => r[1] - r[0] > 1);
}
const within = (p, ring, edge, over) => inRing(p, ring) || nearest(edge, p[0], p[1]).d <= over;
function touches(a, ring) { if (a.some((p) => inRing(p, ring)) || ring.some((p) => inRing(p, a))) return true; for (let i = 0; i < a.length; i++) for (let k = 0; k < ring.length; k++) if (cross(a[i], a[(i + 1) % a.length], ring[k], ring[(k + 1) % ring.length])) return true; return false; }
/** Do two boxes meet, with room to spare? */
const meet = (a, b, m) => a[0] <= b[2] + m && a[2] >= b[0] - m && a[1] <= b[3] + m && a[3] >= b[1] - m;

/** `base` is a map read by readOsm() for a box that holds the outline with EDGE.margin to spare; `outline` is in its metres. */
export function cutTo(base, outline) {
  const ring = area(outline) < 0 ? [...outline].reverse() : outline, edge = shut(ring), R = bounds(ring), use = new Map(); for (const r of base.roads) for (const n of new Set(r.nodes)) use.set(n, (use.get(n) || 0) + 1);
  // 1. which stretch of each street stays
  const parts = []; for (const r of base.roads) { if (!meet(bounds(r.pts), R, EDGE.over)) continue; const c = cumLength(r.pts); for (const [a, b] of stays(r.pts, ring)) parts.push({ r, c, a, b, L: c[c.length - 1] }); }
  // 2. a cut close after a junction moves outward, as far as the street goes on and up to the next junction
  const seen = new Map(); for (const p of parts) p.r.nodes.forEach((n, i) => { if (p.c[i] >= p.a - 0.01 && p.c[i] <= p.b + 0.01) { const l = seen.get(n); if (l) l.push(p); else seen.set(n, [p]); } });
  const joins = (n) => (seen.get(n)?.length || 0) > 1;
  for (const p of parts) for (const end of [0, 1]) {
    const s = end ? p.b : p.a, out = end ? p.L - p.b : p.a; if (out < 0.5) continue; let d = Infinity, room = out; p.r.nodes.forEach((n, i) => { const q = p.c[i], inn = end ? s - q : q - s; if (inn >= -0.01 && inn < d && joins(n)) d = inn; if (inn < -0.01 && use.get(n) > 1) room = Math.min(room, -inn - 1); });
    if (d < EDGE.stub && room > 0) { const m = Math.min(room, EDGE.stub - d); if (end) p.b += m; else p.a -= m; }
  }
  // 3. the pieces, with their own points; a street that ends at a point where the map goes on is cut there too
  const count = new Map(), roads = parts.map((p) => {
    const { r, c, a, b, L } = p, k = count.get(r.id) || 0; count.set(r.id, k + 1); const whole = a < 0.5 && b > L - 0.5; if (whole) return { ...r, nodes: [...r.nodes], pts: [...r.pts] };
    const nodes = [], pts = []; r.pts.forEach((q, i) => { if (c[i] > a + 0.5 && c[i] < b - 0.5) { nodes.push(r.nodes[i]); pts.push(q); } }); const { edge0, edge1, ...rest } = r, tip = (s, e) => { const q = along(r.pts, c, s); return [`c${e}:${k}:${r.id}`, [Math.round(q.x * 100) / 100, Math.round(q.y * 100) / 100]]; };
    const c0 = a >= 0.5, c1 = b <= L - 0.5; if (c0) { const [n, q] = tip(a, 0); nodes.unshift(n); pts.unshift(q); } else { nodes.unshift(r.nodes[0]); pts.unshift(r.pts[0]); } if (c1) { const [n, q] = tip(b, 1); nodes.push(n); pts.push(q); } else { nodes.push(r.nodes[r.nodes.length - 1]); pts.push(r.pts[r.pts.length - 1]); }
    return { ...rest, id: k ? `${r.id}.c${k}` : r.id, nodes, pts, ...(c0 || edge0 ? { edge0: true } : {}), ...(c1 || edge1 ? { edge1: true } : {}) };
  });
  const left = new Map(); for (const r of roads) for (const n of r.nodes) left.set(n, (left.get(n) || 0) + 1); // a street's end where others went on
  for (const r of roads) { const e = r.nodes.length - 1; for (const [i, k] of [[0, 'edge0'], [e, 'edge1']]) if (!r[k] && left.get(r.nodes[i]) === 1 && use.get(r.nodes[i]) > 1 && nearest(edge, r.pts[i][0], r.pts[i][1]).d < EDGE.over + EDGE.stub + 5) r[k] = true; }
  const keep = joined(roads);
  // 4. everything else
  const lines = (list, f) => list.flatMap((w) => { if (!meet(bounds(w.pts), R, EDGE.over)) return []; const c = cumLength(w.pts), L = c[c.length - 1]; return stays(w.pts, ring).map(([a, b]) => (a < 0.5 && b > L - 0.5 ? w : f(w, a, b))); });
  const walks = lines(base.walks, (w, a, b) => { const c = cumLength(w.pts), ids = [], pts = slice(w.pts, a, b); ids.push(`${w.nodes[0]}~${a.toFixed(0)}`); w.nodes.forEach((n, i) => { if (i && i < w.nodes.length - 1 && c[i] > a + 0.01 && c[i] < b - 0.01) ids.push(n); }); ids.push(`${w.nodes[w.nodes.length - 1]}~~${b.toFixed(0)}`); if (a < 0.5) ids[0] = w.nodes[0]; if (b > c[c.length - 1] - 0.5) ids[ids.length - 1] = w.nodes[w.nodes.length - 1]; return ids.length === pts.length ? { ...w, nodes: ids, pts } : w; });
  const rails = lines(base.rails, (w, a, b) => ({ ...w, pts: slice(w.pts, a, b) })), buildings = base.buildings.filter((b) => inRing(centroid(b.ring), ring)), places = base.places.filter((p) => (p.ring ? touches(p.ring, ring) : within([p.x, p.y], ring, edge, EDGE.over)));
  const areas = base.areas.flatMap((a) => { const q = a.ring || a.line; if (!meet(bounds(q), R, 0)) return []; if (a.ring) return touches(a.ring, ring) ? [a] : []; return stays(a.line, ring).map(([s, e]) => ({ ...a, line: slice(a.line, s, e) })); });
  const km = keep.reduce((s, r) => s + cumLength(r.pts).at(-1), 0) / 1000, share = (k) => { let a = 0, b = 0; for (const r of keep) { const l = cumLength(r.pts).at(-1); b += l; if (k(r)) a += l; } return b ? a / b : 0; };
  const on = new Set(keep.flatMap((r) => r.nodes)), [blocks, minis] = [base.blocks, base.minis].map((l) => (l || []).filter((n) => on.has(n))); return { ...base, roads: keep, blocks, minis, walks, rails, buildings, places, areas, outline: ring.map((p) => p.map((v) => Math.round(v * 10) / 10)), box: [R[0] - 40, R[1] - 40, R[2] + 40, R[3] + 40].map((v) => Math.round(v * 10) / 10), quality: { ...base.quality, roadKm: km, buildings: buildings.length, lanes: share((r) => !r.gl), speed: share((r) => !r.gs), beside: share(besideTold), blocks: blocks.length, minis: minis.length, height: buildings.length ? buildings.filter((b) => !b.gh).length / buildings.length : 0 } };
}
/** Scraps cut off from the rest at a corner of the outline are left out: a street with nothing to join tells nobody anything. */
function joined(roads) {
  const up = new Map(), find = (n) => { let r = n; while (up.get(r) !== r) r = up.get(r); while (up.get(n) !== r) { const q = up.get(n); up.set(n, r); n = q; } return r; }; for (const r of roads) for (const n of r.nodes) if (!up.has(n)) up.set(n, n); for (const r of roads) for (const n of r.nodes) up.set(find(n), find(r.nodes[0]));
  const size = new Map(), len = (r) => { let s = 0; for (let i = 1; i < r.pts.length; i++) s += hyp(r.pts[i - 1], r.pts[i]); return s; }; for (const r of roads) { const k = find(r.nodes[0]); size.set(k, (size.get(k) || 0) + len(r)); } const top = Math.max(0, ...size.values()); return roads.filter((r) => { const s = size.get(find(r.nodes[0])); return s === top || s > Math.max(400, top * 0.02); });
}
