// The two things a route can run on: the road network, and open ground as a grid. Both come out as the same plain arrays, so every
// search method in search.js works on either.
import { heightAt, COVER } from './area.js'; import { driveTime, walkTime, GROUND, ROAD } from './time.js';

/** Arrays from a list of one-way links: from, to, length, climb, seconds, and which piece of road each is. */
function arrays(n, links, x, y, z, more) {
  const m = links.from.length, head = new Uint32Array(n + 1), rhead = new Uint32Array(n + 1), out = new Uint32Array(m), inn = new Uint32Array(m);
  for (let i = 0; i < m; i++) { head[links.from[i] + 1]++; rhead[links.to[i] + 1]++; } for (let i = 0; i < n; i++) { head[i + 1] += head[i]; rhead[i + 1] += rhead[i]; }
  const a = head.slice(), b = rhead.slice(); for (let i = 0; i < m; i++) { out[a[links.from[i]]++] = i; inn[b[links.to[i]]++] = i; }
  return { n, m, x, y, z, head, rhead, out, in: inn, ...links, ...more };
}
const FOOT = { footway: 1, path: 1, steps: 1, pedestrian: 1, cycleway: 1 };

/** The road network. Nodes are the points where roads meet or end; each link keeps the bends between them. */
export function roadNet(a) {
  const use = new Map(), key = (x, y) => Math.round(x * 10) * 1e6 + Math.round(y * 10), ways = a.roads.filter((r) => !r.x || FOOT[r.k]);
  for (const r of ways) for (let i = 0; i < r.p.length; i += 2) { const k = key(r.p[i], r.p[i + 1]); use.set(k, (use.get(k) || 0) + (i === 0 || i === r.p.length - 2 ? 2 : 1)); }
  const id = new Map(), X = [], Y = [], node = (x, y) => { const k = key(x, y); let i = id.get(k); if (i === undefined) { id.set(k, (i = X.length)); X.push(x); Y.push(y); } return i; }, L = { from: [], to: [], len: [], up: [], kind: [], line: [] }, lines = [];
  for (const r of ways) {
    let s = 0; for (let i = 2; i < r.p.length; i += 2) {
      if (use.get(key(r.p[i], r.p[i + 1])) < 2) continue; const p = r.p.slice(s, i + 2); s = i; const u = node(p[0], p[1]), v = node(p[p.length - 2], p[p.length - 1]); let d = 0; for (let j = 2; j < p.length; j += 2) d += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]); if (!(d > 0.05)) continue;
      const q = lines.push({ p, road: r, u, v, len: d }) - 1, up = heightAt(a, X[v], Y[v]) - heightAt(a, X[u], Y[u]), add = (f, t, w) => { L.from.push(f); L.to.push(t); L.len.push(d); L.up.push(w); L.kind.push(r.k); L.line.push(f === u && w === up ? q : -q - 1); };
      add(u, v, up); add(v, u, -up);
    }
  }
  const x = Float32Array.from(X), y = Float32Array.from(Y), z = x.map((v, i) => heightAt(a, v, y[i])), g = arrays(X.length, L, x, y, z, { roads: true, lines, area: a }); g.drivable = L.kind.map((k, i) => { const r = lines[line(L.line[i])].road; return !FOOT[k] && ROAD[k] && !(r.o === 1 && L.line[i] < 0) && !(r.o === -1 && L.line[i] >= 0); }); g.part = parts(g); return g;
}
export const line = (l) => (l < 0 ? -l - 1 : l);
/** The biggest connected part of the drivable roads: ends are snapped to it, so that a click near a cut-off lane still gives a route. */
function parts(g) { const seen = new Int32Array(g.n).fill(-1), size = []; for (let s = 0; s < g.n; s++) { if (seen[s] >= 0) continue; const id = size.length, q = [s]; let c = 0; seen[s] = id; while (q.length) { const u = q.pop(); c++; for (let k = g.head[u]; k < g.head[u + 1]; k++) { const e = g.out[k]; if (g.drivable[e] || g.drivable[pair(e)]) { const v = g.to[e]; if (seen[v] < 0) { seen[v] = id; q.push(v); } } } } size.push(c); } const big = size.indexOf(Math.max(...size)); return seen.map((v) => (v === big ? 1 : 0)); }
export const pair = (e) => e ^ 1; // links are made two at a time, there and back
export function nearest(g, x, y, ok = () => true) { let b = -1, bd = Infinity; for (let i = 0; i < g.n; i++) { const d = (g.x[i] - x) ** 2 + (g.y[i] - y) ** 2; if (d < bd && ok(i)) { bd = d; b = i; } } return b; }

/** Seconds on a line of points, walked in one direction, by one way of working it out. `each(i, seconds, metres)` is told of every step. */
export function driveLine(a, p, kind, how, vehicle, each) {
  let t = 0, x = p[0], y = p[1], run = 0; const n = p.length / 2;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]); if (d < 0.01) continue; let r = Infinity;
    if (how !== 'road' && i < n - 1) { const e = Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]), c = ((p[2 * i] - p[2 * i - 2]) * (p[2 * i + 3] - p[2 * i + 1]) - (p[2 * i + 1] - p[2 * i - 1]) * (p[2 * i + 2] - p[2 * i])) / (d * e || 1), dot = ((p[2 * i] - p[2 * i - 2]) * (p[2 * i + 2] - p[2 * i]) + (p[2 * i + 1] - p[2 * i - 1]) * (p[2 * i + 3] - p[2 * i + 1])) / (d * e || 1), turn = Math.abs(Math.atan2(c, dot)); if (turn > 0.03) r = Math.max(9, (d + e) / 2 / turn); }
    const s = driveTime(how, kind, d, heightAt(a, p[2 * i], p[2 * i + 1]) - heightAt(a, x, y), r, vehicle); x = p[2 * i]; y = p[2 * i + 1]; t += s; run += d; each?.(i, t, run);
  }
  return t;
}
const back = (p) => { const o = new Float32Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = p[p.length - 2 - i]; o[i + 1] = p[p.length - 1 - i]; } return o; };
export const pointsOf = (g, e) => { const l = g.line[e]; return l < 0 ? back(g.lines[-l - 1].p) : g.lines[l].p; };
const climbOf = (a, p) => { let c = 0, h = heightAt(a, p[0], p[1]); for (let i = 1; i < p.length / 2; i++) { const q = heightAt(a, p[2 * i], p[2 * i + 1]); if (q > h) c += q - h; h = q; } return c; };

/** What each road link costs. `aim`: fast, short, easy (least climbing) or main (keep to main roads). `shut` is a set of closed road pieces. */
export function roadCost(g, { how = 'bends', vehicle = 'truck', aim = 'fast', shut } = {}) {
  const w = new Float64Array(g.m), sec = new Float64Array(g.m), a = g.area;
  for (let e = 0; e < g.m; e++) { if (!g.drivable[e] || shut?.has(line(g.line[e]))) { w[e] = sec[e] = Infinity; continue; } const p = pointsOf(g, e); sec[e] = driveLine(a, p, g.kind[e], how, vehicle); w[e] = aim === 'short' ? g.len[e] : aim === 'easy' ? g.len[e] + 25 * climbOf(a, p) : aim === 'main' ? sec[e] * ({ trunk: 1, motorway: 1, primary: 1, secondary: 1.15 }[g.kind[e]] || 3) : sec[e]; }
  return { w, sec, floor: floorOf(g, w) };
}
/** The least any link costs for each metre of straight line: what a method may promise about the way still to go without ever promising too little. */
function floorOf(g, w) { let f = Infinity; for (let e = 0; e < g.m; e++) if (w[e] < Infinity) { const d = Math.hypot(g.x[g.from[e]] - g.x[g.to[e]], g.y[g.from[e]] - g.y[g.to[e]]); if (d > 1) f = Math.min(f, w[e] / d); } return f === Infinity ? 0 : f * 0.9999; }

/** Open ground as a grid of about `size` metres. Paths and roads count as good going wherever they cross. */
export function groundNet(a, size) {
  const step = Math.max(1, Math.round(size / a.step)) * a.step, nx = Math.floor(a.W / step) + 1, ny = Math.floor(a.H / step) + 1, n = nx * ny, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), on = new Uint8Array(n), names = ['grass', 'wood', 'scrub', 'crop', 'built', 'bare', 'water', 'marsh', 'path', 'snow'], code = Object.fromEntries(names.map((k, i) => [k, i])), k0 = step / a.step;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; x[k] = i * step; y[k] = j * step; z[k] = a.z[j * k0 * a.nx + i * k0]; on[k] = code[COVER[a.cover[j * k0 * a.nx + i * k0]] || 'grass']; }
  const mark = (p, c) => { for (let i = 2; i < p.length; i += 2) { const d = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), m = Math.ceil(d / (step / 2)) || 1; for (let q = 0; q <= m; q++) { const u = Math.round((p[i - 2] + ((p[i] - p[i - 2]) * q) / m) / step), v = Math.round((p[i - 1] + ((p[i + 1] - p[i - 1]) * q) / m) / step); if (u >= 0 && v >= 0 && u < nx && v < ny) on[v * nx + u] = c; } } };
  for (const r of a.roads) mark(r.p, code.path); return { grid: true, step, nx, ny, n, x, y, z, on, names, area: a, passable: (k) => on[k] !== code.water };
}
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
/** Links between neighbouring squares with their cost in seconds, by one way of working out walking time. */
export function groundCost(g, { how = 'tobler', load, aim = 'fast' } = {}) {
  const { nx, ny, n, z, on, names, step } = g, head = new Uint32Array(n + 1), M = n * 8, to = new Uint32Array(M), from = new Uint32Array(M), w = new Float64Array(M), sec = new Float64Array(M), rough = names.map((k) => GROUND[k]); let m = 0, floor = Infinity;
  for (let k = 0; k < n; k++) { const i = k % nx, j = (k / nx) | 0; head[k] = m; if (rough[on[k]]) for (const [a, b] of NEAR) { const u = i + a, v = j + b; if (u < 0 || v < 0 || u >= nx || v >= ny) continue; const q = v * nx + u; if (!rough[on[q]]) continue; const d = a && b ? step * Math.SQRT2 : step, up = z[q] - z[k], worse = rough[on[q]] < rough[on[k]] ? on[q] : on[k], s = walkTime(how, d, up, names[worse], { load, high: z[k] }); if (s === Infinity) continue; from[m] = k; to[m] = q; sec[m] = s; w[m] = aim === 'short' ? Math.hypot(d, up) : aim === 'easy' ? d + 12 * Math.max(0, up) + (GROUND[names[worse]] < 0.7 ? d * 0.3 : 0) : s; if (w[m] / d < floor) floor = w[m] / d; m++; } } head[n] = m;
  // links into each square, for methods that also search backwards
  const rhead = new Uint32Array(n + 1), inn = new Uint32Array(m); for (let e = 0; e < m; e++) rhead[to[e] + 1]++; for (let k = 0; k < n; k++) rhead[k + 1] += rhead[k]; const c = rhead.slice(); for (let e = 0; e < m; e++) inn[c[to[e]]++] = e; const out = new Uint32Array(m); for (let e = 0; e < m; e++) out[e] = e;
  return { net: { ...g, m, head, rhead, out, in: inn, from, to }, w, sec, floor: floor * 0.9999 };
}
