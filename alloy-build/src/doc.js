// The building document: typed, versioned JSON in millimetres. Nothing edits geometry directly. The tools, the panels and the model all
// send the ops in applyOps below, which validate, respect locks and return a new document (so every step can be undone).
import { makeScope, checkSyntax } from '../../packages/core/src/expr.js';
import { ccw, tidy, area, dist, len, sub, add, unit, left, along, dot, cross, meet, onSegment, mul } from './geom.js';

export const APP = 'alloy-build', VERSION = 1;
export const clone = (d) => JSON.parse(JSON.stringify(d));
export class OpError extends Error {}
const fail = (m) => { throw new OpError(m); };

const N = (def, tip, more = {}) => ({ kind: 'num', def, tip, ...more });
const E = (opts, def, tip) => ({ kind: 'enum', opts, def, tip });
export const MATERIALS = {
  plaster: { label: 'Plastered masonry', color: '#e9e6df', hatch: [[45, 1.6]] },
  brick: { label: 'Brick', color: '#c08a72', hatch: [[45, 1.1]] },
  concrete: { label: 'Concrete', color: '#c4c8c9', hatch: [[45, 0.9], [135, 2.7]] },
  stone: { label: 'Stone', color: '#b9b0a0', hatch: [[30, 1.8], [120, 3.2]] },
  timber: { label: 'Timber', color: '#c3a27c', hatch: [[0, 0.8]] },
  tile: { label: 'Roof tile', color: '#b5745a', hatch: [[45, 1.3]] },
  metal: { label: 'Metal', color: '#9aa7ad', hatch: [[135, 0.6]] },
  glass: { label: 'Glass', color: '#a9cbd6', hatch: [] },
};
const MAT = (def) => ({ kind: 'enum', opts: Object.keys(MATERIALS), def, tip: 'What it is made of. Sets the colour, the hatch and the IFC material' });

/** Every kind of element and its fields. Sizes take a number in mm or a formula using the document's parameters. */
export const TYPES = {
  wall: { label: 'Wall', pre: 'w', desc: 'A straight wall between two points of its centre line', fields: {
    level: { kind: 'level' }, a: { kind: 'pt' }, b: { kind: 'pt' },
    t: N(230, 'Thickness'), h: N('', 'Height. Blank = up to the next floor', { opt: true }), base: N(0, 'Starts this far above the floor', { any: true }), mat: MAT('plaster') } },
  door: { label: 'Door', pre: 'd', host: true, desc: 'A door in a wall', fields: {
    wall: { kind: 'wall' }, at: N(0, 'Centre, measured along the wall from its start'), w: N(900, 'Width'), h: N(2100, 'Height'),
    kind: E(['swing', 'double', 'sliding', 'opening'], 'swing', 'opening = no door leaf'), hinge: E(['start', 'end'], 'start', 'Which end of the wall the hinge is nearer to'), side: E(['left', 'right'], 'left', 'Which side of the wall it opens to, looking from the wall\'s start'), mat: MAT('timber') } },
  window: { label: 'Window', pre: 'n', host: true, desc: 'A window in a wall', fields: {
    wall: { kind: 'wall' }, at: N(0, 'Centre, measured along the wall from its start'), w: N(1500, 'Width'), h: N(1200, 'Height'), sill: N(900, 'Sill above the floor', { zero: true }), mat: MAT('metal') } },
  slab: { label: 'Floor', pre: 's', desc: 'A floor. Its top is the level it belongs to', fields: {
    level: { kind: 'level' }, pts: { kind: 'pts', auto: true, tip: 'Blank = follows the outside of the walls' }, t: N(150, 'Thickness'), drop: N(0, 'Lowers the floor', { any: true }), mat: MAT('concrete') } },
  roof: { label: 'Roof', pre: 'r', desc: 'A roof on top of a level\'s walls', fields: {
    level: { kind: 'level', tip: 'The level whose walls carry it' }, pts: { kind: 'pts', auto: true, tip: 'Blank = follows the outside of the walls' },
    kind: E(['flat', 'gable', 'hip', 'shed'], 'gable'), pitch: N(25, 'Slope in degrees', { unit: '°', show: (e) => e.kind !== 'flat' }), overhang: N(500, 'Past the outside of the walls', { zero: true }), t: N(150, 'Thickness'),
    parapet: N(0, 'Parapet above a flat roof. 0 = none', { zero: true, show: (e) => e.kind === 'flat' }),
    dir: N('', 'Direction of the ridge (gable) or of the fall (shed), in degrees from +X. Blank = along the longer side', { opt: true, any: true, unit: '°', show: (e) => e.kind === 'gable' || e.kind === 'shed' }), mat: MAT('tile') } },
  stair: { label: 'Stair', pre: 't', desc: 'A stair up to the next level. It cuts its own opening in the floor above', fields: {
    level: { kind: 'level' }, at: { kind: 'pt', tip: 'Middle of the first riser' }, dir: N(0, 'Direction of climb in degrees from +X', { any: true, unit: '°' }), w: N(1000, 'Width of a flight'),
    kind: E(['straight', 'dogleg'], 'straight', 'dogleg = two flights with a half landing'), turn: E(['left', 'right'], 'left', 'Where the second flight of a dogleg lies'), tread: N(270, 'Going'), riser: N(175, 'Largest riser. The real one divides the height evenly'), mat: MAT('concrete') } },
  column: { label: 'Column', pre: 'c', desc: 'A column', fields: {
    level: { kind: 'level' }, at: { kind: 'pt' }, w: N(300, 'Width'), d: N(300, 'Depth'), shape: E(['rect', 'round'], 'rect'), dir: N(0, 'Turned by, in degrees', { any: true, unit: '°' }), h: N('', 'Height. Blank = up to the next floor', { opt: true }), mat: MAT('concrete') } },
  volume: { label: 'Volume', pre: 'v', desc: 'A free shape with an outline and a height, or one that cuts everything it touches', fields: {
    level: { kind: 'level' }, pts: { kind: 'pts' }, z: N(0, 'Bottom above the level', { any: true }), h: N(3000, 'Height'), mode: E(['add', 'cut'], 'add', 'cut = carves it out of everything it touches'), mat: MAT('plaster') } },
};

export function emptyDoc(name = 'Untitled') {
  return {
    app: APP, v: VERSION, name, units: 'm', params: [],
    site: { place: 'Hyderabad', lat: 17.385, lon: 78.487, tz: 5.5, north: 0 },
    levels: [{ id: 'L0', name: 'Ground', elev: 0, height: 3000 }],
    elements: [], rooms: [], targets: { habitable: 9.5, kitchen: 5, glazing: 0.1 },
  };
}
/** Any saved file brought up to this version, or a plain error. Never changes its input. */
export function migrate(d) {
  if (!d || typeof d !== 'object' || d.app !== APP) fail('This is not an Alloy Build file');
  if (!(d.v <= VERSION)) fail('This file was made by a newer Alloy Build');
  const e = emptyDoc(), out = { ...e, ...clone(d) };
  out.site = { ...e.site, ...(d.site || {}) }; out.targets = { ...e.targets, ...(d.targets || {}) };
  if (!Array.isArray(out.levels) || !out.levels.length) out.levels = e.levels;
  for (const k of ['elements', 'rooms', 'params']) if (!Array.isArray(out[k])) out[k] = [];
  const known = new Set(out.levels.map((l) => l.id)), walls = new Set();
  out.elements = out.elements.map((x) => { if (!TYPES[x?.type]) fail(`Unknown element type "${x?.type}" in the file`); return { ...normal(out, x, true), id: String(x.id), ...(x.locked ? { locked: true } : {}), ...(x.name ? { name: String(x.name) } : {}) }; });
  for (const x of out.elements) { if (x.type === 'wall') walls.add(x.id); if (x.level != null && !known.has(x.level)) fail(`Element ${x.id} is on a level that is not in the file`); }
  for (const x of out.elements) if (TYPES[x.type].host && !walls.has(x.wall)) fail(`${TYPES[x.type].label} ${x.id} has no wall`);
  out.v = VERSION; return out;
}

export const byId = (d, id) => d.elements.find((e) => e.id === id);
export const levelOf = (d, id) => d.levels.find((l) => l.id === id);
export const sortedLevels = (d) => [...d.levels].sort((a, b) => a.elev - b.elev);
export const nextLevel = (d, id) => { const s = sortedLevels(d), i = s.findIndex((l) => l.id === id); return s[i + 1] || null; };
export const scopeOf = (d) => makeScope(d.params);
/** Numeric value of a field (a formula is evaluated); undefined for a blank optional one. */
export function val(d, e, k, sc = scopeOf(d)) {
  const v = e[k]; if (v === '' || v == null) return undefined;
  return typeof v === 'number' ? v : sc.ev(v);
}

function nextId(d, pre) { let n = 1; const used = new Set(d.elements.map((e) => e.id)); while (used.has(pre + n)) n++; return pre + n; }
const P = (v, k) => { if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e7)) fail(`${k} must be [x, y] in millimetres`); return [Math.round(v[0] * 100) / 100, Math.round(v[1] * 100) / 100]; };
function outline(v, k) {
  if (!Array.isArray(v) || v.length < 3 || v.length > 400) fail(`${k} needs 3 or more [x, y] points`);
  const p = tidy(ccw(v.map((q) => P(q, k)))); if (p.length < 3 || area(p) < 100) fail(`${k} encloses no area`);
  for (let i = 0; i < p.length; i++) for (let j = i + 2; j < p.length; j++) { // refuse an outline that crosses itself
    if (!i && j === p.length - 1) continue;
    const a = p[i], b = p[i + 1], c = p[j], e = p[(j + 1) % p.length], s = (u, w, x) => Math.sign(cross(sub(w, u), sub(x, u)));
    if (s(a, b, c) * s(a, b, e) < 0 && s(c, e, a) * s(c, e, b) < 0) fail(`${k} crosses itself`);
  }
  return p;
}
/** Checked and completed fields of an element. With `lenient`, unknown keys are dropped instead of refused. */
function normal(d, e, lenient = false) {
  const T = TYPES[e.type] || fail(`Unknown element type "${e.type}". Use one of ${Object.keys(TYPES).join(', ')}`), out = { type: e.type }, sc = scopeOf(d);
  for (const k of Object.keys(e)) if (!(k in T.fields) && !['type', 'id', 'name', 'locked'].includes(k) && !lenient) fail(`${T.label} has no field "${k}". It has ${Object.keys(T.fields).join(', ')}`);
  for (const [k, f] of Object.entries(T.fields)) {
    let v = e[k];
    if (f.kind === 'num') {
      if (v == null || v === '') { out[k] = f.def; continue; }
      if (typeof v === 'string') { const s = v.trim(); checkSyntax(s); v = /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s; }
      const x = typeof v === 'number' ? v : sc.ev(v);
      if (!Number.isFinite(x)) fail(`${T.label} ${k} is not a number`);
      if (!f.any && (f.zero ? x < 0 : x <= 0) && k !== 'at') fail(`${T.label} ${k} must be ${f.zero ? '0 or more' : 'more than 0'}`);
      if (Math.abs(x) > 1e6) fail(`${T.label} ${k} is over a kilometre`);
      if (e.type === 'roof' && k === 'pitch' && x > 75) fail('Roof pitch must be 75° or less');
      out[k] = v;
    } else if (f.kind === 'enum') {
      v = v ?? f.def; if (!f.opts.includes(v)) fail(`${T.label} ${k} must be one of ${f.opts.join(', ')}`); out[k] = v;
    } else if (f.kind === 'pt') { if (v == null) fail(`${T.label} needs ${k}`); out[k] = P(v, k); }
    else if (f.kind === 'pts') { out[k] = v == null || v === '' || v === 'auto' ? (f.auto ? null : fail(`${T.label} needs pts`)) : outline(v, k); }
    else if (f.kind === 'level') { v = v ?? sortedLevels(d)[0].id; const l = d.levels.find((x) => x.id === v || x.name === v); if (!l) fail(`There is no level "${v}"`); out[k] = l.id; }
    else if (f.kind === 'wall') { out[k] = String(v ?? ''); }
  }
  if (e.type === 'wall' && dist(out.a, out.b) < 10) fail('A wall needs two different points');
  return out;
}
/** Openings must sit inside their wall and clear of each other. */
function checkHosted(d, e, sc = scopeOf(d)) {
  const w = byId(d, e.wall); if (!w || w.type !== 'wall') fail(`${TYPES[e.type].label} needs a wall: there is no wall "${e.wall}"`);
  const L = dist(w.a, w.b), at = val(d, e, 'at', sc), W = val(d, e, 'w', sc), what = TYPES[e.type].label.toLowerCase();
  if (W > L - 20) fail(`A ${Math.round(W)} mm ${what} does not fit in ${w.id}, which is ${Math.round(L)} mm long`);
  if (at - W / 2 < -1 || at + W / 2 > L + 1) fail(`The ${what} would run off the end of ${w.id} (${Math.round(L)} mm long). Its centre can be ${Math.ceil(W / 2)} to ${Math.floor(L - W / 2)}`);
  for (const o of d.elements) if (o !== e && o.id !== e.id && o.wall === e.wall && TYPES[o.type].host) {
    const a2 = val(d, o, 'at', sc), w2 = val(d, o, 'w', sc), z = (x) => { const s = x.type === 'window' ? val(d, x, 'sill', sc) : 0; return [s, s + val(d, x, 'h', sc)]; }, [p, q] = z(e), [r, s] = z(o);
    if (Math.abs(at - a2) < (W + w2) / 2 - 1 && p < s && r < q) fail(`The ${what} would overlap ${o.id} in ${w.id}`);
  }
}

/** The stretches of p-q that no wall of the level runs along yet, so a room drawn against another shares its wall. */
function uncovered(d, lv, p, q) {
  const L = dist(p, q); if (L < 10) return []; const u = unit(sub(q, p)), iv = [];
  for (const w of d.elements) if (w.type === 'wall' && w.level === lv) { const n = left(u), a = sub(w.a, p), b = sub(w.b, p); if (Math.abs(dot(a, n)) < 2 && Math.abs(dot(b, n)) < 2) iv.push([dot(a, u), dot(b, u)].sort((x, y) => x - y)); }
  iv.sort((x, y) => x[0] - y[0]); const out = []; let t = 0; for (const [s, e] of [...iv, [L, L]]) { if (s - t > 50) out.push([along(p, u, t), along(p, u, Math.min(s, L))]); t = Math.max(t, e); if (t >= L) break; }
  return out;
}
/** The wall itself and the walls that continue it in the same line: they move together. */
function wallRun(d, w) {
  const run = new Set([w]), q = [w];
  while (q.length) { const x = q.pop(); for (const y of d.elements) if (y.type === 'wall' && y.level === x.level && !run.has(y) && Math.abs(cross(unit(sub(x.b, x.a)), unit(sub(y.b, y.a)))) < 0.002 && [x.a, x.b].some((p) => dist(p, y.a) < 2 || dist(p, y.b) < 2)) { run.add(y); q.push(y); } }
  return run;
}
/** Move a wall sideways by d mm (to its left when positive). Walls joined to it stretch along their own line; its openings ride along. */
function pushWall(d, w, by, touch) {
  const u = unit(sub(w.b, w.a)), n = left(u), run = wallRun(d, w), o = along(w.a, n, by), done = new Map();
  const slide = (p, others) => { // the new place of a point on the wall's line
    for (const x of others) { const q = meet(o, u, x.a, unit(sub(x.b, x.a))); if (q && dist(q, p) < Math.abs(by) * 6 + 1) return q; }
    return along(p, n, by);
  };
  const others = d.elements.filter((x) => x.type === 'wall' && x.level === w.level && !run.has(x));
  const at = (x, p) => dist(x.a, p) < 2 || dist(x.b, p) < 2;
  const plan = [];
  for (const r of run) for (const k of ['a', 'b']) { const j = others.filter((x) => at(x, r[k])); const host = j.length ? j : others.filter((x) => onSegment(r[k], x.a, x.b).d < 2); plan.push([r, k, slide(r[k], host)]); }
  for (const x of others) for (const k of ['a', 'b']) for (const r of run) { const s = onSegment(x[k], r.a, r.b); if (s.d < 2) { plan.push([x, k, slide(x[k], [x])]); break; } }
  for (const [x, k, p] of plan) { touch(x); keepOpenings(d, x, done); x[k] = P(p, k); }
  for (const x of done.keys()) if (dist(x.a, x.b) < 50) fail(`That would close ${x.id} up. Move it less`);
  for (const [x, was] of done) if (dot(sub(x.b, x.a), sub(was.b, was.a)) < 0) fail(`That would push ${w.id} through ${x.id}`);
  settleOpenings(d, done);
}
const keepOpenings = (d, w, done) => { if (!done.has(w)) done.set(w, { a: w.a, b: w.b }); };
/** After walls changed ends: openings keep their place in the building, not their distance along the wall. */
function settleOpenings(d, done) {
  const sc = scopeOf(d);
  for (const [w, was] of done) for (const o of d.elements) if (o.wall === w.id && TYPES[o.type].host) {
    const u0 = unit(sub(was.b, was.a)), p = along(was.a, u0, val(d, o, 'at', sc)), u = unit(sub(w.b, w.a)), L = dist(w.a, w.b), W = val(d, o, 'w', sc);
    if (W > L - 20) fail(`${o.id} would no longer fit in ${w.id}`);
    o.at = Math.round(Math.max(W / 2, Math.min(L - W / 2, dot(sub(p, w.a), u))) * 10) / 10;
  }
}

/** Faces a push can name, per element type. */
export const FACES = {
  wall: 'left, right (moves the wall), top (height), bottom, start, end (length)', door: 'start, end (width), top (height)', window: 'start, end (width), top (height), bottom (sill)',
  slab: 'top, bottom, edge:N', roof: 'eave, top (thickness)', stair: 'left, right (width)', column: 'top, x, y', volume: 'top, bottom, edge:N',
};
/** Walls on other levels that stand in line with this one. */
function stacked(d, w) {
  const u = unit(sub(w.b, w.a)), n = left(u), L = dist(w.a, w.b), run = new Set();
  return d.elements.filter((x) => { if (x.type !== 'wall' || x.level === w.level || run.has(x)) return false; const a = sub(x.a, w.a), b = sub(x.b, w.a), p = [dot(a, u), dot(b, u)].sort((m, q) => m - q); const ok = Math.abs(dot(a, n)) < 2 && Math.abs(dot(b, n)) < 2 && Math.min(L, p[1]) - Math.max(0, p[0]) > Math.min(L, p[1] - p[0]) / 2; if (ok) wallRun(d, x).forEach((y) => run.add(y)); return ok; });
}
function push(d, e, face, by, touch, stack) {
  const sc = scopeOf(d), v = (k) => val(d, e, k, sc), R = (x) => Math.round(x * 100) / 100, bad = () => fail(`${TYPES[e.type].label} has no face "${face}". It has ${FACES[e.type]}`);
  if (!Number.isFinite(by)) fail('push needs a distance in mm');
  const edge = /^edge:(\d+)$/.exec(face || '');
  if (edge && (e.type === 'slab' || e.type === 'volume')) {
    if (!e.pts) fail(`${e.id} follows the walls. Push a wall, or give the floor its own outline first`);
    const n = e.pts.length, i = +edge[1]; if (i >= n) bad();
    const p = e.pts[i], q = e.pts[(i + 1) % n], u = unit(sub(q, p)), o = along(p, left(u), -by), prev = e.pts[(i + n - 1) % n], next = e.pts[(i + 2) % n];
    const np = meet(o, u, prev, unit(sub(p, prev))), nq = meet(o, u, q, unit(sub(next, q)));
    const pts = e.pts.map((x) => [...x]); pts[i] = np || along(p, left(u), -by); pts[(i + 1) % n] = nq || along(q, left(u), -by);
    if (!(area(pts) > 100) || dot(sub(pts[(i + 1) % n], pts[i]), u) <= 0) fail('That would push the edge through the other side');
    e.pts = outline(pts, 'pts'); return;
  }
  const size = (k, x, min = 10) => { if (x < min) fail(`${k} would be ${Math.round(x)} mm. The least is ${min}`); return R(x); };
  switch (e.type) {
    case 'wall': {
      if (face === 'left' || face === 'right') {
        const s = face === 'left' ? by : -by, u = unit(sub(e.b, e.a)), more = stack ? stacked(d, e).map((x) => [x, dot(unit(sub(x.b, x.a)), u) > 0 ? s : -s]) : [];
        pushWall(d, e, s, touch); for (const [x, k] of more) pushWall(d, x, k, touch); return;
      }
      if (face === 'top') { e.h = size('Height', (v('h') ?? wallHeight(d, e, sc)) + by, 50); return; }
      if (face === 'bottom') { const h = v('h') ?? wallHeight(d, e, sc); e.base = R(v('base') - by); e.h = size('Height', h + by, 50); return; }
      if (face === 'start' || face === 'end') {
        const k = face === 'start' ? 'a' : 'b', u = unit(face === 'start' ? sub(e.a, e.b) : sub(e.b, e.a)), done = new Map();
        if (dist(e.a, e.b) + by < 50) fail('That would close the wall up'); keepOpenings(d, e, done); e[k] = P(along(e[k], u, by), k); return settleOpenings(d, done);
      }
      return bad();
    }
    case 'door': case 'window': {
      if (face === 'top') { e.h = size('Height', v('h') + by, 100); return; }
      if (face === 'bottom' && e.type === 'window') { const s = v('sill') - by; if (s < 0) fail('The sill is already at the floor'); e.h = size('Height', v('h') + by, 100); e.sill = R(s); return; }
      if (face === 'start' || face === 'end') { e.w = size('Width', v('w') + by, 200); e.at = R(v('at') + (face === 'end' ? by : -by) / 2); return; }
      return bad();
    }
    case 'slab': if (face === 'bottom') { e.t = size('Thickness', v('t') + by); return; } if (face === 'top') { e.drop = R(v('drop') - by); e.t = size('Thickness', v('t') + by); return; } return bad();
    case 'roof': if (face === 'eave') { e.overhang = size('Overhang', v('overhang') + by, 0); return; } if (face === 'top') { e.t = size('Thickness', v('t') + by); return; } return bad();
    case 'stair': if (face === 'left' || face === 'right') { e.w = size('Width', v('w') + by * 2, 500); return; } return bad();
    case 'column': if (face === 'top') { e.h = size('Height', (v('h') ?? wallHeight(d, e, sc)) + by, 50); return; } if (face === 'x') { e.w = size('Width', v('w') + by * 2, 50); return; } if (face === 'y') { e.d = size('Depth', v('d') + by * 2, 50); return; } return bad();
    case 'volume': if (face === 'top') { e.h = size('Height', v('h') + by); return; } if (face === 'bottom') { e.h = size('Height', v('h') + by); e.z = R(v('z') - by); return; } return bad();
  }
  return bad();
}
/** Height of a wall or column that has none of its own: to the underside of the floor above, or the level's height. */
export function wallHeight(d, e, sc = scopeOf(d)) {
  const l = levelOf(d, e.level), up = nextLevel(d, e.level), H = up ? up.elev - l.elev : l.height;
  const s = up && d.elements.find((x) => x.type === 'slab' && x.level === up.id);
  return H - (s ? val(d, s, 't', sc) + val(d, s, 'drop', sc) : 0) - (e.base ? val(d, e, 'base', sc) : 0);
}

/**
 * Apply ops to a copy. Returns { doc, log, ids } (ids = elements added). Throws OpError with a plain message; then nothing has changed.
 * actor 'user' may lock and unlock; anyone else ('ai') may not.
 */
export function applyOps(doc, ops, { actor = 'ai' } = {}) {
  const d = clone(doc), log = [], ids = [];
  if (!Array.isArray(ops)) fail('ops must be a list');
  const touch = (e) => { if (e.locked) fail(`${e.name || e.id} is locked. Unlock it first`); };
  const need = (id) => byId(d, id) || d.elements.find((e) => e.name && e.name === id) || fail(`There is no element "${id}"`);
  const say = (s) => log.push(s);
  const put = (spec) => {
    const n = normal(d, spec), e = { id: spec.id && !byId(d, spec.id) ? String(spec.id) : nextId(d, TYPES[n.type].pre), ...n };
    if (!/^[\w-]{1,40}$/.test(e.id)) fail('An id is letters, digits, - and _');
    if (spec.name) e.name = String(spec.name).slice(0, 80);
    if (TYPES[e.type].host) { const w = d.elements.find((x) => x.type === 'wall' && (x.id === e.wall || x.name === e.wall)); if (w) { touch(w); e.wall = w.id; } checkHosted(d, e); }
    d.elements.push(e); ids.push(e.id); return e;
  };
  const drop = (e) => { touch(e); if (e.type === 'wall') for (const o of d.elements.filter((x) => x.wall === e.id)) { touch(o); d.elements.splice(d.elements.indexOf(o), 1); } d.elements.splice(d.elements.indexOf(e), 1); };
  const level = (ref) => d.levels.find((l) => l.id === ref || l.name === ref) || fail(`There is no level "${ref}"`);
  const mm = (v, k) => { const x = typeof v === 'string' ? scopeOf(d).ev(v) : v; if (!Number.isFinite(x)) fail(`${k} must be a number`); return x; };
  for (const op of ops) {
    if (!op || typeof op !== 'object') fail('An op must be an object');
    switch (op.op) {
      case 'add': { const { op: _, ...spec } = op; const e = put(spec); say(`Added ${TYPES[e.type].label.toLowerCase()} ${e.id}`); break; }
      case 'add_walls': { // a chain of walls through points
        const pts = Array.isArray(op.pts) ? op.pts.map((p) => P(p, 'pts')) : fail('add_walls needs pts'); if (pts.length < 2) fail('add_walls needs two or more points');
        const list = op.closed ? [...pts, pts[0]] : pts, made = [];
        const { op: _, pts: _p, closed: _c, id: _i, ...rest } = op, lv = op.level == null ? sortedLevels(d)[0] : level(op.level);
        for (let i = 0; i + 1 < list.length; i++) for (const [a, b] of uncovered(d, lv.id, list[i], list[i + 1])) made.push(put({ ...rest, level: lv.id, type: 'wall', a, b }).id);
        say(made.length ? `Added walls ${made.join(', ')}` : 'There are walls there already'); break;
      }
      case 'set': {
        const e = need(op.id); touch(e); const set = op.set || {};
        if ('type' in set || 'id' in set) fail('The type and id of an element cannot change');
        if ('name' in set) { if (set.name) e.name = String(set.name).slice(0, 80); else delete e.name; }
        const { name, ...rest } = set; const before = { a: e.a, b: e.b };
        const n = normal(d, { ...e, ...rest }); Object.assign(e, n);
        if (e.type === 'wall' && (rest.a || rest.b)) settleOpenings(d, new Map([[e, before]]));
        if (TYPES[e.type].host) checkHosted(d, e);
        say(`Changed ${e.name || e.id}: ${Object.keys(set).join(', ')}`); break;
      }
      case 'remove': { const list = (op.ids || [op.id]).map(need); for (const e of list) if (d.elements.includes(e)) drop(e); say(`Removed ${list.map((e) => e.name || e.id).join(', ')}`); break; }
      case 'clear': { for (const e of d.elements) touch(e); d.elements = []; d.rooms = []; d.levels = sortedLevels(d).slice(0, 1); say('Cleared the building'); break; }
      case 'move': { // shift whole elements; walls not in the list keep their corners
        const by = P(op.by, 'by'), list = (op.ids || [op.id]).map(need), sc = scopeOf(d);
        for (const e of list) {
          touch(e); const w = e.wall && byId(d, e.wall);
          if (w) { if (list.includes(w)) continue; e.at = Math.round((val(d, e, 'at', sc) + dot(by, unit(sub(w.b, w.a)))) * 10) / 10; checkHosted(d, e); continue; }
          for (const k of ['a', 'b', 'at']) if (Array.isArray(e[k])) e[k] = P(add(e[k], by), k);
          if (e.pts) e.pts = e.pts.map((p) => P(add(p, by), 'pts')); else if ('pts' in e) fail(`${e.id} follows the walls. Move the walls instead`);
        }
        say(`Moved ${list.map((e) => e.name || e.id).join(', ')}`); break;
      }
      case 'move_corner': { // every wall end at a point goes to another
        const from = P(op.from, 'from'), to = P(op.to, 'to'), l = level(op.level), done = new Map();
        for (const e of d.elements) if (e.type === 'wall' && e.level === l.id) for (const k of ['a', 'b']) if (dist(e[k], from) < 5) { touch(e); keepOpenings(d, e, done); e[k] = to; }
        if (!done.size) fail('No wall ends at that point'); for (const w of done.keys()) if (dist(w.a, w.b) < 50) fail(`That would close ${w.id} up`);
        settleOpenings(d, done); say('Moved a corner'); break;
      }
      case 'push': { const e = need(op.id); touch(e); push(d, e, String(op.face), mm(op.by, 'by'), touch, op.stack === true); if (TYPES[e.type].host) checkHosted(d, e); say(`Pushed ${e.name || e.id} ${op.face} by ${Math.round(op.by)} mm`); break; }
      case 'lock': { if (actor !== 'user') fail('Only the person can lock or unlock'); const e = need(op.id); if (op.locked) e.locked = true; else delete e.locked; say(`${op.locked ? 'Locked' : 'Unlocked'} ${e.name || e.id}`); break; }
      case 'add_level': {
        const top = sortedLevels(d).at(-1), elev = op.elev == null ? top.elev + top.height : mm(op.elev, 'elev'), height = op.height == null ? top.height : mm(op.height, 'height');
        if (!(height > 0)) fail('A level needs a height'); if (d.levels.some((l) => Math.abs(l.elev - elev) < 1)) fail('There is already a level at that height');
        let n = d.levels.length; while (d.levels.some((l) => l.id === 'L' + n)) n++;
        const l = { id: 'L' + n, name: String(op.name || (n === 1 ? 'First' : n === 2 ? 'Second' : 'Level ' + n)).slice(0, 60), elev, height }; d.levels.push(l); say(`Added level ${l.name}`); break;
      }
      case 'set_level': { // a new height lifts the levels above
        const l = level(op.id); if (op.name) l.name = String(op.name).slice(0, 60);
        if (op.height != null) { const h = mm(op.height, 'height'); if (!(h > 0)) fail('A level needs a height'); const by = h - l.height; for (const x of d.levels) if (x.elev > l.elev) x.elev += by; l.height = h; }
        if (op.elev != null) { const z = mm(op.elev, 'elev'); if (d.levels.some((x) => x !== l && Math.abs(x.elev - z) < 1)) fail('There is already a level at that height'); l.elev = z; }
        say(`Changed level ${l.name}`); break;
      }
      case 'remove_level': { const l = level(op.id); if (d.levels.length === 1) fail('A building needs one level'); for (const e of d.elements.filter((x) => x.level === l.id)) if (d.elements.includes(e)) drop(e); d.levels = d.levels.filter((x) => x !== l); d.rooms = d.rooms.filter((r) => r.level !== l.id); say(`Removed level ${l.name}`); break; }
      case 'copy_level': { // the walls, openings, floor, columns and stairs of one level onto another (a new one above when `to` is blank)
        const f = level(op.from); let to;
        if (op.to == null) { const up = nextLevel(d, f.id); if (up) to = up; else { const r = applyOps(d, [{ op: 'add_level', name: op.name }], { actor }); d.levels = r.doc.levels; to = d.levels.at(-1); } } else to = level(op.to);
        const map = new Map(), src = d.elements.filter((e) => e.level === f.id && e.type !== 'roof' && !(e.type === 'stair' && !nextLevel(d, to.id)));
        if (d.elements.some((e) => e.level === to.id && e.type === 'wall')) fail(`${to.name} already has walls. Clear it first`);
        for (const e of src) { if (e.type === 'slab' && d.elements.some((x) => x.type === 'slab' && x.level === to.id)) continue; const { id, locked, ...c } = clone(e); map.set(id, put({ ...c, level: to.id }).id); }
        for (const e of d.elements.filter((x) => TYPES[x.type].host && map.has(x.wall))) { const { id, locked, ...c } = clone(e); put({ ...c, wall: map.get(e.wall) }); }
        for (const r of d.rooms.filter((x) => x.level === f.id)) d.rooms.push({ ...r, level: to.id });
        for (const r of d.elements.filter((x) => x.type === 'roof' && x.level === f.id)) { touch(r); r.level = to.id; } // the roof goes up with the building
        say(`Copied ${f.name} to ${to.name}`); break;
      }
      case 'name_room': {
        const l = level(op.level ?? sortedLevels(d)[0].id), at = P(op.at, 'at'), name = String(op.name || '').trim().slice(0, 60); if (!name) fail('A room needs a name');
        const use = op.use ?? guessUse(name); if (!USES.includes(use)) fail(`A room's use is one of ${USES.join(', ')}`);
        if (op.instead) d.rooms = d.rooms.filter((r) => !(r.level === l.id && dist(r.at, op.instead) < 1));
        d.rooms.push({ level: l.id, at, name, use }); say(`Named a room ${name}`); break;
      }
      case 'set_param': { if (!/^[A-Za-z_]\w*$/.test(op.name || '')) fail('A parameter name is letters, digits and _'); const expr = String(op.expr); checkSyntax(expr); const p = d.params.find((x) => x.name === op.name); if (p) p.expr = expr; else d.params.push({ name: op.name, expr }); makeScope(d.params).get(op.name); for (const e of d.elements) normal(d, e, true); say(`${op.name} = ${expr}`); break; }
      case 'remove_param': { d.params = d.params.filter((p) => p.name !== op.name); try { for (const e of d.elements) normal(d, e, true); makeScope(d.params).values(); } catch (x) { fail(`${op.name} is still used`); } say(`Removed ${op.name}`); break; }
      case 'set_site': { const s = d.site; for (const [k, lo, hi] of [['lat', -90, 90], ['lon', -180, 180], ['tz', -12, 14], ['north', -360, 360]]) if (op[k] != null) { const x = mm(op[k], k); if (x < lo || x > hi) fail(`${k} must be ${lo} to ${hi}`); s[k] = x; } if (op.place != null) s.place = String(op.place).slice(0, 80); say('Changed the site'); break; }
      case 'set_targets': { for (const k of ['habitable', 'kitchen', 'glazing']) if (op[k] != null) { const x = mm(op[k], k); if (x < 0) fail(`${k} must be 0 or more`); d.targets[k] = x; } say('Changed the room targets'); break; }
      case 'set_project': { if (op.name != null) d.name = String(op.name).slice(0, 80) || 'Untitled'; if (op.units != null) { if (!['m', 'mm', 'ft'].includes(op.units)) fail('units is m, mm or ft'); d.units = op.units; } say('Changed the project'); break; }
      default: fail(`Unknown op "${op.op}"`);
    }
  }
  const sc = scopeOf(d); for (const e of d.elements) if (TYPES[e.type].host) checkHosted(d, e, sc);
  return { doc: d, log, ids };
}
export const USES = ['habitable', 'kitchen', 'wet', 'other'];
export const guessUse = (n) => (/kitchen|pantry/i.test(n) ? 'kitchen' : /bath|toilet|wc|wash|powder|utility|shower/i.test(n) ? 'wet' : /bed|living|dining|study|family|office|guest|hall\b|lounge/i.test(n) ? 'habitable' : 'other');
