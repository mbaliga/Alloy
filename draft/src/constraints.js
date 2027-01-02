// Constraints and dimensions, on packages/solver2d. A page keeps a list of constraints whose refs name points and lines of its
// shapes; the solver moves the shapes to meet them, or the change is refused in words. Nothing here touches the DOM.
//
// Refs (the same strings are the solver's ids):
//   points  "<id>:<i>"   a path's i-th point        "<id>:nw|ne|se|sw"  a rectangle's or frame's corner   "<id>:c"  an ellipse's centre
//   lines   "<id>~<i>"   a path's straight side from point i      "<id>~n|e|s|w"  a rectangle's or frame's side
//   circles "<id>"       an ellipse whose width and height are equal
//   and the round outlines of a path, its holes among them: "<id>~o<k>" the circle, "<id>:o<k>" its centre, k = 0 for the outside. They are
//   measured, never moved by themselves, so a dimension on one only shows its size.
// A constraint is { id, type, refs, value?, expr?, axis?, diameter?, sign?, rays?, dim?: { off }, driving? }. An angle is measured between two
// rays from where its sides meet: `rays` says for each whether it runs the way its side was drawn (1) or the other way (-1). With `dim` it is drawn as a
// dimension; `driving: false` makes it a reference dimension that only shows its measure. `expr` is resolved by the host into `value`.
import { createSolver, captureSigns } from '../../packages/solver2d/src/index.js';
import { find, walk, isLocked, boxOf, boxesOf, inside } from './scene.js';
import { edgesOf, circleIn } from './curves.js';

export const TYPES = ['coincident', 'parallel', 'perpendicular', 'equal', 'horizontal', 'vertical', 'tangent', 'distance', 'angle', 'radius', 'fixed'];
export const DIM_TYPES = ['distance', 'angle', 'radius'];
const CORNERS = ['nw', 'ne', 'se', 'sw'], SIDES = { n: ['nw', 'ne'], e: ['ne', 'se'], s: ['se', 'sw'], w: ['sw', 'nw'] };
export const nodeOfRef = (r) => String(r).split(/[:~]/)[0];
const isCircle = (n) => n.type === 'ellipse' && Math.abs(n.w - n.h) <= 1e-9 * Math.max(1, n.w);
const straight = (a, b) => (a.ox === undefined || (a.ox === a.x && a.oy === a.y)) && (b.ix === undefined || (b.ix === b.x && b.iy === b.y));

/** Whether a ref names a round outline of a path. */
export const isRound = (r) => /[:~]o\d+$/.test(r);
const rounds = new WeakMap(); // no step writes into a path's points, so what an outline draws is worked out once
const roundOf = (a) => { if (!rounds.has(a)) rounds.set(a, a.length > 1 && a.length < 65 && a.every((p) => p.ix !== undefined && p.ox !== undefined) ? circleIn(edgesOf(a, true)) : null); return rounds.get(a); };

const SHAPE = ['id', 'type', 'x', 'y', 'w', 'h', 'anchors', 'rings', 'closed'], kept = new WeakMap(); // a layer's geometry, good for as long as these are what they were: a step puts new points in place, it never writes into the old ones
/** The points, lines and circles a layer offers: { points: { ref: [x, y] }, lines: { ref: [p1, p2] }, circles: { ref: { c, r } } }, to be read, not written into. */
export function geometryOf(n) { const was = kept.get(n); if (was && SHAPE.every((k, i) => was.of[i] === n[k])) return was.g; const g = workOut(n); kept.set(n, { g, of: SHAPE.map((k) => n[k]) }); return g; }
function workOut(n) {
  const g = { points: {}, lines: {}, circles: {} };
  if (n.type === 'rect' || n.type === 'frame') {
    const at = { nw: [n.x, n.y], ne: [n.x + n.w, n.y], se: [n.x + n.w, n.y + n.h], sw: [n.x, n.y + n.h] };
    for (const k of CORNERS) g.points[`${n.id}:${k}`] = at[k];
    for (const [s, [a, b]] of Object.entries(SIDES)) g.lines[`${n.id}~${s}`] = [`${n.id}:${a}`, `${n.id}:${b}`];
  } else if (n.type === 'ellipse') {
    g.points[`${n.id}:c`] = [n.x + n.w / 2, n.y + n.h / 2];
    if (isCircle(n)) g.circles[n.id] = { c: `${n.id}:c`, r: n.w / 2 };
  } else if (n.type === 'path') {
    const a = n.anchors; a.forEach((p, i) => { g.points[`${n.id}:${i}`] = [p.x, p.y]; });
    const last = n.closed ? a.length : a.length - 1;
    for (let i = 0; i < last; i++) { const j = (i + 1) % a.length; if (a.length > 1 && straight(a[i], a[j])) g.lines[`${n.id}~${i}`] = [`${n.id}:${i}`, `${n.id}:${j}`]; }
    if (n.closed) [a, ...(n.rings || [])].forEach((ring, k) => { const o = roundOf(ring); if (o) { g.points[`${n.id}:o${k}`] = o.c; g.circles[`${n.id}~o${k}`] = { c: `${n.id}:o${k}`, r: o.r }; } });
  }
  return g;
}
/** Every point, line and circle of these layers, keyed by ref, with the layer each comes from. */
export function geometryIn(nodes) { const all = { points: {}, lines: {}, circles: {}, owner: {} }; for (const node of nodes) { const g = geometryOf(node); for (const k of ['points', 'lines', 'circles']) for (const r in g[k]) { all[k][r] = g[k][r]; all.owner[r] = node; } } return all; }
/** The same for a page (hidden layers included). With `refs` only the layers they name are looked at: a page can hold thousands that no dimension is on. */
export function pageGeometry(page, refs = null) {
  const ids = refs && new Set(refs.map(nodeOfRef)), out = [], go = (list) => { for (const n of list || []) { if (!ids || ids.has(n.id)) out.push(n); if (n.children) go(n.children); } }; if (!ids || ids.size) go(page.nodes); return geometryIn(out);
}
/** Every ref the constraints of a page name. */
export const refsOf = (page, cons = page.constraints || []) => cons.flatMap((c) => c.refs);
export const kindOfRef = (geo, r) => (r in geo.points ? 'point' : r in geo.lines ? 'line' : r in geo.circles ? 'circle' : null);

/**
 * After a change that renumbers a layer's points (a rounded corner, a point taken out, a trim, a turn), constraints follow the places they
 * were put on: `was` is the layer's geometry before, moved as the change moved it, `nodes` what stands there now. A point goes to the point
 * at the same place, a side to the longest straight side left on it. What has no place any more gets a name nothing has, so that it is
 * taken off and counted like any other constraint on a point that is gone. `either`: a side may run the other way now, as the edge of a hole does.
 */
export function followRefs(page, was, nodes, { either = false } = {}) {
  const mine = (r) => r in was.points || r in was.lines || r in was.circles, cons = (page.constraints || []).filter((c) => c.refs.some(mine)); if (!cons.length) return;
  const now = { points: {}, lines: {}, circles: {} }; for (const n of nodes) { const g = geometryOf(n); for (const k of Object.keys(now)) Object.assign(now[k], g[k]); }
  const E = 2e-6, near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= E, to = new Map(), used = new Set(), pick = (r, list, ok) => (ok(r) ? r : list.find(ok));
  const pts = Object.keys(now.points); for (const [r, p] of Object.entries(was.points)) { const q = pick(r, pts, (k) => k in now.points && !used.has(k) && near(now.points[k], p)); if (q) { used.add(q); to.set(r, q); } }
  for (const [r, { c, r: rad }] of Object.entries(was.circles)) { const q = pick(r, Object.keys(now.circles), (k) => k in now.circles && Math.abs(now.circles[k].r - rad) <= E && near(now.points[now.circles[k].c], was.points[c])); if (q) to.set(r, q); }
  for (const [r, ends] of Object.entries(was.lines)) {
    const [a, b] = ends.map((q) => was.points[q]), d = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(...d); if (!(len > E)) continue; const u = [d[0] / len, d[1] / len]; let best = null;
    for (const [k, two] of Object.entries(now.lines)) {
      let [p, q] = two.map((x) => now.points[x]); const at = (v) => (v[0] - a[0]) * u[0] + (v[1] - a[1]) * u[1]; if (either && at(q) < at(p)) [p, q] = [q, p]; const off = (v) => Math.abs((v[0] - a[0]) * u[1] - (v[1] - a[1]) * u[0]), l = at(q) - at(p);
      if (off(p) > E || off(q) > E || l <= E || at(p) < -E || at(q) > len + E) continue; if (!best || l > best.l + E || (Math.abs(l - best.l) <= E && k === r)) best = { k, l };
    }
    if (best) to.set(r, best.k);
  }
  for (const c of cons) { c.refs = c.refs.map((r) => (mine(r) ? to.get(r) ?? `${nodeOfRef(r)}:gone` : r)); if (c.refs.some(isRound) && DIM_TYPES.includes(c.type)) { c.driving = false; delete c.expr; } }
}

/** After layers were turned or mirrored: what is level may now stand upright, an across distance may run down, and angles may turn the other way. `quarters` is how many quarter turns it was, or null. */
export function afterTurn(page, ids, quarters) {
  const geo = pageGeometry(page, refsOf(page)), all = (c) => c.refs.every((r) => ids.has(nodeOfRef(r))), E = 1e-6, drop = new Set();
  for (const c of page.constraints || []) {
    if (!c.refs.some((r) => ids.has(nodeOfRef(r))) || !c.refs.every((r) => kindOfRef(geo, r))) continue;
    if (all(c) && (c.type === 'horizontal' || c.type === 'vertical')) { const [a, b] = (c.refs.length === 2 ? c.refs : geo.lines[c.refs[0]]).map((r) => geo.points[r]); if (Math.abs(a[1] - b[1]) <= E) c.type = 'horizontal'; else if (Math.abs(a[0] - b[0]) <= E) c.type = 'vertical'; else drop.add(c); }
    if (all(c) && c.axis) { if (quarters === null) { const plain = measure(geo, { ...c, axis: undefined }); if (Math.abs(plain - c.value) <= E * 10) delete c.axis; else drop.add(c); } else if (quarters % 2) c.axis = c.axis === 'x' ? 'y' : 'x'; }
    if (drop.has(c)) continue; aimRays(geo, c); if (DIM_TYPES.includes(c.type) && all(c)) c.value = measure(geo, c);
    delete c.sign; const sign = signOf(page, c); if (sign !== undefined) c.sign = sign;
  }
  for (const c of drop) { c.refs = c.refs.map((r) => `${nodeOfRef(r)}:gone`); c.turned = true; } // for the words about it: its points are still there
}

/** Whether `refs` suit `type`, in words: null when they do, else why not. */
export function refsProblem(type, refs, geo) {
  const k = refs.map((r) => kindOfRef(geo, r)); if (k.includes(null)) return 'It names a point or side that is no longer there.';
  if (refs.some(isRound) && type !== 'distance' && type !== 'radius') return `A hole that is part of ${geo.owner[refs.find(isRound)].name} can be measured, not held. Take the shape apart first.`;
  const is = (...want) => k.length === want.length && want.every((w, i) => w.split('|').includes(k[i]));
  const ok = {
    coincident: is('point', 'point|line|circle') || is('line|circle', 'point'), parallel: is('line', 'line'), perpendicular: is('line', 'line'),
    equal: is('line', 'line') || is('circle', 'circle'), horizontal: is('line') || is('point', 'point'), vertical: is('line') || is('point', 'point'),
    tangent: is('line', 'circle') || is('circle', 'line') || is('circle', 'circle'), distance: is('point', 'point') || is('point', 'line') || is('line', 'point'),
    angle: is('line', 'line'), radius: is('circle'), fixed: k.length > 0,
  }[type];
  return ok ? null : `${TYPE_WORDS[type] || type} does not fit what is picked.`;
}
export const TYPE_WORDS = { coincident: 'Joined', parallel: 'Parallel', perpendicular: 'Square to each other', equal: 'Equal', horizontal: 'Level', vertical: 'Upright', tangent: 'Touching', distance: 'A distance', angle: 'An angle', radius: 'A radius', fixed: 'Fixed in place' };

/** Where two sides, made longer if need be, meet: null when they run alongside each other. */
function meeting(geo, [r1, r2]) {
  const [[a, b], [p, q]] = [r1, r2].map((r) => geo.lines[r].map((x) => geo.points[x])), u = [b[0] - a[0], b[1] - a[1]], v = [q[0] - p[0], q[1] - p[1]], den = u[0] * v[1] - u[1] * v[0]; if (Math.abs(den) < 1e-9 * Math.hypot(...u) * Math.hypot(...v)) return null;
  const t = ((p[0] - a[0]) * v[1] - (p[1] - a[1]) * v[0]) / den; return [a[0] + t * u[0], a[1] + t * u[1]];
}
/** The rays an angle between two sides is measured between: from where they meet along each side, or towards the places `at` that were tapped. */
export function raysOf(geo, refs, at = []) {
  const x = meeting(geo, refs); return refs.map((r, i) => { const [a, b] = geo.lines[r].map((q) => geo.points[q]), to = at[i] || [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (!x) { const [p, q] = geo.lines[refs[0]].map((k) => geo.points[k]); return i && (q[0] - p[0]) * (b[0] - a[0]) + (q[1] - p[1]) * (b[1] - a[1]) < 0 ? -1 : 1; } return (to[0] - x[0]) * (b[0] - a[0]) + (to[1] - x[1]) * (b[1] - a[1]) < 0 ? -1 : 1; });
}
/** After sides were drawn the other way round (a join, a turn): the rays that still show the angle the dimension says. */
export function aimRays(geo, c) { if (c.type !== 'angle' || !c.rays) return; const [a, b] = c.rays, own = raysOf(geo, c.refs), all = [own, [a, b], [-a, b], [a, -b], [-a, -b]], to = all.find((rays) => Math.abs(Math.abs(measure(geo, { ...c, rays })) - Math.abs(c.value)) < 1e-6); if (to) c.rays = to; }

/** The measure of a constraint on the drawing as it is: mm for distances and radii (or diameters), degrees for angles (signed, as the solver keeps them). */
export function measure(geo, c) {
  const P = (r) => geo.points[r], L = (r) => geo.lines[r].map(P);
  if (c.type === 'radius') { const r = geo.circles[c.refs[0]].r; return c.diameter ? 2 * r : r; }
  if (c.type === 'angle') {
    const [[a, b], [p, q]] = [L(c.refs[0]), L(c.refs[1])], [i, j] = c.rays || [1, 1], u = [i * (b[0] - a[0]), i * (b[1] - a[1])], v = [j * (q[0] - p[0]), j * (q[1] - p[1])];
    return (Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 180) / Math.PI;
  }
  if (c.type === 'distance') {
    const kinds = c.refs.map((r) => (r in geo.points ? 'point' : 'line'));
    if (kinds[0] === 'point' && kinds[1] === 'point') { const a = P(c.refs[0]), b = P(c.refs[1]); return c.axis === 'x' ? Math.abs(b[0] - a[0]) : c.axis === 'y' ? Math.abs(b[1] - a[1]) : Math.hypot(b[0] - a[0], b[1] - a[1]); }
    const pt = P(c.refs[kinds.indexOf('point')]), [a, b] = L(c.refs[kinds.indexOf('line')]), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return Math.abs((b[0] - a[0]) * (a[1] - pt[1]) - (a[0] - pt[0]) * (b[1] - a[1])) / len;
  }
  return null;
}

/**
 * The solver's sketch for a page: the layers the constraints name, with what is held (moved by this change, a frame, or locked)
 * made fixed, unless it is `loose`. `pin` names single points that stay where they are. `values` maps constraint ids to resolved numbers. Constraints whose refs no longer exist are returned in `stale`.
 */
export function sketchOf(page, cons, { hold = new Set(), pin = new Set(), values = {}, loose = false } = {}) {
  const geo = pageGeometry(page, refsOf(page, cons)), stale = [], live = [];
  for (const c of cons) (c.refs.every((r) => kindOfRef(geo, r)) && !refsProblem(c.type, c.refs, geo) ? live : stale).push(c);
  const nodes = new Map(); for (const c of live) for (const r of c.refs) { const n = geo.owner[r]; nodes.set(n.id, n); }
  const sk = { v: 1, points: {}, entities: {}, constraints: [] };
  for (const n of nodes.values()) {
    const g = geometryOf(n), fixed = !loose && (hold.has(n.id) || n.type === 'frame' || isLocked(page, n.id));
    for (const [r, [x, y]] of Object.entries(g.points)) if (!isRound(r)) sk.points[r] = fixed || pin.has(r) ? { x, y, fixed: true } : { x, y };
    for (const [r, [p1, p2]] of Object.entries(g.lines)) sk.entities[r] = { type: 'line', p1, p2 };
    for (const [r, { c, r: rad }] of Object.entries(g.circles)) if (!isRound(r)) sk.entities[r] = { type: 'circle', c, r: rad };
    if ((n.type === 'rect' || n.type === 'frame') && !fixed) { // a rectangle stays a rectangle: its sides stay level and upright
      sk.constraints.push({ id: `_${n.id}.1`, type: 'horizontal', refs: [`${n.id}:nw`, `${n.id}:ne`] }, { id: `_${n.id}.2`, type: 'horizontal', refs: [`${n.id}:sw`, `${n.id}:se`] }, { id: `_${n.id}.3`, type: 'vertical', refs: [`${n.id}:nw`, `${n.id}:sw`] }, { id: `_${n.id}.4`, type: 'vertical', refs: [`${n.id}:ne`, `${n.id}:se`] });
    }
    if (n.type === 'ellipse' && fixed && isCircle(n)) sk.constraints.push({ id: `_${n.id}.r`, type: 'fixed', refs: [n.id] });
  }
  for (const c of live) {
    if (c.driving === false) continue;
    const k = { id: c.id, type: c.type, refs: [...c.refs] };
    if (c.type === 'distance' || c.type === 'angle' || c.type === 'radius') k.value = values[c.id] ?? c.value; if (c.rays && c.rays[0] !== c.rays[1]) k.value += k.value > 0 ? -180 : 180; // the solver measures the way the sides were drawn
    for (const f of ['axis', 'diameter', 'sign']) if (c[f] !== undefined) k[f] = c[f];
    sk.constraints.push(k);
  }
  return { sketch: sk, stale, live, nodes };
}

/** A new constraint's stored sign, read from the drawing as it is (the solver never picks a side by itself). */
export function signOf(page, c) {
  const { sketch } = sketchOf(page, [c]); const got = captureSigns(sketch).constraints.find((k) => k.id === c.id); return got ? got.sign : undefined;
}

const nameOf = (page, r) => { if (r.startsWith('_')) return null; const f = find(page, nodeOfRef(r)); return f ? f.node.name : 'a removed layer'; };
/** A constraint in words: "the 40 mm distance on Line 1 and Box 2". */
export function constraintWords(page, c, fmt = mm3) {
  if (!c) return 'a rule of its own';
  if (String(c.id).startsWith('_')) return `${nameOf(page, c.refs[0]) || 'a rectangle'} staying a rectangle`;
  const names = [...new Set(c.refs.map((r) => nameOf(page, r)))].join(' and ');
  if (c.type === 'distance') return `the ${fmt(c.value)} distance on ${names}`;
  if (c.type === 'radius') return `the ${fmt(c.value)} ${c.diameter ? 'diameter' : 'radius'} of ${names}`;
  if (c.type === 'angle') return `the ${Math.round(Math.abs(c.value) * 100) / 100}° angle between ${names}`;
  return `${TYPE_WORDS[c.type].toLowerCase()} on ${names}`;
}

/** What a turn took off, in words: what was held level or upright, or measured across or down, is not any more. */
export function turnedWords(page, list, fmt = mm3) {
  if (list.length > 2) return [`${list.length} constraints that hold only level or upright were taken off`];
  return list.map((c) => { const names = [...new Set(c.refs.map((r) => nameOf(page, r)))]; return c.type === 'distance' ? `${constraintWords(page, c, fmt).replace(/^./, (x) => x.toUpperCase())} was taken off, as it no longer runs ${c.axis === 'x' ? 'level' : 'upright'}` : `${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} no longer held ${c.type === 'horizontal' ? 'level' : 'upright'}`; });
}

const gapOf = (at, id, a, b, axis) => { const d = at(b)[axis] - at(a)[axis]; return { id: `${id}${axis}`, type: 'distance', refs: [a, b], axis, value: Math.abs(d), sign: d < 0 ? -1 : 1 }; };
/** Whether a constraint holds in the drawing as it is. */
function isMet(geo, c) {
  const E = 1e-7; if (DIM_TYPES.includes(c.type)) return Math.abs(measure(geo, c) - c.value) <= E; if (c.type === 'fixed' || c.type === 'coincident' || c.type === 'tangent') return true;
  const ends = (r) => geo.lines[r].map((q) => geo.points[q]), d = (r) => { const [a, b] = ends(r); return [b[0] - a[0], b[1] - a[1]]; }, [u, v] = c.refs.length === 2 && c.refs[0] in geo.points ? [[0, 1].map((i) => geo.points[c.refs[1]][i] - geo.points[c.refs[0]][i])] : c.refs.filter((r) => r in geo.lines).map(d); if (!u) return true;
  return Math.abs(c.type === 'horizontal' ? u[1] : c.type === 'vertical' ? u[0] : c.type === 'equal' ? Math.hypot(...u) - Math.hypot(...v) : c.type === 'parallel' ? u[0] * v[1] - u[1] * v[0] : u[0] * v[0] + u[1] * v[1]) <= E;
}
/** An outline of more sides than this (a traced curve) is not held side by side: that would take seconds. */
const MOST_SIDES = 1200;
/** The stretches of an outline from point to point: { i, a, b, d, len, curve }, without those that have no length. */
const stretchesOf = (n) => n.anchors.map((p, i, l) => ({ i, p, q: l[(i + 1) % l.length] })).slice(0, n.closed ? undefined : -1).map(({ i, p, q }) => ({ i, a: `${n.id}:${i}`, b: `${n.id}:${(i + 1) % n.anchors.length}`, d: [q.x - p.x, q.y - p.y], len: Math.hypot(q.x - p.x, q.y - p.y), curve: !straight(p, q) })).filter((s) => s.len > 1e-9);
/**
 * How an outline holds when one of its sizes changes: level and upright sides stay so, sides that are square to each other stay square, curves
 * and small parts such as notches, tabs and bevels keep their size, and the longest sides take up the difference. { levels, soft, level }: first
 * the sides keep their directions on the page, then, when none of them is level or upright, only towards each other, and last any one of them may give way. Null for a single line.
 */
function sidesOf(n, id, at) {
  const S = stretchesOf(n); if (n.anchors.length < 3 || S.length < 2 || S.length > MOST_SIDES) return null; const E = 1e-7, soft = new Set(), lines = {}, points = {}, N = n.anchors.length;
  const pinned = n.anchors.findIndex((_, i) => at(`${n.id}:${i}`).fixed), far = (s) => Math.min(...[s.i, s.i + 1].map((i) => { const k = (((i - Math.max(pinned, 0)) % N) + N) % N; return n.closed ? Math.min(k, N - k) : k; })), by = (p, q) => (p.size - q.size > E ? 1 : q.size - p.size > E ? -1 : p.far - q.far), yields = (list) => { const long = new Set([...list].sort(by).slice(-40)); return [...list.filter((x) => !long.has(x)), ...long].map((x) => x.rule); }; // the last ones give way first: the longest, and of two alike the one further from what stays; the many short sides of a large outline are left as they come, which is quick to solve
  const sides = S.filter((s) => !s.curve), level = sides.some((s) => Math.abs(s.d[0]) <= E || Math.abs(s.d[1]) <= E);
  let square = []; if (!level) { // the sides that run one way or square to it, as many as there are for any way
    const ways = sides.map((s) => { const t = (Math.atan2(s.d[1], s.d[0]) * 180) / Math.PI; return { s, t: ((t % 90) + 90) % 90 }; }).sort((p, q) => p.t - q.t), runs = []; for (const w of ways) { const r = runs.at(-1); if (r && w.t - r.at(-1).t < 1e-5) r.push(w); else runs.push([w]); } if (runs.length > 1 && runs[0][0].t + 90 - runs.at(-1).at(-1).t < 1e-5) runs[0].push(...runs.pop());
    const most = runs.reduce((p, q) => (q.length > p.length ? q : p), []); if (most.length > 1) { const in1 = new Set(most.map((w) => w.s)); square = sides.filter((s) => in1.has(s)); }
  }
  for (const s of S) lines[`${id}:${s.i}`] = { type: 'line', p1: s.a, p2: s.b };
  /** Every stretch held by its angle to one line, and its length. */
  const towards = (tag, base, angle0) => {
    const firm = [], curves = [], rest = [];
    for (const s of S) { const line = `${id}:${s.i}`, turn = ((Math.atan2(s.d[1], s.d[0]) - angle0) * 180) / Math.PI, value = ((turn % 360) + 540) % 360 - 180, angle = { id: `${id}${tag}a${s.i}`, type: 'angle', refs: [base, line], value: square.includes(s) ? Math.round(value * 1e9) / 1e9 : value }, size = { id: `${id}${tag}l${s.i}`, type: 'distance', refs: [s.a, s.b], value: s.len }; if (line !== base) { if (square.includes(s)) firm.push(angle); else if (s.curve) curves.push(angle); else rest.push({ size: s.len, far: far(s), rule: angle }); } if (s.curve) curves.push(size); else rest.push({ size: s.len, far: far(s), rule: size }); }
    return { firm, rest: [...curves, ...yields(rest)] };
  };
  let onPage;
  if (level || !square.length) {
    const firm = [], curves = [], rest = []; for (const s of S) for (const [k, axis] of ['x', 'y'].entries()) { const rule = gapOf(at, `${id}p${s.i}`, s.a, s.b, axis); if (s.curve) curves.push(rule); else if (Math.abs(s.d[k]) <= E) firm.push({ ...rule, value: 0 }); else rest.push({ size: Math.abs(s.d[k]), far: far(s), rule }); } onPage = { firm, rest: [...curves, ...yields(rest)] };
  } else { points[`${id}o`] = { x: 0, y: 0, fixed: true }; points[`${id}e`] = { x: 1, y: 0, fixed: true }; lines[`${id}:page`] = { type: 'line', p1: `${id}o`, p2: `${id}e` }; onPage = towards('p', `${id}:page`, 0); }
  const first = level ? null : square[0], turned = first ? towards('t', `${id}:${first.i}`, Math.atan2(first.d[1], first.d[0])) : null, levels = [[...onPage.firm, ...onPage.rest]]; for (const r of [...onPage.rest, ...(turned ? turned.rest : [])]) soft.add(r.id);
  if (turned) levels.push([...turned.firm, ...turned.rest]); if (onPage.firm.length) { const last = [...onPage.firm, ...onPage.rest].map((r) => ({ ...r, id: `${r.id}z` })); levels.push(last); for (const r of last) soft.add(r.id); }
  return { levels, soft, level, lines, points };
}
/**
 * What a shape keeps while the rest is solved: it moves whole unless a dimension asks otherwise. Each entry is one thing that can give way by
 * itself, { node, part, levels }: a rectangle's width and height, a circle's radius, a path's whole form. `levels` are the sets of rules that
 * keep it, the firmest first: a path moves without turning, then it may turn, then its sides keep their directions and as many of their
 * lengths as they can, and only after the last level is it as free as its points are. Rules named in `soft` give way one by one within a level.
 * An open path that is joined to others at both ends runs between them, so it stretches as they move and keeps nothing.
 */
function keepsOf(page, { sketch, live, nodes }) {
  const at = (r) => sketch.points[r], out = [], list = [...nodes.values()].filter((n) => n.type !== 'frame' && !Object.keys(geometryOf(n).points).every((r) => isRound(r) || at(r).fixed)), box = new Map(list.map((n) => [n, boxOf(n)]));
  const holds = (b, a) => inside(a, b) && !inside(b, a), geo = pageGeometry(page, refsOf(page)), deep = new Map(list.map((n) => [n, list.reduce((k, m) => k + (holds(box.get(m), box.get(n)) ? 1 : 0), 0)])); // what lies inside another shape gives way before it, and then what was constrained last
  const gap = (id, a, b, axis) => gapOf(at, id, a, b, axis);
  for (const n of list.sort((a, b) => deep.get(a) - deep.get(b))) {
    const id = `_${n.id}.k`;
    if (n.type === 'rect') { out.push({ node: n, part: 'w', levels: [[gap(id, `${n.id}:nw`, `${n.id}:ne`, 'x')]] }, { node: n, part: 'h', levels: [[gap(id, `${n.id}:nw`, `${n.id}:sw`, 'y')]] }); continue; }
    if (n.type === 'ellipse') { if (isCircle(n)) out.push({ node: n, part: 'r', levels: [[{ id, type: 'radius', refs: [n.id], value: n.w / 2 }]] }); continue; }
    const mine = new Set(), ends = new Set(), last = `${n.id}:${n.anchors.length - 1}`; if (n.type !== 'path') continue;
    for (const c of live) { const of = c.refs.filter((r) => nodeOfRef(r) === n.id); if (!of.length || c.driving === false) continue; for (const r of of) { for (const q of sketch.entities[r] ? [sketch.entities[r].p1, sketch.entities[r].p2] : [r]) mine.add(q); if (c.type === 'coincident' && of.length === 1 && (r === `${n.id}:0` || r === last)) ends.add(r); } }
    const pts = [...mine], whole = [], turn = []; if (!n.closed && ends.size === 2) continue;
    pts.slice(1).forEach((q, i) => whole.push(gap(`${id}${i}`, pts[0], q, 'x'), gap(`${id}${i}`, pts[0], q, 'y')));
    const lines = {}, apart = pts.filter((q, i) => i === 0 || !pts.slice(0, i).some((o) => { const same = Math.hypot(at(q).x - at(o).x, at(q).y - at(o).y) < 1e-6; if (same) turn.push(gap(`${id}s${i}`, o, q, 'x'), gap(`${id}s${i}`, o, q, 'y')); return same; }));
    apart.slice(1).forEach((q, i) => {
      const a = at(apart[i]), b = at(q), d = [b.x - a.x, b.y - a.y]; turn.push({ id: `${id}l${i}`, type: 'distance', refs: [apart[i], q], value: Math.hypot(...d) }); lines[`${id}~${i}`] = { type: 'line', p1: apart[i], p2: q };
      if (i) { const z = at(apart[i - 1]), u = [a.x - z.x, a.y - z.y]; turn.push({ id: `${id}a${i}`, type: 'angle', refs: [`${id}~${i - 1}`, `${id}~${i}`], value: (Math.atan2(u[0] * d[1] - u[1] * d[0], u[0] * d[0] + u[1] * d[1]) * 180) / Math.PI }); }
    });
    if (pts.length < 2) { out.push({ node: n, part: 'form', levels: [[]], pts }); continue; }
    const sides = sidesOf(n, id, at), own = live.some((c) => c.driving !== false && c.refs.every((r) => nodeOfRef(r) === n.id) && !isMet(geo, c));
    out.push({ node: n, part: 'form', levels: !sides ? [whole, turn] : own && sides.level ? [whole, ...sides.levels] : [whole, turn, ...sides.levels], turn, pts, points: sides?.points, soft: sides?.soft, lines: { ...lines, ...sides?.lines } });
  }
  return out;
}
/** Whether a dimension on a shape by itself says what this part of it measures, so that a change of it is no news. */
function ownSize(page, { node, part }) {
  return (page.constraints || []).some((c) => {
    if (c.driving === false || !c.refs.every((r) => nodeOfRef(r) === node.id)) return false; if (part === 'form') return node.anchors.length < 3; if (part === 'r') return c.type === 'radius'; if (c.type !== 'distance') return false;
    const [a, b] = c.refs.map((r) => r.slice(node.id.length + 1)), over = (p, q) => (a.includes(p) && b.includes(q)) || (a.includes(q) && b.includes(p)); return part === 'w' ? c.axis !== 'y' && over('w', 'e') : c.axis !== 'x' && over('n', 's');
  });
}

/** What an outline did not keep, in words: its angles or curves, whatever made them change, or its size when it has no dimension of its own that says so. Null when there is no news. */
function formWords(page, n, now, fmt) {
  const was = stretchesOf(n), is = stretchesOf(now), E = 1e-5, off = (a, b) => Math.abs((((((a - b) * 180) / Math.PI) % 360) + 540) % 360 - 180); if (!n.anchors.some((p, i) => Math.abs(p.x - now.anchors[i].x) > 1e-7 || Math.abs(p.y - now.anchors[i].y) > 1e-7)) return null;
  const dir = (s) => Math.atan2(s.d[1], s.d[0]), at = new Map(is.map((s) => [s.i, s])), lost = was.some((s) => !at.has(s.i)), bent = was.some((s) => s.curve && at.has(s.i) && Math.abs(at.get(s.i).len - s.len) > 1e-6);
  const turned = lost ? 1 : was.filter((s, k) => { const z = was[k - 1] || (n.closed && was.at(-1)); return z && off(dir(at.get(s.i)) - dir(at.get(z.i)), dir(s) - dir(z)) > E; }).length;
  if (turned || bent) return `${n.name} changed its form${lost ? '' : `: ${[turned ? `${turned} ${turned === 1 ? 'corner has a new angle' : 'corners have new angles'}` : '', bent ? 'a curve was stretched' : ''].filter(Boolean).join(' and ')}`}`;
  const [a, b] = [geometryOf(n), geometryOf(now)].map((g) => ({ ...g, owner: {} })); if ((page.constraints || []).some((c) => c.driving !== false && DIM_TYPES.includes(c.type) && c.refs.every((r) => nodeOfRef(r) === n.id) && kindOfRef(a, c.refs[0]) && Math.abs(measure(a, c) - measure(b, c)) > 1e-7)) return null;
  const size = (o) => { const q = boxOf(o); return [q.x1 - q.x0, q.y1 - q.y0]; }, [w0, h0] = size(n), [w1, h1] = size(now), t = [Math.abs(w1 - w0) > 1e-6 ? `${fmt(w1)} wide` : '', Math.abs(h1 - h0) > 1e-6 ? `${fmt(h1)} high` : ''].filter(Boolean); return was.some((s) => Math.abs(at.get(s.i).len - s.len) > 1e-6) ? t.length ? `${n.name} is now ${t.join(' and ')}` : `${n.name} changed its form` : null;
}

/** One solve, with what gives way: { ok, words, report, put, said }. `put()` moves the shapes; `said` are the sizes that had to change for it, in words. */
function attempt(page, base, { hold, values, fmt = mm3, sizes = false }) {
  const { sketch, nodes } = base, keeps = keepsOf(page, base), level = keeps.map(() => 0); let s, report, mine, to;
  const nodesTo = () => { const at = s.positions(), pts = Object.fromEntries(Object.entries(at.points).map(([k, p]) => [k, p.map(r9)])); return new Map([...nodes.values()].map((n) => [n, placed(n, pts, at.radii, mine.get(n) || [])])); }; // the solver's last digits are noise: 150, not 149.99999999999997
  const gone = new Set(); // single rules that gave way
  for (let round = 0; ; round++) {
    const of = new Map(), rules = [], lines = {}, points = {}; keeps.forEach((k, i) => { const list = k.levels[level[i]]; if (!list) return; for (const c of list) if (!gone.has(c.id)) { of.set(c.id, i); rules.push(c); } Object.assign(lines, k.lines); Object.assign(points, k.points); });
    try { s = createSolver({ ...sketch, points: { ...sketch.points, ...points }, entities: { ...sketch.entities, ...lines }, constraints: [...sketch.constraints, ...rules] }); } catch (e) { return { ok: false, said: [], words: `The constraints could not be read: ${(e.errors || []).map((x) => x.message).join('; ') || e.message}` }; }
    report = s.solve({ free: false });
    if (report.ok) { mine = new Map(); keeps.forEach((k, i) => mine.set(k.node, [...(mine.get(k.node) || []), { ...k, turned: !!k.turn && k.levels[level[i]] === k.turn, gave: level[i] > 0 && !(k.turn && k.levels[level[i]] === k.turn) }])); to = nodesTo(); if (rules.length && [...to.values()].some((q) => q.words)) { level.fill(9); continue; } }
    if (report.ok || !rules.length) break;
    const named = report.conflicts.map((c) => c.constraint), i = of.get(named[0]); if (i === undefined || round > 60) { level.fill(9); continue; } // what the constraints do not allow gives way, one thing at a time
    const single = named.filter((c) => keeps[of.get(c)]?.soft?.has(c)); if (keeps[i].soft?.has(named[0]) && single.length) for (const c of single) gone.add(c); else level[i]++;
  }
  if (!report.ok) {
    const byId = new Map([...sketch.constraints.map((k) => [k.id, k]), ...(page.constraints || []).map((c) => [c.id, { ...c, value: values[c.id] ?? c.value }])]), say = (id) => constraintWords(page, byId.get(id), fmt);
    let words;
    if (report.conflicts.length) { const k = report.conflicts[0], ag = k.against.filter((id) => byId.has(id)); const list = [...new Set([...ag.filter((id) => !id.startsWith('_')), ...ag.filter((id) => id.startsWith('_'))].map(say))]; words = `${cap(say(k.constraint))} cannot hold${list.length ? ` together with ${list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list.at(-1) : list[0]}` : ''}${hold.size ? (sizes ? ' at this size' : ' while this moves') : ''}.`; }
    else if (report.degenerate.length) words = `${cap(say(report.degenerate[0].constraint))} needs a line with some length or a circle with some size.`;
    else words = 'The shapes cannot be placed to meet every constraint.';
    return { ok: false, said: [], words, report };
  }
  const put = [], said = [];
  for (const [n, { set, words }] of to) {
    if (words) return { ok: false, said: [], words, report };
    if (!set) continue; put.push(() => Object.assign(n, set)); const now = { ...n, ...set }, size = [];
    for (const k of mine.get(n) || []) if (k.gave && !ownSize(page, k)) { const [was, is, what] = k.part === 'w' ? [n.w, now.w, 'wide'] : k.part === 'h' ? [n.h, now.h, 'high'] : k.part === 'r' ? [n.w, now.w, 'across'] : [reach(n), reach(now), 'long']; if (k.part === 'form' && n.anchors.length > 2) { const w = formWords(page, n, now, fmt); if (w) said.push(w); } else if (Math.abs(was - is) > 1e-6) size.push(`${fmt(is)} ${what}`); }
    if (size.length) said.push(`${n.name} is now ${size.join(' and ')}`);
  }
  return { ok: true, report, said, put: () => put.forEach((f) => f()) };
}
/** Of these dimensions, the ones that the constraints before them settle already: one more would only be in the way when a size is changed later. */
export function settledBy(page, ids, values = {}) {
  const { sketch } = sketchOf(page, page.constraints || [], { values, loose: true }); try { const { redundant } = createSolver(sketch).solve({ free: false }); return ids.filter((id) => redundant.includes(id)); } catch (_) { return []; }
}
/**
 * Solve a page in place. hold: layer ids this change moved, which stay where they are; pin: points that should stay, if the shapes can keep
 * their sizes that way. Returns { ok, words, report, stale, said }: on a failure nothing moved and `words` says why. `said` names the shapes
 * that had to change size. `sizes`: the change gave layers a size, rather than moved them. Stale constraints (their points are gone) are taken off the page.
 */
export function solvePage(page, { hold = new Set(), pin = new Set(), values = {}, fmt, sizes = false } = {}) {
  const cons = page.constraints || [], of = (pins) => sketchOf(page, page.constraints, { hold, pin: pins, values });
  if (!cons.length) return { ok: true, stale: [], said: [] };
  const base = of(pin), { stale } = base; if (stale.length) page.constraints = cons.filter((c) => !stale.includes(c));
  if (!base.sketch.constraints.some((k) => !k.id.startsWith('_'))) return { ok: true, stale, said: [] };
  let s = attempt(page, base, { hold, values, fmt, sizes });
  if (pin.size && (!s.ok || s.said.length)) { const t = attempt(page, of(new Set()), { hold, values, fmt, sizes }); if (!s.ok || (t.ok && !t.said.length)) s = t; }
  if (s.ok) s.put(); return { ok: s.ok, words: s.words, report: s.report, stale, said: s.said };
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), r9 = (v) => Math.round(v * 1e9) / 1e9 + 0, mm3 = (v) => `${Math.round(v * 1000) / 1000} mm`;
const reach = (n) => Math.hypot(n.anchors.at(-1).x - n.anchors[0].x, n.anchors.at(-1).y - n.anchors[0].y);

/** Where a layer goes: { set } with what to change on it (nothing when it stays), or { words } when it is not a shape Draft can keep. What a shape keeps is not written again, so it stays the very number it was. */
function placed(n, pts, radii, keeps) {
  const gave = (part) => keeps.some((k) => k.part === part && k.gave), still = (a, b) => Math.abs(a - b) <= 1e-9, set = {}, to = (k, v) => { if (!still(n[k], v)) set[k] = v; };
  if (n.type === 'rect') {
    const a = pts[`${n.id}:nw`], b = pts[`${n.id}:se`]; if (!a || !b || !keeps.length) return {};
    if (!(b[0] - a[0] > 1e-9 && b[1] - a[1] > 1e-9)) return { words: `That would turn ${n.name} inside out.` };
    to('x', a[0]); to('y', a[1]); if (gave('w')) to('w', r9(b[0] - a[0])); if (gave('h')) to('h', r9(b[1] - a[1]));
  } else if (n.type === 'ellipse') {
    const c = pts[`${n.id}:c`]; if (!c) return {}; let { w, h } = n;
    if (gave('r')) { if (!(radii[n.id] > 1e-9)) return { words: `That would shrink ${n.name} to nothing.` }; w = h = r9(2 * radii[n.id]); if (!still(w, n.w)) Object.assign(set, { w, h }); }
    to('x', r9(c[0] - w / 2)); to('y', r9(c[1] - h / 2));
  } else if (n.type === 'path') {
    const k = keeps[0], q = (i) => pts[`${n.id}:${i}`], num = (r) => +r.slice(n.id.length + 1), moved = n.anchors.some((p, i) => !still(p.x, q(i)[0]) || !still(p.y, q(i)[1])); if (!moved) return {};
    const shift = (p, x, y, f) => { const o = { ...p, x, y }; for (const [h, v] of [['ix', 'iy'], ['ox', 'oy']]) if (p[h] !== undefined) [o[h], o[v]] = f(p[h], p[v]); return o; };
    if (!k || k.gave) { set.anchors = n.anchors.map((p, i) => { const [x, y] = q(i); return shift(p, x, y, (a, b) => [a + x - p.x, b + y - p.y]); }); return { set }; }
    const i0 = num(k.pts[0]), o = n.anchors[i0], z = q(i0); let c = 1, sn = 0; // the whole path goes along, with its handles and its holes
    if (k.turned) { const j = k.pts.map(num).reduce((a, b) => (Math.hypot(n.anchors[b].x - o.x, n.anchors[b].y - o.y) > Math.hypot(n.anchors[a].x - o.x, n.anchors[a].y - o.y) ? b : a), i0), u = [n.anchors[j].x - o.x, n.anchors[j].y - o.y], v = [q(j)[0] - z[0], q(j)[1] - z[1]], l = Math.hypot(...u) * Math.hypot(...v); c = (u[0] * v[0] + u[1] * v[1]) / l; sn = (u[0] * v[1] - u[1] * v[0]) / l; }
    const f = (x, y) => [r9(z[0] + c * (x - o.x) - sn * (y - o.y)), r9(z[1] + sn * (x - o.x) + c * (y - o.y))], held = new Set(k.pts.map(num));
    set.anchors = n.anchors.map((p, i) => shift(p, ...(held.has(i) ? q(i) : f(p.x, p.y)), f)); if (n.rings) set.rings = n.rings.map((r) => r.map((p) => shift(p, ...f(p.x, p.y), f)));
  }
  return Object.keys(set).length ? { set } : {};
}

/** How free a layer still is: 0 when fully defined, else the directions its points can still move in (from the solver's analysis). */
export function freedomOf(page, id, { values = {} } = {}) {
  const cons = (page.constraints || []).filter((c) => c.refs.some((r) => nodeOfRef(r) === id));
  if (!cons.length) return null;
  const all = page.constraints, { sketch } = sketchOf(page, all, { values }); if (!sketch.points[Object.keys(sketch.points).find((r) => nodeOfRef(r) === id)]) return null;
  try { const rep = createSolver(sketch).analyse(); return rep.free.filter((f) => nodeOfRef(f.point || f.entity) === id).reduce((s, f) => s + (f.dof || 1), 0); } catch (_) { return null; }
}

/** The two points a distance is taken between, and across its line, `pa` and `pb` how far along that each lies. */
function rowOf(geo, c) {
  const P = (r) => geo.points[r], k = c.refs.map((r) => (r in geo.points ? 'point' : 'line')); let a, b;
  if (k[0] === 'point' && k[1] === 'point') { a = P(c.refs[0]); b = P(c.refs[1]); }
  else { a = P(c.refs[k.indexOf('point')]); const [p, q] = geo.lines[c.refs[k.indexOf('line')]].map(P), d = [q[0] - p[0], q[1] - p[1]], t = ((a[0] - p[0]) * d[0] + (a[1] - p[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1); b = [p[0] + t * d[0], p[1] + t * d[1]]; }
  let dir = c.axis === 'x' ? [1, 0] : c.axis === 'y' ? [0, 1] : [b[0] - a[0], b[1] - a[1]]; const len = Math.hypot(...dir) || 1; dir = [dir[0] / len, dir[1] / len];
  const nrm = [dir[1], -dir[0]]; return { a, b, nrm, pa: a[0] * nrm[0] + a[1] * nrm[1], pb: b[0] * nrm[0] + b[1] * nrm[1] };
}
/**
 * The offset of a new distance or round dimension: with `at` (where the person tapped) its line goes through that place, no nearer to what it measures
 * than `gap`; without one a distance stands `gap` away on the side its layers are not on, above or to the right when they are on neither.
 */
export function offsetAt(geo, c, gap, at = null) {
  if (c.type === 'radius') { const q = geo.points[geo.circles[c.refs[0]].c]; return at ? (Math.atan2(at[1] - q[1], at[0] - q[0]) * 180) / Math.PI || 360 : -45; } // 0 stands for none given
  const { nrm, pa, pb } = rowOf(geo, c), on = (p) => p[0] * nrm[0] + p[1] * nrm[1], lo = Math.min(pa, pb), hi = Math.max(pa, pb), mid = (lo + hi) / 2;
  if (at) { const v = on(at); return v >= mid ? Math.max(v - hi, gap) : Math.min(v - lo, -gap); }
  const b = boxesOf([...new Set(c.refs.map((r) => geo.owner[r]))]), m = on([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]); return m > mid + 1e-6 ? -gap : gap;
}
/** Where a dimension is drawn, in mm: { kind: 'linear', a, b, a2, b2, mid } | { kind: 'radius', c, e, mid } | { kind: 'angle', v, r, a0, a1, mid }. */
export function dimLayout(geo, c) {
  const off = (c.dim && c.dim.off) || 0, P = (r) => geo.points[r];
  if (c.type === 'radius') {
    const { c: cc, r } = geo.circles[c.refs[0]], ctr = P(cc), ang = (off * Math.PI) / 180 || -Math.PI / 4, e = [ctr[0] + r * Math.cos(ang), ctr[1] + r * Math.sin(ang)];
    const s = c.diameter ? [ctr[0] - r * Math.cos(ang), ctr[1] - r * Math.sin(ang)] : ctr; return { kind: 'radius', s, e, mid: [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2] };
  }
  if (c.type === 'angle') {
    const v = meeting(geo, c.refs); if (!v) return null; const [d1, d2] = c.refs.map((r, i) => { const [a, b] = geo.lines[r].map(P), k = c.rays ? c.rays[i] : 1; return [k * (b[0] - a[0]), k * (b[1] - a[1])]; }), rad = Math.max(Math.abs(off) || 10, 1);
    const a0 = Math.atan2(d1[1], d1[0]), sweep = (Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1])), m = a0 + sweep / 2;
    return { kind: 'angle', v, r: rad, a0, a1: a0 + sweep, mid: [v[0] + rad * Math.cos(m), v[1] + rad * Math.sin(m)] };
  }
  if (c.type !== 'distance') return null;
  // the line of the dimension: through the farther of the two points along the normal, plus the offset
  const { a, b, nrm, pa, pb } = rowOf(geo, c), base = off >= 0 ? Math.max(pa, pb) : Math.min(pa, pb), at = base + off;
  const a2 = [a[0] + nrm[0] * (at - pa), a[1] + nrm[1] * (at - pa)], b2 = [b[0] + nrm[0] * (at - pb), b[1] + nrm[1] * (at - pb)];
  return { kind: 'linear', a, b, a2, b2, mid: [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2] };
}
