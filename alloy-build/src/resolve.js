// From the document to plain numbers: formulas evaluated, walls joined at corners and tees, floors and roofs fitted to the walls,
// rooms found. No solids here. `wasm` is the Manifold module; only its 2D CrossSection is used, to merge wall footprints.
import { TYPES, scopeOf, val, sortedLevels, nextLevel, wallHeight, floorOver, buildOf, copiesOf, isOpen, wallT, wallPath } from './doc.js';
import { pathOf } from './path.js';
import { ENCLOSES, matchNames, wallsOf } from './names.js';
import { landOf } from './land.js';
import { topAt, roofAt, roofPlanes, falls, pieceOf } from './parts.js';
import { crossesItself, unjog, sub, add, mul, dot, cross, len, dist, unit, left, along, mid, meet, area, ccw, tidy, inside, reaches, onSegment, bounds, labelPoint, offset, perimeter } from './geom.js';

const PLINTH = 1500; // a floor raised by more than this stands on something else: columns, or a level that is not drawn yet
const STEP = 600; // a door higher than this over the ground needs steps
const names = (l) => (l.length > 4 ? [...l.slice(0, 4), `${l.length - 4} more`] : l).join(', ').replace(/, ([^,]*)$/, ' and $1');

/**
 * Joins the walls of one level: mitred at corners, trimmed at tees. Adds `ends` ({ A, B }, each a list of [offset, point] across the wall
 * from its right face to its left) and `poly` (counter-clockwise footprint). With dz, the same joints dz higher, for walls that lean.
 */
export function joinWalls(walls, dz = 0) {
  const ends = [], T = (w) => w.t / 2, side = (e, k) => along(e.P, left(e.u), k * T(e.w));
  for (const w of walls) { w.path = w.path || pathOf(w.a, w.b, w.bow || 0); for (const k of ['a', 'b']) { const q = w.path.at(k === 'a' ? 0 : w.path.len), sh = w.lean ? Math.tan(w.lean * Math.PI / 180) * dz : 0; ends.push({ w, k, p: w[k], P: along(w[k], q.n, sh), sh, u: k === 'a' ? q.u : mul(q.u, -1), L: null, R: null, node: null }); } }
  /** The joint of the walls that end at one point: a Map from each end to its corners, L on its left and R on its right. */
  const corner = (list, dz) => {
    const g = [...list].sort((x, y) => Math.atan2(x.u[1], x.u[0]) - Math.atan2(y.u[1], y.u[0])), J = new Map(g.map((x) => [x, { L: null, R: null, node: null }]));
    let node = g[0].p; if (dz && g.some((x) => x.sh)) { const o = g.find((x) => Math.abs(cross(x.u, g[0].u)) > 0.09); node = (o && meet(g[0].P, g[0].u, o.P, o.u)) || g[0].P; }
    g.forEach((x, i) => { // the left side of each wall meets the right side of the next one round
      const y = g[(i + 1) % g.length], a = side(x, 1), b = side(y, -1);
      const q = Math.abs(cross(x.u, y.u)) > 0.09 ? meet(a, x.u, b, y.u) : null, far = (dot(x.u, y.u) < -0.9 ? 1 : 4) * Math.max(x.w.t, y.w.t) + Math.abs(x.sh) + Math.abs(y.sh); // walls that nearly run on into each other step, without a long taper
      if (q && dist(q, x.P) < far) { J.get(x).L = q; J.get(y).R = q; } else { J.get(x).L = a; J.get(y).R = b; }
      if (g.length > 2) J.get(x).node = node;
    }); return J;
  };
  const shift = (h) => (h.lean ? Math.tan(h.lean * Math.PI / 180) * dz : 0);
  for (const e of ends) { // a tee: this end lands inside another wall that runs on past it
    const same = ends.filter((x) => x !== e && dist(x.p, e.p) < 2); let hit = null;
    for (const h of walls) { if (h === e.w || dist(h.a, e.p) < 2 || dist(h.b, e.p) < 2) continue; const q = h.path.near(e.p); if (q.s > 0.5 && q.s < h.path.len - 0.5 && q.d < T(h) + 1 && Math.abs(cross(q.u, e.u)) > 0.09) { hit = { h, q }; break; } }
    if (hit && !same.some((x) => Math.abs(cross(x.u, e.u)) > 0.09 && Math.abs(cross(x.u, hit.q.u)) > 0.09)) {
      const { h, q } = hit, s = Math.sign(dot(e.u, q.n)) || 1, off = s * T(h) + shift(h), M = (k) => h.path.meet(side(e, k), e.u, off) || along(side(e, k), e.u, 0);
      e.L = M(1); e.R = M(-1); if (h.path.arc) e.node = h.path.meet(e.P, e.u, off); e.tee = h.id;
    }
  }
  const seen = new Set();
  for (const e of ends) {
    if (seen.has(e) || e.tee) continue;
    const g = ends.filter((x) => !x.tee && dist(x.p, e.p) < 2); g.forEach((x) => seen.add(x));
    if (g.length === 1) continue;
    const J = corner(g, dz); for (const [x, j] of J) Object.assign(x, j); if (dz || g.some((x) => x.sh)) continue;
    // where walls of different heights meet, each is joined only to those that are there at that height, and cut square above or below them
    const span = (x) => { const w = x.w; return [w.z0 ?? 0, w.tall ? Infinity : (w.z0 ?? 0) + (x.k === 'b' ? w.h2 ?? w.h ?? 0 : w.h ?? 0)]; }, at = [...new Set(g.flatMap(span).map((z) => Math.round(z)))].sort((a, b) => a - b); if (at.length < 3) continue;
    for (let i = 0; i + 1 < at.length; i++) { const m = (at[i] + Math.min(at[i + 1], at[i] + 1e6)) / 2, here = g.filter((x) => { const [lo, hi] = span(x); return lo < m && hi > m; }); if (here.length === g.length || !here.length) continue; const K = here.length > 1 ? corner(here, 0) : null;
      for (const x of here) { const out = Math.min(Math.max(0, ...[J.get(x).L, J.get(x).R].map((p) => dot(sub(p, x.P), x.u) * -1)), Math.max(...g.filter((y) => !here.includes(y)).map((y) => y.w.t))), sq = (k) => along(side(x, k), x.u, -out); (x.bands = x.bands || []).push({ lo: at[i], hi: at[i + 1], ...(K ? K.get(x) : { L: sq(1), R: sq(-1), node: null }) }); } }
  }
  for (const w of walls) {
    const A = ends.find((x) => x.w === w && x.k === 'a'), B = ends.find((x) => x.w === w && x.k === 'b'), h = T(w), mk = (r, n, l) => [[-h, r], ...(n ? [[0, n]] : []), [h, l]];
    const E = { A: mk(A.R || side(A, -1), A.node, A.L || side(A, 1)), B: mk(B.L || side(B, 1), B.node, B.R || side(B, -1)) };
    if (dz) { w.endsUp = E; continue; }
    w.ends = E; w.poly = tidy(ringOf(w, -h, h), 0.2); if (area(w.poly) <= 0 || crossesItself(w.poly)) { // too short for the joints at its ends: they are cut square
       w.ends = { A: mk(side(A, -1), null, side(A, 1)), B: mk(side(B, 1), null, side(B, -1)) }; w.poly = ringOf(w, -h, h); }
    w.bands = null; const cuts = [...new Set([...(A.bands || []), ...(B.bands || [])].flatMap((b) => [b.lo, b.hi]))].sort((x, y) => x - y); // heights between which this wall ends another way: [{ lo, hi, ends }]
    if (cuts.length && !w.lean) w.bands = cuts.slice(1).map((hi, i) => { const lo = cuts[i], of = (e) => e.bands?.find((b) => b.lo <= lo && b.hi >= hi) || e, a = of(A), b = of(B); return a === A && b === B ? null : { lo, hi, ends: { A: mk(a.R || side(A, -1), a.node, a.L || side(A, 1)), B: mk(b.L || side(B, 1), b.node, b.R || side(B, -1)) } }; }).filter((b) => { if (!b) return false; const p = tidy(ringOf(w, -h, h, b.ends), 0.2); return area(p) > 0 && !crossesItself(p); });
    if (w.bands && !w.bands.length) w.bands = null;
    w.free = { start: ends.filter((x) => dist(x.p, w.a) < 2).length === 1 && !A.tee, end: ends.filter((x) => dist(x.p, w.b) < 2).length === 1 && !B.tee };
  }
  return walls;
}
/** The footprint of the part of a wall between two offsets from its line (a layer, or all of it), counter-clockwise. */
export function ringOf(w, d0, d1, E = w.ends) {
  const cap = (list) => { const at = (d) => { for (let i = 0; i + 1 < list.length; i++) { const [x, p] = list[i], [y, q] = list[i + 1]; if (d <= y + 1e-6) return along(p, sub(q, p), (d - x) / (y - x || 1)); } return list.at(-1)[1]; }; return [at(d0), ...list.filter(([x]) => x > d0 + 1 && x < d1 - 1).map((x) => x[1]), at(d1)]; };
  const a = cap(E.A), b = cap(E.B); if (!w.path.arc) return [a[0], ...b, ...a.slice(1).reverse()];
  const run = (d, p, q) => { const s0 = w.path.near(p).s, s1 = w.path.near(q).s, n = w.path.pts(d), L = w.path.len; return n.filter((_, i) => { const s = i / (n.length - 1) * L; return s > s0 + 8 && s < s1 - 8; }); };
  return [a[0], ...run(d0, a[0], b[0]), ...b, ...run(d1, a.at(-1), b.at(-1)).reverse(), ...a.slice(1).reverse()];
}

export const WALL = 'wall';
/** What is just beyond a face of a wall at q (from w.path): a room, WALL for the end or the thickness of another wall, or null for the open air, also that of a courtyard or a porch. s: 1 = left, -1 = right. */
function beyond(w, q, s) {
  const p = along(q.p, q.n, s * (w.t / 2 + 60)), r = w.lv.rooms.find((x) => inside(p, x.poly)), room = (x) => (outdoors(x) ? null : x); if (r && !r.holes.some((h) => inside(p, h))) return room(r); if (r) { const q = w.lv.rooms.find((x) => x !== r && inside(p, x.poly)); return q ? room(q) : WALL; } return within(w.lv, p) ? WALL : null;
}
/** Whether a space is outdoors for what stands behind it: open to the sky, or kept with a side that has no wall. */
export const outdoors = (r) => r?.open === 'sky' || !!r?.air;
const within = (l, p) => l.shell.filter((o) => inside(p, o)).length % 2 > 0, hold = (r, p) => inside(p, r.poly) && !r.holes.some((h) => inside(p, h));
/** Whether a point of a level is outdoors: beyond its walls, in a porch, or in a space that is open to the sky. */
export const openAir = (l, p) => !within(l, p) || l.rooms.some((r) => outdoors(r) && hold(r, p));
/** A stretch of a wall, from s0 to s1 along it, parted where what is beyond either face changes: [{ s0, s1, left, right }]. */
export function stretches(w, s0, s1) {
  const at = (s) => { const q = w.path.at(s); return [beyond(w, q, 1), beyond(w, q, -1)]; }, same = (a, b) => a[0] === b[0] && a[1] === b[1], n = Math.max(4, Math.ceil((s1 - s0) / 60)), out = []; let a = s0 + 1, A = at(a), from = s0;
  for (let i = 1; i <= n; i++) { const b = i === n ? s1 - 1 : s0 + (s1 - s0) * i / n, B = at(b); if (!same(A, B)) { let lo = a, hi = b; while (hi - lo > 0.5) { const m = (lo + hi) / 2; if (same(at(m), A)) lo = m; else hi = m; } out.push({ s0: from, s1: lo, left: A[0], right: A[1] }); from = lo; } a = b; A = B; }
  out.push({ s0: from, s1, left: A[0], right: A[1] }); return out;
}

/**
 * How much of a wall is clear of the walls at its ends, measured along it: [from, to]. side: 1 = its left face, -1 = its right, 0 = both, which is
 * where an opening can go.
 */
export function clearOf(w, side = 0) {
  const at = (E, pick) => { const s = E.filter(([o]) => Math.abs(Math.abs(o) - w.t / 2) < 0.01 && (!side || Math.sign(o) === side)).map(([, p]) => (w.path.arc ? w.path.near(p).s : dot(sub(p, w.a), w.u))); return s.length ? pick(...s) : null; };
  const a = at(w.ends.A, Math.max), b = at(w.ends.B, Math.min); return [a ?? 0, b ?? w.len];
}
/** The side of a wall that is indoors, 1 = left, -1 = right, or `other` for a wall with rooms, or no rooms, on both. */
export const innerSide = (w, other = 1) => (w.outer.length === 1 ? -w.outer[0] : other);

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

/** What outlines cover once their edges go out by `by` (in, below 0), corners kept sharp: counter-clockwise loops, and clockwise ones round a hole. A recess whose sides meet on the way is closed. */
export function grown(polys, by, wasm) {
  const made = [], keep = (c) => { made.push(c); return c; }, cs = keep(keep(keep(new wasm.CrossSection(polys.map((p) => p.map((q) => [q[0], q[1]])), 'NonZero')).offset(by + 1, 'Miter', 20)).offset(-1, 'Miter', 20)), out = loopsOf(cs); made.forEach((c) => c.delete()); return out;
}
const loopsOf = (cs) => cs.toPolygons().map((c) => tidy(c.map((q) => [q[0], q[1]]))).filter((p) => p.length > 2 && Math.abs(area(p)) > 1e4);
/**
 * Where the parapet of a flat roof stands: a strip inside its edge, as loops like those of grown(). None along what stands on the roof (`over`), where it would
 * close the doors and windows that look on to the roof, and none on a ledge beside it too narrow to walk on. cut: what the roof itself is kept out of.
 */
function parapetOf(edge, over, cut, wasm) {
  const made = [], keep = (c) => { made.push(c); return c; }, cs = (l) => keep(new wasm.CrossSection(l.map((p) => p.map((q) => [q[0], q[1]])), 'NonZero')), grow = (c, d) => keep(c.offset(d, 'Miter', 20)), T = 115, LEDGE = 200; let roof = cs(edge), all = roof;
  if (over.length) { const on = cs(over); roof = keep(roof.subtract(on)); if (cut.length) roof = keep(roof.subtract(cs(cut))); roof = keep(roof.intersect(grow(grow(roof, -LEDGE), LEDGE))); all = grow(grow(keep(roof.add(on)), 5), -5); }
  const out = loopsOf(keep(roof.subtract(grow(all, -T)))); made.forEach((c) => c.delete()); return out;
}

/** Outlines with others taken out of them, or [] when nothing worth a roof is left, or when one of the others would leave a hole. */
function without(polys, others, wasm) {
  const made = [], keep = (c) => { made.push(c); return c; }, cs = (l) => keep(new wasm.CrossSection(l.map((p) => p.map((q) => [q[0], q[1]])), 'NonZero')), rest = keep(keep(keep(cs(polys).subtract(cs(others))).offset(-100, 'Miter', 4)).offset(100, 'Miter', 4)), out = rest.toPolygons().map((c) => tidy(c.map((q) => [q[0], q[1]]), 3));
  made.forEach((c) => c.delete()); return out.some((p) => area(p) < -1e4) ? [] : out.filter((p) => area(p) > 5e5).sort((a, b) => area(b) - area(a));
}
/** Where a roof has no overhang: a strip along each side that stands against the taller part, on past its free ends. */
function flush(poly, over, by) {
  return poly.flatMap((a, i) => { const n = poly.length, b = poly[(i + 1) % n], u = unit(sub(b, a)), c = mid(a, b); if (dist(a, b) < 50 || !over.some((o) => o.some((p, k) => { const q = o[(k + 1) % o.length]; return Math.abs(cross(unit(sub(q, p)), u)) < 0.01 && onSegment(c, p, q).d < 5; }))) return [];
    const out = mul(left(u), -1), turn = (p, q, r) => cross(sub(q, p), sub(r, q)) > 0, s = along(a, u, turn(poly[(i + n - 1) % n], a, b) ? -by : 0), e = along(b, u, turn(a, b, poly[(i + 2) % n]) ? by : 0); return [[along(s, out, by), along(e, out, by), e, s]]; });
}
/** How much two sets of outlines share, in mm². */
function sharedArea(a, b, wasm) { const cs = (l) => new wasm.CrossSection(l.map((p) => p.map((q) => [q[0], q[1]])), 'NonZero'), A = cs(a), B = cs(b), C = A.intersect(B), v = C.area(); [A, B, C].forEach((c) => c.delete()); return v; }

/**
 * Which spaces have no floor under them, or nothing over them: `open` is 'void' (closed above, a storey or more high) or 'sky' (a courtyard, a light
 * well, a terrace behind high walls), or null for a room. It follows from the floors, the roofs and what is cut through them, or from the use a person
 * gave the space (`only`: it says so, and what was built says otherwise). Neither is floor area, and what looks onto the sky looks outside. A room with a floor under a part of it counts that part. `into`: the
 * room a void belongs to, below. A space kept with an open side, and every space it runs on into, is `air`: what looks onto it looks outside, and with something over it it is `open` as 'covered'.
 */
function openSpaces(levels, items, wasm, note) {
  const cuts = items.filter((o) => o.type === 'volume' && o.mode === 'cut'), plates = items.filter((o) => (o.type === 'slab' || o.type === 'roof') && !o.empty), feet = items.filter((o) => o.type === 'stair' && o.to && o.foot), called = (l) => l.map((o) => o.name || o.id).join(' and ');
  const meets = (a, b) => { const p = bounds(a), q = bounds(b); return p.min[0] < q.max[0] && p.max[0] > q.min[0] && p.min[1] < q.max[1] && p.max[1] > q.min[1]; };
  /** How much of a space lies under or over these plates, 0 to 1, less what is cut right through them. */
  const share = (r, on, more = [], exact) => {
    const near = cuts.filter((c) => meets(c.pts, r.poly)); if (!exact && !near.length && on.some((o) => o.auto)) return 1; if (!on.length) return 0;
    const made = [], keep = (c) => { made.push(c); return c; }, cs = (l) => keep(new wasm.CrossSection(l.map((p) => ccw(p).map((q) => [q[0], q[1]])), 'NonZero')), own = r.holes.length ? keep(cs([r.poly]).subtract(cs(r.holes))) : cs([r.poly]); let sum = more.length ? cs(more) : null;
    for (const o of on) { const z = o.type === 'slab' || o.kind === 'flat' ? [o.z0, o.type === 'slab' ? o.z1 : o.z0 + o.t] : [o.z0, (roofAt(roofPlanes(falls(pieceOf(o, r.at)), o.t / Math.cos(o.pitch * Math.PI / 180)), r.at, o.pitch)?.z ?? o.z0 + o.t)]; let c = cs([...o.all, ...(o.part || [])]); const holes = near.filter((v) => v.z0 < z[0] + 1 && v.z1 > z[1] - 1); if (holes.length) c = keep(c.subtract(cs(holes.map((v) => v.pts)))); sum = sum ? keep(sum.add(c)) : c; }
    const a = keep(own.intersect(sum)).area(), b = own.area(); made.forEach((c) => c.delete()); return b > 0 ? a / b : 1;
  };
  for (const l of levels) l.bare = l.index > 0 && l.rooms.some((r) => r.use !== 'open') && !plates.some((o) => (o.type === 'slab' ? o.lv === l : o.kind === 'flat' && o.lv.index === l.index - 1)) && !l.rooms.every((r) => r.use === 'open' || items.some((v) => v.type === 'volume' && v.mode !== 'cut' && Math.abs(v.z1 - l.elev) < 450 && inside(r.at, v.pts)));
  const bare = levels.filter((l) => l.bare); if (bare.length) note(`${names(bare.map((l) => l.name))} ${bare.length > 1 ? 'have no floors. Their' : 'has no floor. Its'} rooms are counted as if ${bare.length > 1 ? 'they' : 'it'} had`, [], [bare.length > 1 ? 'Add the floors' : 'Add a floor', bare.map((l) => ({ op: 'add', type: 'slab', level: l.id }))]);
  const found = []; for (const l of levels) for (const r of l.rooms) {
    const own = plates.filter((o) => o.type === 'slab' && o.lv === l), under = own.length ? own : plates.filter((o) => o.type === 'roof' && o.kind === 'flat' && o.lv.index === l.index - 1), over = plates.filter((o) => (o.type === 'slab' ? o.lv.index > l.index : o.lv.index >= l.index));
    const top = levels.filter((k) => k.index >= l.index && k.tops.some((o) => inside(r.at, o))).at(-1) || l, done = over.some((o) => (o.type === 'slab' ? o.lv.index > top.index : o.lv.index >= top.index)); // a building whose roof is still to come is not open to the sky
    const foot = feet.filter((t) => t.to === l.id && meets(t.foot, r.poly)).map((t) => t.foot), floor = l.index && under.length ? share(r, under, foot) : 1, cover = done ? share(r, over) : 1, below = levels[l.index - 1]?.rooms.find((x) => hold(x, r.at)), said = r.use === 'open';
    r.open = cover < 0.1 ? 'sky' : floor < 0.1 ? 'void' : said ? (l.index && !below?.open && /void|below/i.test(r.name) ? 'void' : below?.open === 'void' && l.index ? 'void' : 'sky') : null; if (r.open === 'void') r.into = below?.into || (below && !below.open ? below : null); found.push({ l, r, under, over, done, floor, cover, said });
  }
  airOut(levels);
  for (const { l, r, under, over, done, floor, cover, said } of found) {
    const it = `${r.name} on ${l.name}`, on = (list) => list.filter((o) => share(r, [o]) > 0.1); if (r.air && r.open !== 'void') r.open = share(r, over, [], true) < 0.1 ? 'sky' : 'covered';
    r.only = !r.air && said && (r.open === 'sky' ? cover >= 0.1 && done : r.open === 'void' && floor >= 0.1); if (r.air) { if (floor < 0.995) { r.gross = r.area; r.area *= floor; } continue; } if (said) { if (r.open === 'sky' && cover >= 0.1 && done) note(`${it} is marked as open, but ${called(on(over))} still covers it. Cut it away there with a volume that cuts`, on(over).map((o) => o.id)); if (r.open === 'void' && floor >= 0.1) note(`${it} is marked as open, but ${called(on(under))} still lies under it. Cut it away there with a volume that cuts`, on(under).map((o) => o.id)); }
    else if (r.open) note(`${it} has ${r.open === 'sky' ? 'nothing over it, so it counts as open to the sky' : 'no floor under it, so it counts as a void'} and not as floor area. If that is right, set its use to Open`, []);
    else if (floor < 0.995) { r.gross = r.area; r.area *= floor; if (r.gross - r.area > 0.5) note(`${it} has a floor under ${r.area.toFixed(1)} m² of its ${r.gross.toFixed(1)} m². Only that part counts`, []); }
  }
}
/** Marks the spaces that are outdoors because a side without a wall was kept: those that have it, and those they run on into, past another open side or up through a void. */
function airOut(levels) {
  const next = new Map(), join = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) next.set(x, [...(next.get(x) || []), y]); }, go = [];
  for (const l of levels) { for (const e of l.edges) if (e.kind === 'open') for (const k of [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95]) { const q = e.path.at(e.len * k), P = [1, -1].map((s) => along(q.p, q.n, s * (e.t / 2 + 5))), R = P.map((p) => l.rooms.find((r) => hold(r, p))); for (const i of [0, 1]) if (R[i] && (R[1 - i] ? R[1 - i].open === 'sky' : !l.tops.some((o) => inside(P[1 - i], o)))) go.push(R[i]); if (R[0] && R[1] && R[0] !== R[1]) join(...R); } for (const r of l.rooms) if (r.into) join(r, r.into); }
  while (go.length) { const r = go.pop(); if (r.air) continue; r.air = true; go.push(...(next.get(r) || [])); }
}
/** What the outlines of a level hold once its porches and balconies are out: `shell`, counter-clockwise loops, and clockwise ones round a hole. */
function shellOf(l, wasm) {
  const air = l.rooms.filter((r) => r.air); if (!air.length) return l.tops; const made = [], keep = (c) => { made.push(c); return c; }, cs = (p) => keep(new wasm.CrossSection(p.map((o) => o.map((q) => [q[0], q[1]])), 'NonZero')); let c = cs(l.tops);
  for (const r of air) c = keep(c.subtract(r.holes.length ? keep(cs([r.poly]).subtract(cs(r.holes))) : cs([r.poly]))); const E = l.edges.filter((e) => e.rooms.length && e.rooms.every((r) => r.air)); if (E.length) c = keep(keep(c.subtract(cs(E.map((e) => e.poly)))).add(cs(joinWalls(l.walls.filter((w) => w.h >= ENCLOSES).map((w) => ({ ...w, lean: 0 }))).map((w) => w.poly)))); // with the corners that the walls there have by themselves
  const out = loopsOf(keep(keep(c.offset(-2, 'Miter', 4)).offset(2, 'Miter', 4))); made.forEach((x) => x.delete()); return out;
}
/** What can be said about rooms that a step opened: their floor and roof, those of the two there are (`has`), stay as far as the walls went, or they go. */
export const answers = (rooms, gaps = rooms.flatMap((r) => r.gaps)) => { const own = [...new Set(gaps.map((i) => i.split('~')[0]))], has = ['floor', 'roof'].filter((k) => rooms.some((r) => r.has.includes(k))); return [[has.length ? `Keep the ${has.join(' and ')}` : rooms.length > 1 ? 'Keep them as rooms' : 'Keep it as a room', own.map((id) => ({ op: 'set', id, set: { kind: 'open' } }))], [has.length ? `Take ${has.length > 1 ? 'them' : 'it'} away` : `Let ${rooms.length > 1 ? 'them' : 'it'} go`, [{ op: 'remove', ids: own }]]]; };
export const OPEN = { void: 'Void', sky: 'Open to the sky', covered: 'Covered outdoor space' };
/** The room that the windows of a space give light to: for a void, the one below that it belongs to. */
export const lights = (r) => (r.open === 'void' && r.into) || r;
/** Every space gets its height, to the underside of what lies over it, and a number that stays: its name's own, or one that follows from the walls round it and not from its size. */
function measureSpaces(levels, items) {
  const num = (a, b) => a.localeCompare(b, 'en', { numeric: true }); for (const l of levels) {
    const lids = items.filter((o) => !o.empty && (o.type === 'slab' ? o.lv.index === l.index + 1 : o.type === 'roof' && o.lv === l)), up = levels[l.index + 1];
    for (const r of l.rooms) { const z = lids.filter((o) => o.all.some((q) => inside(r.at, q)) && !(o.part || []).some((q) => inside(r.at, q))).map((o) => o.z0 - l.elev).filter((h) => h > 100), own = l.walls.filter((w) => r.walls.includes(w.id)).map((w) => w.z1 - l.elev); r.height = r.open !== 'sky' && z.length ? Math.min(...z) : up ? up.elev - l.elev : Math.max(...(own.length ? own : [l.height])); }
    [...l.rooms].filter((r) => !r.tag?.id).sort((a, b) => num(a.walls.join(' '), b.walls.join(' ')) || a.at[0] - b.at[0] || a.at[1] - b.at[1]).forEach((r, i) => { r.no = `${l.id}/${i + 1}`; }); for (const r of l.rooms) if (r.tag?.id) r.no = `${l.id}/${r.tag.id}`;
  }
}
/** Walls and columns that stand on a floor lowered under its level go down to it, unless the wall below comes up to them. */
function standOn(levels, items) {
  for (const l of levels) { const S = items.filter((o) => o.type === 'slab' && o.lv === l && !o.empty && o.drop > 0.5); if (!S.length) continue; const under = (levels[l.index - 1]?.walls || []).filter((w) => w.z1 > l.elev - 0.5);
    const drop = (p) => (under.some((w) => w.path.near(p).d < w.t / 2 + 1) ? 0 : Math.max(0, ...S.filter((o) => o.all.some((q) => inside(p, q))).map((o) => o.drop)));
    for (const w of l.walls) if (!w.base) { const d = Math.max(...[0.1, 0.3, 0.5, 0.7, 0.9].map((k) => drop(w.path.at(w.len * k).p))); if (d) w.down = d; } for (const c of items) if (c.type === 'column' && c.lv === l && drop(c.at)) c.down = drop(c.at); }
}

export function resolve(doc, wasm) {
  const sc = scopeOf(doc), levels = sortedLevels(doc).map((l, i) => ({ ...l, index: i, walls: [], edges: [], rooms: [], outline: null, outlines: [], tops: [], blocks: [] })), L = new Map(levels.map((l) => [l.id, l]));
  const items = [], byId = new Map(), notes = [], about = new Map(), fixes = new Map(), note = (text, ids, ...fix) => { notes.push(text); about.set(text, ids); if (fix.length) fixes.set(text, fix); }; // fixes: what a press can do about a note, a list of [its words, the ops]
  const base = (e) => { const o = { id: e.id, type: e.type, name: e.name || '', locked: !!e.locked, mat: e.mat, src: e }; for (const [k, f] of Object.entries(TYPES[e.type].fields)) o[k] = f.kind === 'num' ? val(doc, e, k, sc) : e[k]; items.push(o); byId.set(e.id, o); return o; };
  const roofed = new Set(doc.elements.filter((e) => e.type === 'roof' && e.kind !== 'flat').map((e) => e.level)), all = [...doc.elements], copies = []; for (const x of doc.elements) if (x.type === 'repeat') { const c = copiesOf(doc, x, sc, copies); copies.push(...c.map((y) => y.e)); if (!c.length) notes.push(`${x.id} makes no copies that fit`); else if (c.left) notes.push(`${x.id} leaves out ${c.left} ${c.left > 1 ? 'copies that do' : 'copy that does'} not fit`); } all.push(...copies);
  for (const e of all) if (isOpen(e)) { const l = L.get(e.level), path = wallPath(doc, e, sc), u = unit(sub(e.b, e.a)); l.edges.push({ id: e.id, of: e.of, kind: e.kind, src: e, a: e.a, b: e.b, bow: val(doc, e, 'bow', sc), t: wallT(doc, e, sc), path, len: path.len, u, n: left(u), lv: l, h: Infinity, z0: l.elev, tall: true, rooms: [] }); } // a side of a room with no wall on it: known here, and in no list of parts
  for (const e of all) if (e.type === 'wall' && !isOpen(e)) { // u and n are those of the line from a to b; along a curve they turn, so ask w.path
    const w = base(e), l = L.get(e.level), b = buildOf(doc, e); w.path = pathOf(w.a, w.b, w.bow); w.len = w.path.len; w.u = unit(sub(w.b, w.a)); w.n = left(w.u); w.lv = l; w.of = e.of;
    if (b) { w.layers = b.layers; w.t = b.layers.reduce((s, x) => s + x.t, 0); w.mat = b.layers.filter((x) => x.mat !== 'air').sort((x, y) => y.t - x.t)[0].mat; w.build = b; } else w.build = null; if (w.kind === 'curtain' && w.mat === 'plaster') w.mat = 'metal';
    if (e.h === '') w.cut = floorOver(doc, e, sc).cut; w.h = w.h ?? wallHeight(doc, e, sc); w.hMax = Math.max(w.h, w.h2 ?? 0); w.z0 = l.elev + (w.base || 0); w.z1 = w.z0 + w.hMax; w.openings = []; w.tall = !e.h && e.h !== 0 && w.h2 == null && roofed.has(e.level); l.walls.push(w); // tall: it rises to a pitched roof
  }
  for (const l of levels) {
    joinWalls(l.walls); if (l.walls.some((w) => w.lean)) joinWalls(l.walls, 1000);
    for (let i = 0; i < l.walls.length; i++) for (let j = i + 1; j < l.walls.length; j++) { const a = l.walls[i], b = l.walls[j], q = a.path.arc || b.path.arc ? null : meet(a.a, a.u, b.a, b.u); if (!q) continue; const s = onSegment(q, a.a, a.b), t = onSegment(q, b.a, b.b), in_ = (x, w) => x.d < 1 && x.t * w.len > w.t && (1 - x.t) * w.len > w.t; if (in_(s, a) && in_(t, b)) notes.push(`${a.id} and ${b.id} cross. What they share is counted once, for ${a.id}, until one of them stops at the other`); }
    l.walls.forEach((a, i) => { if (a.of) return; const b = l.walls.find((b, j) => b !== a && !b.of && b.z0 <= a.z0 + 1 && b.z1 >= a.z1 - 1 && !(j > i && Math.abs(a.t - b.t) < 1 && Math.abs(a.len - b.len) < 1) && [0, 0.5, 1].every((k) => b.path.near(a.path.at(a.len * k).p).d + a.t / 2 < b.t / 2 + 1)); if (b) note(`${a.id} lies inside ${b.id}, and is in the files twice over`, [a.id, b.id], ['Remove it', [{ op: 'remove', ids: [a.id] }]]); });
    const high = l.walls.filter((w) => w.h >= ENCLOSES), sides = l.edges.length ? joinWalls([...high, ...l.edges].map((w) => ({ ...w, lean: 0 }))) : high, r = regions(sides.map((w) => w.poly), wasm); l.edges.forEach((e, i) => { e.poly = sides[high.length + i].poly; }); // an open side closes its room as the wall did that stood there
    if (l.edges.length) { const own = (o) => high.some((w) => { const p = w.path.at(w.len / 2).p; return inside(p, o) || reaches(p, o, w.t); }); r.outer = r.outer.filter(own); r.holes = r.holes.filter((h) => r.outer.some((o) => inside(h[0], o))); } // and holds nothing up by itself
    l.outlines = r.outer; l.outline = r.outer[0] || null; l.tops = r.outer.filter((o) => !r.outer.some((x) => x !== o && area(x) > area(o) && inside(o[0], x))); l.blocks = l.tops.filter((o) => o === l.outline || r.holes.some((h) => inside(h[0], o))); l.shell = l.tops; // tops: what stands by itself; blocks: those with a space inside, and the main one
    r.holes.sort((a, b) => area(b) - area(a)).forEach((poly, i) => {
      const in_ = r.outer.filter((o) => o !== l.outline && inside(o[0], poly)), isl = in_.filter((o) => !in_.some((x) => x !== o && area(x) > area(o) && inside(o[0], x))), at = labelPoint(poly, isl);
      l.rooms.push({ id: `${l.id}/${i + 1}`, level: l.id, poly, holes: isl, at, tag: undefined, name: `Room ${i + 1}`, use: 'other', walls: wallsOf(l.edges.length ? { walls: [...l.walls, ...l.edges] } : l, poly, isl), area: (area(poly) - isl.reduce((s, h) => s + area(h), 0)) / 1e6, perimeter: perimeter(poly) / 1e3, openings: [], glass: 0 });
    });
    for (const e of l.edges) e.rooms = l.rooms.filter((q) => [0.1, 0.3, 0.5, 0.7, 0.9].some((k) => { const x = e.path.at(e.len * k); return [1, -1].some((s) => inside(along(x.p, x.n, s * (e.t / 2 + 5)), q.poly)); })); for (const q of l.rooms) q.gaps = l.edges.filter((e) => e.kind === 'gap' && e.rooms.includes(q)).map((e) => e.id);
    matchNames(l.rooms, doc.rooms.filter((t) => t.level === l.id)); for (const q of l.rooms) if (q.tag) { q.name = q.tag.name || q.name; q.use = q.tag.use || 'other'; }
    for (const q of l.rooms) if (!q.tag && q.walls.some((i) => i.includes('~'))) { const from = l.rooms.find((t) => t.tag && Math.abs(t.area - q.area) < 0.005 * t.area && q.walls.length === t.walls.length && q.walls.every((i) => !i.includes('~') || t.walls.includes(i.split('~')[0]))); if (from) { q.name = from.name; q.use = from.use; } } // a room that a repeat makes is called what its original is, until it gets a name of its own
  }
  /** A flat roof lies on the height most of the walls under its edges share. One that stands higher goes up past it, one that is lower does not reach it, and both are named. */
  const seat = (o, ws) => {
    const edge = ws.filter((w) => [0.3, 0.5, 0.7].some((k) => { const p = w.path.at(w.len * k).p; return o.all.some((q) => q.some((a, i) => onSegment(p, a, q[(i + 1) % q.length]).d < w.t + 20)); })), on = edge.length ? edge : ws, by = new Map(); for (const w of on) { const z = Math.round(w.z1); by.set(z, (by.get(z) || 0) + w.len); }
    const z = [...by].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0], at = on.find((w) => Math.round(w.z1) === z).z1; for (const w of ws) if ((w.z1 > at + 1 || w.z1 < at - 1 && on.includes(w)) && w.h2 == null) note(w.z1 > at ? `${w.id} goes up ${Math.round(w.z1 - at)} mm past the underside of ${o.id}, which lies on the other walls` : `${w.id} stops ${Math.round(at - w.z1)} mm under ${o.id}, which lies on the other walls`, [w.id, o.id]); return at;
  };
  const below = (l) => levels[l.index - 1] || null, outlinesFor = (l) => (l.outline ? l.blocks : below(l) ? outlinesFor(below(l)) : []);
  const stairs = [], parts = all.filter((e) => e.type !== 'wall' && e.type !== 'dormer').map((e) => { const o = base(e); o.of = e.of; return [e, o]; });
  const hosted = () => { for (const [e, o] of parts) if (TYPES[e.type].host) {
    {
      const w = byId.get(e.wall); o.host = w; o.lv = w.lv; o.sill = o.sill || 0; { const q = w.path.at(o.at); o.c = q.p; o.u = q.u; o.n = q.n; } o.z0 = w.lv.elev + o.sill; o.z1 = o.z0 + o.h; w.openings.push(o);
      const S = stretches(w, o.at - o.w / 2, o.at + o.w / 2), most = (k) => { const m = new Map(); for (const x of S) if (x[k] && x[k] !== WALL) m.set(x[k], (m.get(x[k]) || 0) + x.s1 - x.s0); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] || null; }, wide = (d) => o.lit.reduce((t, x) => t + (x.out === d ? x.s1 - x.s0 : 0), 0);
      o.rooms = [most('left'), most('right')]; o.lit = S.flatMap((x) => { const out = x.left && x.left !== WALL && !x.right ? -1 : x.right && x.right !== WALL && !x.left ? 1 : 0; return out ? [{ room: out < 0 ? x.left : x.right, out, s0: x.s0 - o.at, s1: x.s1 - o.at }] : []; }); // lit: the stretches with a room on one side and the open air on the other, measured from its middle
      o.outside = S.some((x) => !x.left || !x.right); o.out = o.lit.length ? (wide(1) > wide(-1) ? 1 : -1) : 0; // which way is outdoors: +1 = the wall's left
      const near_ = new Set(S.flatMap((x) => [x.left, x.right]).filter((x) => x && x !== WALL)); for (const r of near_) r.openings.push(o);
      const met = w.lv.walls.filter((x) => x !== w && ['a', 'b'].some((k) => { const q = w.path.near(x[k]); return q.d < w.t / 2 + 1 && q.s + x.t / 2 > o.at - o.w / 2 + 1 && q.s - x.t / 2 < o.at + o.w / 2 - 1 && q.s > 2 && q.s < w.len - 2; })); if (met.length) { const lit = [...new Set(o.lit.map((x) => x.room))]; note(`${met.map((x) => x.id).join(' and ')} ${met.length > 1 ? 'meet' : 'meets'} ${w.id} at ${o.id}${lit.length > 1 && (o.type === 'window' || o.kind === 'sliding') ? `. Its glass is shared by ${lit.map((x) => x.name).join(' and ')}` : ''}`, [o.id, w.id, ...met.map((x) => x.id)]); }
    }
  } };
  for (const [e, o] of parts) {
    if (TYPES[e.type].host || e.type === 'repeat') continue; const l = o.lv = L.get(e.level);
    if (e.type === 'slab') { o.auto = !o.pts; o.all = o.pts ? [o.pts] : outlinesFor(l); o.pts = o.all[0] || null; o.z1 = l.elev - o.drop; o.z0 = o.z1 - o.t; if (!o.pts) { o.empty = true; notes.push(`${o.id} has no walls to follow yet`); } }
    if (e.type === 'roof') {
      o.auto = !o.pts; o.all = o.pts ? [o.pts] : l.blocks.map((p) => unjog(p)); o.pts = o.all[0] || null; if (!o.pts) { o.empty = true; notes.push(`${o.id} has no walls to follow yet`); } const eaves = new Map(); o.eaves = (pts, by = o.overhang) => { const of = eaves.get(pts) || eaves.set(pts, new Map()).get(pts); return of.get(by) || of.set(by, by ? grown([pts], by, wasm) : [ccw(pts)]).get(by); };
      const up = levels[l.index + 1], over = up?.tops || [], floored = !!up && doc.elements.some((x) => x.type === 'slab' && x.level === up.id); // a flat roof under a level without a floor is that floor
      if (over.length && o.all.length) { if (o.auto && (o.kind !== 'flat' || floored)) { const rest = without(o.all, over, wasm); if (rest.length) { o.all = rest; o.pts = rest[0]; o.part = over; o.stop = rest.flatMap((q) => flush(q, over, o.overhang + 50)); } } else if (!o.auto && o.kind !== 'flat' && sharedArea(grown(o.all, o.overhang, wasm), over, wasm) > 1) { o.part = over; o.stop = flush(ccw(o.pts), over, o.overhang + 50); } } // it covers what no other level stands on, and stops at the walls above
      const all_ = l.walls.filter((w) => w.h >= ENCLOSES), near = o.part ? all_.filter((w) => [0.1, 0.3, 0.5, 0.7, 0.9].some((k) => { const p = w.path.at(w.len * k).p; return o.all.some((q) => reaches(p, q, w.t)); })) : [], ws = near.length ? near : all_; o.z0 = !ws.length ? l.elev + l.height : o.kind === 'flat' ? seat(o, ws) : Math.max(...ws.map((w) => w.z1));
      if (over.length && o.all.length && (o.kind !== 'flat' || floored) && sharedArea(o.all, over, wasm) > 1e5) { const S = doc.elements.filter((x) => x.type === 'slab' && x.level === up.id).map((x) => x.id); if (o.kind === 'flat' && sharedArea(o.all, over, wasm) > 0.99 * sharedArea(over, over, wasm)) note(`${o.id} and the floor of ${up.name} lie in the same place. Without that floor the roof serves as both`, [o.id, ...S], ['Remove that floor', [{ op: 'remove', ids: S }]]); else notes.push(`${o.id} is on ${l.name}, but ${up.name} stands above it`); }
      if (o.kind === 'flat' && o.parapet > 0 && o.pts) { const top = o.z0 + o.t, on = levels.filter((k) => k.index > l.index && k.elev < top + o.parapet && k.walls.some((w) => w.z1 > top + 1)).flatMap((k) => k.tops); o.rim = new Map(o.all.map((p) => [p, parapetOf(o.eaves(p), on, o.stop || [], wasm)])); }
      l.roof = l.roof || o;
    }
    if (e.type === 'column') { o.h = o.h ?? wallHeight(doc, e, sc); o.z0 = l.elev; o.z1 = o.z0 + o.h; }
    if (e.type === 'volume') { o.z0 = l.elev + o.z; o.z1 = o.z0 + o.h; }
    if (e.type === 'stair') stairs.push(o);
  }
  for (const o of stairs) { // after the roofs, since a stair with no level above can climb to a flat one
    const l = o.lv, up = nextLevel(doc, l.id), flat = !up && items.find((x) => x.type === 'roof' && x.kind === 'flat' && x.level === l.id && !x.empty) || null; o.toRoof = flat;
    const H = up ? up.elev - l.elev : flat ? flat.z0 + flat.t - l.elev : l.height, n = Math.max(2, Math.ceil(H / o.riser - 1e-9)); Object.assign(o, { H, n, r: H / n, z0: l.elev, z1: l.elev + H, to: up?.id || null });
    Object.assign(o, stairWay(o, n));
    if (!up && !flat) notes.push(`${o.id} has no level or flat roof above to climb to`);
    if (o.r < 100) notes.push(`${o.id} has very low risers`); if (2 * o.r + o.tread < 550 || 2 * o.r + o.tread > 700) notes.push(`${o.id}: two risers and a going make ${Math.round(2 * o.r + o.tread)} mm. Comfortable is 550 mm to 700 mm`);
  }
  for (const l of levels) { const on = items.filter((o) => o.auto && !o.empty && (o.type === 'slab' ? o.lv === l : o.lv.index >= l.index)); for (const r of l.rooms) { r.has = [on.some((o) => o.type === 'slab') && 'floor', on.some((o) => o.type === 'roof') && 'roof'].filter(Boolean); r.follows = on.map((o) => o.id); } }
  openSpaces(levels, items, wasm, note); for (const l of levels) { l.shell = shellOf(l, wasm); for (const r of l.rooms) { if (r.air) r.gaps = []; if (r.gaps.length) note(`${r.name} on ${l.name} is no longer closed. ${r.has.length ? `Its ${r.has.join(', its ')} and its area are` : 'Its area is'} still as ${r.has.length ? 'they were' : 'it was'}, and it counts as indoors until you say`, [...r.walls, ...r.follows], ...answers([r])); } }
  measureSpaces(levels, items); standOn(levels, items); hosted();
  const flat = doc.site.ground || 0, land = landOf(doc), groundAt = (p) => land?.heightAt(p) ?? flat;
  /** How high the earth stands before a face of a wall at a point of it, over z. In a courtyard or a light well, which is a space of its own there, there is none. */
  const earth = (w, q, s, z) => { const p = along(q.p, q.n, s * (w.t / 2 + 60)); return w.lv.rooms.some((r) => outdoors(r) && hold(r, p)) ? 0 : Math.max(0, groundAt(p) - z); };
  for (const l of levels) { // what of an opening is under the ground takes no light and leads nowhere. clear: how high the rest of it is
    const gone = [], part = []; for (const w of l.walls) for (const o of w.openings) { if (!o.lit.length) continue; for (const k of o.lit) k.clear = [k.s0, (k.s0 + k.s1) / 2, k.s1].reduce((t, s) => t + Math.max(0, o.h - earth(w, w.path.at(o.at + s), k.out, o.z0)), 0) / 3; const most = Math.max(...o.lit.map((k) => k.clear)); if (most < 1) { o.outside = false; gone.push(o.id); } else if (o.h - most > 50 && (o.type === 'window' || o.kind === 'sliding')) part.push(o.id); }
    const names = (ids) => (ids.length > 6 ? [...ids.slice(0, 6), `${ids.length - 6} more`] : ids).join(', ').replace(/, ([^,]*)$/, ' and $1'), is = (ids) => (ids.length > 1 ? 'are' : 'is');
    if (gone.length) note(`${names(gone)} ${is(gone)} under the ground, so no sun or daylight is counted there. For a light well, put walls round it and leave it open to the sky`, gone); if (part.length) note(`${names(part)} ${is(part)} partly under the ground. Sun and daylight are counted for the part above it`, part);
  }
  for (const l of levels) for (const w of l.walls) for (const o of w.openings) { // after the roofs, since a wall may rise to one
    const tops = [-1, 1].map((k) => topAt(w, o.at + k * (o.w / 2 - 1))), low = Math.min(...tops); if (o.z1 > low + 1) note(Math.abs(tops[0] - tops[1]) > 1 || low < w.z1 - 1 ? `${o.id} reaches past the sloping top of ${w.id}, which is ${Math.round(low - w.z0)} mm high there` : `${o.id} is taller than its wall ${w.id}`, [o.id, w.id]);
    if (o.z0 < w.z0 - 1) note(`${o.id} starts ${Math.round(w.z0 - o.z0)} mm below its wall ${w.id}`, [o.id, w.id]);
  }
  for (const e of all) if (e.type === 'dormer') { const o = base(e); o.of = e.of; o.host = null; o.onRoof = byId.get(e.roof); o.lv = o.onRoof.lv; o.level = o.lv.id; (o.onRoof.dormers = o.onRoof.dormers || []).push(o); }
  for (const o of items) if (o.type === 'railing') {
    const l = L.get(o.level), t = o.around && byId.get(o.around); o.z0 = l.elev + (o.base || 0); if (!t) { o.lines = [o.pts]; continue; }
    if (t.toRoof) o.z0 = t.z1 + (o.base || 0); const path = beside(t.rim, 45);
    o.lines = []; let run = null; for (let i = 0; i + 1 < path.length; i++) { const near = [0.1, 0.3, 0.5, 0.7, 0.9].filter((k) => { const c = add(mul(path[i], 1 - k), mul(path[i + 1], k)); return l.walls.some((w) => { const s = w.path.near(c); return s.d < w.t / 2 + 200; }); }).length; if (near >= 4 && !t.toRoof) { run = null; continue; } if (run) run.push(path[i + 1]); else o.lines.push(run = [path[i], path[i + 1]]); } // no railing where a wall closes the side
    if (!t.to && !t.toRoof) { o.empty = true; notes.push(`${o.id}: its stair has no level above`); }
  }
  for (const o of stairs) { const up = levels.find((l) => l.id === o.to), { through, over } = stairHits(o, o.lv.walls, up?.walls || []), say = (l) => l.map((w) => w.id).slice(0, 4).join(' and '); if (through.length) note(`${o.id} runs through ${say(through)}`, [o.id, ...through.map((w) => w.id)]); if (over.length) note(`${say(over)} ${over.length > 1 ? 'stand' : 'stands'} over the opening of ${o.id} on ${up.name}`, [o.id, ...over.map((w) => w.id)]); }
  for (const w of levels.flatMap((l) => l.walls)) if (w.kind === 'curtain') { const N = Math.max(4, Math.round(w.len / 250)), holes = w.openings.reduce((s, o) => s + o.w * o.h, 0); w.rooms = new Map(); for (let i = 0; i < N; i++) { const q = w.path.at((i + 0.5) * w.len / N), A = beyond(w, q, 1), B = beyond(w, q, -1); if (A && B || !A && !B) continue; const r = A || B; if (r === WALL) continue; const tall = topAt(w, (i + 0.5) * w.len / N) - w.z0, sunk = Math.min(tall, earth(w, q, A ? -1 : 1, w.z0)); r.glass += Math.max(0, tall * w.len - holes) / N / 1e6 * (tall > 0 ? 1 - sunk / tall : 0); const k = w.rooms.get(r) || { out: A ? -1 : 1, s0: i / N, s1: 0, sunk: 0, n: 0 }; k.sunk = (k.sunk * k.n + sunk) / ++k.n; k.s1 = (i + 1) / N; w.rooms.set(r, k); } }
  for (const t of items) if (t.type === 'stair') for (const l of levels) if (l.id === t.level || l.id === t.to) for (const r of l.rooms) if (t.foot.some((p) => inside(p, r.poly))) r.at = labelPoint(r.poly, [...r.holes, offset(t.foot, 500)]);
  for (const w of levels.flatMap((l) => l.walls)) {
    const q = w.path.at(w.len / 2); w.mid = q.p; const open = (s, x) => openAir(w.lv, along(x.p, x.n, s * (w.t / 2 + 30))); w.outer = w.lv.outline ? [1, -1].filter((s) => open(s, q)) : [];
    if (w.lv.outline && !w.outer.length) { const n = (s) => [0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9].filter((k) => open(s, w.path.at(w.len * k))).length, a = n(1), b = n(-1); if (a || b) w.outer = [a >= b ? 1 : -1]; } // indoors at its middle, out in the open further along
    const [c0, c1] = clearOf(w); for (const o of w.openings) if (o.at - o.w / 2 < c0 - 2 || o.at + o.w / 2 > c1 + 2) note(`${o.id} runs into the wall at the corner of ${w.id}`, [o.id, w.id]); }
  { // doors over a drop, and levels that no stair comes up to once the building has stairs
    const drop = levels.flatMap((l) => l.walls.flatMap((w) => w.openings)).filter((o) => o.type === 'door' && o.outside && o.out).map((o) => { const p = along(o.c, o.n, o.out * (o.host.t / 2 + 300)), on = items.some((x) => !x.empty && ((x.type === 'slab' && Math.abs(x.z1 - o.z0) < 450) || (x.type === 'volume' && x.mode !== 'cut' && Math.abs(x.z1 - o.z0) < 450) || (x.type === 'roof' && x.kind === 'flat' && Math.abs(x.z0 + x.t - o.z0) < 450)) && (x.all || [x.pts]).some((q) => inside(p, q))) || items.some((x) => x.type === 'stair' && x.foot && (x.to === o.lv.id || x.level === o.lv.id) && inside(p, offset(x.foot, 300))); return { o, by: on ? 0 : o.z0 - groundAt(p) }; }).filter((x) => x.by > STEP);
    for (const { o, by } of drop.slice(0, 6)) note(`${o.id} leads outside, ${Math.round(by)} mm up`, [o.id]); if (drop.length > 6) note(`${drop.length - 6} more doors lead outside, high up`, drop.slice(6).map((x) => x.o.id));
    const up = levels.filter((l) => l.index && l.rooms.length && levels[l.index - 1].rooms.length && !items.some((x) => x.type === 'stair' && x.to === l.id)), N = up.map((l) => l.name); if (N.length && items.some((x) => x.type === 'stair')) note(`No stair leads up to ${names(N)}`, []);
  }
  const low = levels.find((l) => l.walls.length), hs = low && land?.surface ? low.outlines.flat().map(groundAt) : [flat], ground = Math.max(...hs), rise = low ? low.elev - ground : 0, deep = (pts) => low.elev - Math.min(...pts.map(groundAt)); // the outside walls of a raised floor, and columns outside them, go down to the ground: the plinth
  if (low && (land?.surface ? deep(low.outlines.flat()) : rise) > 1 && rise <= PLINTH) { for (const w of low.walls) if (w.outer.length && !w.base) w.down = Math.max(0, deep(w.poly), w.down || 0); for (const c of items) if (c.type === 'column' && c.lv === low && !low.outlines.some((o) => inside(c.at, o))) c.down = Math.max(0, deep([c.at]), c.down || 0); } else if (rise > PLINTH && !items.some((o) => (o.type === 'column' || (o.type === 'volume' && o.mode !== 'cut')) && o.z0 < low.elev - 1 && o.z1 > low.elev - 600)) { const ids = low.walls.filter((w) => w.outer.length && !w.of).map((w) => w.id), more = ids.length - 6; note(`${low.name} stands ${Math.round(rise)} mm above the ground with nothing under it: ${ids.slice(0, 6).join(', ')}${more > 0 ? ` and ${more} more` : ''}`, ids); }
  if (land?.surface && low && rise < -1 && rise > -low.height / 2) notes.push(`The ground stands up to ${Math.round(-rise)} mm above the ${low.name} floor at its walls. Raise the floor, or keep the earth off the wall`);
  if (land?.plot?.none) notes.push('The setbacks leave nothing of the plot to build on');
  return { doc, levels, items, byId, notes, about, fixes, ground, groundAt, land, level: (id) => L.get(id) };
}
/** One line that names the parts that are not in a file or a drawing because they cannot be built, or ''. solids.js finds them. */
export const missing = (model) => (model.unbuilt?.length ? `Not included, because it cannot be built: ${model.unbuilt.map((u) => `${u.label} (${u.why})`).join('; ')}` : '');
/** The notes that are about any of these parts. A note on a copy is also one on its original. */
export const notesOn = (model, ids) => model.notes.filter((n) => { const on = model.about.get(n) || n.split(/[^\w~.-]+/).flatMap((w) => { const x = w.replace(/\.+$/, ''); return [x, x.split('~')[0]]; }); return ids.some((i) => on.includes(i)); });
/**
 * How a stair with n risers lies on plan: `runs` (each { p: middle of its first riser, u, deg, n: risers, from: risers below it, end }), `lands`
 * (landings: { pts, z in risers }), `foot` (what it covers, also the opening it cuts), `rim` (the foot's edge without the side one steps off) and `way`, the line one walks.
 */
export function stairWay(o, n) {
  const u = [Math.cos(o.dir * Math.PI / 180), Math.sin(o.dir * Math.PI / 180)], v = mul(left(u), o.turn === 'left' ? 1 : -1), W = o.w, T = o.tread, h = W / 2, gap = o.kind === 'dogleg' ? 100 : 0, q = (x, y) => add(o.at, add(mul(u, x), mul(v, y))), whole = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(x)));
  const m = o.kind === 'well' ? whole(o.middle ?? n * 0.2, 2, Math.max(2, n - 4)) : 0, a = o.kind === 'straight' ? n : whole(o.first ?? Math.ceil((n - m) / 2), 1, n - m - 1), c = n - a - m, R1 = (a - 1) * T, runs = [], lands = [], ang = (d) => Math.atan2(d[1], d[0]) * 180 / Math.PI;
  const run = (x, y, d, k, from) => { const p = q(x, y), end = along(p, d, (k - 1) * T); runs.push({ p, u: d, deg: ang(d), n: k, from, end }); }, land = (x0, x1, y0, y1, z) => lands.push({ pts: ccw([q(x0, y0), q(x1, y0), q(x1, y1), q(x0, y1)]), z }), back = mul(u, -1); let rim, way;
  run(0, 0, u, a, 0);
  if (o.kind === 'straight') { rim = [q(R1, h), q(0, h), q(0, -h), q(R1, -h)]; way = [q(0, 0), q(R1, 0)]; }
  if (o.kind === 'dogleg') { const Y = W + gap, R2 = (c - 1) * T; land(R1, R1 + W, -h, Y + h, a); run(R1, Y, back, c, a); const X = Math.min(0, R1 - R2); rim = [q(X, Y - h), q(0, Y - h), q(0, -h), q(R1 + W, -h), q(R1 + W, Y + h), q(X, Y + h)]; way = [q(0, 0), q(R1 + h, 0), q(R1 + h, Y), q(R1 - R2, Y)]; }
  if (o.kind === 'corner') { const R2 = (c - 1) * T, Y = h + R2; land(R1, R1 + W, -h, h, a); run(R1 + h, h, v, c, a); rim = [q(R1, Y), q(R1, h), q(0, h), q(0, -h), q(R1 + W, -h), q(R1 + W, Y)]; way = [q(0, 0), q(R1 + h, 0), q(R1 + h, Y)]; }
  if (o.kind === 'well') { const R2 = (m - 1) * T, R3 = (c - 1) * T, Y = R2 + W, X = R1 - R3; land(R1, R1 + W, -h, h, a); run(R1 + h, h, v, m, a); land(R1, R1 + W, Y - h, Y + h, a + m); run(R1, Y, back, c, a + m); rim = [q(X, Y - h), q(0, Y - h), q(0, -h), q(R1 + W, -h), q(R1 + W, Y + h), q(X, Y + h)]; way = [q(0, 0), q(R1 + h, 0), q(R1 + h, Y), q(X, Y)]; }
  return { u, v, gap, runs, lands, way, rim: rim.filter((p, i) => !i || dist(p, rim[i - 1]) > 1), foot: tidy(ccw(rim.filter((p, i) => !i || dist(p, rim[i - 1]) > 1))) };
}
/**
 * The walls in the way of a stair (o with its runs, lands, n, r, z0): `through`, which it would have to go through on its way, past a door it can go out by,
 * and `over`, which stand upstairs over its opening.
 */
export function stairHits(o, walls, upstairs) {
  const box = (p, u, l) => { const v = mul(left(u), o.w / 2 - 15), a = along(p, u, 15), b = along(p, u, l - 15); return [sub(a, v), sub(b, v), add(b, v), add(a, v)]; }, cuts = (A, B) => A.some((p) => inside(p, B)) || B.some((p) => inside(p, A)) || A.some((p, i) => B.some((q, j) => { const e = A[(i + 1) % A.length], f = B[(j + 1) % B.length]; return cross(sub(e, p), sub(q, p)) * cross(sub(e, p), sub(f, p)) < 0 && cross(sub(f, q), sub(p, q)) * cross(sub(f, q), sub(e, q)) < 0; }));
  const P = [...o.runs.flatMap((k) => Array.from({ length: k.n - 1 }, (_, i) => ({ pts: box(along(k.p, k.u, i * o.tread), k.u, o.tread), z: (k.from + i + 1) * o.r }))), ...o.lands.map((l) => ({ pts: offset(l.pts, -15), z: l.z * o.r }))], out = (w, p) => { const b = bounds(p.pts), q = w.path.near(mid(b.min, b.max)); return w.openings.some((x) => x.type === 'door' && Math.abs(q.s - x.at) < x.w / 2 && x.z0 <= o.z0 + p.z + 1 && x.z1 > o.z0 + p.z); };
  return { through: walls.filter((w) => P.some((p) => w.z0 < o.z0 + p.z - 1 && w.z1 > o.z0 + p.z + 1 && cuts(p.pts, w.poly) && !out(w, p))), over: upstairs.filter((w) => w.z0 < o.z0 + o.H + 1000 && cuts(offset(o.foot, -15), w.poly)) };
}
/** An open line moved d outwards from the shape it goes round. */
function beside(path, d) {
  const s = path.reduce((t, p, i) => t + cross(p, path[(i + 1) % path.length]), 0) > 0 ? -d : d, line = path.slice(1).map((q, i) => { const u = unit(sub(q, path[i])), n = left(u); return { p: along(path[i], n, s), q: along(q, n, s), u }; });
  return [line[0].p, ...line.slice(1).map((l, i) => meet(line[i].p, line[i].u, l.p, l.u) || l.p), line.at(-1).q];
}
/** Compass name of a direction on plan, with the site's north turned `north` degrees clockwise from +Y. */
export function compass(v, north = 0) {
  const a = ((Math.atan2(v[0], v[1]) * 180 / Math.PI - north) % 360 + 360) % 360; return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(a / 45) % 8];
}
