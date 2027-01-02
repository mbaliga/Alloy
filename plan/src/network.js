// Streets to a drivable network: links (one per direction, with lanes), junctions, the turns through them, which turns conflict,
// who gives way, and signal plans. Pure: the same streets always give the same network.
import { along, cumLength, slice, hyp, cross, lineLength, bounds } from './geo.js';
import { CLASSES } from './osm.js';

const deg = 180 / Math.PI;
export const angleOf = (ux, uy) => Math.atan2(uy, ux) * deg;
const wrap = (a) => { a = ((a + 180) % 360 + 360) % 360 - 180; return a === -180 ? 180 : a; };

/** Cuts the streets where they meet, and where something on the map stops cars (blocks): there both sides are dead ends, each with an end of its own, gathered in `stops`. Streets that only change name keep one piece. */
function segments(roads, blocks, stops) {
  const uses = new Map();
  roads.forEach((r, ri) => r.nodes.forEach((n, i) => { const u = uses.get(n); if (u) u.push([ri, i]); else uses.set(n, [[ri, i]]); }));
  const same = (a, b) => a.cls === b.cls && a.speed === b.speed && a.laneW === b.laneW && !!a.round === !!b.round && !!a.bus === !!b.bus;
  const shut = (n) => blocks.has(n) && uses.get(n).reduce((k, [ri, i]) => k + (i === 0 || i === roads[ri].nodes.length - 1 ? 1 : 2), 0) === 2, end = (n, r, k) => { if (!shut(n)) return n; const own = `${n}~${r.id}.${k}`; stops.add(own); return own; }; // where a third street meets it, it is a junction
  const cut = (n) => {
    if (shut(n)) return true; const u = uses.get(n); if (u.length === 1) { const [ri, i] = u[0]; return i === 0 || i === roads[ri].nodes.length - 1; }
    return true;
  };
  const segs = [];
  roads.forEach((r, ri) => {
    let start = 0;
    for (let i = 1; i < r.nodes.length; i++) if (cut(r.nodes[i])) {
      const pts = r.pts.slice(start, i + 1), len = lineLength(pts);
      if (len > 0.05) segs.push({ road: r, ri, a: end(r.nodes[start], r, 'a'), b: end(r.nodes[i], r, 'b'), pts, len, ids: r.nodes.slice(start, i + 1), edge0: start === 0 && r.edge0, edge1: i === r.nodes.length - 1 && r.edge1, dead: false });
      start = i;
    }
  });
  // join two pieces that meet end to end and are the same street in all that matters
  const at = new Map(); const add = (n, s) => { const l = at.get(n); if (l) l.push(s); else at.set(n, [s]); };
  for (const s of segs) { add(s.a, s); add(s.b, s); }
  for (const [n, l] of at) {
    const live = l.filter((s) => !s.dead); if (live.length !== 2 || live[0] === live[1]) continue;
    let [p, q] = live; if (!same(p.road, q.road)) continue;
    if (p.a === p.b || q.a === q.b) continue;
    if (p.b !== n) { if (q.b === n) [p, q] = [q, p]; else { if (q.a === n && p.a === n) { if (q.road.b === 0 || p.road.b === 0) continue; rev(p); } } }
    if (p.b !== n) continue;
    if (q.a !== n) { if (q.b === n) { if (q.road.b === 0 && p.road.b === 0) continue; if (q.road.b === 0 || p.road.b === 0) continue; rev(q); } else continue; }
    if (f(p) !== f(q) || b(p) !== b(q)) continue;
    p.pts = [...p.pts, ...q.pts.slice(1)]; p.ids = [...p.ids, ...q.ids.slice(1)]; p.len += q.len; p.b = q.b; p.edge1 = q.edge1; p.alias = [...(p.alias || []), q.road.id, ...(q.alias || [])]; q.dead = true;
    const l2 = at.get(q.b); l2.splice(l2.indexOf(q), 1, p); l.length = 0;
  }
  return segs.filter((s) => !s.dead);
}
function rev(s) { s.pts = [...s.pts].reverse(); s.ids = [...s.ids].reverse(); [s.a, s.b] = [s.b, s.a]; [s.edge0, s.edge1] = [s.edge1, s.edge0]; s.flip = !s.flip; }
const f = (s) => (s.flip ? s.road.b : s.road.f), b = (s) => (s.flip ? s.road.f : s.road.b);

/** Controls that work a whole crossing at once, whichever of its corners they are set at. */
const WHOLE = new Set(['signal', 'allway']), WIDE = 30, HOLD = 12; // metres between the two sides of a divided road that is still one crossing; and the room a bus needs to wait between them
/**
 * Junction clusters: corners a few metres apart act as one junction. A divided road is crossed at two corners or four, up to 30 m apart:
 * those are one crossing (`group`), and one junction too as soon as signals or an all-way stop work it, on the map or set by the user, or
 * where a bus has no room to wait between the two sides. Else each side is a junction of its own, and drivers wait in between. all: the same with the closed streets still in.
 */
function clusters(segs, signals = [], ctl = {}, all = null) {
  const pos = new Map(); for (const s of segs) { pos.set(s.a, s.pts[0]); pos.set(s.b, s.pts[s.pts.length - 1]); }
  const par = new Map(); for (const n of pos.keys()) par.set(n, n);
  const find = (n) => { while (par.get(n) !== n) { par.set(n, par.get(par.get(n))); n = par.get(n); } return n; };
  const degree = new Map(); for (const s of segs) { degree.set(s.a, (degree.get(s.a) || 0) + 1); degree.set(s.b, (degree.get(s.b) || 0) + 1); }
  const sigSet = new Set(signals), nearSig = new Set(), reach = new Set(), ends = new Map(), oneWay = new Set(); for (const s of segs) { for (const n of [s.a, s.b]) { const l = ends.get(n); if (l) l.push(s); else ends.set(n, [s]); if (!f(s) || !b(s)) oneWay.add(n); } }
  for (const s of segs) { const c = cumLength(s.pts); s.ids.forEach((n, i) => { if (!sigSet.has(n)) return; if (c[i] <= 40) reach.add(s.a); if (s.len - c[i] <= 40) reach.add(s.b); for (const at of owner(s, i, c)) nearSig.add(at); }); }
  /** The junction a signal on the map belongs to: the one it stands on, else the first one along the street within 40 m, ahead of it where traffic goes one way. A side street a little further on is not part of it. */
  function owner(s, i, c) {
    if ((i === 0 || i === s.ids.length - 1) && degree.get(s.ids[i]) >= 3) return [s.ids[i]]; const q = [], seen = new Map(), go = (t, n, d) => { if (d <= 40 && !(seen.get(n) <= d)) { seen.set(n, d); q.push([d, n, t]); } }; if (b(s) || !f(s)) go(s, s.a, c[i]); if (f(s) || !b(s)) go(s, s.b, s.len - c[i]);
    while (q.length) { q.sort((x, y) => x[0] - y[0]); const [d, n, from] = q.shift(); if (degree.get(n) >= 3) return [n]; for (const t of ends.get(n)) if (t !== from) { if (t.a === n && f(t)) go(t, t.b, d + t.len); if (t.b === n && b(t)) go(t, t.a, d + t.len); } } return [];
  }
  /** Which way traffic goes on the one-way pieces that cross s at one of its ends. */
  const over = (s, n) => { const u = dirAt(s, n); return ends.get(n).filter((t) => t !== s && t.a !== t.b && !(f(t) && b(t))).map((t) => { const d = dirAt(t, n), k = (t.a === n) === f(t) > 0 ? 1 : -1; return [d[0] * k, d[1] * k]; }).filter((d) => Math.abs(d[0] * u[1] - d[1] * u[0]) > 0.7); };
  /** Does this short piece lead from one side of a divided road to the other? Then its two ends are corners of one crossing. */
  const pairs = new Set(), divided = (s) => s.len < WIDE && (all?.pairs.has(s.a + '|' + s.b) || all?.pairs.has(s.b + '|' + s.a) || over(s, s.a).some((p) => over(s, s.b).some((q) => p[0] * q[0] + p[1] * q[1] < -0.7)));
  const short = segs.filter((s) => !s.road.round && s.a !== s.b && s.len <= WIDE && !(degree.get(s.a) < 3 && degree.get(s.b) < 3) && degree.get(s.a) >= 2 && degree.get(s.b) >= 2).sort((x, y) => x.len - y.len), wide = new Set(short.filter(divided)); for (const s of wide) pairs.add(s.a + '|' + s.b);
  const near = (s) => s.len <= 13 || (s.len < WIDE && reach.has(s.a) && reach.has(s.b) && ((nearSig.has(s.a) && nearSig.has(s.b)) || (oneWay.has(s.a) && oneWay.has(s.b)))); // the corners of a divided road with signals
  const unite = (par, find, ok) => {
    const box = new Map(); for (const [n, p] of pos) box.set(n, [p[0], p[1], p[0], p[1]]);
    for (const s of short) {
      if (!ok(s)) continue; const a = find(s.a), q = find(s.b); if (a === q) continue;
      const A = box.get(a), Q = box.get(q), U = [Math.min(A[0], Q[0]), Math.min(A[1], Q[1]), Math.max(A[2], Q[2]), Math.max(A[3], Q[3])]; if (Math.hypot(U[2] - U[0], U[3] - U[1]) > 48) continue;
      par.set(q, a); box.set(a, U);
    }
  };
  const up = new Map([...pos.keys()].map((n) => [n, n])), group = (n) => { while (up.get(n) !== n) { up.set(n, up.get(up.get(n))); n = up.get(n); } return n; }; unite(up, group, (s) => near(s) || wide.has(s));
  const held = new Set(all?.held || []), on = new Set(); for (const n of pos.keys()) if (held.has(n) || nearSig.has(n) || (Object.hasOwn(ctl, n) && WHOLE.has(ctl[n].type))) on.add(group(n)); for (const n of pos.keys()) if (on.has(group(n))) held.add(n);
  const width = (t) => (t.road.f + t.road.b) * t.road.laneW, gap = (s) => s.len - [s.a, s.b].reduce((m, n) => m + Math.max(0, ...ends.get(n).filter((t) => t !== s && !(f(t) && b(t))).map(width)) / 2, 0); // free road between the two sides
  unite(par, find, (s) => near(s) || (wide.has(s) && (held.has(s.a) || gap(s) < HOLD)));
  return { pos, find, nearSig, group, held, pairs };
}
/** The direction of a piece where it leaves one of its ends. */
function dirAt(s, n) { const P = s.pts, k = P.length - 1, [p, q] = s.a === n ? [P[0], P[1]] : [P[k], P[k - 1]], l = hyp(p, q) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }

/** What each kind of junction has been checked against, for the card and the comparison. validation/RESULTS.md says the same at length. */
export const CHECKED = {
  signal: { ok: true, text: 'Checked against published figures: how fast a queue leaves a green light, and the delay at a signal.' },
  priority: { ok: true, text: 'Set to the published figures for how many get across or join from a side road. The figures are for one side road at a time and drivers who keep lanes.' },
  roundabout: { ok: true, text: 'Checked against the published curves for one lane round.' },
  allway: { ok: false, text: 'Not checked against anything. Plan’s drivers slow down and go in the order they came, which is likely quicker than on a real street, so do not choose an option for the time it saves here.' },
};

/**
 * roads: [{ id, cls, name, f, b, speed, laneW, nodes, pts, round, closed }]
 * opt: { left, signals: [node ids], signs: [{ at, kind, all, dir }], control: { corner: {...} }, turns: [{ kind, from, via, to }], blocks: [node ids], box }
 * A junction has `key`, its lowest corner; `nodes`, its corners; `crossing`, the corners of the whole crossing it is part of, which for a
 * divided road with give way is more than its own; and `setAt`, the corner of that crossing its control is kept under.
 */
export function buildNetwork(roads, opt = {}) {
  const left = !!opt.left, side = left ? 1 : -1, real = roads.filter((r) => r.f + r.b > 0 && r.pts.length > 1), ctl = opt.control || {};
  const shut = real.some((r) => r.closed), blocks = new Set(opt.blocks), stops = new Set(), segs = segments(shut ? real.filter((r) => !r.closed) : real, blocks, stops), whole = shut ? clusters(segments(real, blocks, new Set()), opt.signals, ctl) : null, { pos, find, nearSig, group } = clusters(segs, opt.signals, ctl, whole);
  const J = new Map();
  for (const n of pos.keys()) { const r = find(n); let j = J.get(r); if (!j) J.set(r, j = { key: '', nodes: [], ins: [], outs: [], x: 0, y: 0, ways: 0, conns: [], gate: false, control: 'priority' }); j.nodes.push(n); }
  for (const j of J.values()) { j.nodes.sort(); j.key = j.nodes[0]; for (const n of j.nodes) { const p = pos.get(n); j.x += p[0] / j.nodes.length; j.y += p[1] / j.nodes.length; } }
  const jOf = (n) => J.get(find(n));
  // closing one arm can take away the very corner a junction is known by: what was set there still holds for the corners that are left
  const kin = new Map(), lost = new Map();
  if (whole) {
    const full = whole, groups = new Map(); for (const n of full.pos.keys()) { const r = full.find(n), g = groups.get(r); if (g) g.push(n); else groups.set(r, [n]); }
    for (const g of groups.values()) { g.sort(); const here = [...new Set(g.filter((n) => pos.has(n)).map(jOf))]; for (const j of here) kin.set(j, [...(kin.get(j) || []), ...g]); if (here.length) for (const n of g) if (!pos.has(n)) lost.set(n, here[0]); for (const n of g) if (full.nearSig.has(n)) for (const j of here) j.lit = true; }
  }
  const C0 = whole || { pos, group }, sets = new Map(); for (const n of C0.pos.keys()) { const g = C0.group(n), l = sets.get(g); if (l) l.push(n); else sets.set(g, [n]); }
  for (const j of J.values()) { j.crossing = [...new Set(j.nodes.flatMap((n) => sets.get(C0.group(n)) || [n]))].sort(); j.corners = j.crossing.map((n) => C0.pos.get(n) || pos.get(n)); }
  const ext = segs.filter((s) => jOf(s.a) !== jOf(s.b) || s.len > 48); // pieces inside one junction are part of it
  for (const s of ext) { jOf(s.a).ways++; jOf(s.b).ways++; }
  const B = opt.box, nearEdge = (n) => { if (!B) return false; const p = pos.get(n); return p[0] < B[0] + 35 || p[1] < B[1] + 35 || p[0] > B[2] - 35 || p[1] > B[3] - 35; };
  for (const s of ext) { if (jOf(s.a).ways === 1 && !stops.has(s.a) && (s.edge0 || nearEdge(s.a))) jOf(s.a).gate = true; if (jOf(s.b).ways === 1 && !stops.has(s.b) && (s.edge1 || nearEdge(s.b))) jOf(s.b).gate = true; }

  // ── links
  // a small ring is too short to change lanes on, whatever the map says: it is driven as one wide lane
  const tight = new Set(), rs = ext.filter((s) => s.road.round); for (const s of rs) { if (tight.has(s)) continue; const g = [s], at = new Set([jOf(s.a), jOf(s.b)]); for (let k = -1; k !== g.length;) { k = g.length; for (const t of rs) if (!g.includes(t) && (at.has(jOf(t.a)) || at.has(jOf(t.b)))) { g.push(t); at.add(jOf(t.a)); at.add(jOf(t.b)); } } if (g.reduce((a, t) => a + t.len, 0) < 220) for (const t of g) tight.add(t); }
  const links = [];
  const width = (s) => (s.road.f + s.road.b) * s.road.laneW;
  const byJ = new Map(); for (const t of ext) for (const j of new Set([jOf(t.a), jOf(t.b)])) { const l = byJ.get(j); if (l) l.push(t); else byJ.set(j, [t]); }
  const trimAt = (s, j) => { if (j.ways <= 1) return 0; if (j.ways === 2) return 0.4; let w = 0; for (const t of byJ.get(j)) if (t !== s) w = Math.max(w, width(t)); return Math.max(4, w / 2 + 2.5); };
  for (const s of ext) {
    const ja = jOf(s.a), jb = jOf(s.b); let ta = Math.min(trimAt(s, ja), s.len * 0.38), tb = Math.min(trimAt(s, jb), s.len * 0.38);
    const pts = slice(s.pts, ta, s.len - tb), C = CLASSES[s.road.cls], W = width(s), one = tight.has(s) && f(s) + b(s) > 1 && !(f(s) && b(s)), n1 = one ? +!!f(s) : f(s), n2 = one ? +!!b(s) : b(s), laneW = one ? W : s.road.laneW;
    const mk = (p, from, to, lanes, back) => {
      const c = cumLength(p), l = { i: links.length, id: `${s.road.id}${s.a === s.ids[0] ? '' : ''}@${s.a}${back ? '<' : '>'}${s.b}`, road: s.road.id, alias: s.alias || null, name: s.road.name, cls: s.road.cls, rank: C.rank + (s.road.round ? 100 : 0) + (s.road.slip ? -0.5 : 0), from, to, n0: back ? s.b : s.a, n1: back ? s.a : s.b, pts: p, cum: c, len: c[c.length - 1], lanes, laneW, W: lanes * laneW, edge: W / 2, speed: s.road.speed / 3.6, conns: [], twin: -1, round: !!s.road.round, slip: !!s.road.slip, bus: s.road.bus || 0 };
      links.push(l); from.outs.push(l); to.ins.push(l); return l;
    };
    const F = n1 > 0 ? mk(pts, ja, jb, n1, false) : null, R = n2 > 0 ? mk([...pts].reverse(), jb, ja, n2, true) : null;
    if (F && R) { F.twin = R.i; R.twin = F.i; }
  }
  for (const l of links) l.pocket = l.from !== l.to && l.from.crossing.some((n) => l.to.nodes.includes(n)); // the bit of road between the two sides of a divided one
  // ── turns
  const conns = [], junctions = [...J.values()].filter((j) => j.ins.length || j.outs.length);
  junctions.forEach((j, i) => { j.i = i; });
  const banned = turnBans(opt.turns || [], segs, ext, jOf);
  for (const j of junctions) {
    j.setAt = [...j.nodes, ...(kin.get(j) || []), ...j.crossing].find((n) => Object.hasOwn(ctl, n)) ?? null; const ov = j.setAt == null ? null : ctl[j.setAt]; j.override = ov; const ban = banned(j);
    if (j.gate) continue;
    for (const l of j.ins) {
      const e = along(l.pts, l.cum, l.len), ha = angleOf(e.ux, e.uy); let list = [];
      for (const o of j.outs) {
        if (o.i === l.twin) continue;
        const q = along(o.pts, o.cum, 0), turn = wrap(angleOf(q.ux, q.uy) - ha);
        if (Math.abs(turn) > 150 && j.ways > 2) continue;
        if (ban?.(l, o)) continue;
        list.push({ l, o, turn });
      }
      if (!list.length && l.twin >= 0) list = [{ l, o: links[l.twin], turn: 180 }];
      if (!list.length) continue;
      // left of travel is positive: with traffic on the left, left is the near-side turn
      list.sort((p, q) => side * (q.turn - p.turn));
      const straight = list.reduce((m, t) => (Math.abs(t.turn) < Math.abs(m.turn) ? t : m), list[0]);
      for (const t of list) t.kind = t.turn === 180 && t.o.i === l.twin ? 'back' : t === straight && Math.abs(t.turn) < 50 || Math.abs(t.turn) < 22 ? 'through' : side * t.turn > 0 ? 'near' : 'far';
      const n = l.lanes, thr = list.filter((t) => t.kind === 'through'), near = list.filter((t) => t.kind === 'near'), far = list.filter((t) => t.kind === 'far' || t.kind === 'back');
      for (const t of list) {
        let lo = 0, hi = n - 1;
        if (n > 1 && j.ways > 2 && !(l.round && t.o.round)) { // any lane may go on round; leaving is from the kerb lane
          if (t.kind === 'near') hi = thr.length ? (n > 3 ? 1 : 0) : Math.max(0, Math.ceil(n / 2) - 1);
          else if (t.kind === 'far' || t.kind === 'back') lo = thr.length ? n - (n > 3 ? 2 : 1) : Math.floor(n / 2);
          else if (n >= 3) { if (far.length && ov?.farLane !== false && n > 3) hi = n - 2; }
          if (!near.length && !thr.length) { lo = 0; hi = n - 1; }
          if (!far.length && !thr.length) { lo = 0; hi = n - 1; }
        }
        conns.push(makeConn(conns.length, j, l, t.o, t.kind, t.turn, lo, hi, side));
        l.conns.push(conns[conns.length - 1]); j.conns.push(conns[conns.length - 1]);
      }
    }
  }
  const signed = signsAt(opt.signs || [], segs, real);
  for (const j of junctions) {
    for (const l of j.ins) { l.hasThrough = l.conns.some((c) => c.kind === 'through'); l.sign = signed.at.get(l.n1 + '|' + l.road) || null; }
    const isSig = ov(j)?.type ? ov(j).type === 'signal' : j.ways > 2 && signalled(j), all = j.nodes.some((n) => signed.all.has(n)) || (j.ins.length > 2 && j.ins.every((l) => l.sign === 'stop'));
    j.control = j.ways <= 2 || j.conns.length < 2 ? 'none' : isSig ? 'signal' : ov(j)?.type || (all ? 'allway' : 'priority');
    if (j.ins.some((l) => l.round) || j.outs.some((l) => l.round)) j.control = 'roundabout';
    for (const l of j.ins) l.prio = Math.floor(l.rank) * 8 + (l.hasThrough ? 4 : 0); if (j.control === 'priority') mainRoad(j, ov(j), roads);
    for (const c of j.conns) c.rank = (j.control === 'signal' || j.control === 'allway' ? 0 : c.from.prio) + (c.kind === 'far' || c.kind === 'back' ? 0 : 1);
    drawTurns(j);
    if (j.control === 'roundabout') for (const c of j.conns) if (c.kind !== 'back') c.v = Math.max(c.v, Math.min(RING_V, Math.max(c.from.speed, c.to.speed))); // the way in and out is flared, so it is wider than the drawn corner
    for (const c of j.conns) c.yields = (j.control === 'priority' || j.control === 'roundabout' || j.control === 'allway') && c.conf.some((f) => f.c.rank > c.rank || j.control === 'allway');
    if (j.control === 'signal') j.plan = defaultPlan(j, ov(j), opt);
  }
  markRings(links, conns);
  function ov(j) { return j.override; }
  function signalled(j) { return j.lit || j.nodes.some((n) => nearSig.has(n)); }
  const net = { links, conns, junctions, side, left, gates: junctions.filter((j) => j.gate), byKey: new Map() };
  for (const [n, j] of lost) net.byKey.set(n, j); for (const j of junctions) for (const n of j.nodes) net.byKey.set(n, j);
  markReach(net);
  return net;
}

/** The stop and give-way signs on the map: which approach each one stands on, as "corner|street", and the corners where everyone stops. */
function signsAt(signs, segs, roads) {
  const at = new Map(), all = new Set(); if (!signs.length) return { at, all }; const by = new Map(signs.map((q) => { const r = q.dir && roads.find((x) => x.nodes.includes(q.at)), i = r ? r.nodes.indexOf(q.at) : 0; return [q.at, { ...q, next: r ? r.nodes[q.dir === 'forward' ? i + 1 : i - 1] : null }]; })), deg3 = new Map(); for (const s of segs) for (const n of [s.a, s.b]) deg3.set(n, (deg3.get(n) || 0) + 1);
  for (const s of segs) { let c = null; s.ids.forEach((n, i) => {
    const q = by.get(n); if (!q) return; const end = i === 0 || i === s.ids.length - 1; if (end && deg3.get(n) > 2) { if (q.all) all.add(n); return; } // on the crossing itself it says nothing of who gives way, unless all do
    c = c || cumLength(s.pts); const back = c[i], on = s.len - c[i], to = q.next != null && s.ids[i + 1] === q.next ? s.b : q.next != null && s.ids[i - 1] === q.next ? s.a : !b(s) ? s.b : !f(s) ? s.a : on <= back ? s.b : s.a, d = to === s.b ? on : back; if (d > 40 || deg3.get(to) < 3) return;
    at.set(to + '|' + s.road.id, q.kind); if (q.all) all.add(to);
  }); }
  return { at, all };
}
const axis = (a, c) => { const d = Math.abs(wrap(a - c)); return Math.min(d, 180 - d); };
/** The streets that meet at a junction, each with the ways in that belong to it: what goes straight on through, both sides of a divided road, and what keeps its name or number round a bend. */
function streetsAt(j) {
  const L = [...new Set([...j.ins, ...j.outs])], up = new Map(L.map((l) => [l, l])), top = (l) => { while (up.get(l) !== l) l = up.get(l); return l; }, unite = (a, c) => { const p = top(a), q = top(c); if (p !== q) up.set(q, p); };
  const from = new Map(L.map((l) => { const e = l.to === j ? along(l.pts, l.cum, l.len) : along(l.pts, l.cum, 0); return [l, l.to === j ? angleOf(-e.ux, -e.uy) : angleOf(e.ux, e.uy)]; })), best = (list) => list.filter((c) => Math.abs(c.turn) < 50).sort((p, q) => Math.abs(p.turn) - Math.abs(q.turn))[0], kin = (a, c) => a.road === c.road || a.alias?.includes(c.road) || c.alias?.includes(a.road) || (!!a.name && a.name === c.name);
  for (const l of j.ins) { const t = j.outs.find((o) => o.i === l.twin); if (t) unite(l, t); }
  for (const l of j.ins) { const c = best(l.conns); if (c && best(j.conns.filter((q) => q.to === c.to)) === c) unite(l, c.to); }
  L.forEach((a, i) => { for (const c of L.slice(i + 1)) if (kin(a, c) && axis(from.get(a), from.get(c)) < 45) unite(a, c); });
  if (!j.ins.some((l) => l.hasThrough)) L.forEach((a, i) => { for (const c of L.slice(i + 1)) if (kin(a, c)) unite(a, c); });
  const G = new Map(); for (const l of j.ins) if (l.conns.length) { const k = top(l), g = G.get(k); if (g) g.ins.push(l); else G.set(k, { ins: [l] }); }
  return [...G.values()].map((g) => ({ ...g, id: g.ins.map((l) => l.road).sort()[0], roads: [...new Set(L.filter((l) => top(l) === top(g.ins[0])).flatMap((l) => [l.road, ...(l.alias || [])]))], name: g.ins.find((l) => l.name)?.name || '' }));
}
/** Why one street is the main road, in words for the card. */
export const MAIN = { you: 'you chose it', signs: 'the signs on the map say so', class: 'it is the larger kind of street', straight: 'it goes straight on', lanes: 'it has more lanes', speed: 'it has the higher speed limit', pick: 'nothing on the map tells the two apart, so this is Plan’s pick' };
/**
 * Who has to give way. The street of the larger kind goes first, and of one kind the one that goes straight on. Where that leaves two level, one of
 * them still has to yield: the one with more lanes goes first, then the higher speed limit, then the divided road, then the first by name.
 * Signs on the map come before all that, and the street the user chose before the signs.
 */
function mainRoad(j, ov, roads) {
  const S = (j.streets = streetsAt(j)); if (S.length < 2) { j.main = null; return; } const lead = (g) => Math.max(...g.ins.map((l) => l.prio)), most = (g, k) => Math.max(...g.ins.map((l) => l[k])), lift = (list, v) => { for (const l of list) l.prio += v; };
  if (ov?.main != null) { const nm = roads.find((r) => r.id === ov.main)?.name, g = S.find((q) => q.roads.includes(ov.main)) || (nm && S.find((q) => q.name === nm)); if (g) { lift(g.ins, 1000); j.main = { ...g, by: 'you' }; return; } }
  const free = j.ins.filter((l) => l.conns.length && !l.sign), told = free.length > 0 && j.ins.some((l) => l.conns.length && l.sign); if (told) lift(free, 1000);
  const T = Math.max(...S.map(lead)), level = S.filter((g) => lead(g) === T); let main = level[0], by = told ? 'signs' : S.some((g) => g !== main && Math.floor(most(g, 'prio') / 8) === Math.floor(T / 8)) ? 'straight' : 'class';
  if (level.length > 1) {
    const one = (g) => +(j.crossing.length > j.nodes.length && g.ins.every((l) => l.twin < 0)), tell = [['lanes', (g) => most(g, 'lanes')], ['speed', (g) => Math.round(most(g, 'speed') * 36)], ['pick', one]], nm = (g) => (g.name ? '0' + g.name : '1') + '|' + g.id;
    main = [...level].sort((p, q) => { for (const [, v] of tell) if (v(p) !== v(q)) return v(q) - v(p); return nm(p) < nm(q) ? -1 : 1; })[0]; const next = level.filter((g) => g !== main); if (!told) by = (tell.find(([, v]) => next.every((g) => v(g) < v(main))) || ['pick'])[0]; lift(main.ins.filter((l) => l.prio === T), 2);
  }
  j.main = { ...main, by };
}

/** The turns that signs forbid here, by street and by the node where the sign holds. Between the corners of one junction a turn is followed the way it is driven. */
function turnBans(turns, segs, ext, jOf) {
  if (!turns.length) return () => null;
  const at = new Map(), out = new Set(ext), inner = new Map(), isOf = (s, way) => [s.road.id ?? s.road, ...(s.alias || [])].some((id) => id === way || id.startsWith(way + '.')); for (const t of turns) { const l = at.get(t.via); if (l) l.push(t); else at.set(t.via, [t]); }
  for (const s of segs) if (!out.has(s)) { const j = jOf(s.a), l = inner.get(j); if (l) l.push(s); else inner.set(j, [s]); }
  return (j) => {
    const signs = j.nodes.flatMap((n) => at.get(n) || []); j.signs = []; if (!signs.length) return null; const mid = inner.get(j) || [], near = (e, n) => (e.a === n && f(e) > 0 ? e.b : e.b === n && b(e) > 0 ? e.a : null);
    const goes = (t) => j.outs.some((o) => o.n0 === t.via && isOf(o, t.to)) || mid.some((e) => near(e, t.via) != null && isOf(e, t.to)), live = signs.filter((t) => goes(t) && (j.ins.some((l) => l.n1 === t.via && isOf(l, t.from)) || mid.some((e) => (e.a === t.via || e.b === t.via) && isOf(e, t.from)))); if (!live.length) return null;
    const called = (way) => [...j.ins, ...j.outs, ...mid.map((e) => ({ road: e.road.id, alias: e.alias, name: e.road.name }))].find((l) => isOf(l, way))?.name || ''; j.signs = live.map((t) => ({ id: t.id, kind: t.kind, from: called(t.from), to: called(t.to) }));
    return (l, o) => { // the pieces from l to o, and the corners between them
      const via = new Map([[l.n1, null]]), q = [l.n1]; for (let k = 0; k < q.length && !via.has(o.n0); k++) for (const e of mid) { const n = near(e, q[k]); if (n != null && !via.has(n)) { via.set(n, [q[k], e]); q.push(n); } } if (!via.has(o.n0)) return false;
      const E = [o], V = [o.n0]; for (let w = via.get(o.n0); w; w = via.get(w[0])) { E.unshift(w[1]); V.unshift(w[0]); } E.unshift(l);
      return V.some((n, k) => live.some((t) => t.via === n && isOf(E[k], t.from) && isOf(E[k + 1], t.to) === t.kind.startsWith('no_')));
    };
  };
}

/** Where a vehicle is: s metres along a link, y metres from the kerb. */
export function place(l, s, y, side) { const p = along(l.pts, l.cum, s), o = side * (l.edge - y); return { x: p.x - p.uy * o, y: p.y + p.ux * o, ux: p.ux, uy: p.uy }; }

const RING_V = 6; // m/s, about 22 km/h: circulating speeds of 20 to 25 km/h are usual on a small roundabout
function makeConn(i, j, a, o, kind, turn, lo, hi, side) {
  // lanes keep their order; where the next street has fewer lanes the extra ones merge
  const m = o.lanes, map = []; for (let k = lo; k <= hi; k++) map[k] = kind === 'near' ? Math.min(m - 1, k - lo) : kind === 'far' || kind === 'back' ? Math.max(0, m - 1 - (hi - k)) : Math.min(m - 1, k);
  const c = { i, j, from: a, to: o, kind, turn, lo, hi, map, conf: [], rank: 0 };
  const mid = Math.round((lo + hi) / 2), ya = (mid + 0.5) * a.laneW, yb = ((map[mid] ?? 0) + 0.5) * o.laneW;
  c.ends = [place(a, a.len, ya, side), place(o, 0, yb, side)]; return c;
}
/** The lines of the turns at a junction and where they cross, by what they start and end on. A change touches a few junctions, and the rest keep theirs. */
const DRAWN = new Map(), KEEP = 8000;
function drawTurns(j) {
  const n = (v) => j.outs.indexOf(v), m = (v) => j.ins.indexOf(v), key = j.conns.map((c) => `${m(c.from)}>${n(c.to)}:${c.map}:${c.ends.map((e) => `${e.x},${e.y},${e.ux},${e.uy}`)}`).join('|'); let g = DRAWN.get(key);
  const fill = () => j.conns.forEach((c, i) => {
    [c.line, c.cum, c.len] = g.lines[i]; delete c.ends; const t = Math.abs(c.turn) / deg, R = t > 0.35 ? Math.max(4.5, c.len / t) : Infinity; // turning radius from the arc
    c.v = Math.min(Math.max(c.from.speed, c.to.speed), c.kind === 'back' ? 2.5 : Math.sqrt(2.6 * R)); // about 0.27 g sideways is what drivers accept in town
  });
  if (g) { DRAWN.delete(key); fill(); } else { g = { lines: j.conns.map((c) => { const line = curve(...c.ends, 10), cum = cumLength(line); return [line, cum, Math.max(1, cum[cum.length - 1])]; }) }; fill(); g.conf = findConflicts(j); if (DRAWN.size >= KEEP) DRAWN.delete(DRAWN.keys().next().value); }
  DRAWN.set(key, g); for (const [x, y, me, it, merge] of g.conf) { const c = j.conns[x], d = j.conns[y]; c.conf.push({ c: d, me, it, merge }); d.conf.push({ c, me: it, it: me, merge }); }
}
/** A smooth curve leaving p in its direction and arriving at q in its direction. */
export function bez(p, q, t) {
  const d = Math.hypot(q.x - p.x, q.y - p.y) * 0.42, u = 1 - t, a = u * u * u, b1 = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
  return [a * p.x + b1 * (p.x + p.ux * d) + c * (q.x - q.ux * d) + e * q.x, a * p.y + b1 * (p.y + p.uy * d) + c * (q.y - q.uy * d) + e * q.y];
}
export const curve = (p, q, n = 10) => Array.from({ length: n + 1 }, (_, i) => bez(p, q, i / n));

/** Where the turns of a junction cross or come together, as [one, the other, metres along the one, along the other, whether they merge]. */
function findConflicts(j) {
  const out = [], C = j.conns, B = C.map((c) => bounds(c.line)), apart = (a, b) => a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3];
  for (let x = 0; x < C.length; x++) for (let y = x + 1; y < C.length; y++) {
    const c = C[x], d = C[y]; if (c.from === d.from) continue;
    let sc = null, sd = null, merge = false;
    if (c.to === d.to) {
      const tc = new Set(c.map.filter((v) => v !== undefined)); merge = true;
      if (d.map.some((v) => v !== undefined && tc.has(v))) { sc = Math.max(0, c.len - 2); sd = Math.max(0, d.len - 2); }
    }
    if (!apart(B[x], B[y])) outer: for (let a = 1; a < c.line.length; a++) for (let b1 = 1; b1 < d.line.length; b1++) {
      const h = cross(c.line[a - 1], c.line[a], d.line[b1 - 1], d.line[b1]);
      if (h) { const p = c.cum[a - 1] + h[0] * (c.cum[a] - c.cum[a - 1]), q = d.cum[b1 - 1] + h[1] * (d.cum[b1] - d.cum[b1 - 1]); if (sc == null || p < sc) { sc = p; sd = q; merge = false; } break outer; }
    }
    if (sc == null) continue;
    out.push([x, y, sc, sd, merge]);
  }
  return out;
}

/** Two-phase plan by direction of approach, or one phase per approach ("split", usual at busy Indian junctions). */
export function defaultPlan(j, ov, opt = {}) {
  const style = ov?.phasing || opt.phasing || 'paired', inl = j.ins.filter((l) => l.conns.length);
  const h = (l) => { const e = along(l.pts, l.cum, l.len); return angleOf(e.ux, e.uy); };
  let groups;
  if (style === 'split') { // approaches from nearly the same direction (two carriageways of one road) go together
    groups = []; for (const l of inl) { const g = groups.find((q) => Math.abs(wrap(h(q[0]) - h(l))) < 40); if (g) g.push(l); else groups.push([l]); }
  } else {
    const main = inl.reduce((m, l) => (l.rank * 10 + l.lanes > m.rank * 10 + m.lanes ? l : m), inl[0]), g0 = inl.filter((l) => axis(h(l), h(main)) < 45), g1 = inl.filter((l) => !g0.includes(l));
    groups = [g0, g1].filter((g) => g.length);
  }
  if (groups.length < 2) groups = groups.length ? groups : [inl];
  const lost = 5; // 3 s amber + 2 s all red after each green
  const want = groups.map((g) => Math.max(...g.map((l) => l.lanes)) * (g.some((l) => l.rank >= 5) ? 1.35 : 1));
  const cycle = Math.max(30, Math.min(240, ov?.cycle || Math.round(Math.min(150, 28 * groups.length + 24))));
  let green = ov?.green && ov.green.length === groups.length ? ov.green.map(Number) : null;
  if (!green) { const g = cycle - lost * groups.length, s = want.reduce((p, q) => p + q, 0); green = want.map((w) => Math.max(7, Math.round((g * w) / s))); }
  const c = green.reduce((p, q) => p + q + lost, 0);
  return { style, stale: !!ov?.green && ov.green.length !== groups.length, cycle: c, offset: ov?.offset || 0, phases: groups.map((g, i) => ({ links: g.map((l) => l.i), green: green[i] })), amber: 3, red: 2, assumed: !(ov?.green?.length === groups.length) };
}
/** 'g' | 'y' | 'r' for each approach link at time t. */
export function lightsAt(j, t) {
  const p = j.plan, out = new Map(); let u = (((t + p.offset) % p.cycle) + p.cycle) % p.cycle;
  for (const ph of p.phases) {
    const st = u < 0 ? 'r' : u < ph.green ? 'g' : u < ph.green + p.amber ? 'y' : 'r';
    for (const l of ph.links) out.set(l, { st, left: st === 'g' ? ph.green - u : 0 }); u -= ph.green + p.amber + p.red; if (st !== 'r') u = -1;
  }
  return out;
}

/** The pieces of each roundabout, and how much it holds: drivers look round it before they join, and never fill it. */
function markRings(links, conns) {
  const R = new Map(), top = (l) => { while (R.get(l) !== l) l = R.get(l); return l; }, on = conns.filter((c) => c.from.round && c.to.round); for (const l of links) if (l.round) R.set(l, l); for (const c of on) R.set(top(c.from), top(c.to));
  for (const l of links) if (l.round) { const t = top(l), r = (t.ring = t.ring || { parts: [], room: 0 }); l.ring = r; r.parts.push(l); r.room += l.len * l.lanes; } for (const c of on) { const r = c.from.ring; r.parts.push(c); r.room += c.len * Math.min(c.from.lanes, c.to.lanes); }
}

/** Can a home, a shop or a plot send its trips out onto this link? */
export const placeable = (l) => l.rank <= 7 && l.len >= 14 && !l.round;
/**
 * Marks where trips can start and end. loop: in the largest set of links that can all reach each other. core: can be driven to from outside
 * or from that set, and left again; a crossroads has no loop at all and is still all core. into, outOf: leads to that set, can be reached from it. net.reach(i): what link i leads to.
 */
function markReach(net) {
  const n = net.links.length, fw = Array.from({ length: n }, () => []), bw = Array.from({ length: n }, () => []);
  for (const c of net.conns) { fw[c.from.i].push(c.to.i); bw[c.to.i].push(c.from.i); }
  const walk = (g, s) => { const seen = new Uint8Array(n), st = [s]; seen[s] = 1; let k = 0; while (st.length) { const v = st.pop(); k++; for (const w of g[v]) if (!seen[w]) { seen[w] = 1; st.push(w); } } return [seen, k]; };
  let best = null, tried = new Uint8Array(n);
  for (let k = 0; k < 40; k++) {
    let s = -1; for (const l of net.links) if (!tried[l.i] && (s < 0 || l.rank * 1000 + l.len > net.links[s].rank * 1000 + net.links[s].len)) s = l.i;
    if (s < 0) break;
    const [a] = walk(fw, s), [b1] = walk(bw, s); let size = 0; const core = new Uint8Array(n); for (let i = 0; i < n; i++) if (a[i] && b1[i]) { core[i] = 1; tried[i] = 1; size++; }
    if (!best || size > best.size) best = { core, size, a, b: b1 };
    if (size > n / 2) break;
  }
  const all = (g, from) => { const seen = new Uint8Array(n), st = [...from]; for (const s of st) seen[s] = 1; while (st.length) for (const w of g[st.pop()]) if (!seen[w]) { seen[w] = 1; st.push(w); } return seen; };
  const loop = best?.size > 1 ? net.links.filter((l) => best.core[l.i]).map((l) => l.i) : [], ends = all(fw, [...net.gates.flatMap((j) => j.outs.map((l) => l.i)), ...loop]), starts = all(bw, [...net.gates.flatMap((j) => j.ins.map((l) => l.i)), ...loop]), on = new Set(loop);
  for (const l of net.links) { l.loop = on.has(l.i); l.canEnd = !!ends[l.i]; l.canStart = !!starts[l.i]; l.core = l.canStart && l.canEnd; l.into = best?.size > 1 && !!best.b[l.i]; l.outOf = best?.size > 1 && !!best.a[l.i]; }
  const memo = new Map(); net.reach = (i) => { let s = memo.get(i); if (!s) memo.set(i, s = walk(fw, i)[0]); return s; };
}
/** The circle that takes in a whole crossing, all its corners, for the map. */
export function spanOf(j) { const P = j.corners?.length ? j.corners : [[j.x, j.y]], x = P.reduce((s, p) => s + p[0], 0) / P.length, y = P.reduce((s, p) => s + p[1], 0) / P.length; return { x, y, r: Math.max(13, ...P.map((p) => Math.hypot(p[0] - x, p[1] - y) + 8)) }; }
export const roadLength = (net) => net.links.reduce((s, l) => s + l.len, 0);
export { hyp };
