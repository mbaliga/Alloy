// What a plot or a new street would stand on: water, parks and other plots.
import { area, bounds, nearest, inRing, cross, hyp } from './geo.js';

/** Where a level line runs inside a ring, as sorted x values, in and out by turns. */
const cuts = (r, y) => { const o = []; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y)) o.push(((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]); return o.sort((a, b) => a - b); };
/** m² that two rings share, measured along 200 level lines. Works for any shape, hollow bays included. */
export function overlap(a, b) {
  const p = bounds(a), q = bounds(b), y0 = Math.max(p[1], q[1]), y1 = Math.min(p[3], q[3]); if (y1 <= y0 || Math.min(p[2], q[2]) <= Math.max(p[0], q[0])) return 0;
  const n = 200, h = (y1 - y0) / n; let s = 0; for (let k = 0; k < n; k++) { const y = y0 + h * (k + 0.5), A = cuts(a, y), B = cuts(b, y); for (let i = 1; i < A.length; i += 2) for (let j = 1; j < B.length; j += 2) s += Math.max(0, Math.min(A[i], B[j]) - Math.max(A[i - 1], B[j - 1])); } return s * h;
}
/** Metres of a line inside a ring. */
export function inside(line, ring) {
  let s = 0; for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i], t = [0, 1]; for (let k = 0; k < ring.length; k++) { const c = cross(a, b, ring[k], ring[(k + 1) % ring.length]); if (c) t.push(c[0]); } t.sort((x, y) => x - y); for (let k = 1; k < t.length; k++) { const m = (t[k] + t[k - 1]) / 2; if (inRing([a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m], ring)) s += (t[k] - t[k - 1]) * hyp(a, b); } } return s;
}
const shut = (r) => [...r, r[0]];
/** Metres between two lines that do not cross. */
const gap = (a, b) => { let d = Infinity; for (const p of a) d = Math.min(d, nearest(b, p[0], p[1]).d); for (const p of b) d = Math.min(d, nearest(a, p[0], p[1]).d); return d; };

/** Distances to keep from water, from Telangana's building rules: 30 m from a lake of 10 hectares or more, 9 m from a smaller one or a stream. */
export const KEEP = { big: 30, small: 9, stream: 9 };
/** m² of a ring that lie in the sea. A coast is drawn with the land on its left: a spot is in the sea when the nearest stretch of coast has it on its right. */
function atSea(ring, coasts) {
  if (!coasts.length) return 0; const b = bounds(ring), n = 24, dx = (b[2] - b[0]) / n, dy = (b[3] - b[1]) / n; let s = 0;
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { const p = [b[0] + dx * (i + 0.5), b[1] + dy * (k + 0.5)]; if (inRing(p, ring) && inSea(p, coasts)) s += dx * dy; } return s;
}
function inSea(p, coasts) {
  let best = Infinity, sea = false; for (const c of coasts) for (let i = 1; i < c.line.length; i++) { const a = c.line[i - 1], b = c.line[i], h = nearest([a, b], p[0], p[1]), L = hyp(a, b) || 1, off = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L, d = h.d - Math.abs(off) * 1e-6; if (d < best) { best = d; sea = off < 0; } } return sea; // at a corner the stretch it faces most squarely decides
}
/** The same for an area that may have holes in it: an island in a lake, a clearing in a wood. */
const onArea = (ring, a) => (a.holes || []).reduce((s, h) => s - overlap(ring, h), overlap(ring, a.ring)), through = (line, a) => (a.holes || []).reduce((s, h) => s - inside(line, h), inside(line, a.ring));
const SLOP = 30; // m² of overlap put down to a finger on a screen

/**
 * What stands on what. Each entry: { id, of, name, m2 | m, ... }.
 *   wet: plots and new streets on water; near: buildings of a plot too close to it; ford: new streets over a stream
 *   parks, green: parks and other green land built on or cut by a new street; twice: plots on top of one another
 */
export function landUse(view, facts) {
  const out = { wet: [], near: [], ford: [], parks: [], green: [], twice: [], parkLost: 0 }, waters = view.areas.filter((a) => a.kind === 'water'), greens = view.areas.filter((a) => a.kind === 'green'), streams = view.areas.filter((a) => a.line && a.kind !== 'coast'), coasts = view.areas.filter((a) => a.kind === 'coast');
  facts.forEach(([p, f], i) => {
    const park = p.use === 'park', body = f.ring ? shut(f.ring) : null;
    for (const a of waters) { const m2 = onArea(p.ring, a); if (m2 > SLOP) { out.wet.push({ id: p.id, of: a.id, name: a.name, m2 }); continue; } const size = Math.abs(area(a.ring)), keep = size >= 1e5 ? KEEP.big : KEEP.small; if (!park && body && size > 500) { const d = Math.min(...[a.ring, ...(a.holes || [])].map((q) => gap(body, shut(q)))); if (d < keep) out.near.push({ id: p.id, of: a.id, name: a.name, m: d, keep }); } }
    { const m2 = atSea(p.ring, coasts); if (m2 > SLOP) out.wet.push({ id: p.id, of: coasts[0].id, name: 'the sea', m2 }); }
    for (const a of streams) { if (inside(a.line, p.ring) > 3) { if (!park) out.wet.push({ id: p.id, of: a.id, name: a.name, stream: true, m2: 0 }); } else if (!park && body) { const d = gap(body, a.line); if (d < KEEP.stream) out.near.push({ id: p.id, of: a.id, name: a.name, m: d, keep: KEEP.stream, stream: true }); } }
    if (!park) for (const a of greens) { const m2 = onArea(p.ring, a); if (m2 > SLOP) { (a.park ? out.parks : out.green).push({ id: p.id, of: a.id, name: a.name, m2 }); if (a.park) out.parkLost += m2; } }
    for (let k = 0; k < i; k++) { const q = facts[k][0], m2 = overlap(p.ring, q.ring); if (m2 > SLOP) out.twice.push({ id: p.id, of: q.id, m2 }); }
  });
  for (const r of view.source) if (r.added && !r.bridge) {
    for (const a of waters) { const m = through(r.pts, a); if (m > 5) out.wet.push({ id: r.id, of: a.id, name: a.name, m, street: true }); }
    if (coasts.length) { let m = 0; for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], L = hyp(a, b), k = Math.max(1, Math.ceil(L / 5)); for (let q = 0; q < k; q++) if (inSea([a[0] + ((b[0] - a[0]) * (q + 0.5)) / k, a[1] + ((b[1] - a[1]) * (q + 0.5)) / k], coasts)) m += L / k; } if (m > 5) out.wet.push({ id: r.id, of: coasts[0].id, name: 'the sea', m, street: true }); }
    for (const a of streams) if (r.pts.some((q, i) => i && a.line.some((s, k) => k && cross(r.pts[i - 1], q, a.line[k - 1], s)))) out.ford.push({ id: r.id, of: a.id, name: a.name });
    for (const a of greens) { const m = through(r.pts, a); if (m > 5) (a.park ? out.parks : out.green).push({ id: r.id, of: a.id, name: a.name, m, m2: m * (r.f + r.b) * r.laneW, street: true }); }
  }
  return out;
}

/** Plots drawn over one another hold their homes once: what an earlier plot already covers is taken off the later one. */
export function countOnce(facts) {
  return facts.map(([p, f], i) => {
    let m2 = 0; for (let k = 0; k < i; k++) m2 += overlap(p.ring, facts[k][0].ring); if (m2 <= SLOP) return [p, f];
    const s = Math.max(0, 1 - m2 / f.area), g = { ...f, notes: [...f.notes, `${Math.round((1 - s) * 100)} % of it lies on another plot and is counted there.`] }; for (const k of ['homes', 'people', 'jobs', 'spaces']) g[k] = Math.floor(f[k] * s); for (const k of ['gfa', 'out', 'in', 'park']) g[k] = f[k] * s; return [p, g];
  });
}
/** Has building on it taken most of this park? */
export const parkGone = (ring, plots) => { const A = Math.abs(area(ring)); let s = 0; for (const p of plots) if (p.use !== 'park') s += overlap(ring, p.ring); return s > A / 2; };
