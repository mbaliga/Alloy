// E7 "parts with meaning": the three features that follow from what a part is, and the typed ops that add them.
//   button_cap  a floating cap over a tactile switch: a stem through a hole in the case's top wall, held captive by a flange under the wall,
//               standing proud by the switch's travel plus its gap, so a finger presses the switch fully before the cap is flush.
//   light_pipe  a rod from an LED's top to the outer face of the wall above it, in a hole, with a collar under the wall.
//   text        a label engraved into, or embossed on, a face of a body, in the single-stroke font (src/stroke-font.js).
// The geometry is built on the B-rep kernel (src/occt/meaning-build.js) and checked there; the ops below only write features, so every
// change is a typed, validated, undoable edit and the locks apply. Where they work: the button and the light pipe go through the case's top
// wall, so they fit every architecture (sleeve: the shell; clamshell and snap: the lid half; slide: the lid). Labels go on any flat face.
import { an } from './article.js';
import { toolGap } from './kernel-tools.js';
import { fieldValue } from './expr.js';
import { partTypeOf, setPartType, guessType, libraryEntries, plugDir } from './part-types.js';
import { cleanText, textExtent, FACE_AXES, textAxes } from './stroke-font.js';
import { boardOf } from './port-edges.js';
import { MEANING_TYPES } from './meaning-fields.js';
import { frameOf } from '../templates/pcb-enclosure/generate.js';
import { CLAM } from '../templates/pcb-enclosure/clamshell.js';

const r2 = (v) => Math.round(v * 100) / 100;
const FACES = ['+y', '-y', '+z', '-z', '+x', '-x'];
export { MEANING_TYPES };

export const isMeaning = (type) => !!(MEANING_TYPES[type]);
/** Bodies a feature of these types changes besides its own `body`: the case wall its hole goes through. */
export const meaningExtraBodies = (f) => ((f.type === 'button_cap' || f.type === 'light_pipe') && f.wall ? [f.wall] : []);

// ───────────────────────── the case, read from the enclosure feature (numbers only)
const enclosureOf = (P) => (P.features || []).find((f) => f.type === 'enclosure');
const archOf = (f) => (['clamshell', 'snap', 'slide'].includes(f.architecture) ? f.architecture : 'sleeve');
/** The case body that holds the top wall: the shell of a sleeve, the lid of the two-part cases. */
export const topBody = (f) => (archOf(f) === 'sleeve' ? f.body || 'Shell' : f.capBody || 'Cap');

/** The case's outer frame from the station table: the full-size sections' extents and corner radii, and the x range of the body. */
export function caseFrame(P, f = enclosureOf(P)) {
  if (!f || !f.spec || !f.spec.stations) return null;
  const rows = (f.style === 'bullet' ? f.spec.stations.bullet : f.spec.stations.monolith) || f.spec.stations.monolith || [];
  const hbMax = Math.max(...rows.map((r) => +r[1]));
  const full = rows.filter((r) => Math.abs(+r[1] - hbMax) < 1e-6);
  const pick = (i, fn) => fn(...full.map((r) => +r[i]));
  const zc = full.length && full[0][7] != null ? +full[0][7] : 0;
  const wall = fieldValue(P, f.wall, 1.6), clearance = fieldValue(P, f.clearance, 0.3);
  const { xRear, xFront } = frameOf(P.pcb, { wall, clearance, xRear: f.spec.xRear, xFront: f.spec.xFront });
  const numX = full.map((r) => r[0]).filter((x) => typeof x === 'number' || /^-?\d/.test(String(x))).map(Number);
  const xF = numX.length ? Math.min(...numX) : xFront;
  return {
    arch: archOf(f), zc, hb: pick(1, Math.min), ht: pick(2, Math.min), yb: pick(3, Math.max), yt: pick(4, Math.min), rb: pick(5, Math.max), rt: pick(6, Math.max),
    x0: xF, x1: xRear, wall, clearance,
  };
}

// ───────────────────────── where a label goes
export { FACE_AXES, textAxes };
/** The box a label covers on its face (the extents along the two in-plane axes), for a label of `w` x `h` centred at `at`. */
function labelRect(face, turn, at, w, h) {
  const { u, v } = textAxes(face, turn), half = [0, 1, 2].map((i) => Math.abs(u[i]) * w / 2 + Math.abs(v[i]) * h / 2);
  return [0, 1, 2].map((i) => [at[i] - half[i], at[i] + half[i]]);
}
const overlap1 = (a, b, m = 0) => a[0] < b[1] + m && b[0] < a[1] + m;

/** What else is on a face: the openings, the vents, the button and light pipe holes, other labels. Each as [[x0,x1],[y0,y1],[z0,z1]]. */
function obstacles(P, face, F) {
  const out = [], ax = 'xyz'.indexOf(face[1]), sgn = face[0] === '+' ? 1 : -1;
  const outer = ax === 1 ? (sgn > 0 ? F.yt : F.yb) : ax === 2 ? F.zc + sgn * F.hb : sgn > 0 ? F.x1 : F.x0;
  for (const c of (P.pcb && P.pcb.cutouts) || []) if (c.box) {
    const lo = c.box[2 * ax], hi = c.box[2 * ax + 1];
    if (lo <= outer + 0.5 && hi >= outer - F.wall - 0.5) out.push([[c.box[0], c.box[1]], [c.box[2], c.box[3]], [c.box[4], c.box[5]]]);
  }
  const val = (e, d = 0) => fieldValue(P, e, d);
  for (const f of P.features || []) {
    if (f.suppressed) continue;
    if (f.type === 'slot' && f.auto && /^Vents/.test(f.name || '') && ax === 1) { // the auto vents: slots across z, in a row along x
      const isTop = f.name === 'Vents'; if ((sgn > 0) !== isTop) continue;
      const n = Math.max(1, Math.round(val(f.patN, 1))), p = val(f.patD[0]), len = val(f.length), w = val(f.width);
      for (let i = 0; i < n; i++) { const x = val(f.pos[0]) + p * i; out.push([[x - w / 2, x + w / 2], [-1e9, 1e9], [val(f.pos[2]) - len / 2, val(f.pos[2]) + len / 2]]); }
    }
    if ((f.type === 'button_cap' || f.type === 'light_pipe') && ax === 1 && sgn > 0) {
      const c = ((P.pcb && P.pcb.components) || []).find((x) => x.name === f.part); if (!c || !c.box) continue;
      const cx = (c.box[0] + c.box[1]) / 2, cz = (c.box[4] + c.box[5]) / 2, r = (val(f.d) || 3) / 2 + (val(f.clearance) || val(f.fit) || 0.3) + (f.type === 'button_cap' ? 0.5 : 0.2);
      out.push([[cx - r, cx + r], [-1e9, 1e9], [cz - r, cz + r]]);
    }
    if (f.type === 'text' && f.face === face) {
      const e = textExtent(f.text, val(f.size, 4), val(f.stroke, 0.6)); out.push(labelRect(f.face, +f.turn, f.at.map((x) => val(x)), e.w, e.h));
    }
  }
  return out;
}

/** The flat part of a face of the case, as ranges along the two in-plane axes (the third is the face's own coordinate). */
function flatOf(face, F, half = null, splitY = null) {
  const m = 0.6, X = [F.x0 + 3, F.x1 - 3];
  if (face === '+y' || face === '-y') { const h = face === '+y' ? F.ht - F.rt : F.hb - F.rb; return [X, null, [F.zc - h + m, F.zc + h - m]]; }
  let Y = [F.yb + F.rb + m, F.yt - F.rt - m];
  if (F.arch === 'slide') Y = [Y[0], Math.min(Y[1], F.yt - F.rt - 2.5)]; // the rail and the lid's groove run along the top of the side walls
  if (half === 'lid' && splitY != null) Y = [Math.max(Y[0], splitY + CLAM.lipH + CLAM.lipGap + m), Y[1]]; // the groove for the lip takes half the wall there
  if (half === 'base' && splitY != null) Y = [Y[0], Math.min(Y[1], splitY - m)];
  if (face === '+z' || face === '-z') return [X, Y, null];
  const h = F.hb - F.rb; return [null, Y, [F.zc - h + m, F.zc + h - m]];
}

/**
 * A place for a label of `w` x `h` mm on `face`, as near `want` (a point) as the flat part of the face allows, clear of every opening,
 * vent, hole and other label by 1 mm. Returns { at, turn } or null.
 */
export function findSpot(P, face, w, h, want, { turn = 0, half = null } = {}) {
  const F = caseFrame(P); if (!F) return null;
  const board = boardOf(P.pcb), splitY = board ? board.box[3] : null;
  const flat = flatOf(face, F, half, splitY), obs = obstacles(P, face, F), ax = 'xyz'.indexOf(face[1]);
  const { u, v } = textAxes(face, turn);
  const ext = [0, 1, 2].map((i) => Math.abs(u[i]) * w + Math.abs(v[i]) * h);
  const range = [0, 1, 2].map((i) => (i === ax ? null : [flat[i][0] + ext[i] / 2, flat[i][1] - ext[i] / 2]));
  if (range.some((r, i) => i !== ax && r[0] > r[1] + 1e-9)) return null;
  const outer = ax === 1 ? (face === '+y' ? F.yt : F.yb) : ax === 2 ? F.zc + (face === '+z' ? F.hb : -F.hb) : face === '+x' ? F.x1 : F.x0;
  const axes = [0, 1, 2].filter((i) => i !== ax);
  const cands = (i) => { const [lo, hi] = range[i], c = Math.max(lo, Math.min(hi, want[i])), out = [c]; for (let d = 0.5; d <= hi - lo + 0.5; d += 0.5) { if (c + d <= hi) out.push(c + d); if (c - d >= lo) out.push(c - d); } return out; };
  const A = cands(axes[0]), B = cands(axes[1]);
  let best = null, bd = Infinity;
  for (const a of A) for (const b of B) {
    const at = [0, 0, 0]; at[ax] = outer; at[axes[0]] = a; at[axes[1]] = b;
    const rect = [0, 1, 2].map((i) => (i === ax ? [-1e9, 1e9] : [at[i] - ext[i] / 2, at[i] + ext[i] / 2]));
    if (obs.some((o) => [0, 1, 2].every((i) => overlap1(rect[i], o[i], 1.0)))) continue;
    const d = Math.hypot(a - want[axes[0]], b - want[axes[1]]);
    if (d < bd) { bd = d; best = at.map(r2); }
    if (bd === 0) break;
  }
  return best ? { at: best, turn } : null;
}

/** Where a port's label goes: beside its opening on the same face, else on the top along that edge; `face`: only there. Returns { face, at, turn, body } or null. */
export function portLabelSpot(P, comp, w, h, face = '') {
  const f = enclosureOf(P), F = caseFrame(P, f); if (!F) return null;
  const pt = partTypeOf(P.pcb, comp.name), dir = plugDir(P.pcb, comp, pt), b = comp.box, c = [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2];
  const board = boardOf(P.pcb), splitY = board ? board.box[3] : null;
  const two = F.arch === 'clamshell' || F.arch === 'snap';
  const shell = f.body || 'Shell', cap = f.capBody || 'Cap';
  const tries = [];
  if (dir !== '+y') {
    const halves = two ? ['lid', 'base'] : [null];
    for (const half of halves) tries.push({ face: dir, turn: 0, half, body: dir === '+x' && F.arch === 'sleeve' ? cap : half === 'lid' ? cap : shell });
  }
  // on the top, along the port's edge: the label's foot towards the port
  const topTurn = { '+z': 0, '-z': 180, '+x': 90, '-x': 270, '+y': 0 }[dir];
  tries.push({ face: '+y', turn: topTurn, half: null, body: topBody(f), top: true });
  for (const t of tries) {
    if (face && t.face !== face) continue;
    let want = c.slice();
    if (t.top) { // as near the edge as the top's flat part allows
      const ax = dir === '+z' || dir === '-z' ? 2 : 0, s = dir[0] === '+' ? 1 : -1;
      want[ax] = s > 0 ? 1e6 : -1e6; want[1] = F.yt;
    }
    const spot = findSpot(P, t.face, w, h, want, { turn: t.turn, half: t.half });
    if (spot) return { face: t.face, at: spot.at, turn: String(t.turn), body: t.body };
  }
  return null;
}

/** A place on the top for a label of w x h, as near the middle of the front half as the vents and holes allow. */
function faceSpot(P, face, w, h, want) {
  const f = enclosureOf(P), F = caseFrame(P, f); if (!F) return null;
  const two = F.arch === 'clamshell' || F.arch === 'snap';
  const halves = (face === '+z' || face === '-z' || face === '+x' || face === '-x') && two ? ['lid', 'base'] : [null];
  const mid = want || [(F.x0 + F.x1) / 2, (F.yb + F.yt) / 2, F.zc];
  for (const half of halves) {
    const s = findSpot(P, face, w, h, mid, { half });
    if (s) {
      const body = face === '+y' ? topBody(f) : face === '-y' ? (f.body || 'Shell') : face === '+x' && F.arch === 'sleeve' ? f.capBody || 'Cap' : half === 'lid' ? f.capBody || 'Cap' : f.body || 'Shell';
      return { face, at: s.at, turn: '0', body };
    }
  }
  return null;
}

// ───────────────────────── the ops
const nextName = (P, base) => { const taken = new Set(P.features.map((f) => f.name)); if (!taken.has(base)) return base; for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`; };
function needEnclosure(P, h) {
  const f = enclosureOf(P);
  if (!f) throw new Error('there is no enclosure yet, so import a board and design one round it first');
  if (h.featureLocked(P, f)) throw new Error(`the enclosure "${f.name}" is locked by the user — cannot change it. Tell the user it needs unlocking.`);
  return f;
}
function partOf(P, name) {
  const comps = (P.pcb && P.pcb.components) || [];
  const c = comps.find((x) => x.name === name) || comps.find((x) => String(x.name).toLowerCase() === String(name || '').toLowerCase());
  if (!c) throw new Error(`no part "${name}" in the pcb block (parts: ${comps.filter((x) => x.role !== 'board').map((x) => x.name).join(', ') || 'none'})`);
  if (!c.box) throw new Error(`"${c.name}" has no box`);
  return c;
}
/** Make sure the part is tagged as a library type of `kind`: tag it with op.type, or guess from its name and size. Returns log lines. */
function ensureKind(P, comp, kind, op, actor) {
  const log = [];
  let pt = partTypeOf(P.pcb, comp.name);
  if (op.type) { log.push(...setPartType(P, { part: comp.name, type: op.type }, actor)); pt = partTypeOf(P.pcb, comp.name); }
  else if (!pt || pt.kind !== kind) {
    const g = guessType(comp, { kind });
    if (!g) {
      const have = libraryEntries().filter((e) => e.kind === kind).map((e) => e.label);
      if (!have.length) throw new Error(`no component library with ${an(kind)} type is installed: add the Component library package (Settings > Extensions)`);
      throw new Error(`"${comp.name}" has no type that says it is ${an(kind === 'led' ? 'LED' : kind)}. If it is one, say "${comp.name} is ${an(have[0])}", or pick its type under the part in Layers (${have.join(', ')})`);
    }
    log.push(...setPartType(P, { part: comp.name, type: g.id }, actor), `~ "${comp.name}": guessed it is ${an(g.label)} from its name and size`);
    pt = partTypeOf(P.pcb, comp.name);
  }
  if (!pt || pt.kind !== kind) throw new Error(`"${comp.name}" is ${an(pt ? pt.label : 'part with no type')}, not ${an(kind)}`);
  return { pt, log };
}
const numIn = (v, lo, hi, name, d) => { if (v == null || v === '') return d; const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} must be between ${lo} and ${hi}`); return n; };

/**
 * The E7 ops. h = { defaultFeature, normalizeFeatureFields, featureLocked, guardBody, actor }.
 *   add_button     { part, type?, d?, proud?, gap?, clearance?, flange?, flangeT? }   a floating cap over a tactile switch (tags the switch first if needed)
 *   add_light_pipe { part, type?, d?, fit?, gap?, collar?, collarW? }                 a light pipe over an LED
 *   add_text       { text, port? (+ face?) | part? | face?, at?, mode?, size?, depth?, stroke?, turn?, body? }   a label; port = beside a connector's opening
 *   set_part_type  { part, type }                                  what a part is (src/part-types.js)
 */
export function meaningOp(P, op, h) {
  const actor = h.actor || 'ai';
  if (op.op === 'set_part_type') return setPartType(P, op, actor);
  if (op.op === 'add_button' || op.op === 'add_light_pipe') {
    const f = needEnclosure(P, h), comp = partOf(P, op.part), btn = op.op === 'add_button';
    const type = btn ? 'button_cap' : 'light_pipe';
    if (P.features.some((x) => x.type === type && x.part === comp.name)) throw new Error(`"${comp.name}" already has a ${btn ? 'button cap' : 'light pipe'}: change that one, or remove it first`);
    const { pt, log } = ensureKind(P, comp, btn ? 'switch' : 'led', op, actor);
    const wall = topBody(f), body = nextName(P, `${btn ? 'Button' : 'Light pipe'} ${comp.name}`);
    h.guardBody(P, wall, 'cut'); h.guardBody(P, body, 'add');
    const q = pt.req, fields = { name: body, part: comp.name, body, wall };
    if (btn) {
      const gap = numIn(op.gap, 0.05, 1, 'gap', 0.2);
      Object.assign(fields, { d: String(numIn(op.d, 1.5, 15, 'd', Math.max(3, Math.round((q.plunger + 1.5) * 2) / 2))), gap: String(gap), clearance: String(numIn(op.clearance, 0.1, 1, 'clearance', 0.3)), proud: String(numIn(op.proud, 0, 5, 'proud', r2(gap + q.travel + 0.5))) });
      if (op.flange != null) fields.flange = String(numIn(op.flange, 0, 3, 'flange', 1.2));
      if (op.flangeT != null) fields.flangeT = String(numIn(op.flangeT, 0.3, 2, 'flangeT', 0.7));
    } else {
      Object.assign(fields, { d: String(numIn(op.d, 1, 10, 'd', q.pipe)) });
      for (const [k, lo, hi, def] of [['fit', 0.02, 0.5, 0.1], ['gap', 0.05, 3, 0.3], ['collar', 0, 2, 0.6], ['collarW', 0, 2, 1]]) if (op[k] != null) fields[k] = String(numIn(op[k], lo, hi, k, def));
    }
    const feat = h.defaultFeature(type, h.normalizeFeatureFields({ type, ...fields }));
    P.features.push(feat);
    log.push(`+ ${type} "${feat.name}": ${btn ? `${an(feat.d)} mm cap over ${comp.name}, ${feat.proud} mm proud (the switch travels ${q.travel} mm), through the ${wall}` : `${an(feat.d)} mm rod from ${comp.name} to the outer face of the ${wall}`}`);
    return log;
  }
  if (op.op === 'add_text') {
    const t = cleanText(op.text), mode = op.mode || 'engrave';
    if (!['engrave', 'emboss'].includes(mode)) throw new Error('mode must be engrave or emboss');
    const size = numIn(op.size, 1, 50, 'size', null), stroke = numIn(op.stroke, 0.2, 5, 'stroke', 0.6), depth = numIn(op.depth, 0.1, 5, 'depth', 0.5);
    let place = null, sz = size, what = '';
    if (op.port || op.part) {
      needEnclosure(P, h); const comp = partOf(P, op.port || op.part);
      for (const s of size ? [size] : [4, 3.5, 3]) { const e = textExtent(t, s, stroke); place = portLabelSpot(P, comp, e.w, e.h, op.port ? op.face : ''); if (place) { sz = s; break; } }
      if (!place) throw new Error(op.port && op.face ? `the label of ${comp.name} does not fit on that side: leave the side out, and it goes beside the opening or on the top` : `no flat room for a ${size || 3} mm label beside ${comp.name}'s opening or on the top along that edge: try a shorter label or a smaller size`);
      what = ` beside ${comp.name}`;
    } else {
      const face = op.face || '+y'; if (!FACES.includes(face)) throw new Error(`face must be one of ${FACES.join(', ')}`);
      if (Array.isArray(op.at)) {
        if (op.at.length !== 3 || !op.at.every((x) => Number.isFinite(+x))) throw new Error('at must be [x, y, z] in mm');
        place = { face, at: op.at.map(Number), turn: String(op.turn ?? '0'), body: op.body || null };
        sz = size || 4;
      } else {
        needEnclosure(P, h);
        for (const s of size ? [size] : [5, 4, 3]) { const e = textExtent(t, s, stroke); place = faceSpot(P, face, e.w, e.h); if (place) { sz = s; break; } }
        if (!place) throw new Error(`no flat room for the label on the ${face} face: try a shorter label, a smaller size or another face`);
      }
      if (!place.body) { const f = enclosureOf(P); place.body = f ? (face === '+y' ? topBody(f) : f.body || 'Shell') : 'Body'; }
    }
    const body = op.body || place.body;
    h.guardBody(P, body, mode === 'engrave' ? 'cut' : 'add');
    const gap = toolGap(P, 'text'); if (gap && gap.why) throw new Error('letters need exact curves, and a step in this design only works without them'); if (gap) P.settings.kernel = gap.fix;
    const name = nextName(P, `Text ${t}`);
    const feat = h.defaultFeature('text', h.normalizeFeatureFields({ type: 'text', name, text: t, body, mode, face: place.face, at: place.at.map(String), turn: String(op.turn ?? place.turn ?? '0'), size: String(sz), stroke: String(stroke), depth: String(depth) }));
    P.features.push(feat);
    return [`+ text "${name}": ${mode === 'engrave' ? 'engraved' : 'embossed'} "${t}", ${sz} mm tall, on the ${place.face} face of the ${body}${what}`, ...(gap ? ['~ changed to exact curves, which letters need'] : [])];
  }
  throw new Error(`unknown op "${op.op}"`);
}
export const MEANING_OPS = ['set_part_type', 'add_button', 'add_light_pipe', 'add_text'];

// E7: the op lines the model reads (systemPrompt in ai.js). The same ops the rules emit.
export function meaningPrompt() {
  return /* copy-audit:keep model prompt */ `PARTS WITH MEANING (E7): when project.part_library is present, a part can be tagged with a library entry, and the tag makes requirements the checks verify.
 {"op":"set_part_type","part":"J1","type":"usb-c"}   (type = an id from project.part_library (connectors, switches, LEDs, coin cells, LiPo pouches); the values are typical datasheet values, not a specific vendor's; null clears the tag. A tagged external connector's opening grows to pass the plug's overmould plus clearance, and the checks add "opening passes the plug" and "plug path clear for N mm"; an internal one (JST-PH) gets room for the plug and its wires; a LiPo pouch gets room to swell. Run design_enclosure after tagging a part that needs room (JST, LiPo) so the case makes it. Refused when the part is locked.)
 {"op":"add_button","part":"SW1"}   (a button cap through the top wall over a switch (for "add a button over SW1"): tags the part as a switch first (op.type or a guess from its size), sizes the cap from the switch's plunger and travel and makes it a separate printed body "Button SW1" held captive by a flange under the wall; optional d, clearance, gap, proud, flange, flangeT in mm. Works with every architecture (sleeve: the Shell's top; clamshell, snap and slide: the lid, "Cap"). The checks add "presses the switch through its travel" and "free in its hole and held captive".)
 {"op":"add_light_pipe","part":"LED1"}   (a light pipe rod from the LED to the outer face of the top wall, a separate body "Light pipe LED1" with a collar under the wall; optional d, fit, gap, collar, collarW in mm. The check is "from the LED to the outer face, free in its hole".)
 {"op":"add_text","text":"USB","port":"J1"}   (engraved or embossed text, single-stroke capitals, digits and - + . / : _ ' (at most 24 characters). port = label a connector's opening: placed beside it on the same side face, or on the top along that edge. Or face = "+y" (top) | "-y" (bottom) | "+x" (rear) | "-x" (front) | "+z" | "-z" for a free spot on that face, or at = [x,y,z] with face to place it exactly; part = put it over a part. mode engrave (default) | emboss; size (mm tall, at least 3), stroke (line width, at least 0.5 engraved, 0.6 embossed), depth (at least 0.4), turn 0|90|180|270. The checks add "prints" and "flat on the face with 0.6 mm of wall behind it"; Forge finds a spot clear of vents and openings or says none is free.)
Use these ops for "tag J1 as USB-C", "add a button over SW1", "light pipe for LED1", "label this port USB", "engrave ACME on the lid". Never add geometry yourself for them. Never invent library ids: use project.part_library; if it is absent, say the component library extension is not installed.`;
}
