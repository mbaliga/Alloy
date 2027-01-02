// Streets, plots and stops from a form instead of from the map: places picked by name, lengths typed in. Pure, so tests can use it; the
// page turns the answer into an op like any other.
import { cumLength, along, lineLength, centroid, nearest } from './geo.js';
import { mateOf } from './street.js';
import { edgeOf } from './checks.js';

/** The eight ways to go from a spot, in the order they are listed. */
export const WAYS = { north: [0, 1], 'north-east': [1, 1], east: [1, 0], 'south-east': [1, -1], south: [0, -1], 'south-west': [-1, -1], west: [-1, 0], 'north-west': [-1, 1] };
const round = (v) => Math.round(v * 100) / 100, size = (v, lo, hi, what) => { const x = Number(v); if (v === '' || v == null || !Number.isFinite(x) || x < lo || x > hi) throw new Error(`${what} has to be between ${lo} and ${hi} m.`); return x; };
/** The compass name of a direction. */
export const wayOf = (x, y) => Object.keys(WAYS)[((Math.round((90 - (Math.atan2(y, x) * 180) / Math.PI) / 45) % 8) + 8) % 8];
/** A spot some metres from another. */
export function away([x, y], way, m) { const w = WAYS[way]; if (!w) throw new Error('Pick a direction.'); const l = Math.hypot(...w); return [round(x + (w[0] / l) * m), round(y + (w[1] / l) * m)]; }
/** Places to start from or go to: junctions, streets (their middle), ways in, plots. list: findable(). */
export const spots = (list) => list.filter((e) => ['Junction', 'Street', 'Way in', 'Plot'].includes(e.group)).map((e) => ({ key: e.key, name: e.name, note: e.note, group: e.group, at: e.group === 'Way in' && e.sel ? [e.sel.x, e.sel.y] : e.at }));

/** add_street from a form: { from, to } are spots' places; without `to`, a length and a direction. */
export function streetOp({ from, to = null, way, length, cls, name = '', over = false }) {
  if (!from) throw new Error('Pick where the street starts.'); if (to && Math.hypot(to[0] - from[0], to[1] - from[1]) < 8) throw new Error('The street has to start and end in different places.');
  return { op: 'add_street', pts: [from.map(round), to ? to.map(round) : away(from, way, size(length, 8, 5000, 'The length'))], cls, name: String(name).trim(), ...(over ? { over: true } : {}) };
}
/** The two sides of a street by compass, as [{ id: 'left' | 'right' of the way it is drawn, name }]. Of one half of a divided road only the outer one: the other half is on the inner side. */
export function sidesOf(road, roads = []) {
  const c = cumLength(road.pts), p = along(road.pts, c, c[c.length - 1] / 2), mate = mateOf(road, roads), h = mate && nearest(mate.pts, p.x, p.y), inner = h && ((h.y - p.y) * p.ux - (h.x - p.x) * p.uy > 0 ? 'left' : 'right');
  return [{ id: 'left', name: wayOf(-p.uy, p.ux) }, { id: 'right', name: wayOf(p.uy, -p.ux) }].filter((s) => s.id !== inner);
}
/** add_plot from a form: beside a street, `start` metres along it, `width` metres along it and `depth` metres deep, from the edge of its footpath. */
export function plotOp(road, { side, start = 0, width, depth, use }) {
  if (!road) throw new Error('Pick the street the plot is on.'); const L = lineLength(road.pts), w = size(width, 5, 1000, 'The width'), d = size(depth, 5, 1000, 'The depth'), s0 = size(start || 0, 0, 5000, 'The start'); if (s0 + w > L + 0.5) throw new Error(`This piece of the street is ${Math.floor(L)} m long. The plot would end at ${Math.round(s0 + w)} m.`);
  const c = cumLength(road.pts), a = along(road.pts, c, s0), b = along(road.pts, c, s0 + w), l = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = side === 'right' ? -1 : 1, nx = (-(b.y - a.y) / l) * k, ny = ((b.x - a.x) / l) * k, edge = edgeOf(road);
  let out = edge; road.pts.forEach((p, i) => { if (c[i] > s0 && c[i] < s0 + w) out = Math.max(out, edge + (p[0] - a.x) * nx + (p[1] - a.y) * ny); }); // a bend towards the plot pushes it back
  const at = (p, m) => [round(p.x + nx * m), round(p.y + ny * m)]; return { op: 'add_plot', ring: [at(a, out), at(b, out), at(b, out + d), at(a, out + d)], use };
}
/** add_place from a form: on a spot, or some metres from it. */
export function placeOp({ kind, from, way, distance = 0, name = '' }) { if (!from) throw new Error('Pick a spot.'); const m = size(distance || 0, 0, 2000, 'The distance'), [x, y] = m ? away(from, way, m) : from; return { op: 'add_place', kind, x, y, ...(String(name).trim() ? { name: String(name).trim() } : {}) }; }
/** Metres that something runs past the edge of the map, in words; empty when it does not, give or take. */
export function pastEdge([x0, y0, x1, y1], pts) { const m = Math.max(0, ...pts.map(([x, y]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)))); return m < 50 ? '' : `It ${pts.length > 1 ? 'runs' : 'lies'} ${m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`} past the edge of this map.`; }
/** Where a new thing is, in words to be read out: the nearest spot, how far and which way. */
export function whereIs(list, pts) { const c = pts.length > 2 ? centroid(pts) : [(pts[0][0] + pts[pts.length - 1][0]) / 2, (pts[0][1] + pts[pts.length - 1][1]) / 2]; let best = null; for (const s of spots(list)) if (s.group === 'Junction' || s.group === 'Street') { const d = Math.hypot(s.at[0] - c[0], s.at[1] - c[1]); if (!best || d < best.d) best = { d, s }; } return best ? `${Math.round(best.d)} m ${best.d < 1 ? '' : `${wayOf(c[0] - best.s.at[0], c[1] - best.s.at[1])} `}of ${best.s.name}` : ''; }
