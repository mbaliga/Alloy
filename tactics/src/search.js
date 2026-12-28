// Ways to find a route. Each takes the same network and costs and answers { path, cost, seen, ms }: the nodes on the way, the total cost,
// every node it looked at in the order it did (that is what the map plays back), and the time it took.

/** A binary heap of node numbers by cost. */
export class Heap {
  constructor(n = 1024) { this.k = new Float64Array(n); this.v = new Uint32Array(n); this.size = 0; }
  push(key, val) { if (this.size === this.k.length) { const k = new Float64Array(this.size * 2), v = new Uint32Array(this.size * 2); k.set(this.k); v.set(this.v); this.k = k; this.v = v; } let i = this.size++; const { k, v } = this; while (i) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  get top() { return this.size ? this.k[0] : Infinity; }
  pop() { const { k, v } = this, r = v[0], key = k[--this.size], val = v[this.size]; this.last = k[0]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= this.size) break; if (c + 1 < this.size && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = key; v[i] = val; return r; }
}
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());
const straight = (g, t) => (i) => Math.hypot(g.x[i] - g.x[t], g.y[i] - g.y[t]);
function walkBack(g, via, s, t) { const p = [t], links = []; for (let u = t; u !== s; ) { const e = via[u]; links.push(e); u = g.from[e]; p.push(u); } return { path: p.reverse(), links: links.reverse() }; }

/** One search from the start. `guess(i)` is what is still to go; `greedy` follows the guess alone. */
function forward(g, w, s, t, guess = () => 0, greedy = false) {
  const t0 = now(), D = new Float64Array(g.n).fill(Infinity), via = new Int32Array(g.n).fill(-1), done = new Uint8Array(g.n), q = new Heap(), seen = []; D[s] = 0; q.push(guess(s), s);
  while (q.size) { const u = q.pop(); if (done[u]) continue; done[u] = 1; seen.push(u); if (u === t) break; for (let k = g.head[u]; k < g.head[u + 1]; k++) { const e = g.out[k], v = g.to[e], d = D[u] + w[e]; if (done[v] || !(d < D[v])) continue; if (greedy && via[v] >= 0) continue; D[v] = d; via[v] = e; q.push(greedy ? guess(v) : d + guess(v), v); } }
  const ms = now() - t0; return { ...(t >= 0 && D[t] < Infinity ? walkBack(g, via, s, t) : { path: null, links: [] }), cost: t >= 0 ? D[t] : 0, seen, ms, D, via };
}
export const dijkstra = (g, c, s, t) => forward(g, c.w, s, t);
export const astar = (g, c, s, t) => { const d = straight(g, t); return forward(g, c.w, s, t, (i) => d(i) * c.floor); };
export const greedy = (g, c, s, t) => forward(g, c.w, s, t, straight(g, t), true);

/** Two searches at once, one from each end, until they meet. */
export function bothEnds(g, c, s, t) {
  const t0 = now(), w = c.w, side = [s, t].map((o) => ({ D: new Float64Array(g.n).fill(Infinity), via: new Int32Array(g.n).fill(-1), done: new Uint8Array(g.n), q: new Heap(), o })), seen = []; let best = Infinity, meet = -1; side.forEach((a) => { a.D[a.o] = 0; a.q.push(0, a.o); }); if (s === t) return { path: [s], links: [], cost: 0, seen: [s], ms: 0 };
  while (side[0].q.top + side[1].q.top < best) { const f = side[0].q.top <= side[1].q.top ? 0 : 1, A = side[f], B = side[1 - f], u = A.q.pop(); if (A.done[u]) continue; A.done[u] = 1; seen.push(u); const h = f ? g.rhead : g.head, L = f ? g.in : g.out, end = f ? g.from : g.to; for (let k = h[u]; k < h[u + 1]; k++) { const e = L[k], v = end[e], d = A.D[u] + w[e]; if (!(d < A.D[v])) continue; A.D[v] = d; A.via[v] = e; A.q.push(d, v); if (d + B.D[v] < best) { best = d + B.D[v]; meet = v; } } }
  const ms = now() - t0; if (meet < 0) return { path: null, links: [], cost: Infinity, seen, ms }; const a = walkBack(g, side[0].via, s, meet); for (let u = meet; u !== t; ) { const e = side[1].via[u]; a.links.push(e); u = g.to[e]; a.path.push(u); } return { ...a, cost: best, seen, ms };
}

/** Prepares shortcuts over the whole network once (contraction hierarchies, Geisberger and others, 2008). After that a search looks at very few places. */
export function shortcuts(g, w) {
  const t0 = now(), n = g.n, F = Array.from({ length: n }, () => new Map()), B = Array.from({ length: n }, () => new Map()), put = (u, v, d, e, mid) => { const o = F[u].get(v); if (o && o.d <= d) return; const r = { d, e, mid }; F[u].set(v, r); B[v].set(u, r); };
  for (let e = 0; e < g.m; e++) if (w[e] < Infinity && g.from[e] !== g.to[e]) put(g.from[e], g.to[e], w[e], e, -1);
  const rank = new Uint32Array(n), gone = new Uint8Array(n), depth = new Uint16Array(n), up = Array.from({ length: n }, () => []), down = Array.from({ length: n }, () => []), D = new Float64Array(n).fill(Infinity); let touched = [];
  /** Is there a way round v that is no longer than `max`? Looks at 60 places at most; "not found" only costs a shortcut too many. */
  const local = (u, v, max, targets) => { const q = new Heap(64); for (const i of touched) D[i] = Infinity; touched = [u]; D[u] = 0; q.push(0, u); let c = 0, left = targets.size; while (q.size && c++ < 60 && left) { const a = q.pop(), d = q.last; if (d > D[a]) continue; if (d > max) break; if (targets.has(a)) left--; for (const [b, r] of F[a]) { if (b === v || gone[b]) continue; const nd = d + r.d; if (nd < D[b]) { if (D[b] === Infinity) touched.push(b); D[b] = nd; q.push(nd, b); } } } };
  const contract = (v, real) => { let made = 0; const outs = [...F[v]].filter(([x]) => !gone[x]), ins = [...B[v]].filter(([x]) => !gone[x]); const T = new Map(outs); for (const [u, a] of ins) { let max = 0; for (const [x, b] of outs) if (x !== u && a.d + b.d > max) max = a.d + b.d; if (!max) continue; local(u, v, max, T); for (const [x, b] of outs) if (x !== u && D[x] > a.d + b.d) { made++; if (real) put(u, x, a.d + b.d, -1, v); } } return made - outs.length - ins.length; };
  const q = new Heap(n), imp = new Float64Array(n); for (let v = 0; v < n; v++) q.push((imp[v] = contract(v, false) * 2), v);
  let r = 0; while (q.size) { const v = q.pop(); if (gone[v] || q.last !== imp[v]) continue; const p = contract(v, false) * 2 + depth[v]; if (p > q.top) { imp[v] = p; q.push(p, v); continue; } contract(v, true); gone[v] = 1; rank[v] = r++; for (const [x, e] of F[v]) if (!gone[x]) { up[v].push([x, e]); depth[x] = Math.max(depth[x], depth[v] + 1); } for (const [x, e] of B[v]) if (!gone[x]) { down[v].push([x, e]); depth[x] = Math.max(depth[x], depth[v] + 1); } }
  return { up, down, F, ms: now() - t0 };
}
export function byShortcuts(g, c, s, t) {
  const h = (c.short ||= shortcuts(g, c.w)), t0 = now(), S = [h.up, h.down].map((L, i) => ({ L, D: new Map([[i ? t : s, 0]]), via: new Map(), q: new Heap(64) })), seen = [], done = [new Set(), new Set()]; S[0].q.push(0, s); S[1].q.push(0, t); let best = Infinity, meet = -1;
  while (Math.min(S[0].q.top, S[1].q.top) < best) { const f = S[0].q.top <= S[1].q.top ? 0 : 1, A = S[f], u = A.q.pop(); if (done[f].has(u)) continue; done[f].add(u); seen.push(u); const d = A.D.get(u), o = S[1 - f].D.get(u); if (o !== undefined && d + o < best) { best = d + o; meet = u; } for (const [v, e] of A.L[u]) { const nd = d + e.d; if (nd < (A.D.get(v) ?? Infinity)) { A.D.set(v, nd); A.via.set(v, [u, e]); A.q.push(nd, v); } } }
  const links = [], open = (u, v, e) => { if (e.mid < 0) { links.push(e.e); return; } open(u, e.mid, h.F[u].get(e.mid)); open(e.mid, v, h.F[e.mid].get(v)); }; if (meet >= 0) { const a = []; for (let v = meet; v !== s; ) { const [u, e] = S[0].via.get(v); a.push([u, v, e]); v = u; } a.reverse().forEach((q) => open(...q)); for (let v = meet; v !== t; ) { const [u, e] = S[1].via.get(v); open(v, u, e); v = u; } }
  const ms = now() - t0; return { path: meet < 0 ? null : [s, ...links.map((e) => g.to[e])], links, cost: best, seen, ms, prepared: h.ms };
}

/** Any-angle search over open ground (Theta*, Nash and others, 2007): a leg may cut straight across squares, so the line has fewer false corners. */
export function anyAngle(g, c, s, t) {
  const t0 = now(), { nx } = g, D = new Float64Array(g.n).fill(Infinity), par = new Int32Array(g.n).fill(-1), done = new Uint8Array(g.n), q = new Heap(), seen = [], d = straight(g, t), h = (i) => d(i) * c.floor;
  // seconds straight from one square to another, over every link it passes; Infinity when it meets ground nobody can cross
  const leg = (u, v) => { let i = u % nx, j = (u / nx) | 0; const x1 = v % nx, y1 = (v / nx) | 0, dx = x1 - i, dy = y1 - j, m = Math.max(Math.abs(dx), Math.abs(dy)); if (m > 14) return Infinity; let k = u, sum = 0, diag = 0; for (let a = 1; a <= m; a++) { const o = Math.round(j + (dy * a) / m) * nx + Math.round(i + (dx * a) / m); let w = Infinity; for (let e = g.head[k]; e < g.head[k + 1]; e++) if (g.to[e] === o) { w = c.w[e]; break; } if (w === Infinity) return Infinity; sum += w; diag += (o - k) % nx && Math.abs(o - k) !== 1 ? Math.SQRT2 : 1; k = o; } return sum * (Math.hypot(dx, dy) / diag); };
  D[s] = 0; par[s] = s; q.push(h(s), s);
  while (q.size) { const u = q.pop(); if (done[u]) continue; done[u] = 1; seen.push(u); if (u === t) break; const p = par[u]; for (let k = g.head[u]; k < g.head[u + 1]; k++) { const e = g.out[k], v = g.to[e]; if (done[v]) continue; let a = D[u] + c.w[e], from = u; if (p !== u) { const b = D[p] + leg(p, v); if (b <= a) { a = b; from = p; } } if (a < D[v] - 1e-9) { D[v] = a; par[v] = from; q.push(a + h(v), v); } } }
  const path = []; if (D[t] < Infinity) { for (let u = t; ; u = par[u]) { path.push(u); if (u === s) break; } path.reverse(); } return { path: path.length ? path : null, links: [], cost: D[t], seen, ms: now() - t0 };
}

export const METHODS = {
  dijkstra: { name: 'Even spread', by: 'Dijkstra, 1959', run: dijkstra, sure: true, on: 'both', tip: 'Spreads out from the start like water, nearest places first, until it reaches the end. Always finds the best route. Looks at the most places. Also the one to use when you want times to everywhere.' },
  astar: { name: 'Aimed', by: 'A*, 1968', run: astar, sure: true, on: 'both', tip: 'The same, but leans towards the end by counting the straight line still to go. Finds the same best route and usually looks at fewer places. A good everyday choice.' },
  both: { name: 'From both ends', by: 'two-way Dijkstra', run: bothEnds, sure: true, on: 'both', tip: 'Spreads from the start and the end at once and stops where they meet. The same best route. Good when neither end is near the edge of the map.' },
  shortcuts: { name: 'Shortcuts', by: 'contraction hierarchies, 2008', run: byShortcuts, sure: true, on: 'road', tip: 'First studies the whole road map once and notes shortcuts. After that each search is almost instant, with the same best route. Closing a road means studying the map again.' },
  angle: { name: 'Any angle', by: 'Theta*, 2007', run: anyAngle, sure: false, on: 'ground', tip: 'For open ground. May cut straight across instead of stepping square to square, so the line looks like one a person would walk. Very close to best, not guaranteed.' },
  greedy: { name: 'Straight at it', by: 'greedy search', run: greedy, sure: false, on: 'both', tip: 'Always goes to whatever is nearest the end. Very few places looked at, but it walks into dead ends and the route can be much slower. Here to show why the others are worth the wait.' },
};
export const methodsFor = (ground) => Object.entries(METHODS).filter(([, m]) => m.on === 'both' || m.on === (ground ? 'ground' : 'road')).map(([k]) => k);

/** Up to `n` other good ways: search again with the links already used made dearer, and keep what is really different and not much worse. */
export function others(g, c, first, s, t, n = 2) {
  const out = [], w = Float64Array.from(c.w), used = new Set(first.links), best = first.cost; let last = first; for (let i = 0; i < 6 && out.length < n; i++) { for (const e of last.links) w[e] *= 1.35; const r = forward(g, w, s, t); if (!r.path) break; last = r; let cost = 0, same = 0; for (const e of r.links) { cost += c.w[e]; if (used.has(e)) same += c.w[e]; } if (cost < best * 1.6 && same < cost * 0.7) { r.links.forEach((e) => used.add(e)); out.push({ ...r, cost }); } } return out;
}
/** Seconds from one place to every other. */
export const reach = (g, sec, s) => forward(g, sec, s, -1);
