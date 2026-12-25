// Who drives where. Traffic through the area enters and leaves at its edges; traffic from homes and work comes from plots and buildings.
// Every number here is an assumption until the user puts in a count, and is reported as one.
import { CLASSES } from './osm.js';
import { nearest } from './geo.js';

/** Vehicle trips in the busiest hour where nearly everyone drives. Starting guesses; `drive` brings them down to the place. */
export const RATES = { home: 0.45, job: 0.22, shop: 2.2 }; // per home, per job, per 100 m² of shop floor
export const PEAKS = { am: { label: 'Morning peak', homeOut: 0.8, workIn: 0.86 }, pm: { label: 'Evening peak', homeOut: 0.36, workIn: 0.18 } };

/** Vehicle trips an hour made and drawn by some homes, jobs and shop floor. */
export function tripsOf({ homes = 0, jobs = 0, shop = 0 }, peak = 'pm', drive = 1) { const K = PEAKS[peak] || PEAKS.pm, hv = homes * RATES.home * drive, jv = jobs * RATES.job * drive, sv = (shop / 100) * RATES.shop * drive; return { out: hv * K.homeOut + jv * (1 - K.workIn) + sv / 2, in: hv * (1 - K.homeOut) + jv * K.workIn + sv / 2 }; }

/** Edge traffic for each way in and out as it is now: a count if the user gave one, else a figure for the class of road. The traffic level is put on in buildDemand, on all trips alike. */
export function gateFlows(net, traffic = {}) {
  const out = [];
  for (const j of net.gates) {
    const i = j.outs.find((l) => l.canStart), o = j.ins.find((l) => l.canEnd); if (!i && !o) continue;
    const l = i || o, C = CLASSES[l.cls], base = C.flow * Math.min(1.6, l.lanes / C.lanes), key = j.key, set = traffic.gates?.[key];
    out.push({ key, name: l.name || C.label, x: j.x, y: j.y, inLink: i ? i.i : -1, outLink: o ? o.i : -1, in: i ? (set?.in ?? base) : 0, out: o ? (set?.out ?? base) : 0, counted: !!set, road: l.road, cls: l.cls });
  }
  return out;
}

/**
 * The same traffic for every option. Closing or narrowing a street does not make its drivers disappear, and a wider one does not make new
 * ones: what comes to a way in that an option takes away goes to the ways in that are left, most to the nearest and busiest. A way in that
 * is new draws its share from the others. `ref` is gateFlows() of today.
 */
export function carryOver(ref, gates) {
  const R = new Map(ref.map((g) => [g.key, g]));
  for (const [k, link] of [['in', 'inLink'], ['out', 'outLink']]) {
    const guess = new Map(gates.map((g) => [g, g[k]])), able = gates.filter((g) => g[link] >= 0), total = ref.reduce((a, g) => a + g[k], 0), had = (g) => { const r = R.get(g.key); return r && r[link] >= 0; };
    let fresh = 0; for (const g of able) if (had(g)) g[k] = R.get(g.key)[k]; else fresh += g[k];
    if (fresh > 0) { const open = able.filter((g) => had(g) && !g.counted), sum = open.reduce((a, g) => a + g[k], 0), f = sum > 0 ? Math.max(0.2, 1 - fresh / sum) : 1; for (const g of open) g[k] *= f; }
    for (const r of ref) {
      if (!(r[k] > 0) || r[link] < 0 || able.some((g) => g.key === r.key)) continue;
      const w = able.map((g) => (guess.get(g) + 1) * Math.exp(-Math.hypot(g.x - r.x, g.y - r.y) / 400)), sw = w.reduce((a, b) => a + b, 0); if (!sw) continue;
      const move = r[k] * (fresh > 0 ? Math.max(0, Math.min(1, (total - able.reduce((a, g) => a + g[k], 0)) / Math.max(1, r[k]))) : 1); able.forEach((g, i) => { const m = (move * w[i]) / sw; g[k] += m; g.moved = (g.moved || 0) + m; });
    }
  }
  return gates;
}

/** Links near a point that a trip can start or end on, nearest first. */
export function nearestLink(net, x, y, want = 'canStart', max = 250) {
  let best = null;
  for (const l of net.links) { if (!l[want] || !l.core || l.rank > 7 || l.len < 14 || l.round) continue; const q = nearest(l.pts, x, y); if (q.d < max && (!best || q.d < best.d)) best = { d: q.d, link: l.i, s: Math.max(8, Math.min(l.len - 5, q.s)) }; }
  return best;
}

const keyOf = (e) => (e.kind === 'gate' ? e.g.key : e.key || `${Math.round(e.x)},${Math.round(e.y)}`);
/**
 * gen: [{ x, y, out, in, name }] vehicles per hour made and drawn by places inside the area.
 * today: today's network, when net is an option's, so that both get the same traffic.
 * Every trip is then taken times traffic.level, counted or not. A gate also has ownIn and ownOut: what comes and goes there today, before
 * the level and before an option moves traffic about, which is what a count is.
 * Returns { origins, total, through, gates } for the simulation.
 */
export function buildDemand(net, traffic = {}, gen = [], today = null) {
  const gates = gateFlows(net, traffic), ends = [], ref = today ? gateFlows(today, traffic) : null, level = traffic.level ?? 1; for (const g of gates) { const q = ref?.find((r) => r.key === g.key) || g; g.ownIn = q.in; g.ownOut = q.out; } if (ref) carryOver(ref, gates);
  for (const g of gates) ends.push({ kind: 'gate', g, x: g.x, y: g.y, out: g.in, in: g.out, from: g.inLink, to: g.outLink, s0: 0, s1: Infinity, name: g.name });
  const local = new Map();
  for (const p of gen) {
    if (!(p.out > 0 || p.in > 0)) continue;
    const a = nearestLink(net, p.x, p.y, 'canStart'), b = nearestLink(net, p.x, p.y, 'canEnd'); if (!a || !b) continue;
    const k = p.key || a.link + ':' + b.link + ':' + Math.round(a.s / 40), e = local.get(k); if (e) { e.out += p.out; e.in += p.in; } else { const n = { kind: 'local', x: p.x, y: p.y, out: p.out, in: p.in, from: a.link, to: b.link, s0: a.s, s1: b.s, name: p.name || '', key: p.key }; local.set(k, n); ends.push(n); }
  }
  const origins = []; let total = 0, through = 0;
  for (const e of ends) {
    if (!(e.out > 0) || e.from < 0) continue;
    const to = [];
    for (const f of ends) {
      if (f === e || !(f.in > 0) || f.to < 0 || f.to === e.from) continue;
      if (e.kind === 'gate' && f.kind === 'gate' && e.g.road === f.g.road && Math.hypot(e.x - f.x, e.y - f.y) < 120) continue;
      const d = Math.hypot(e.x - f.x, e.y - f.y); let w = f.in;
      if (e.kind === 'gate' && f.kind === 'gate') { w *= Math.min(1, d / 400); if (e.g.cls === f.g.cls) w *= 1.6; if (e.g.name && e.g.name === f.g.name) w *= 2.5; } else w *= Math.exp(-d / 2500) * (e.kind === 'local' && f.kind === 'local' ? 0.5 : 1);
      if (w > 0) to.push({ key: keyOf(f), link: f.to, s: f.s1, w, gate: f.kind === 'gate' });
    }
    if (!to.length) continue;
    const sw = to.reduce((s, t) => s + t.w, 0); total += e.out; if (e.kind === 'gate') through += (e.out * to.filter((t) => t.gate).reduce((s, t) => s + t.w, 0)) / sw;
    origins.push({ key: keyOf(e), gate: e.kind === 'gate', counted: !!e.g?.counted, link: e.from, s: e.s0, rate: e.out, name: e.name, to });
  }
  if (traffic.fit) { const more = fitted(net, traffic.fit, origins, gates, today); total += more; through += more; }
  if (level !== 1) { for (const o of origins) o.rate *= level; for (const g of gates) for (const k of ['in', 'out', 'moved', 'now']) if (g[k] != null) g[k] *= level; total *= level; through *= level; }
  return { origins, total, through, gates };
}

/**
 * Tuned to a count (tune.js): the guessed trips through that junction come out and the counted ones go in, each told to pass the two
 * streets of its turn on its way. Where an option has closed one of them the trip still runs, by the best way that is left.
 */
function fitted(net, fit, origins, gates, today) {
  let more = 0; const by = new Map(origins.map((o) => [o.key, o]));
  for (const o of origins) { const c = fit.cut[o.key]; if (!c) continue; const sw = o.to.reduce((s, t) => s + t.w, 0), was = o.rate; for (const t of o.to) t.w *= c[t.key] ?? 1; o.rate *= o.to.reduce((s, t) => s + t.w, 0) / sw; more -= was - o.rate; }
  const old = today ? new Map(today.gates.map((j) => [j.key, j])) : null, gate = (key, link) => { const g = gates.find((q) => q.key === key && q[link] >= 0); if (g) return g; const p = old?.get(key); if (!p) return null; let best = null; for (const q of gates) if (q[link] >= 0) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (!best || d < best.d) best = { d, q }; } return best?.q; };
  const on = (l, road) => l.road === road || l.alias?.includes(road), node = (l, first) => { const m = /@(.+)([<>])(.+)$/.exec(l.id); return (m[2] === '>') === first ? m[1] : m[3]; }, find = (w, first, t) => { let best = net.links.find((l) => l.id === w.id); if (best) return best; let bd = 60; for (const l of net.links) if (on(l, w.road) && node(l, first) === w.node) { const p = l.pts[first ? l.pts.length - 1 : 0], d = Math.hypot(p[0] - t.x, p[1] - t.y); if (d < bd) { bd = d; best = l; } } return best; }; // the piece of that street that reaches the junction
  for (const t of fit.turns) {
    const a = find(t.from, true, t), b = find(t.to, false, t), stops = a && b ? [a.i, b.i] : null;
    for (const [ok, dk, share] of t.ways) {
      const o = gate(ok, 'inLink'), d = gate(dk, 'outLink'), rate = t.rate * share; if (!o || !d || !(rate > 0) || o === d) continue;
      let q = by.get(o.key); if (!q) { q = { key: o.key, gate: true, counted: o.counted, link: o.inLink, s: 0, rate: 0, name: o.name, to: [] }; by.set(o.key, q); origins.push(q); }
      const sw = q.to.reduce((s, x) => s + x.w, 0); if (q.rate > 0 && sw > 0) for (const x of q.to) x.w *= q.rate / sw; q.to.push({ key: d.key, link: d.outLink, s: Infinity, w: rate, gate: true, stops }); q.rate += rate; more += rate;
    }
  }
  for (const g of gates) { const q = by.get(g.key); if (q) g.now = q.rate; } return more;
}
