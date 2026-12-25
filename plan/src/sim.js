// The driver simulation. Every vehicle is its own driver: it follows the one ahead (Intelligent Driver Model), changes lane when it
// gains and is safe (MOBIL), picks gaps at junctions, obeys signals, takes the quickest way it believes in, and may re-think it from
// live traffic. Vehicles have a width and a place across the road, so two-wheelers can filter and lane-free traffic can be modelled.
// Pure and seeded: the same network, demand and seed give the same run. See validation/ for what this has been checked against.
import { rng } from './geo.js';

/** Length, width (m), how hard they pull away and brake (m/s²), top speed (m/s) and passenger car units (Indo-HCM 2017, two-lane roads). */
export const TYPES = {
  car: { len: 4.4, w: 1.8, a: 1.7, b: 2.0, vmax: 60, pcu: 1, label: 'Cars' },
  two: { len: 1.9, w: 0.7, a: 2.0, b: 2.2, vmax: 28, pcu: 0.3, label: 'Two-wheelers' },
  auto: { len: 2.8, w: 1.4, a: 1.1, b: 1.8, vmax: 14, pcu: 1.2, label: 'Auto-rickshaws' },
  bus: { len: 11, w: 2.5, a: 1.0, b: 1.6, vmax: 22, pcu: 4.5, label: 'Buses' },
  truck: { len: 8, w: 2.4, a: 0.9, b: 1.6, vmax: 22, pcu: 3, label: 'Trucks' },
};
/** How drivers differ. T = time gap they keep (s), gap = spare time they want before crossing (s), v = speed against the limit. */
export const MOODS = {
  calm: { T: 1.45, v: 0.92, a: 0.85, gap: 3.0, polite: 0.5, s0: 2.3 },
  usual: { T: 1.15, v: 1.0, a: 1.0, gap: 2.1, polite: 0.25, s0: 2.0 },
  pushy: { T: 0.85, v: 1.1, a: 1.2, gap: 1.1, polite: 0.0, s0: 1.4 },
};
export const PRESETS = {
  lanes: { label: 'Keeps lanes', mix: { car: 0.9, two: 0.02, auto: 0, bus: 0.02, truck: 0.06 }, moods: { calm: 0.25, usual: 0.6, pushy: 0.15 }, free: 0, informed: 0.35 },
  mixed: { label: 'Mixed, Indian city', mix: { car: 0.36, two: 0.46, auto: 0.12, bus: 0.03, truck: 0.03 }, moods: { calm: 0.15, usual: 0.5, pushy: 0.35 }, free: 0.7, informed: 0.35 },
};
export const DT = 0.5;
/** Giving way. look = m/s a driver slows to before the line; the rest = how many times their usual spare time they want to join the near lane, to cross, to join the far lane, to turn off across oncoming traffic, and the same at a signal; after `ease` seconds of waiting they settle for less, down to `floor`. At a roundabout they slow to `slow`, join the ring with `round` of their spare time before the next one coming round, and never fill more than the share `full` of it. Set against the HCM gap figures by validation/harness.mjs. */
export const GIVE = { look: 3.6, near: 1.05, cross: 3.3, far: 2.8, turn: 1.8, light: 2.7, round: 1.05, slow: 5.5, full: 0.7, ease: 120, floor: 0.5 };

/** Intelligent Driver Model (Treiber, Hennecke, Helbing 2000): the pull of the road and the push of what is ahead. */
export const idmFree = (v, v0, a) => { const r = v / v0; return r <= 1 ? a * (1 - r * r * r * r) : Math.max(-2, a * (1 - r * r * r * r)); };
export const idmBlock = (v, gap, vl, a, b, T, s0) => { if (gap < 0.1) gap = 0.1; const st = s0 + Math.max(0, v * T + (v * (v - vl)) / (2 * Math.sqrt(a * b))); const r = st / gap; return -a * r * r; };
/** Time to cover d metres from speed v, pulling at a up to vm. */
function reach(d, v, vm, a) { if (d <= 0) return 0; if (v >= vm) return d / Math.max(0.5, vm); const da = (vm * vm - v * v) / (2 * a); return d <= da ? (Math.sqrt(v * v + 2 * a * d) - v) / a : (vm - v) / a + (d - da) / vm; }

const hash = (k) => { let h = 2166136261; for (const c of String(k)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const pick = (o, r) => { let s = 0; for (const k in o) s += o[k]; r *= s || 1; let last = null; for (const k in o) { if (!o[k]) continue; last = k; r -= o[k]; if (r < 0) return k; } return last ?? Object.keys(o)[0]; };

export class Sim {
  /**
   * net: buildNetwork(...); demand: { origins: [{ link, s, rate, name, to: [{ link, s, w, stops }] }] } (rate in vehicles per hour; stops = links to pass on the way)
   * drivers: { mix, moods, free, informed, pace }; pace stretches the time gap everyone keeps (1 = as MOODS says).
   * opt: { seed, warm, patience }
   */
  constructor(net, demand, drivers = PRESETS.lanes, opt = {}) {
    this.net = net; this.d = { ...PRESETS.lanes, ...drivers }; this.dt = opt.dt || DT; this.t = 0; this.warm = opt.warm ?? 0; this.patience = opt.patience || 240; this.live = 0.35;
    this.id = 0; this.n = 0;
    this.P = [...net.links, ...net.conns]; // every stretch a vehicle can be on
    for (const p of this.P) { p.veh = []; p.pend = []; }
    for (const l of net.links) { l.light = 'g'; l.tt = l.len / l.speed; l.st = { in: 0, out: 0, time: 0, present: 0, stopped: 0, maxq: 0, dist: 0, delay: 0 }; }
    for (const c of net.conns) c.n = 0;
    for (const j of net.junctions) { j.delay = 0; j.through = 0; j.sneak = new Map(); }
    this.sig = net.junctions.filter((j) => j.control === 'signal');
    this.trees = new Map(); this.noise = [0, 1, 2].map((k) => { const f = rng(99 + k * 31 + (opt.seed ?? 1) * 1000); return Float64Array.from(net.links, () => Math.exp(0.18 * f.normal())); });
    this.origins = (demand?.origins || []).map((o) => { let c = 0; const to = o.to.filter((q) => q.w > 0).map((q) => ({ ...q, c: (c += q.w) })); return { ...o, to, sum: c, queue: [], next: 0, made: 0, r: rng((opt.seed ?? 1) * 7919 + hash(o.key ?? o.link)) }; }).filter((o) => o.rate > 0 && o.to.length);
    for (const o of this.origins) o.next = -Math.log(1 - o.r()) * (3600 / o.rate);
    this.T = { made: 0, done: 0, arrived: 0, ttAll: 0, gaveUp: 0, time: 0, dist: 0, delay: 0, vehSec: 0, waitIn: 0, stops: 0, ttDone: 0, freeDone: 0, distDone: 0, seconds: 0, pcu: 0, byType: {} };
    this.series = [];
  }
  *vehicles() { for (const p of this.P) for (const v of p.veh) yield v; }

  // ── ways: for each destination, the next turn from every link
  tree(dest, k) {
    const key = dest * 4 + k; let t = this.trees.get(key);
    if (t && (k < 3 || this.t - t.at < 90)) return t.next;
    const { links, conns } = this.net, n = links.length, cost = new Float64Array(n).fill(Infinity), next = new Int32Array(n).fill(-1), nz = this.noise[k % 3], H = heap();
    if (!this.into) { this.into = Array.from({ length: n }, () => []); for (const c of conns) this.into[c.to.i].push(c); }
    cost[dest] = 0; H.push(0, dest);
    while (H.size) {
      const [d, i] = H.pop(); if (d > cost[i] + 1e-9) continue;
      for (const c of this.into[i]) {
        const l = c.from, w = (k === 3 ? l.tt * (0.5 + 0.5 * nz[l.i]) + c.len / c.v : (l.len / l.speed) * nz[l.i] + c.len / c.v + turnCost(c)) + (c.kind === 'back' ? 90 : 0), e = d + w;
        if (e < cost[l.i]) { cost[l.i] = e; next[l.i] = c.i; H.push(e, l.i); }
      }
    }
    this.trees.set(key, { next, cost, at: this.t }); return next;
  }

  spawn() {
    const dt = this.dt;
    for (const o of this.origins) {
      o.next -= dt;
      while (o.next <= 0) {
        o.next += -Math.log(1 - o.r()) * (3600 / o.rate); o.made++;
        const x = o.r() * o.sum, to = o.to.find((q) => q.c >= x) || o.to[o.to.length - 1];
        o.queue.push(this.make(o, to)); if (this.t >= this.warm) this.T.made++;
      }
      for (let k = 0; k < 3 && o.queue.length; k++) if (this.enter(o, o.queue[0])) o.queue.shift(); else break;
      if (this.t >= this.warm) this.T.waitIn += o.queue.length * dt;
    }
  }
  /** Each way in has its own dice, so a change on one side of the plan does not reshuffle the drivers on the other. */
  make(o, to) {
    const type = pick(this.d.mix, o.r()) ?? 'car', Y = TYPES[type], M = MOODS[pick(this.d.moods, o.r()) ?? 'usual'], z = 1 + 0.08 * Math.max(-2, Math.min(2, o.r.normal()));
    const informed = o.r() < this.d.informed;
    return {
      id: ++this.id, type, len: Y.len, w: Y.w, a: Y.a * M.a * z, b: Y.b, T: M.T * z * (type === 'two' ? 0.75 : 1) * (this.d.pace || 1), s0: type === 'two' ? M.s0 * 0.5 : M.s0, vf: M.v * (2 - z), vmax: Y.vmax, gap: M.gap, polite: M.polite,
      free: type === 'two' || o.r() < this.d.free, k: informed ? 3 : Math.floor(o.r() * 3), dest: to.stops ? to.stops[0] : to.link, stops: to.stops ? [...to.stops.slice(1), to.link] : null, ds: to.s ?? Infinity,
      path: null, s: 0, v: 0, acc: 0, y: 0, yt: 0, yb: 0, nc: null, commit: null, since: -1, wait: 0, need: 0, ny: 0, born: this.t, freeT: 0, dist: 0, lc: this.t + o.r() * 2, ph: Math.floor(o.r() * 4), tin: 0, denied: false, still: 0, warm: this.t >= this.warm,
    };
  }
  enter(o, v) {
    const l = this.net.links[o.link], s = o.s || 0; v.nc = this.turn(v, l); if (v.nc === undefined) { return true; }
    let best = null;
    for (let k = 0; k < l.lanes; k++) {
      if (s > 0 && k > 0) break; // from a plot: pull out into the kerb lane
      const y = (k + 0.5) * l.laneW; let ahead = Infinity, va = l.speed, back = Infinity, vb = 0;
      for (const u of l.veh) if (Math.abs(u.y - y) < (u.w + v.w) / 2 + 0.3 || Math.abs(u.yt - y) < (u.w + v.w) / 2 + 0.3) { if (u.s >= s) { const g = u.s - u.len - s; if (g < ahead) { ahead = g; va = u.v; } } else { const g = s - v.len - u.s; if (g < back) { back = g; vb = u.v; } } }
      if (ahead < v.s0 + 0.5 || (s > 0 && back < 2 + vb * 1.5)) continue;
      const ok = !v.nc || (k >= v.nc.lo && k <= v.nc.hi) ? 0 : -30, score = Math.min(ahead, 120) + ok + (k === 0 ? 1 : 0);
      if (!best || score > best.score) best = { y, score, ahead, va };
    }
    if (!best) return false;
    const vs = s > 0 ? 1.5 : Math.min(l.speed * v.vf, best.ahead === Infinity ? 99 : Math.max(best.va, (best.ahead - v.s0) / v.T)), room = best.ahead - v.s0;
    v.v = s > 0 ? vs : Math.max(0, Math.min(vs, Math.sqrt(Math.max(0, best.va * best.va + 2 * v.b * room)))); if (s === 0 && best.ahead < v.s0 + v.v * v.T * 0.6) return false;
    v.path = l; v.s = s; v.y = v.yt = best.y; v.tin = this.t; insert(l.veh, v); this.n++; if (v.warm) l.st.in++;
    return true;
  }
  /** The turn a driver means to take at the end of this link (null = the trip ends here, undefined = no way). */
  turn(v, l) { while (l.i === v.dest && v.stops?.length) v.dest = v.stops.shift(); if (l.i === v.dest) return null; const c = this.tree(v.dest, v.k)[l.i]; return c < 0 ? undefined : this.net.conns[c]; }

  lights() {
    for (const j of this.sig) {
      const p = j.plan; let u = (((this.t + p.offset) % p.cycle) + p.cycle) % p.cycle;
      for (const ph of p.phases) {
        const st = u < 0 ? 'r' : u < ph.green ? 'g' : u < ph.green + p.amber ? 'y' : 'r', end = u - ph.green - p.amber;
        for (const i of ph.links) { const l = this.net.links[i]; if (l.light !== st && st === 'g') j.sneak.set(i, 0); l.light = st; l.redFor = u < 0 ? 99 : Math.max(0, end); }
        u = u < ph.green + p.amber + p.red ? (u < 0 ? u : -1e9) : u - ph.green - p.amber - p.red;
      }
    }
  }

  /** May this driver go into the junction now? */
  allowed(v, c, dist) {
    const j = c.j, l = c.from; if (j.control === 'none') return true;
    const lane = Math.max(0, Math.min(l.lanes - 1, Math.floor(v.yt / l.laneW)));
    if (lane < c.lo || lane > c.hi) {
      v.why = 'lane'; if (v.wait < 6 || dist > 4) return false;
      for (const q of l.conns) if (q !== c && lane >= q.lo && lane <= q.hi && this.tree(v.dest, v.k)[q.to.i] >= 0) { v.nc = q; return false; } // missed the turn: go on and find another way
    }
    if (j.control === 'allway' && !(v.wait > 0 && dist < 8)) { v.why = 'stop'; return false; } // everyone stops here, whoever is about
    if (j.control === 'signal') {
      if (l.light === 'r') { const k = j.sneak.get(l.i) || 0; if (!(c.rank === 0 && c.kind === 'far' && dist < 2.5 && l.redFor < 1.2 && k < 2 && v.since < this.t - 3)) { v.why = 'red'; return false; } v.sneak = true; }
      else if (l.light === 'y' && dist > (v.v * v.v) / 5.5) { v.why = 'red'; return false; }
      else v.sneak = l.light === 'y' && c.rank === 0;
    }
    // room to leave the junction on the other side
    const o = c.to, yb = this.landing(v, c), joins = o.round && !l.round && o.ring; if (joins && !this.roomOn(joins, v, c, yb)) { v.why = 'full'; return false; } let back = Infinity, vb = 99;
    for (let k = o.veh.length - 1; k >= 0; k--) { const u = o.veh[k]; if (Math.abs(u.y - yb) < (u.w + v.w) / 2 + 0.2) { back = u.s - u.len; vb = u.v; break; } }
    let due = 0; for (const q of o.from.conns) if (q.to === o) { for (const u of q.veh) if (Math.abs(u.yb - yb) < (u.w + v.w) / 2 + 0.2) due += u.len + u.s0; if (q !== c) for (const u of q.pend) if (u !== v) due += u.len + u.s0; }
    if (!(l.round && o.round) && vb < 2.5 && back - due < Math.min(v.len + 1.5, o.len * 0.8) && (v.wait < 60 || o.pocket)) { v.why = 'full'; return false; }
    // the paths that cross this one
    const tl = c.v, patience = Math.max(GIVE.floor, 1 - v.wait / GIVE.ease);
    for (const f of c.conf) {
      const d = f.c, din = dist + f.me - 1.5, tin = reach(din, v.v, tl, v.a), tout = reach(din + v.len + 3, v.v, tl, v.a);
      const clash = (u, p) => { // u is in the junction, or sure to go: p metres along its path
        if (p - u.len > f.it + 1) return false;
        if (f.merge && Math.abs(u.yb - yb) > (u.w + v.w) / 2 + 0.2) return false;
        const a = reach(f.it - p - 1.5, u.v, d.v, u.a), b = reach(f.it - p + u.len + 1.5, u.v, d.v, u.a); return !(tout + 0.3 < a || b + 0.2 < tin);
      };
      for (const u of d.veh) if (clash(u, u.s)) { v.why = 'box'; return false; }
      for (const u of d.pend) if (u !== v && clash(u, u.s - d.from.len)) { v.why = 'box'; return false; }
      if (joins && d.from.round) { const need = v.gap * patience * GIVE.round; for (const [u, du] of this.coming(d)) { if (u.commit || (u.v < 0.5 && u.denied)) continue; if (tin + need > (du + f.it - 1.5) / Math.max(u.v, u.v < 2 ? 3 : 0.1)) { v.why = 'yield'; return false; } } continue; }
      if (v.sneak || d.rank < c.rank || !d.from.veh.length) continue;
      if (j.control === 'signal' && d.from.light !== 'g') continue;
      const need = v.gap * patience * (j.control === 'signal' ? GIVE.light : d.from.prio <= l.prio ? GIVE.turn : !f.merge ? GIVE.cross : c.kind === 'far' ? GIVE.far : GIVE.near); let seen = 0, walls = null;
      for (const u of d.from.veh) {
        const du = d.from.len - u.s, sp = Math.max(u.v, 0.1), eta = (du + f.it - 1.5) / Math.max(sp, u.v < 2 ? 3 : 0); if (eta > 14 || ++seen > 6) break;
        if (walls && walls.some((q) => Math.abs(q.y - u.y) < (q.w + u.w) / 2 + 0.2)) continue; // stuck behind someone who is waiting
        if (u.v < 0.5 && u.denied && !u.commit) (walls = walls || []).push(u);
        if (u.nc !== d || u.commit) continue;
        if (d.rank === c.rank) { if (!(u.since >= 0 && u.since < (v.since < 0 ? this.t : v.since)) || u.denied && u.why !== 'box') continue; if (tout + 0.5 < eta) continue; v.why = 'yield'; return false; }
        if (u.v < 0.5 && u.denied) continue; // held up itself
        if (f.merge && Math.abs((u.yt / d.from.laneW) - 0.5 - Math.round(u.yt / d.from.laneW - 0.5)) < 0.3 && this.landLane(d, u) !== this.landLane(c, v)) continue;
        if (tout + need > eta) { v.why = 'yield'; return false; }
      }
    }
    return true;
  }
  /** Room on a roundabout for one more: a ring that is full cannot turn, so nobody joins one that nearly is, or while the way they leave by is blocked. */
  roomOn(ring, v, c, yb) {
    const size = (u) => (u.len + u.s0) * (u.free ? Math.min(1, (u.w + 0.6) / c.to.laneW) : 1); let used = size(v); for (const p of ring.parts) for (const u of p.veh) used += size(u); for (const p of ring.parts) if (p.conns) for (const q of p.from.conns) if (!q.from.round) for (const u of [...q.veh, ...q.pend]) if (u !== v) used += size(u);
    if (used > ring.room * GIVE.full) return false;
    for (const u of [...c.pend, ...c.veh]) if (u !== v && Math.abs(u.y - v.y) > (u.w + v.w) / 2 && Math.abs((c.veh.includes(u) ? u.yb : this.landing(u, c)) - yb) < (u.w + v.w) / 2 + 0.2 && !(u.path === c && u.s - u.len > 2)) return false; // two abreast into one lane: one after the other
    if (v.wait < 60) { const T = this.tree(v.dest, v.k); let l = c.to; for (let k = 0; k < 40 && l.round && T[l.i] >= 0; k++) l = this.net.conns[T[l.i]].to; const u = l.round ? null : l.veh[l.veh.length - 1]; if (u && u.v < 1 && u.s - u.len < Math.min(v.len + 1.5, l.len * 0.8)) return false; }
    return true;
  }
  /** Who is coming round and will cross the end of d.from into d: [driver, metres to that line], from as far back as matters. */
  coming(d) {
    const out = []; let on = d, back = 0; const goes = (u, q) => this.tree(u.dest, u.k)[q.from.i] === q.i; for (const u of d.from.veh) if (u.nc === d) out.push([u, d.from.len - u.s]);
    const walk = (q, back, deep) => { const l = q.from; for (const p of l.from.conns) if (p.to === l) { const far = back + l.len; for (const u of p.veh) if (goes(u, q) && (q === d || goes(u, d))) out.push([u, far + p.len - u.s]); if (!p.from.round) continue; for (const u of p.from.veh) if (u.nc === p && goes(u, q) && (q === d || goes(u, d))) out.push([u, far + p.len + p.from.len - u.s]); if (deep && far + p.len < 45) walk(p, far + p.len, deep - 1); } }; walk(d, 0, 4);
    return out;
  }
  landLane(c, v) { const k = Math.max(c.lo, Math.min(c.hi, Math.floor(v.yt / c.from.laneW))); return c.map[k]; }
  landing(v, c) { const l = c.from, o = c.to, k = Math.max(c.lo, Math.min(c.hi, Math.floor(v.yt / l.laneW))), off = v.yt - (k + 0.5) * l.laneW, y = (c.map[k] + 0.5) * o.laneW + off; return Math.max(v.w / 2 + 0.2, Math.min(o.W - v.w / 2 - 0.2, y)); }

  think(v, p, i) {
    const link = p.conns !== undefined, V = p.veh, lim = Math.min((link ? p.speed : p.v) * v.vf, v.vmax);
    let v0 = lim, gapMin = 0; const dist = p.len - v.s; v.vfree = lim;
    const nc = v.nc;
    if (link && nc) { const vt = nc.yields ? Math.min(nc.v, nc.to.round ? GIVE.slow : GIVE.look) : nc.v; if (vt < v0) v0 = Math.min(v0, Math.sqrt(vt * vt + 2 * 1.4 * Math.max(0, dist))); }
    let acc = idmFree(v.v, v0, v.a), front = true; const T = v.T, s0 = v.s0;
    const block = (gap, vl) => { const x = idmFree(v.v, v0, v.a) + idmBlock(v.v, gap, vl, v.a, v.b, T, s0); if (x < acc) acc = x; };
    const lo = Math.min(v.y, v.yt) - v.w / 2 - 0.15, hi = Math.max(v.y, v.yt) + v.w / 2 + 0.15;
    for (let k = i - 1; k >= 0; k--) {
      const u = V[k], ulo = Math.min(u.y, u.yt) - u.w / 2, uhi = Math.max(u.y, u.yt) + u.w / 2, g = u.s - u.len - v.s;
      const hit = link ? ulo < hi && uhi > lo : Math.abs(u.y - v.y) < (u.w + v.w) / 2 + 0.1 || Math.abs(u.yb - v.yb) < (u.w + v.w) / 2 + 0.1;
      if (hit) { if (g > -u.len * 0.6 || u.s > v.s + 0.3) { block(g, u.v); front = false; } break; }
      if (u.need && link && v.polite > 0 && g > 1 && g < 22 && Math.abs(u.ny - v.y) < (u.w + v.w) / 2 + 0.2 && acc > -1.5) { const x = Math.max(-1.5, idmFree(v.v, v0, v.a) + idmBlock(v.v, g + 1, u.v, v.a, v.b, T, s0)); if (x < acc) acc = x; } // lets someone in
      if (g > v.v * 5 + 25) break;
    }
    v.front = front; v.denied = false;
    if (link) {
      if (nc === null || nc === undefined) { if (v.ds < p.len) { /* the trip ends along this street */ } }
      else {
        const look = (v.v * v.v) / 4 + v.v * 2 + 10;
        if (front && dist < look) {
          if (v.since < 0 && dist < 15) v.since = this.t;
          if (!v.commit) {
            const c0 = nc, ok = this.allowed(v, nc, dist);
            if (ok && v.nc === c0) { if (dist < (v.v * v.v) / 6 + v.v * this.dt + 1.5) { v.commit = nc; nc.pend.push(v); if (v.sneak) { nc.j.sneak.set(p.i, (nc.j.sneak.get(p.i) || 0) + 1); v.sneak = false; } } }
            else { v.denied = true; block(dist + Math.min(1.2, s0 - 0.2), 0); } // a stopped driver ends up s0 from what is ahead: that has to be short of the line for the closest of them too
          }
        }
        // the ones already through the line, and the start of the next street
        if (front) {
          let ahead = false;
          for (const q of nc.from.conns) for (let k = q.veh.length - 1; k >= 0; k--) {
            const u = q.veh[k]; if (q !== nc && u.s - u.len > 6) continue;
            const hit = q === nc ? Math.abs(u.y - v.yt) < (u.w + v.w) / 2 + 0.1 || (u.s > 3 && Math.abs(u.yb - this.landing(v, nc)) < (u.w + v.w) / 2 + 0.1) : Math.abs(u.y - v.yt) < (u.w + v.w) / 2 + 0.1;
            if (hit) { block(dist + u.s - u.len, u.v); if (q === nc) ahead = true; if (q === nc) break; }
          }
          if (!ahead && dist + nc.len < look + 30) this.nextStreet(v, nc, dist + nc.len, this.landing(v, nc), block);
        }
      }
    } else if (front) this.nextStreet(v, p, dist, v.yb, block);
    return Math.max(-8, acc);
  }
  nextStreet(v, c, d, yb, block) {
    const O = c.to.veh; for (let k = O.length - 1; k >= 0; k--) { const u = O[k]; if (Math.abs(u.y - yb) < (u.w + v.w) / 2 + 0.15 || Math.abs(u.yt - yb) < (u.w + v.w) / 2 + 0.15) { block(d + u.s - u.len, u.v); return; } if (u.s > 80) return; }
    // others still in the junction and bound for the same place, ahead of this one
    for (const f of c.conf) if (f.merge && f.c.to === c.to) for (const u of f.c.veh) { const du = f.c.len - u.s; if (du < d && Math.abs(u.yb - yb) < (u.w + v.w) / 2 + 0.15) block(d - du - u.len, u.v); }
  }

  /** Moving across the road: for the turn ahead, or because it is better there (MOBIL). */
  shift(v, l, i) {
    const dist = l.len - v.s, c = v.nc, lw = l.laneW, lane = Math.max(0, Math.min(l.lanes - 1, Math.floor(v.y / lw))); v.need = 0;
    if (dist < 2) return;
    let want = 0; if (c && dist < 260) want = lane < c.lo ? 1 : lane > c.hi ? -1 : 0;
    const steps = v.free ? [0.6, -0.6, 1.2, -1.2, 1.8, -1.8] : l.lanes > 1 ? [lw, -lw] : [];
    if (v.free && l.lanes > 1 && want) steps.push(lw * want);
    if (!steps.length) return;
    const V = l.veh, ahead = v.v * 5 + 25, behind = 45;
    const look = (y) => { // the nearest one ahead and behind at that place across the road (V is sorted, front first)
      let ga = 200, va = 99, fo = null, gb = Infinity; const hit = (u) => { const m = (u.w + v.w) / 2 + 0.18; return Math.abs(u.y - y) < m || Math.abs(u.yt - y) < m; };
      for (let k = i - 1; k >= 0; k--) { const u = V[k]; if (u.s - u.len - v.s > ahead) break; if (hit(u)) { ga = u.s - u.len - v.s; va = u.v; break; } }
      for (let k = i + 1; k < V.length; k++) { const u = V[k]; if (v.s - v.len - u.s > behind) break; if (hit(u)) { gb = v.s - v.len - u.s; fo = u; break; } }
      return { ga, va, fo, gb };
    };
    const v0 = Math.min(l.speed * v.vf, v.vmax), A = (g, vl) => idmFree(v.v, v0, v.a) + idmBlock(v.v, Math.max(0.2, g), vl, v.a, v.b, v.T, v.s0), F = (u, g) => idmFree(u.v, Math.min(l.speed * u.vf, u.vmax), u.a) + idmBlock(u.v, Math.max(0.2, g), v.v, u.a, u.b, u.T, u.s0);
    const stop = v.denied || l.light !== 'g', cap = stop ? dist + 1 : 200, now = look(v.y), aNow = A(Math.min(now.ga, cap), now.ga < cap ? now.va : stop ? 0 : 99);
    let best = null; const urgent = want ? 60 / Math.max(12, dist) : 0;
    for (const d of steps) {
      const y = v.free ? v.y + d : (lane + 0.5) * lw + d; if (y < v.w / 2 + 0.2 || y > l.W - v.w / 2 - 0.2) continue;
      const nl = Math.floor(y / lw); if (!want && c && dist < 150 && (nl < c.lo || nl > c.hi)) continue;
      const g = look(y); if (g.ga < 0.4 || g.gb < 0.4) { if (want && Math.sign(d) === want) { v.need = 1; v.ny = y; } continue; }
      const af = g.fo ? F(g.fo, g.gb) : 0, safe = want && Math.sign(d) === want ? -3 - Math.min(2, urgent) : -2.5; if (af < safe) { if (want && Math.sign(d) === want) { v.need = 1; v.ny = y; } continue; }
      const mine = A(Math.min(g.ga, cap), g.ga < cap ? g.va : stop ? 0 : 99) - aNow, theirs = g.fo ? Math.max(0, F(g.fo, Math.max(0.3, g.gb + v.len + Math.min(g.ga, 50))) - af) : 0;
      const gain = Math.max(-8, mine) - v.polite * theirs + (want ? Math.sign(d) * want * (1.5 + 6 * urgent) : 0) - 0.05 * Math.abs(d);
      if (gain > (v.free ? 0.25 : 0.2) && (!best || gain > best.gain)) best = { gain, y };
    }
    if (best) { v.yt = best.y; v.lc = this.t + (v.free ? 1.5 : 4); v.need = 0; }
  }

  step() {
    const dt = this.dt, rec = this.t >= this.warm, T = this.T; this.spawn(); this.lights();
    this.tick = (this.tick || 0) + 1;
    for (const p of this.P) { const V = p.veh; for (let i = 0; i < V.length; i++) V[i].acc = this.think(V[i], p, i); }
    if (rec) T.seconds += dt;
    const moved = [];
    for (const p of this.P) {
      const V = p.veh; if (!V.length) continue; const link = p.conns !== undefined; let q = 0, away = false;
      for (let i = 0; i < V.length; i++) {
        const v = V[i], v1 = Math.max(0, v.v + v.acc * dt), ds = v.acc < 0 && v1 === 0 ? (v.v * v.v) / (-2 * v.acc) : ((v.v + v1) / 2) * dt;
        if (v.v > 1.4 && v1 <= 1.4 && rec) T.stops++;
        v.v = v1; v.s += ds; v.dist += ds;
        if (v.yt !== v.y) { const r = Math.min(1.1, 0.12 + 0.35 * v.v) * dt, d = v.yt - v.y; v.y = Math.abs(d) <= r ? v.yt : v.y + Math.sign(d) * r; }
        if (v.v < 1.4) { v.wait += dt; q++; } else if (v.v > 4) v.wait = 0;
        v.still = v.v < 0.15 && v.front && v.why !== 'red' ? v.still + dt : 0; if (v.why === 'red' && v.v < 0.15) v.why = '';
        const lost = Math.max(0, 1 - v.v / v.vfree) * dt; v.freeT += dt - lost;
        if (rec) { T.vehSec += dt; T.dist += ds; T.delay += lost; if (link) { p.st.present += dt; p.st.dist += ds; p.st.delay += lost; p.to.delay += lost; } else p.j.delay += lost; }
        if (v.still > this.patience) { T.gaveUp++; v.gone = true; away = true; continue; }
        if (link && v.nc === null && v.s >= Math.min(v.ds, p.len)) { this.finish(v, rec); v.gone = true; away = true; continue; }
        if (v.s >= p.len) { v.gone = false; moved.push(v); away = true; v.moving = true; }
      }
      if (link && rec) { p.st.stopped += q * dt; if (q > p.st.maxq) p.st.maxq = q; }
      if (away) { p.veh = V.filter((v) => { if (v.gone) { this.drop(v); return false; } if (v.moving) return false; return true; }); }
      sortDown(p.veh);
    }
    for (const v of moved) this.pass(v, rec);
    for (const l of this.net.links) for (let i = 0; i < l.veh.length; i++) { const v = l.veh[i]; if (this.t >= v.lc && v.y === v.yt && (this.tick + v.ph) % 2 === 0 && !v.commit) this.shift(v, l, i); }
    this.t += dt;
    if (this.tick % 120 === 0) this.minute();
  }
  drop(v) { this.n--; if (v.commit) { const q = v.commit.pend, k = q.indexOf(v); if (k >= 0) q.splice(k, 1); } }
  finish(v, rec) { const T = this.T; if (rec) { T.arrived++; T.ttAll += this.t - v.born; v.path.st.out++; v.path.st.time += this.t - v.tin; } if (rec && v.warm) { T.done++; T.ttDone += this.t - v.born; T.freeDone += v.freeT; T.distDone += v.dist; const b = (T.byType[v.type] = T.byType[v.type] || { n: 0, tt: 0, free: 0 }); b.n++; b.tt += this.t - v.born; b.free += v.freeT; } }
  pass(v, rec) {
    v.moving = false; const p = v.path, over = v.s - p.len;
    if (p.conns !== undefined) {
      const c = v.nc; if (!c) { this.n--; this.finish(v, rec); return; }
      const time = this.t - v.tin; p.tt += (Math.max(time, 0.5) - p.tt) * 0.15; if (rec) { p.st.out++; p.st.time += time; }
      if (v.commit) { const q = v.commit.pend, k = q.indexOf(v); if (k >= 0) q.splice(k, 1); v.commit = null; }
      v.yb = this.landing(v, c); v.path = c; v.s = over; v.yt = v.y; v.since = -1; v.need = 0; insert(c.veh, v); if (rec) { c.j.through++; c.n++; }
    } else {
      const l = p.to; v.path = l; v.s = over; v.y = v.yt = v.yb; v.tin = this.t; v.wait = 0; v.nc = this.turn(v, l); if (v.nc === undefined) { this.n--; this.T.gaveUp++; return; }
      if (rec) l.st.in++; insert(l.veh, v);
    }
  }
  /** Once a minute: what live traffic information would say, and one point on the time line. */
  minute() {
    for (const l of this.net.links) { const V = l.veh; if (!V.length) { const f0 = l.len / l.speed; l.tt += (f0 - l.tt) * 0.3; continue; } let s = 0; for (const v of V) s += this.t - v.tin; s /= V.length; if (s > l.tt) l.tt = s; }
    let k = 0, sp = 0, st = 0; for (const p of this.P) for (const v of p.veh) { k++; sp += v.v; if (v.v < 1.4) st++; }
    this.series.push({ t: this.t, n: k, speed: k ? (sp / k) * 3.6 : 0, stopped: st, waiting: this.origins.reduce((a, o) => a + o.queue.length, 0) });
  }
  run(seconds, every, cb) { const end = this.t + seconds; let k = 0; while (this.t < end - 1e-9) { this.step(); if (cb && ++k % every === 0) cb(this); } return this; }

  /** What the run came to. Delay = time lost against driving at one's own free speed, waiting to get in included. */
  result() {
    const T = this.T, h = T.seconds / 3600 || 1, km = T.dist / 1000, delay = T.delay + T.waitIn;
    return {
      hours: h, trips: T.done / h, asked: T.made / h, arrived: T.arrived / h, onRoad: this.n, waiting: this.origins.reduce((s, o) => s + o.queue.length, 0), gaveUp: T.gaveUp,
      time: T.done ? T.ttDone / T.done : 0, door: T.arrived ? T.ttAll / T.arrived : 0, speed: T.vehSec ? (T.dist / T.vehSec) * 3.6 : 0, km: km / h, delayKm: km ? delay / km : 0, delayTrip: T.made ? delay / T.made : 0, stopsKm: km ? T.stops / km : 0, length: T.done ? T.distDone / T.done : 0,
      links: this.net.links.map((l) => ({ flow: l.st.in / h, speed: l.st.present ? (l.st.dist / l.st.present) * 3.6 : 0, delay: l.st.out ? Math.max(0, l.st.time / l.st.out - l.len / l.speed) : 0, maxq: l.st.maxq })),
      junctions: this.net.junctions.map((j) => ({ delay: j.through ? j.delay / j.through : 0, flow: j.through / h })), byType: T.byType, series: this.series,
    };
  }
}
const turnCost = (c) => { const j = c.j; if (j.control === 'signal') { const p = j.plan, ph = p.phases.find((q) => q.links.includes(c.from.i)), r = p.cycle - (ph ? ph.green : p.cycle / 2); return (r * r) / (2 * p.cycle) + (c.kind === 'far' ? 5 : 0); } if (j.control === 'none') return 0; return c.kind === 'far' ? 6 : c.kind === 'near' ? 2 : c.conf.some((f) => f.c.rank > c.rank) ? 5 : 0.5; };
function insert(V, v) { let i = V.length; while (i > 0 && (V[i - 1].s < v.s || (V[i - 1].s === v.s && V[i - 1].id > v.id))) i--; V.splice(i, 0, v); }
function sortDown(V) { for (let i = 1; i < V.length; i++) { const v = V[i]; let k = i - 1; while (k >= 0 && (V[k].s < v.s || (V[k].s === v.s && V[k].id > v.id))) { V[k + 1] = V[k]; k--; } V[k + 1] = v; } }
export function heap() {
  const K = [], X = []; const h = { size: 0, push(k, x) { let i = K.length; K.push(k); X.push(x); h.size++; while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; X[i] = X[p]; i = p; } K[i] = k; X[i] = x; }, pop() { const r = [K[0], X[0]], k = K.pop(), x = X.pop(), n = K.length; h.size--; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; X[i] = X[c]; i = c; } K[i] = k; X[i] = x; } return r; } }; return h;
}
