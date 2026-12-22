// From the document to plain numbers: formulas evaluated, walls joined at corners and tees, floors and roofs fitted to the walls,
// rooms found. No solids here. `wasm` is the Manifold module; only its 2D CrossSection is used, to merge wall footprints.
import { TYPES, scopeOf, val, sortedLevels, nextLevel, wallHeight } from './doc.js';
import { sub, add, mul, dot, cross, len, dist, unit, left, along, mid, meet, area, ccw, tidy, inside, onSegment, bounds, labelPoint, offset, perimeter } from './geom.js';

const ENCLOSES = 1800; // a wall lower than this (a parapet, a counter) does not make a room

/** Footprints of the walls of one level, mitred at corners and trimmed at tees. Adds `poly` (counter-clockwise) to each. */
export function joinWalls(walls) {
  const ends = [];
  for (const w of walls) for (const k of ['a', 'b']) ends.push({ w, k, p: w[k], u: k === 'a' ? w.u : mul(w.u, -1), L: null, R: null, node: null });
  for (const e of ends) { // a tee: this end lands inside another wall that runs on past it
    const same = ends.filter((x) => x !== e && dist(x.p, e.p) < 2);
    const host = walls.find((h) => h !== e.w && Math.abs(cross(h.u, e.u)) > 0.09 && dist(h.a, e.p) > 2 && dist(h.b, e.p) > 2 && (() => { const s = onSegment(e.p, h.a, h.b); return s.t > 0 && s.t < 1 && s.d < h.t / 2 + 1; })());
    if (host && !same.some((x) => Math.abs(cross(x.u, e.u)) > 0.09 && Math.abs(cross(x.u, host.u)) > 0.09)) {
      const hn = left(host.u), s = Math.sign(dot(e.u, hn)) || 1, fp = along(host.a, hn, s * host.t / 2), n = left(e.u);
      e.L = meet(along(e.p, n, e.w.t / 2), e.u, fp, host.u); e.R = meet(along(e.p, n, -e.w.t / 2), e.u, fp, host.u); e.tee = host.id;
    }
  }
  const seen = new Set();
  for (const e of ends) {
    if (seen.has(e) || e.tee) continue;
    const g = ends.filter((x) => !x.tee && dist(x.p, e.p) < 2); g.forEach((x) => seen.add(x));
    if (g.length === 1) continue;
    g.sort((x, y) => Math.atan2(x.u[1], x.u[0]) - Math.atan2(y.u[1], y.u[0]));
    g.forEach((x, i) => { // the left side of each wall meets the right side of the next one round
      const y = g[(i + 1) % g.length], a = along(x.p, left(x.u), x.w.t / 2), b = along(y.p, left(y.u), -y.w.t / 2);
      const q = Math.abs(cross(x.u, y.u)) > 0.09 ? meet(a, x.u, b, y.u) : null, far = 4 * Math.max(x.w.t, y.w.t);
      if (q && dist(q, x.p) < far) { x.L = q; y.R = q; } else { x.L = a; y.R = b; }
      if (g.length > 2) x.node = x.p;
    });
  }
  for (const w of walls) {
    const A = ends.find((x) => x.w === w && x.k === 'a'), B = ends.find((x) => x.w === w && x.k === 'b'), n = left(w.u), h = w.t / 2;
    const aL = A.L || along(w.a, n, h), aR = A.R || along(w.a, n, -h), bR = B.L || along(w.b, n, -h), bL = B.R || along(w.b, n, h);
    w.poly = tidy([aR, bR, ...(B.node ? [B.node] : []), bL, aL, ...(A.node ? [A.node] : [])], 0.2);
    if (area(w.poly) <= 0) w.poly = [along(w.a, n, -h), along(w.b, n, -h), along(w.b, n, h), along(w.a, n, h)];
    w.free = { start: ends.filter((x) => dist(x.p, w.a) < 2).length === 1 && !A.tee, end: ends.filter((x) => dist(x.p, w.b) < 2).length === 1 && !B.tee };
  }
  return walls;
}

/** Outside outlines and enclosed spaces of a set of footprints. */
export function regions(polys, wasm) {
  if (!polys.length) return { outer: [], holes: [] };
  const { CrossSection } = wasm, made = [];
  const keep = (c) => { made.push(c); return c; };
  // grow and shrink by 1 mm so that walls that touch along a face count as one
  const cs = keep(keep(keep(new CrossSection(polys.map((p) => p.map((q) => [q[0], q[1]])), 'NonZero')).offset(1, 'Miter', 4)).offset(-1, 'Miter', 4));
  const outer = [], holes = [];
  for (const c of cs.toPolygons()) { const p = tidy(c.map((q) => [q[0], q[1]]), 3), a = area(p); if (a > 1e4) outer.push(p); else if (a < -3e5) holes.push([...p].reverse()); }
  made.forEach((c) => c.delete());
  return { outer: outer.sort((a, b) => area(b) - area(a)), holes };
}

export function resolve(doc, wasm) {
  const sc = scopeOf(doc), levels = sortedLevels(doc).map((l, i) => ({ ...l, index: i, walls: [], rooms: [], outline: null, outlines: [] })), L = new Map(levels.map((l) => [l.id, l]));
  const items = [], byId = new Map(), notes = [];
  const base = (e) => { const o = { id: e.id, type: e.type, name: e.name || '', locked: !!e.locked, mat: e.mat, src: e }; for (const [k, f] of Object.entries(TYPES[e.type].fields)) o[k] = f.kind === 'num' ? val(doc, e, k, sc) : e[k]; items.push(o); byId.set(e.id, o); return o; };
  for (const e of doc.elements) if (e.type === 'wall') {
    const w = base(e), l = L.get(e.level); w.len = dist(w.a, w.b); w.u = unit(sub(w.b, w.a)); w.n = left(w.u); w.lv = l;
    w.h = w.h ?? wallHeight(doc, e, sc); w.z0 = l.elev + (w.base || 0); w.z1 = w.z0 + w.h; w.openings = []; l.walls.push(w);
  }
  for (const l of levels) {
    joinWalls(l.walls);
    for (let i = 0; i < l.walls.length; i++) for (let j = i + 1; j < l.walls.length; j++) { const a = l.walls[i], b = l.walls[j], q = meet(a.a, a.u, b.a, b.u); if (!q) continue; const s = onSegment(q, a.a, a.b), t = onSegment(q, b.a, b.b), in_ = (x, w) => x.d < 1 && x.t * w.len > w.t && (1 - x.t) * w.len > w.t; if (in_(s, a) && in_(t, b)) notes.push(`${a.id} and ${b.id} cross. Their volumes count twice until one of them stops at the other`); }
    const r = regions(l.walls.filter((w) => w.h >= ENCLOSES).map((w) => w.poly), wasm);
    l.outlines = r.outer; l.outline = r.outer[0] || null; const tags = doc.rooms.filter((t) => t.level === l.id); const used = new Set();
    r.holes.sort((a, b) => area(b) - area(a)).forEach((poly, i) => {
      const isl = r.outer.filter((o) => o !== l.outline && inside(o[0], poly)), at = labelPoint(poly, isl), tag = tags.find((t) => !used.has(t) && inside(t.at, poly)); if (tag) used.add(tag);
      l.rooms.push({ id: `${l.id}/${i + 1}`, level: l.id, poly, holes: isl, at, tag, name: tag?.name || `Room ${i + 1}`, use: tag?.use || 'other', area: (area(poly) - isl.reduce((s, h) => s + area(h), 0)) / 1e6, perimeter: perimeter(poly) / 1e3, openings: [] });
    });
  }
  const below = (l) => levels[l.index - 1] || null, outlineFor = (l) => l.outline || (below(l) ? outlineFor(below(l)) : null);
  for (const e of doc.elements) {
    if (e.type === 'wall') continue; const o = base(e), T = TYPES[e.type];
    if (T.host) {
      const w = byId.get(e.wall); o.host = w; o.lv = w.lv; o.sill = o.sill || 0; o.c = along(w.a, w.u, o.at); o.z0 = w.lv.elev + o.sill; o.z1 = o.z0 + o.h; w.openings.push(o);
      if (o.z1 > w.z1 + 1) notes.push(`${o.id} is taller than its wall ${w.id}`);
      const side = (s) => w.lv.rooms.find((r) => inside(along(o.c, w.n, s * (w.t / 2 + 60)), r.poly) && !r.holes.some((h) => inside(along(o.c, w.n, s * (w.t / 2 + 60)), h))) || null;
      o.rooms = [side(1), side(-1)]; o.out = o.rooms[0] && !o.rooms[1] ? -1 : o.rooms[1] && !o.rooms[0] ? 1 : 0; // which way is outdoors: +1 = the wall's left
      for (const r of new Set(o.rooms.filter(Boolean))) r.openings.push(o);
      continue;
    }
    const l = o.lv = L.get(e.level);
    if (e.type === 'slab') { o.auto = !o.pts; o.pts = o.pts || outlineFor(l); o.z1 = l.elev - o.drop; o.z0 = o.z1 - o.t; if (!o.pts) { o.empty = true; notes.push(`${o.id} has no walls to follow yet`); } }
    if (e.type === 'roof') {
      o.auto = !o.pts; o.pts = o.pts || l.outline; if (!o.pts) { o.empty = true; notes.push(`${o.id} has no walls to follow yet`); }
      const ws = l.walls.filter((w) => w.h >= ENCLOSES), up = levels[l.index + 1]; o.z0 = ws.length ? Math.max(...ws.map((w) => w.z1)) : l.elev + l.height; if (up && up.walls.length) notes.push(`${o.id} is on ${l.name}, but ${up.name} stands above it`);
      l.roof = l.roof || o;
    }
    if (e.type === 'column') { o.h = o.h ?? wallHeight(doc, e, sc); o.z0 = l.elev; o.z1 = o.z0 + o.h; }
    if (e.type === 'volume') { o.z0 = l.elev + o.z; o.z1 = o.z0 + o.h; }
    if (e.type === 'stair') {
      const up = nextLevel(doc, l.id), H = up ? up.elev - l.elev : l.height, n = Math.max(2, Math.ceil(H / o.riser - 1e-9)); Object.assign(o, { H, n, r: H / n, z0: l.elev, z1: l.elev + H, to: up?.id || null });
      const u = [Math.cos(o.dir * Math.PI / 180), Math.sin(o.dir * Math.PI / 180)], v = mul(left(u), o.turn === 'left' ? 1 : -1); o.u = u; o.v = v;
      o.n1 = o.kind === 'dogleg' ? Math.ceil(n / 2) : n; o.run = (o.n1 - 1) * o.tread; // the flight's length on plan
      const q = (x, y) => add(o.at, add(mul(u, x), mul(v, y))), W = o.w, gap = 100;
      o.gap = gap; o.foot = ccw(o.kind === 'dogleg' ? [q(0, -W / 2), q(o.run + W, -W / 2), q(o.run + W, W * 1.5 + gap), q(0, W * 1.5 + gap)] : [q(0, -W / 2), q(o.run, -W / 2), q(o.run, W / 2), q(0, W / 2)]);
      if (!up) notes.push(`${o.id} has no level above to climb to`);
      if (o.r < 100) notes.push(`${o.id} has very low risers`); if (2 * o.r + o.tread < 550 || 2 * o.r + o.tread > 700) notes.push(`${o.id}: two risers and a going make ${Math.round(2 * o.r + o.tread)} mm. Comfortable is 550 to 700`);
    }
  }
  for (const t of items) if (t.type === 'stair') for (const l of levels) if (l.id === t.level || l.id === t.to) for (const r of l.rooms) if (t.foot.some((p) => inside(p, r.poly))) r.at = labelPoint(r.poly, [...r.holes, offset(t.foot, 500)]);
  for (const w of levels.flatMap((l) => l.walls)) w.outer = w.lv.outline ? [1, -1].filter((s) => !inside(along(mid(w.a, w.b), w.n, s * (w.t / 2 + 30)), w.lv.outline)) : [];
  return { doc, levels, items, byId, notes, level: (id) => L.get(id) };
}
/** Compass name of a direction on plan, with the site's north turned `north` degrees clockwise from +Y. */
export function compass(v, north = 0) {
  const a = ((Math.atan2(v[0], v[1]) * 180 / Math.PI - north) % 360 + 360) % 360; return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(a / 45) % 8];
}
