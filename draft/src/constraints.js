// Constraints and dimensions, on packages/solver2d. A page keeps a list of constraints whose refs name points and lines of its
// shapes; the solver moves the shapes to meet them, or the change is refused in words. Nothing here touches the DOM.
//
// Refs (the same strings are the solver's ids):
//   points  "<id>:<i>"   a path's i-th point        "<id>:nw|ne|se|sw"  a rectangle's or frame's corner   "<id>:c"  an ellipse's centre
//   lines   "<id>~<i>"   a path's straight side from point i      "<id>~n|e|s|w"  a rectangle's or frame's side
//   circles "<id>"       an ellipse whose width and height are equal
// A constraint is { id, type, refs, value?, expr?, axis?, diameter?, sign?, dim?: { off }, driving? }. With `dim` it is drawn as a
// dimension; `driving: false` makes it a reference dimension that only shows its measure. `expr` is resolved by the host into `value`.
import { createSolver, captureSigns } from '../../packages/solver2d/src/index.js';
import { find, walk, isLocked, boxOf, inside } from './scene.js';

export const TYPES = ['coincident', 'parallel', 'perpendicular', 'equal', 'horizontal', 'vertical', 'tangent', 'distance', 'angle', 'radius', 'fixed'];
export const DIM_TYPES = ['distance', 'angle', 'radius'];
const CORNERS = ['nw', 'ne', 'se', 'sw'], SIDES = { n: ['nw', 'ne'], e: ['ne', 'se'], s: ['se', 'sw'], w: ['sw', 'nw'] };
export const nodeOfRef = (r) => String(r).split(/[:~]/)[0];
const isCircle = (n) => n.type === 'ellipse' && Math.abs(n.w - n.h) <= 1e-9 * Math.max(1, n.w);
const straight = (a, b) => (a.ox === undefined || (a.ox === a.x && a.oy === a.y)) && (b.ix === undefined || (b.ix === b.x && b.iy === b.y));

/** The points, lines and circles a layer offers: { points: { ref: [x, y] }, lines: { ref: [p1, p2] }, circles: { ref: { c, r } } }. */
export function geometryOf(n) {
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
  }
  return g;
}
/** Every point, line and circle on a page (hidden layers included), keyed by ref, with the layer each comes from. */
export function pageGeometry(page) {
  const all = { points: {}, lines: {}, circles: {}, owner: {} };
  for (const { node } of walk(page.nodes)) { const g = geometryOf(node); for (const k of ['points', 'lines', 'circles']) for (const [r, v] of Object.entries(g[k])) { all[k][r] = v; all.owner[r] = node; } }
  return all;
}
export const kindOfRef = (geo, r) => (r in geo.points ? 'point' : r in geo.lines ? 'line' : r in geo.circles ? 'circle' : null);

/**
 * After a change that renumbers a layer's points (a rounded corner, a point taken out, a trim, a turn), constraints follow the places they
 * were put on: `was` is the layer's geometry before, moved as the change moved it, `nodes` what stands there now. A point goes to the point
 * at the same place, a side to the longest straight side left on it. What has no place any more gets a name nothing has, so that it is
 * taken off and counted like any other constraint on a point that is gone.
 */
export function followRefs(page, was, nodes) {
  const mine = (r) => r in was.points || r in was.lines || r in was.circles, cons = (page.constraints || []).filter((c) => c.refs.some(mine)); if (!cons.length) return;
  const now = { points: {}, lines: {}, circles: {} }; for (const n of nodes) { const g = geometryOf(n); for (const k of Object.keys(now)) Object.assign(now[k], g[k]); }
  const E = 2e-6, near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= E, to = new Map(), used = new Set(), pick = (r, list, ok) => (ok(r) ? r : list.find(ok));
  const pts = Object.keys(now.points); for (const [r, p] of Object.entries(was.points)) { const q = pick(r, pts, (k) => k in now.points && !used.has(k) && near(now.points[k], p)); if (q) { used.add(q); to.set(r, q); } }
  for (const [r, { c, r: rad }] of Object.entries(was.circles)) { const q = pick(r, Object.keys(now.circles), (k) => k in now.circles && Math.abs(now.circles[k].r - rad) <= E && near(now.points[now.circles[k].c], was.points[c])); if (q) to.set(r, q); }
  for (const [r, ends] of Object.entries(was.lines)) {
    const [a, b] = ends.map((q) => was.points[q]), d = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(...d); if (!(len > E)) continue; const u = [d[0] / len, d[1] / len]; let best = null;
    for (const [k, two] of Object.entries(now.lines)) {
      const [p, q] = two.map((x) => now.points[x]), at = (v) => (v[0] - a[0]) * u[0] + (v[1] - a[1]) * u[1], off = (v) => Math.abs((v[0] - a[0]) * u[1] - (v[1] - a[1]) * u[0]), l = at(q) - at(p);
      if (off(p) > E || off(q) > E || l <= E || at(p) < -E || at(q) > len + E) continue; if (!best || l > best.l + E || (Math.abs(l - best.l) <= E && k === r)) best = { k, l };
    }
    if (best) to.set(r, best.k);
  }
  for (const c of cons) c.refs = c.refs.map((r) => (mine(r) ? to.get(r) ?? `${nodeOfRef(r)}:gone` : r));
}

/** After layers were turned or mirrored: what is level may now stand upright, an across distance may run down, and angles may turn the other way. `quarters` is how many quarter turns it was, or null. */
export function afterTurn(page, ids, quarters) {
  const geo = pageGeometry(page), all = (c) => c.refs.every((r) => ids.has(nodeOfRef(r))), E = 1e-6, drop = new Set();
  for (const c of page.constraints || []) {
    if (!c.refs.some((r) => ids.has(nodeOfRef(r))) || !c.refs.every((r) => kindOfRef(geo, r))) continue;
    if (all(c) && (c.type === 'horizontal' || c.type === 'vertical')) { const [a, b] = (c.refs.length === 2 ? c.refs : geo.lines[c.refs[0]]).map((r) => geo.points[r]); if (Math.abs(a[1] - b[1]) <= E) c.type = 'horizontal'; else if (Math.abs(a[0] - b[0]) <= E) c.type = 'vertical'; else drop.add(c); }
    if (all(c) && c.axis) { if (quarters === null) { const plain = measure(geo, { ...c, axis: undefined }); if (Math.abs(plain - c.value) <= E * 10) delete c.axis; else drop.add(c); } else if (quarters % 2) c.axis = c.axis === 'x' ? 'y' : 'x'; }
    if (drop.has(c)) continue; if (DIM_TYPES.includes(c.type) && all(c)) c.value = measure(geo, c);
    delete c.sign; const sign = signOf(page, c); if (sign !== undefined) c.sign = sign;
  }
  for (const c of drop) c.refs = c.refs.map((r) => `${nodeOfRef(r)}:gone`);
}

/** Whether `refs` suit `type`, in words: null when they do, else why not. */
export function refsProblem(type, refs, geo) {
  const k = refs.map((r) => kindOfRef(geo, r)); if (k.includes(null)) return 'It names a point or side that is no longer there.';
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

/** The measure of a constraint on the drawing as it is: mm for distances and radii (or diameters), degrees for angles (signed, as the solver keeps them). */
export function measure(geo, c) {
  const P = (r) => geo.points[r], L = (r) => geo.lines[r].map(P);
  if (c.type === 'radius') { const r = geo.circles[c.refs[0]].r; return c.diameter ? 2 * r : r; }
  if (c.type === 'angle') {
    const [[a, b], [p, q]] = [L(c.refs[0]), L(c.refs[1])], u = [b[0] - a[0], b[1] - a[1]], v = [q[0] - p[0], q[1] - p[1]];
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
 * made fixed. `pin` names single points that stay where they are. `values` maps constraint ids to resolved numbers. Constraints whose refs no longer exist are returned in `stale`.
 */
export function sketchOf(page, cons, { hold = new Set(), pin = new Set(), values = {} } = {}) {
  const geo = pageGeometry(page), stale = [], live = [];
  for (const c of cons) (c.refs.every((r) => kindOfRef(geo, r)) && !refsProblem(c.type, c.refs, geo) ? live : stale).push(c);
  const nodes = new Map(); for (const c of live) for (const r of c.refs) { const n = geo.owner[r]; nodes.set(n.id, n); }
  const sk = { v: 1, points: {}, entities: {}, constraints: [] };
  for (const n of nodes.values()) {
    const g = geometryOf(n), fixed = hold.has(n.id) || n.type === 'frame' || isLocked(page, n.id);
    for (const [r, [x, y]] of Object.entries(g.points)) sk.points[r] = fixed || pin.has(r) ? { x, y, fixed: true } : { x, y };
    for (const [r, [p1, p2]] of Object.entries(g.lines)) sk.entities[r] = { type: 'line', p1, p2 };
    for (const [r, { c, r: rad }] of Object.entries(g.circles)) sk.entities[r] = { type: 'circle', c, r: rad };
    if ((n.type === 'rect' || n.type === 'frame') && !fixed) { // a rectangle stays a rectangle: its sides stay level and upright
      sk.constraints.push({ id: `_${n.id}.1`, type: 'horizontal', refs: [`${n.id}:nw`, `${n.id}:ne`] }, { id: `_${n.id}.2`, type: 'horizontal', refs: [`${n.id}:sw`, `${n.id}:se`] }, { id: `_${n.id}.3`, type: 'vertical', refs: [`${n.id}:nw`, `${n.id}:sw`] }, { id: `_${n.id}.4`, type: 'vertical', refs: [`${n.id}:ne`, `${n.id}:se`] });
    }
    if (n.type === 'ellipse' && fixed && isCircle(n)) sk.constraints.push({ id: `_${n.id}.r`, type: 'fixed', refs: [n.id] });
  }
  for (const c of live) {
    if (c.driving === false) continue;
    const k = { id: c.id, type: c.type, refs: [...c.refs] };
    if (c.type === 'distance' || c.type === 'angle' || c.type === 'radius') k.value = values[c.id] ?? c.value;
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

/**
 * What a shape keeps while the rest is solved: it moves whole unless a dimension asks otherwise. Each entry is one thing that can give way by
 * itself, { node, part, levels }: a rectangle's width and height, a circle's radius, a path's whole form. `levels` are the rules that keep
 * it, the firmest first: a path moves without turning, then it may turn, and only after the last level is it as free as its points are.
 * An open path that is joined to others at both ends runs between them, so it stretches as they move and keeps nothing.
 */
function keepsOf(page, { sketch, live, nodes }) {
  const at = (r) => sketch.points[r], out = [], list = [...nodes.values()].filter((n) => n.type !== 'frame' && !Object.keys(geometryOf(n).points).every((r) => at(r).fixed)), box = new Map(list.map((n) => [n, boxOf(n)]));
  const holds = (b, a) => inside(a, b) && !inside(b, a), deep = new Map(list.map((n) => [n, list.reduce((k, m) => k + (holds(box.get(m), box.get(n)) ? 1 : 0), 0)])); // what lies inside another shape gives way before it, and then what was constrained last
  const gap = (id, a, b, axis) => { const d = at(b)[axis] - at(a)[axis]; return { id: `${id}${axis}`, type: 'distance', refs: [a, b], axis, value: Math.abs(d), sign: d < 0 ? -1 : 1 }; };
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
    out.push({ node: n, part: 'form', levels: pts.length > 1 ? [whole, turn] : [[]], pts, lines });
  }
  return out;
}
/** Whether a dimension on a shape by itself says what this part of it measures, so that a change of it is no news. */
function ownSize(page, { node, part }) {
  return (page.constraints || []).some((c) => {
    if (c.driving === false || !c.refs.every((r) => nodeOfRef(r) === node.id)) return false; if (part === 'form') return true; if (part === 'r') return c.type === 'radius'; if (c.type !== 'distance') return false;
    const [a, b] = c.refs.map((r) => r.slice(node.id.length + 1)), over = (p, q) => (a.includes(p) && b.includes(q)) || (a.includes(q) && b.includes(p)); return part === 'w' ? c.axis !== 'y' && over('w', 'e') : c.axis !== 'x' && over('n', 's');
  });
}

/** One solve, with what gives way: { ok, words, report, put, said }. `put()` moves the shapes; `said` are the sizes that had to change for it, in words. */
function attempt(page, base, { hold, values, fmt = mm3 }) {
  const { sketch, nodes } = base, keeps = keepsOf(page, base), level = keeps.map(() => 0); let s, report, mine, to;
  const nodesTo = () => { const at = s.positions(), pts = Object.fromEntries(Object.entries(at.points).map(([k, p]) => [k, p.map(r9)])); return new Map([...nodes.values()].map((n) => [n, placed(n, pts, at.radii, mine.get(n) || [])])); }; // the solver's last digits are noise: 150, not 149.99999999999997
  for (;;) {
    const of = new Map(), rules = [], lines = {}; keeps.forEach((k, i) => { for (const c of k.levels[level[i]] || []) { of.set(c.id, i); rules.push(c); } if (k.lines && level[i] === 1) Object.assign(lines, k.lines); });
    try { s = createSolver({ ...sketch, entities: { ...sketch.entities, ...lines }, constraints: [...sketch.constraints, ...rules] }); } catch (e) { return { ok: false, said: [], words: `The constraints could not be read: ${(e.errors || []).map((x) => x.message).join('; ') || e.message}` }; }
    report = s.solve();
    if (report.ok) { mine = new Map(); keeps.forEach((k, i) => mine.set(k.node, [...(mine.get(k.node) || []), { ...k, level: level[i], gave: level[i] >= k.levels.length }])); to = nodesTo(); if (rules.length && [...to.values()].some((q) => q.words)) { level.fill(9); continue; } }
    if (report.ok || !rules.length) break;
    const first = report.conflicts[0], i = first && of.get(first.constraint); if (i === undefined) level.fill(9); else level[i]++; // what the constraints do not allow gives way, one thing at a time
  }
  if (!report.ok) {
    const byId = new Map([...sketch.constraints.map((k) => [k.id, k]), ...(page.constraints || []).map((c) => [c.id, { ...c, value: values[c.id] ?? c.value }])]), say = (id) => constraintWords(page, byId.get(id), fmt);
    let words;
    if (report.conflicts.length) { const k = report.conflicts[0], ag = k.against.filter((id) => byId.has(id)); const list = [...new Set([...ag.filter((id) => !id.startsWith('_')), ...ag.filter((id) => id.startsWith('_'))].map(say))]; words = `${cap(say(k.constraint))} cannot hold${list.length ? ` together with ${list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list.at(-1) : list[0]}` : ''}${hold.size ? ' while this moves' : ''}.`; }
    else if (report.degenerate.length) words = `${cap(say(report.degenerate[0].constraint))} needs a line with some length or a circle with some size.`;
    else words = 'The shapes cannot be placed to meet every constraint.';
    return { ok: false, said: [], words, report };
  }
  const put = [], said = [];
  for (const [n, { set, words }] of to) {
    if (words) return { ok: false, said: [], words, report };
    if (!set) continue; put.push(() => Object.assign(n, set)); const now = { ...n, ...set }, size = [];
    for (const k of mine.get(n) || []) if (k.gave && !ownSize(page, k)) { const [was, is, what] = k.part === 'w' ? [n.w, now.w, 'wide'] : k.part === 'h' ? [n.h, now.h, 'high'] : k.part === 'r' ? [n.w, now.w, 'across'] : [reach(n), reach(now), 'long']; if (k.part === 'form' && n.anchors.length > 2) { if (JSON.stringify(n.anchors) !== JSON.stringify(now.anchors)) said.push(`${n.name} changed its form`); } else if (Math.abs(was - is) > 1e-6) size.push(`${fmt(is)} ${what}`); }
    if (size.length) said.push(`${n.name} is now ${size.join(' and ')}`);
  }
  return { ok: true, report, said, put: () => put.forEach((f) => f()) };
}
/**
 * Solve a page in place. hold: layer ids this change moved, which stay where they are; pin: points that should stay, if the shapes can keep
 * their sizes that way. Returns { ok, words, report, stale, said }: on a failure nothing moved and `words` says why. `said` names the shapes
 * that had to change size. Stale constraints (their points are gone) are taken off the page.
 */
export function solvePage(page, { hold = new Set(), pin = new Set(), values = {}, fmt } = {}) {
  const cons = page.constraints || [], of = (pins) => sketchOf(page, page.constraints, { hold, pin: pins, values });
  if (!cons.length) return { ok: true, stale: [], said: [] };
  const base = of(pin), { stale } = base; if (stale.length) page.constraints = cons.filter((c) => !stale.includes(c));
  if (!base.sketch.constraints.some((k) => !k.id.startsWith('_'))) return { ok: true, stale, said: [] };
  let s = attempt(page, base, { hold, values, fmt });
  if (pin.size && (!s.ok || s.said.length)) { const t = attempt(page, of(new Set()), { hold, values, fmt }); if (!s.ok || (t.ok && !t.said.length)) s = t; }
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
    if (k.level) { const j = k.pts.map(num).reduce((a, b) => (Math.hypot(n.anchors[b].x - o.x, n.anchors[b].y - o.y) > Math.hypot(n.anchors[a].x - o.x, n.anchors[a].y - o.y) ? b : a), i0), u = [n.anchors[j].x - o.x, n.anchors[j].y - o.y], v = [q(j)[0] - z[0], q(j)[1] - z[1]], l = Math.hypot(...u) * Math.hypot(...v); c = (u[0] * v[0] + u[1] * v[1]) / l; sn = (u[0] * v[1] - u[1] * v[0]) / l; }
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

/** Where a dimension is drawn, in mm: { kind: 'linear', a, b, a2, b2, mid } | { kind: 'radius', c, e, mid } | { kind: 'angle', v, r, a0, a1, mid }. */
export function dimLayout(geo, c) {
  const off = (c.dim && c.dim.off) || 0, P = (r) => geo.points[r];
  if (c.type === 'radius') {
    const { c: cc, r } = geo.circles[c.refs[0]], ctr = P(cc), ang = (off * Math.PI) / 180 || -Math.PI / 4, e = [ctr[0] + r * Math.cos(ang), ctr[1] + r * Math.sin(ang)];
    const s = c.diameter ? [ctr[0] - r * Math.cos(ang), ctr[1] - r * Math.sin(ang)] : ctr; return { kind: 'radius', s, e, mid: [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2] };
  }
  if (c.type === 'angle') {
    const L = (r) => geo.lines[r].map(P), [[a, b], [p, q]] = [L(c.refs[0]), L(c.refs[1])], d1 = [b[0] - a[0], b[1] - a[1]], d2 = [q[0] - p[0], q[1] - p[1]], den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 1e-12) return null;
    const t = ((p[0] - a[0]) * d2[1] - (p[1] - a[1]) * d2[0]) / den, v = [a[0] + t * d1[0], a[1] + t * d1[1]], rad = Math.max(Math.abs(off) || 10, 1);
    const a0 = Math.atan2(d1[1], d1[0]), sweep = (Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1])), m = a0 + sweep / 2;
    return { kind: 'angle', v, r: rad, a0, a1: a0 + sweep, mid: [v[0] + rad * Math.cos(m), v[1] + rad * Math.sin(m)] };
  }
  if (c.type !== 'distance') return null;
  let a, b; const k = c.refs.map((r) => (r in geo.points ? 'point' : 'line'));
  if (k[0] === 'point' && k[1] === 'point') { a = P(c.refs[0]); b = P(c.refs[1]); }
  else { a = P(c.refs[k.indexOf('point')]); const [p, q] = geo.lines[c.refs[k.indexOf('line')]].map(P), d = [q[0] - p[0], q[1] - p[1]], t = ((a[0] - p[0]) * d[0] + (a[1] - p[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1); b = [p[0] + t * d[0], p[1] + t * d[1]]; }
  let dir = c.axis === 'x' ? [1, 0] : c.axis === 'y' ? [0, 1] : [b[0] - a[0], b[1] - a[1]]; const len = Math.hypot(...dir) || 1; dir = [dir[0] / len, dir[1] / len];
  const nrm = [dir[1], -dir[0]];
  // the line of the dimension: through the farther of the two points along the normal, plus the offset
  const pa = a[0] * nrm[0] + a[1] * nrm[1], pb = b[0] * nrm[0] + b[1] * nrm[1], base = off >= 0 ? Math.max(pa, pb) : Math.min(pa, pb), at = base + off;
  const a2 = [a[0] + nrm[0] * (at - pa), a[1] + nrm[1] * (at - pa)], b2 = [b[0] + nrm[0] * (at - pb), b[1] + nrm[1] * (at - pb)];
  return { kind: 'linear', a, b, a2, b2, mid: [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2] };
}
