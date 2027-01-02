// What a person puts on a face of a case (a hole, a boss, a rib, a patch, a row of vents, a label, lettering) belongs to that face. The step keeps the side it is on (`on: { face }`)
// and its place across the face; when a design or an edit of the section moves the face, or makes the wall thicker, the step goes with it. One that cannot follow is named, never left behind quietly.
// A project saved before this has no `on`: the side is then read from where the step stands against the case it was made on.
import { headDepth, headCone } from './hole-types.js';
import { fieldValue } from './expr.js';
import { frameOf } from '../templates/pcb-enclosure/generate.js';
import { CLAM } from '../templates/pcb-enclosure/clamshell.js';

const AX = { x: 0, y: 1, z: 2 }, r2 = (v) => Math.round(v * 100) / 100, num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const encOf = (P) => ((P && P.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed && f.spec && f.spec.stations);
const HOLES = new Set(['hole', 'rect_hole', 'slot_hole']), SET_ON = new Set([...HOLES, 'slot', 'standoff', 'box', 'text', 'cylinder']);
/** A step of the case that is made by hand on one of its faces. */
const placed = (f) => SET_ON.has(f.type) && !f.row && !f.auto && f.op !== 'ref';
const place = (f) => (f.type === 'text' ? 'at' : 'pos');

/** The outer faces of the case as it is: { wall, bodies, at(face, p) -> coordinate, bodyOf(face, p), holds(face, p) } or null. Read once, so it stays true after the design has changed. */
export function caseFaces(P) {
  const f = encOf(P); if (!f) return null;
  const sp = f.spec, key = f.style === 'bullet' ? 'bullet' : f.style === 'organic' && sp.stations.organic ? 'organic' : 'monolith', wall = fieldValue(P, f.wall, 1.6), clr = fieldValue(P, f.clearance, 0.3);
  const comps = (P.pcb && P.pcb.components) || [], { xRear: rear, xFront: front } = frameOf(P.pcb, { wall, clearance: clr, xRear: sp.xRear, xFront: sp.xFront });
  const xOf = (v) => { if (typeof v === 'number') return v; const m = /^\s*(rear|front)?\s*([+-]?\s*[\d.]+)?\s*$/.exec(String(v)); return m ? (m[1] === 'rear' ? rear : m[1] === 'front' ? front : 0) + num(String(m[2] || '0').replace(/\s/g, '')) : num(v); };
  const st = (sp.stations[key] || sp.stations.monolith || []).map((r) => ({ x: xOf(r[0]), hb: num(r[1]), ht: num(r[2]), yb: num(r[3]), yt: num(r[4]), zc: num(r[7]) })); if (!st.length) return null;
  const arch = f.architecture || 'sleeve', shell = f.body || 'Shell', cap = f.capBody || 'Cap', two = arch !== 'sleeve', x0 = st[0].x, x1 = st[st.length - 1].x, board = comps.find((c) => c.role === 'board' && c.box), seam = board ? board.box[3] : null;
  const sec = (x) => { if (x <= x0) return st[0]; for (let i = 1; i < st.length; i++) if (x <= st[i].x) { const a = st[i - 1], b = st[i], t = (x - a.x) / Math.max(b.x - a.x, 1e-9), L = (k) => a[k] + (b[k] - a[k]) * t; return { hb: L('hb'), ht: L('ht'), yb: L('yb'), yt: L('yt'), zc: L('zc') }; } return st[st.length - 1]; };
  const half = (s, y) => s.hb + (s.ht - s.hb) * Math.max(0, Math.min(1, (y - s.yb) / Math.max(s.yt - s.yb, 1e-9)));
  const mid = Math.max(...st.map((s) => s.yt)), low = Math.min(...st.map((s) => s.yb));
  const at = (face, p) => { const s = sec(p[0]); return face === '+y' ? s.yt : face === '-y' ? s.yb : face === '+z' ? s.zc + half(s, p[1]) : face === '-z' ? s.zc - half(s, p[1]) : face === '+x' ? x1 : x0; };
  const holds = (face, p) => { const s = sec(p[0]), e = 0.05, inX = p[0] >= x0 - e && p[0] <= x1 + e, inY = p[1] >= (face[1] === 'x' ? low : s.yb) - e && p[1] <= (face[1] === 'x' ? mid : s.yt) + e, w = face[1] === 'x' ? Math.max(...st.map((q) => q.hb)) : half(s, p[1]), inZ = Math.abs(p[2] - s.zc) <= w + e; return (face[1] === 'x' || inX) && (face[1] === 'y' || inY) && (face[1] === 'z' || inZ); };
  const bodyOf = (face, p) => (face === '+x' && arch === 'sleeve' ? (f.cap === 'none' ? null : cap) : face === '+y' && two ? cap : two && arch !== 'slide' && face !== '-y' && seam != null && p[1] > seam ? cap : shell);
  const seamOn = (face) => (two && arch !== 'slide' && face[1] !== 'y' ? seam : null); // the height where the halves of a two-part case meet
  return { wall, clr, arch, bodies: [shell, cap], at, holds, bodyOf, seamOn };
}

/** The side of the case a step is on: what it says itself, the way it cuts or stands, else the face it touches. null when it is on none. */
export function faceOfStep(P, f, C = caseFaces(P)) {
  if (!C || !placed(f) || !Array.isArray(f[place(f)])) return null;
  if (f.on && /^[+-][xyz]$/.test(f.on.face)) return f.on.face;
  if (f.type === 'text') return f.face || null;
  const p = f.pos.map((v) => fieldValue(P, v, NaN)); if (p.some((v) => !Number.isFinite(v))) return null;
  const off = (face) => Math.abs(p[AX[face[1]]] - C.at(face, p)), reach = f.type === 'box' ? C.wall + 0.6 : C.wall + 1.2;
  if (/^[+-][xyz]$/.test(f.dir || '') && f.type !== 'box' && f.type !== 'slot') { const face = f.op === 'cut' ? (f.dir[0] === '+' ? '-' : '+') + f.dir[1] : f.dir; return off(face) <= reach && C.holds(face, p) ? face : null; }
  const near = ['+y', '-y', '+z', '-z', '-x', '+x'].filter((face) => C.holds(face, p)).map((face) => [off(face), face]).filter(([d]) => d <= reach).sort((a, b) => a[0] - b[0]); return near.length ? near[0][1] : null;
}

/** Where letters of a height (2 * tall) stand clear of the joint of a two-part case, whose lip and groove leave half a wall: p's own height, or the nearest one above or below the joint. */
function offJoint(C, face, p, tall) {
  const line = C.seamOn(face), up = r2(line + CLAM.lipH + CLAM.lipGap + tall + 0.3), down = r2(line - tall - 0.3); if (p[1] >= up || p[1] <= down) return p[1];
  const fits = (y) => [y - tall, y + tall].every((v) => C.holds(face, [p[0], v, p[2]])), ok = [up, down].filter(fits).sort((a, b) => Math.abs(a - p[1]) - Math.abs(b - p[1])); return ok.length ? ok[0] : p[1];
}
/** How far up and down a step reaches from its place, in mm. */
const tallOf = (P, f) => { const n = (k) => fieldValue(P, f[k], 0); return f.type === 'box' ? fieldValue(P, (f.size || [])[1], 0) / 2 : f.type === 'text' ? n('size') / 2 : f.type === 'rect_hole' ? Math.max(n('w'), n('h')) / 2 : f.type === 'slot' || f.type === 'slot_hole' ? n('length') / 2 : n('d') / 2; };

/** Remember the side a new step was put on, so it can follow later. Nothing is written for a step that is on no face of a case. */
export function rememberFace(P, f) { const C = caseFaces(P); if (!C || !C.bodies.includes(f.body) || f.on || f.type === 'text') return; const face = faceOfStep(P, f, C); if (face) f.on = { face }; }

/** Read a step's side again after its place, direction or body changed. A step only slid off its side keeps it; one that was turned or put on another body does not. */
export function rereadFace(P, f, slidOnly) {
  const had = f.on, C = caseFaces(P); delete f.on; rememberFace(P, f);
  if (!f.on && had && slidOnly && C && C.bodies.includes(f.body)) f.on = had;
}
/**
 * The same for edits that are not ops: the Inspector's fields, the move arrows, Duplicate, Paste. `before` is the project they were made on. Every such edit goes
 * through one commit, which calls this. When the case itself changed too, the design that changed it has already moved its steps, and nothing is read again.
 */
export function refreshFaces(P, before) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), caseOf = (Q) => [encOf(Q), Q.params, (Q.pcb || {}).components];
  if (!before || !encOf(P) || !same(caseOf(P), caseOf(before))) return P;
  const old = new Map(before.features.map((f) => [f.id, f]));
  P.features = P.features.map((f) => {
    const o = old.get(f.id), k = place(f); if (!placed(f) || f.type === 'text' || (o && (!same(o.on, f.on) || (same(o[k], f[k]) && same(o.dir, f.dir) && same(o.body, f.body))))) return f;
    const g = { ...f }; rereadFace(P, g, !o || (same(o.dir, f.dir) && same(o.body, f.body))); return g;
  });
  return P;
}

/** The recess of a hole's screw head cut down to what a wall can carry: { cboreDepth } or { cskD }, or null when it fits. */
function headsIn(P, f, wall) {
  const v = (k) => fieldValue(P, f[k] || '0', 0), d = v('d'), out = {};
  if (v('cboreD') > d && v('cboreDepth') > wall - 0.3) out.cboreDepth = String(r2(headDepth(wall, v('cboreDepth'))));
  if (v('cskD') > d && (v('cskD') - d) / 2 > wall - 0.3) out.cskD = String(r2(headCone(wall, d, v('cskD'))));
  return Object.keys(out).length ? out : null;
}
const topOf = (C) => C.bodies[C.arch === 'sleeve' ? 0 : 1], SAYS = { heat: 'heat source', mounts: 'mount', loads: 'load', preloads: 'preload', fixed: 'fixed temperature' };
/** A button cap or a light pipe goes through the top of the case, and which body has the top depends on how the case is closed. */
function followTop(P, was, now, locked, moved, lost) {
  const top = topOf(now);
  for (const f of P.features) {
    if ((f.type !== 'button_cap' && f.type !== 'light_pipe') || !was.bodies.includes(f.wall || was.bodies[0]) || f.wall === top) continue;
    if (locked(f)) lost.push({ name: f.name, why: `it is locked, so it still goes through ${f.wall}, which has no top now` }); else { f.wall = top; moved.push(f.name); }
  }
}
/** A mount, a load or a held temperature on a side of the case stays on that side: the body that has the side now takes it. Changes only with the way the case is closed. */
function followConditions(P, was, now, moved, lost) {
  if (was.arch === now.arch && now.bodyOf('+x', [0, 0, 0]) != null) return;
  const A = P.analysis && P.analysis.conditions, ext = P.ext || {}, seam = was.seamOn('+z') ?? now.seamOn('+z') ?? 0;
  const at = (k, l) => (Array.isArray(l) ? l : []).forEach((x, i) => {
    if (!x || !was.bodies.includes(x.body) || !/^[+-][xyz]$/.test(x.face || '')) return;
    const b = Array.isArray(x.box) && x.box.length === 6 && x.box.every(Number.isFinite) ? x.box : null, p = b ? [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2] : [0, seam + (x.body === was.bodies[1] ? 1 : -1), 0];
    if (was.bodyOf(x.face, p) !== x.body) return; const to = now.bodyOf(x.face, p), name = `${SAYS[k]} ${x.id || i + 1}`;
    if (!to) lost.push({ name, why: 'it was on the lid, which is left out now' }); else if (to !== x.body) { l[i] = { ...x, body: to }; moved.push(name); }
  });
  if (A) { at('mounts', A.mounts); at('loads', A.loads); }
  for (const [id, k] of [['xyz.mdhv.structural', 'preloads'], ['xyz.mdhv.thermal-3d', 'fixed']]) at(k, ((ext[id] || {}).settings || {})[k]);
  if (was.arch !== now.arch) for (const j of P.joints || []) if ([...(j.clamps || []), j.anchor].some((x) => x && was.bodies.includes(x.body))) lost.push({ name: j.name || j.id, why: 'this joint was set for the way the case closed before' });
}
/**
 * Move every hand-made step of P with the face it is on, from the case `was` (caseFaces of the design before) to the case P has now. Changes P.
 * locked(f): it may not be touched. Returns { moved: [names], lost: [{ name, why }] }.
 */
export function followFaces(P, was, locked = () => false) {
  const now = caseFaces(P), moved = [], lost = []; if (!was || !now) return { moved, lost };
  followTop(P, was, now, locked, moved, lost); followConditions(P, was, now, moved, lost);
  const dw = now.wall - was.wall, shift = (e, d) => (Math.abs(d) < 0.005 ? String(e) : Number.isFinite(Number(e)) ? String(r2(Number(e) + d)) : `(${e}) + ${r2(d)}`);
  const old = { features: P.features.filter((x) => x.type !== 'enclosure'), params: P.params };
  for (const f of P.features) {
    if (!was.bodies.includes(f.body) || f.type === 'enclosure' || f.row || f.auto) continue;
    const k = place(f), changed = facesMoved(was, now);
    if (!placed(f)) { if (changed && (['extrude', 'revolve', 'sweep', 'loft'].includes(f.type) || f.type === 'fillet' && f.edges === 'point')) lost.push({ name: f.name, why: 'it is not on one face, so it stayed where it was' }); continue; }
    const p = (f[k] || []).map((v) => fieldValue(old, v, NaN)), face = p.length === 3 && p.every(Number.isFinite) ? faceOfStep({ ...P, ...old }, f, was) : null;
    if (!face) { if (changed) lost.push({ name: f.name, why: 'it is on no face of the case, so it stayed where it was' }); continue; }
    if (f.type === 'text' && now.seamOn(face) != null && was.seamOn(face) == null && !locked(f)) { const y = offJoint(now, face, p, tallOf(old, f)); if (y !== p[1]) { p[1] = y; f.at = f.at.map((v, i) => (i === 1 ? String(y) : v)); } }
    const a = AX[face[1]], out = face[0] === '+' ? 1 : -1, d = now.at(face, p) - was.at(face, p), depth = HOLES.has(f.type) ? 'depth' : f.type === 'slot' ? 'h' : null;
    const gap = out * (p[a] - was.at(face, p)), deep = depth ? fieldValue(old, f[depth], 0) : 0, through = depth && (f.type === 'slot' ? deep / 2 - gap >= was.wall - 0.05 && gap < -0.05 : f.op === 'cut' && deep >= was.wall + Math.max(0, gap) - 0.05);
    const head = f.type === 'hole' && dw < -0.005 && (through || deep <= 0) ? headsIn(old, f, now.wall) : null; // a screw head's recess keeps plastic under it in the thinner wall
    const inWall = f.type === 'slot' && Math.abs(gap + was.wall / 2) < 0.06 ? -out * dw / 2 : 0, body = now.bodyOf(face, p), swap = body !== f.body && was.bodyOf(face, p) === f.body;
    if (Math.abs(d + inWall) < 0.005 && !(through && Math.abs(dw) > 0.005) && !head && !swap && now.holds(face, p) && !(now.seamOn(face) != null && was.seamOn(face) == null)) { if (!f.on && f.type !== 'text' && !locked(f)) f.on = { face }; continue; }
    if (locked(f)) { lost.push({ name: f.name, why: 'it is locked, so it stayed where it was' }); continue; }
    if (!body && swap) { lost.push({ name: f.name, why: 'it was on the lid, which is left out now' }); continue; }
    f[k] = f[k].map((v, i) => (i === a ? shift(v, d + inWall) : String(v)));
    if (through && Math.abs(dw) > 0.005) f[depth] = shift(f[depth], f.type === 'slot' ? 4 * dw : dw);
    if (head) Object.assign(f, head);
    if (swap) f.body = body; if (f.type !== 'text') f.on = { face };
    const q = p.slice(), line = now.seamOn(face); q[a] = now.at(face, p); if (!now.holds(face, q)) lost.push({ name: f.name, why: 'it is past the edge of that side now' }); else if (line != null && was.seamOn(face) == null && Math.abs(p[1] - line) < tallOf(old, f) - 0.05) lost.push({ name: f.name, why: 'it crosses the line where the two halves meet' }); else moved.push(f.name);
  }
  return { moved, lost };
}
const CORNERS = [[0, 0, 0], [-30, 5, 0], [30, 5, 0]];
/** True when a face of the case is somewhere else than it was, or the wall behind it is. */
export const facesMoved = (was, now) => !!was && !!now && (Math.abs(was.wall - now.wall) > 0.005 || was.arch !== now.arch || CORNERS.some((p) => ['+y', '-y', '+z', '-z', '+x', '-x'].some((q) => Math.abs(now.at(q, p) - was.at(q, p)) > 0.005)));
/** The two lines a design adds to its log and its reply. */
export function followLines({ moved, lost }, what = 'case') {
  const out = []; if (moved.length) out.push(`moved with the ${what}: ${moved.map((n) => `"${n}"`).join(', ')}`);
  for (const l of lost) out.push(`check "${l.name}": ${l.why}`); return out;
}
