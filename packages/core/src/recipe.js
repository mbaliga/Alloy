// What shapes a body: its own steps, the bodies and sketches those come from, the parameters in them and, for a designed case, the board. The lock on a
// body is held against this (model.js applyOps): whatever an op is called, one that would change a locked body is refused. Pure functions over the document.
import { bodyFieldOf, madeBy } from './bodies.js';
import { fieldValue } from './expr.js';
import { withPartClearance } from './part-overrides.js';
import { partTypeOf, withTypeRoom } from './part-types.js';
import { CLEARANCE_CLASS, frameOf, stationsFor } from '../templates/pcb-enclosure/generate.js';

const LIST = (s) => String(s || '').split('|').map((x) => x.trim()).filter(Boolean);
/** The fields that name sketches, and the names in them. */
export const SKETCH_FIELDS = { extrude: ['profile'], revolve: ['profile'], sweep: ['profile', 'path'], loft: ['profiles'] };
const sketchNames = (f) => (SKETCH_FIELDS[f.type] || []).flatMap((k) => (k === 'profiles' ? LIST(f[k]) : [f[k]]));
const sketchOf = (P, ref) => P.features.find((x) => x.type === 'sketch' && (x.name === ref || x.id === ref));

const WORDS = new Set(['id', 'name', 'type', 'body', 'onBody', 'profile', 'profiles', 'path', 'text', 'tool', 'note']); // names, not numbers
const namesIn = (v, out, k = '') => { if (WORDS.has(k)) return out; if (typeof v === 'string') for (const m of v.match(/[A-Za-z_]\w*/g) || []) out.add(m); else if (v && typeof v === 'object') for (const [q, x] of Object.entries(v)) namesIn(x, out, Array.isArray(v) ? k : q); return out; };
/** The parameters a feature's sizes come from, through other parameters too: Set of names. */
export function drivers(P, f) {
  const ps = new Map((P.params || []).map((p) => [p.name, p])), seen = new Set(), todo = [...namesIn(f, new Set())];
  while (todo.length) { const n = todo.pop(); if (!ps.has(n) || seen.has(n)) continue; seen.add(n); todo.push(...namesIn(String(ps.get(n).expr), new Set())); }
  return seen;
}

/** The steps that shape a body, in order, as indices into P.features: its own, the all-bodies steps after it exists, and those of the bodies and sketches it is made from, up to where it is made from them. sketches: false leaves out the drawings. */
export function shapersOf(P, name, { sketches = true } = {}) {
  const F = P.features || [], hit = new Set(), done = new Set();
  const step = (i) => {
    const f = F[i]; if (hit.has(i)) return; hit.add(i);
    if (sketches) for (const n of sketchNames(f)) { const s = sketchOf(P, n); if (s) step(F.indexOf(s)); }
    for (const k of ['onBody', 'to', 'tool']) if (f[k] && (k !== 'onBody' || f.type === 'sketch')) walk(f[k], i);
    if (madeBy(f).length) { const b = bodyFieldOf(f, 'body'); if (b && b !== '*' && f.type !== 'enclosure') walk(b, i); }
  };
  const walk = (body, end) => {
    const key = body + '\n' + end; if (done.has(key)) return; done.add(key);
    const mine = (f) => !f.suppressed && f.op !== 'ref' && f.type !== 'sketch' && (bodyFieldOf(f, 'body') === body && !(f.type === 'mirror_body' && f.into && f.into !== body) || madeBy(f).includes(body) || f.wall === body && ['button_cap', 'light_pipe'].includes(f.type) || f.type === 'combine' && f.tool === body && f.keepTool !== 'yes');
    const first = F.findIndex((f, i) => i < end && mine(f)); if (first < 0) return;
    for (let i = first; i < end; i++) if (mine(F[i]) || F[i].body === '*' && !F[i].suppressed && F[i].op !== 'ref') step(i);
  };
  walk(name, F.length);
  return [...hit].sort((a, b) => a - b);
}

/** What a designed case is built from: the board, its parts with the room each one is given, and the openings. What a part is called, weighs or withstands shapes the case only when it is designed again. */
function boardPrint(pcb0 = {}) {
  const pcb = withTypeRoom(withPartClearance(pcb0));
  const bare = (l) => (l || []).map(({ name, ...x }) => x);
  return [pcb.board, (pcb.components || []).map(({ name, mass_g, stiffness, shock_limit_g, locked, ...c }) => c), bare(pcb.cutouts), bare(pcb.supports), bare(pcb.keep)];
}
const CAPS = new Set(['button_cap', 'light_pipe']);
/** What a button cap or a light pipe is as long as: its part and the room over it, the travel of the switch, and the wall of the case over it. Whatever moves that wall makes the cap another one. */
function capPrint(P, f) {
  const pcb = P.pcb || {}, c = (pcb.components || []).find((x) => x.name === f.part); if (!c || !c.box) return null;
  const enc = (P.features || []).find((x) => x.type === 'enclosure' && !x.suppressed), r3 = (v) => Math.round(v * 1e3) / 1e3, out = { box: c.box, req: (partTypeOf(pcb, c.name) || {}).req }; if (!enc || !enc.spec || !enc.spec.stations) return out;
  const wall = fieldValue(P, enc.wall, 1.6), clearance = fieldValue(P, enc.clearance, 0.3), one = withTypeRoom(withPartClearance({ ...pcb, components: [c] })).components[0];
  const st = stationsFor(enc.spec, frameOf(pcb, { wall, clearance, xRear: enc.spec.xRear, xFront: enc.spec.xFront }), enc.style), x = (c.box[0] + c.box[1]) / 2, i = Math.max(1, st.findIndex((s, k) => k && (s.x >= x || k === st.length - 1))), a = st[i - 1], b = st[i];
  const top = b ? a.yt + (b.yt - a.yt) * Math.max(0, Math.min(1, (x - a.x) / Math.max(b.x - a.x, 1e-9))) : a.yt;
  return { ...out, top: r3(top), wall: r3(wall), room: r3(one.box[3] + clearance * (CLEARANCE_CLASS[c.clearance || 'normal'] ?? 1)) };
}
/** A text that is the same as long as what the steps make is the same: names of steps and sketches, ids and locks are left out of it. */
function print(P, idx) {
  const F = P.features, used = new Set(), out = idx.map((i) => {
    const { id, name, locked, ...f } = F[i]; for (const n of drivers(P, F[i])) used.add(n);
    for (const k of SKETCH_FIELDS[f.type] || []) f[k] = (k === 'profiles' ? LIST(f[k]) : [f[k]]).map((n) => idx.indexOf(F.indexOf(sketchOf(P, n))));
    if (CAPS.has(f.type)) return { ...f, part: capPrint(P, f) };
    if (f.part && F[i].type !== 'keep_from') f.part = ((P.pcb || {}).components || []).findIndex((c) => c.name === f.part);
    return f.type === 'enclosure' ? { ...f, pcb: boardPrint(P.pcb) } : f;
  });
  return JSON.stringify([out, (P.params || []).filter((p) => used.has(p.name)).map((p) => [p.name, String(p.expr)]).sort()]);
}
/** What the user has locked, as { key: { what, print } }: the locked bodies and the locked steps. */
export function lockedShapes(P) {
  const out = new Map();
  for (const [name, b] of Object.entries(P.bodies || {})) if (b && b.locked) out.set('body\n' + name, { what: `body "${name}"`, print: print(P, shapersOf(P, name)) });
  (P.features || []).forEach((f, i) => { if (!f.locked) return; const own = [i, ...sketchNames(f).map((n) => P.features.indexOf(sketchOf(P, n))).filter((k) => k >= 0)]; out.set('step\n' + f.id, { what: `"${f.name}"`, print: print(P, [...new Set(own)].sort((a, b) => a - b)) }); });
  return out;
}
/** The name of the first locked body or step that is not the same in `after`, or '' when every lock holds. before: a project, or lockedShapes of it. */
export function lockBroken(before, after) {
  const was = before instanceof Map ? before : lockedShapes(before); if (!was.size) return '';
  const is = lockedShapes(after); for (const [k, v] of was) { const n = is.get(k); if (!n || n.print !== v.print) return v.what; } return '';
}

// ───────── names of steps
/** `base`, or `base 2`, `base 3`... : a name no step has yet. */
export function freshName(P, base) { const all = new Set((P.features || []).map((f) => f.name)); if (!all.has(base)) return base; const stem = String(base).replace(/ \d+$/, ''); for (let i = 2; ; i++) if (!all.has(`${stem} ${i}`)) return `${stem} ${i}`; }
/** A sketch is used by its name, so two never share one. */
export function checkSketchName(P, to, f = null) {
  if (!String(to).trim() || /\|/.test(to)) throw new Error('a sketch needs a name, without |: extrude, revolve, sweep and loft use it by its name');
  if (P.features.some((x) => x !== f && x.type === 'sketch' && x.name === to)) throw new Error(`there is a sketch called "${to}" already. Steps use sketches by name, so each needs its own`);
}
/** Puts a step into the history (mutates P, a clone): a sketch gets a name no other step has. Returns the step. */
export function putStep(P, f, at = P.features.length) { if (f.type === 'sketch') f.name = freshName(P, f.name || 'Sketch'); P.features.splice(at, 0, f); return f; }
/** Gives a step another name (mutates P, a clone). What is built from a sketch follows it. */
export function renameStep(P, f, to) {
  const from = f.name; if (to === from) return; if (f.type !== 'sketch') { f.name = to; return; }
  checkSketchName(P, to, f); const mine = sketchOf(P, from) === f; f.name = to; if (!mine) return;
  for (const x of P.features) for (const k of SKETCH_FIELDS[x.type] || []) x[k] = k === 'profiles' ? LIST(x[k]).map((n) => (n === from ? to : n)).join('|') : x[k] === from ? to : x[k];
}
