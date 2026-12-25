// The planner for a request about the thing a person pointed at, with NO model. When a focus is set (a connector, a spot on the shell,
// a body), the words are read against that focus first, and become typed ops (set_port, set_part_clearance, add_feature,
// remove_feature, design_enclosure) that go through applyOps like everything else: validated, lock-checked, undoable.
//
//   planFocus(text, focus, project, ctx) -> { handled:false }                              not about the focus: the global planner may read it
//                                         | { handled:true, ops, say, nochange?, warn? }    ops may be empty: then `say` is the whole answer
//   focusActions(focus, project, ctx)    -> [{ label, text }]                               the one-tap chips for that focus
//
// ctx = { bodies: [{ name, bbox: { min, max } }] } (the built result), so a row of vents can stay inside the face it was put on.
// It never invents geometry it cannot name: a request it cannot do with rules says what it CAN do for that kind of focus, and a
// request that would change nothing says "Nothing changed: ...". Pure functions; Node-testable.
import { inMm } from './word-lengths.js';
import { fieldValue } from '../../packages/core/src/expr.js';
import { localPlan } from './local-prompt.js';
import { planMeaning } from './meaning-words.js'; // E7
import { portCutouts } from '../../packages/core/src/assembly-design.js';
import { openingsOf, nearestOpening, nearestOpenings, sizeNote, boxSize } from './focus-open.js';
import { PORT_PAD, PORT_PAD_MAX, PORT_SHIFT_MAX, PART_CLEARANCE_MAX, portOverride } from '../../packages/core/src/part-overrides.js';

const AXI = { x: 0, y: 1, z: 2 };
const r2 = (v) => Math.round(v * 100) / 100;
const S2 = (v) => String(r2(v));
const enc = (P) => (P.features || []).find((f) => f.type === 'enclosure');
const asmOf = (P) => Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly');
const wallOf = (P) => { const f = enc(P); return f ? fieldValue(P, f.wall, 1.6) : 1.6; };
const clrOf = (P) => { const f = enc(P); return f ? fieldValue(P, f.clearance, 0.3) : 0.3; };
const mmIn = (t) => { const m = t.match(/(\d+(?:\.\d+)?)\s*(?:mm|millimet\w+)\b/); return m ? parseFloat(m[1]) : null; };
const faceOf = (n) => { const a = n.map(Math.abs), i = a.indexOf(Math.max(...a)); return (n[i] >= 0 ? '+' : '-') + 'xyz'[i]; };
const flip = (d) => (d[0] === '+' ? '-' : '+') + d[1];

// ───────────────────────── plain words for the chip and the replies
const ACRONYMS = new Set(['USB', 'HDMI', 'GPIO', 'SOC', 'CPU', 'LED', 'PCB', 'SD', 'CSI', 'DSI', 'I2C', 'SPI', 'UART', 'RF', 'LCD', 'OLED', 'RJ45', 'HAT', 'IR', 'JST', 'MCU', 'RAM', 'DC', 'AC', 'TX', 'RX']);
/** "USB_DATA" -> "USB data", "GPIO_HEADER (footprint)" -> "GPIO header". */
export function plainPartName(raw) {
  const words = String(raw || '').replace(/\(.*?\)/g, ' ').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return words.map((w, i) => {
    if (/\d/.test(w) || (w !== w.toUpperCase() && w !== w.toLowerCase())) return w; // RP3A0, SoC: as written
    if (ACRONYMS.has(w.toUpperCase())) return w.toUpperCase();
    return i === 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase();
  }).join(' ') || 'part';
}
// the names of the view buttons (viewnav.js VIEW_DIRS): the Top view looks from +z, Front from -y, Left from -x
const FACE_WORD = { '+z': 'top', '-z': 'bottom', '-y': 'front', '+y': 'back', '-x': 'left', '+x': 'right' };
export const faceWord = (face) => FACE_WORD[face] || face;

// ───────────────────────── what a focus is
const safe = (s, i) => (String(s || '').replace(/[^\w -]+/g, '').trim().slice(0, 64) || `part ${i}`);
const TAGGED = ['board', 'component', 'keepout'];
/** The pcb component of a focused imported part (null when the part is not tagged as board, component or keep-out). */
export function componentFor(project, f) {
  if (!f || f.kind !== 'part') return null;
  const a = project.assets && project.assets[f.asset], p = a && a.parts && a.parts[f.i];
  if (!p || !TAGGED.includes(p.tag)) return null;
  const mine = ((project.pcb && project.pcb.components) || []).filter((c) => c.source === f.asset);
  const byIdx = mine.find((x) => x.part === f.i); if (byIdx) return byIdx; // the component records the part it came from (pcb-tags.js)
  let j = 0; for (let k = 0; k < f.i; k++) if (TAGGED.includes(a.parts[k].tag)) j++;
  const base = (n) => String(n).replace(/ \d+$/, '');
  const c = mine[j];
  if (c && base(c.name) === safe(p.name, p.i)) return c;
  return mine.find((x) => base(x.name) === safe(p.name, p.i)) || null;
}
/** The opening a part has through the wall: { dir:'+z', box } from the rules, whatever has been overridden. null when it has none. */
export function openingOf(project, comp) {
  if (!comp || !enc(project)) return null;
  const bare = JSON.parse(JSON.stringify(project.pcb || {})); delete bare.portOverrides;
  const r = portCutouts(bare, wallOf(project), clrOf(project));
  const i = r.names.indexOf(comp.name);
  return i < 0 ? null : { dir: r.dirs[comp.name], box: r.cutouts[i].box };
}
/** The opening as it is now (overrides applied): { box, removed }. */
function openingNow(project, comp) {
  const r = portCutouts(project.pcb || {}, wallOf(project), clrOf(project));
  const i = r.names.indexOf(comp.name);
  return { box: i < 0 ? null : r.cutouts[i].box, removed: r.removed.includes(comp.name) };
}
/** The label of a focus in plain words, for the chip. */
export function plainLabel(project, f) {
  if (!f) return '';
  if (f.label) return f.label;
  if (f.kind === 'point') return `${f.body}, ${faceWord(f.face)} face`;
  if (f.kind === 'part') { const c = componentFor(project, f), o = c && openingOf(project, c); return plainPartName(f.name) + (o ? ' connector' : ''); }
  if (f.kind === 'body') return `body ${f.name}`;
  if (f.kind === 'feature') return `step ${f.name}`;
  return '';
}

// ───────────────────────── words
const GROW = /\b(bigger|larger|wider|taller|enlarge\w*|grow|widen\w*|expand|increase|open (?:it|this) up|more)\b/;
const SHRINK = /\b(smaller|tighter|narrower|shorter|shrink\w*|reduce|decrease|less|snugger|tighten)\b/;
const OPENING = /\b(opening|openings|port|cut-?outs?|aperture|hole|gap|slot)\b/;
const ROOM = /\b(room|clearance|space|spacing|breathing|gap|fit)\b/;
const DEIXIS = /\b(this|here|it|that|these|those|the (?:opening|connector|port|plug|socket|part|vent|vents|hole|boss|rib|face|wall|spot))\b/;
const FOCUS_NOUN = /\b(opening|port|connector|plug|socket|cut-?out|vents?|slots?|holes?|boss|standoff|post|pillar|rib|ribs|clearance|room|thicker|thicken|thick|reinforce\w*|stiffer|stronger)\b/;
const OPEN_NOUN = /\b(openings?|ports?|cut-?outs?|apertures?|connectors?|sockets?|plugs?)\b|\bhole in the wall\b/;
const VENTY = /\bvent|\bgrille|\bventilat|\bair ?holes?\b/;
const ROUND = /\b(round\w*|fillet\w*|chamfer\w*|bevel\w*|smooth\w*)\b/;
const CORNER = /\b(corners?|edges?)\b/;
const TEXTY = /\b(text|label|lettering|engrav\w*|emboss\w*|logo|write|name ?plate)\b/;
const GLOBAL_SUBJECT = /\b(enclosure|case|housing|everything|whole|overall|entire|all (?:the )?(?:parts|walls|openings))\b/;
const DIRS = [['up', /\b(up|upward|upwards|higher|raise)\b/], ['down', /\b(down|downward|downwards|lower|drop)\b/], ['left', /\bleft\b/], ['right', /\bright\b/]];

export const DESIGN_ONE = { label: 'Design one', text: 'design an enclosure' };
/** A board is imported but no enclosure has been designed yet: nothing about a case (opening, room, vents over a part) can be done. */
export const noEnclosure = (P) => !!asmOf(P) && !enc(P);
const VENT_ROW = /^Vents/;
/** The vent rows (slot features named Vents...) of a body, optionally only those near a point. */
export function ventRows(project, body, pt) {
  return (project.features || []).filter((x) => x.type === 'slot' && x.body === body && VENT_ROW.test(x.name || '') && (!pt || nearFeature(x, pt)));
}

/** The one-line help for a focus: what can be done with it, with example phrases. Never blames a missing model for a thing rules can read. */
export function helpFor(project, f, label, opt = {}) {
  const who = label || plainLabel(project, f), who2 = `Pointing at ${who}: `;
  const lead = who2 + (opt.lead || 'Nothing changed. Rules cannot read that request.');
  if (f.kind === 'part') {
    const c = componentFor(project, f), o = c && openingOf(project, c);
    const own = 'move, hide, delete or rename it (for example "hide it")';
    if (noEnclosure(project)) return `${who2}Design an enclosure first. Tap "Design one", or ${own}.`;
    if (!c) return `${lead} This part is not tagged as a board or component. Tag it in Layers for room, an opening and vents. I can ${own}.`;
    if (o) return `${lead} Try "bigger opening", "smaller opening", "move the opening up 1 mm", "remove the opening", "more room around this", "less room" or "add vents over it". I can also ${own}.`;
    return `${lead} This part has no opening. Try "more room around this", "less room" or "add vents over it". I can also ${own}.`;
  }
  if (f.kind === 'point') return `${lead} Try "add vents here", "make these vents bigger", "add a hole here", "add a boss here", "add a rib here", "add a label recess here", "thicker here" or "remove this vent". Near a connector opening: "make this opening bigger".`;
  if (f.kind === 'body') {
    if (noEnclosure(project)) return `${who2}Design an enclosure first. Tap "Design one", or tap a spot and say "add a hole here".`;
    return `${lead} Try "thicker walls", "thinner walls", "more room inside", "less room inside" or "make the vents bigger". For vents, holes or a boss, tap a spot first. For the whole case, say "make the enclosure looser".`;
  }
  return `${lead} Editing one step by words needs an AI model (Settings). Or change its fields in the inspector.`;
}

/** The one-tap chips for a focus. Each text goes through planFocus, the same as typed words. */
export function focusActions(f, project, ctx = {}) {
  if (!f) return [];
  const A = (label, text) => ({ label, text });
  if (f.kind === 'part') {
    const c = componentFor(project, f), out = [], hasEnc = !!enc(project);
    if (noEnclosure(project)) out.push(A(DESIGN_ONE.label, DESIGN_ONE.text));
    const o = c && hasEnc && openingOf(project, c), now = o && openingNow(project, c);
    if (o && now.removed) out.push(A('restore opening', 'restore the opening'));
    else if (o) out.push(A('bigger opening', 'bigger opening'), A('smaller opening', 'smaller opening'), A('move up', 'move the opening up'), A('move down', 'move the opening down'), A('move left', 'move the opening left'), A('move right', 'move the opening right'), A('remove opening', 'remove the opening'));
    if (c && hasEnc) out.push(A('more room', 'more room around this'), A('less room', 'less room around this'), A('add vents over it', 'add vents over this part'));
    if (!o) out.push(A('move part up', 'move this part up 1 mm'), A('move part down', 'move this part down 1 mm'));
    out.push(A('hide', 'hide this part'), A('delete part', 'delete this part'));
    return out;
  }
  if (f.kind === 'point') {
    const out = [A('add vents here', 'add vents here'), A('add a hole here', 'add a hole here'), A('add a boss here', 'add a boss here'), A('thicker here', 'thicker here'), A('add a rib here', 'add a rib here')];
    if (ventRows(project, f.body, f.point).length) out.unshift(A('bigger vents', 'make these vents bigger'), A('smaller vents', 'make these vents smaller'), A('more vents', 'add 2 more vents'));
    if (removable(project, f).length) out.push(A('remove this', 'remove this'));
    return out;
  }
  if (f.kind === 'body' && enc(project) && (f.name === (enc(project).body || 'Shell') || f.name === (enc(project).capBody || 'Cap'))) {
    const out = [A('thicker walls', 'thicker walls'), A('thinner walls', 'thinner walls'), A('more room inside', 'more room inside'), A('less room inside', 'less room inside')];
    if (ventRows(project, f.name).length) out.push(A('bigger vents', 'make the vents bigger'), A('smaller vents', 'make the vents smaller'));
    return out;
  }
  if (f.kind === 'body' && noEnclosure(project)) return [A(DESIGN_ONE.label, DESIGN_ONE.text)];
  return [];
}
const help = (project, f, ctx, label, opt) => plan([], helpFor(project, f, label, opt), { help: true, choices: focusActions(f, project, ctx) });

// ───────────────────────── features this planner adds, and finding them again
const NAMES = { vents: 'Vents here', hole: 'Hole here', boss: 'Boss here', pad: 'Thicker here', rib: 'Rib here', label: 'Label here' };
const NAME_RE = /^(Vents|Hole|Boss|Thicker|Rib|Label) here|^(Hole|Rect hole|Slot|Counterbore|Countersink|Boss|Rib|Vents|Label recess)( \d+)?$/; // this planner's names and the Feature tool's
const num = (s) => { const n = Number(s); return Number.isFinite(n) ? n : null; };
/** Where a feature of this planner (or an auto vent row) sits: the points it covers, as [x,y,z] lists, and a reach in mm. */
function footprint(f) {
  const p = (f.pos || []).map(num); if (p.length !== 3 || p.some((v) => v == null)) return null;
  const pts = [p];
  if (f.pat === 'linear') { const d = (f.patD || []).map(num), n = Math.max(1, Math.round(num(f.patN) || 1)); if (d.length === 3 && d.every((v) => v != null)) for (let i = 1; i < n; i++) pts.push(p.map((v, k) => v + d[k] * i)); }
  const reach = f.type === 'slot_hole' ? (num(f.length) || 10) / 2 : f.type === 'rect_hole' ? Math.max(num(f.w) || 6, num(f.h) || 3) / 2 : f.type === 'slot' ? (num(f.length) || 10) / 2 : f.type === 'hole' || f.type === 'standoff' ? (num(f.d) || 4) / 2 : f.type === 'box' ? Math.max(...(f.size || []).map(num).filter((v) => v != null), 4) / 2 : 4;
  return { pts, reach };
}
function nearFeature(x, pt) {
  const fp = footprint(x); if (!fp) return false;
  return fp.pts.some((p) => Math.hypot(p[0] - pt[0], p[1] - pt[1], p[2] - pt[2]) <= fp.reach + 2.5);
}
/** Vents (slot rows), holes and bosses of the focused body near the point, including the auto vents of design_enclosure. */
function removable(project, f) {
  return project.features.filter((x) => x.body === f.body && ['slot', 'hole', 'rect_hole', 'slot_hole', 'standoff', 'box'].includes(x.type) && (NAME_RE.test(x.name || '') || /^Vents/.test(x.name || '')) && nearFeature(x, f.point));
}


// ───────────────────────── holes: round, rectangular, slot (src/hole-types.js). "add a rectangular hole here 6 by 3", "make the hole 4 mm", "make it a slot".
const BY = /(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:by|x|×)\s*(\d+(?:\.\d+)?)/;
const RECTW = /\b(rect(?:angular|angle)?|square|oblong)\b/;
const HKIND = { hole: 'a round hole', rect_hole: 'a rectangular hole', slot_hole: 'a slot' };
function holeWords(t, amt, near, f, project) {
  const at = (outward) => { const p = [...f.point], i = AXI[f.face[1]]; p[i] += (f.face[0] === '+' ? 1 : -1) * outward; return p.map(S2); };
  const fam = near.filter((x) => ['hole', 'rect_hole', 'slot_hole'].includes(x.type)), by = t.match(BY);
  const wantsKind = RECTW.test(t) && /\bholes?\b/.test(t) ? 'rect_hole' : /\bslot\b/.test(t) && !/\bslots\b|\bvent/.test(t) ? 'slot_hole' : /\b(round|circular)\b/.test(t) ? 'hole' : null;
  const change = /\b(make|turn|change|convert|set|resize)\b/.test(t);
  if (fam.length && change && /\b(holes?|slots?|rect\w*|round|square|oblong)\b/.test(t) && (by || amt != null || wantsKind)) {
    const x = (wantsKind && fam.find((y) => y.type === wantsKind)) || fam[0];
    const ops = [];
    let type = x.type; const set = {};
    if (wantsKind && wantsKind !== x.type && !(by && x.type === wantsKind)) { type = wantsKind; ops.push({ op: 'retype_feature', id: x.id, type }); }
    else if (by && x.type === 'hole') { type = 'rect_hole'; ops.push({ op: 'retype_feature', id: x.id, type }); }
    if (by) { if (type === 'slot_hole') { set.length = by[1]; set.width = by[2]; } else if (type === 'rect_hole') { set.w = by[1]; set.h = by[2]; } else set.d = by[2] < by[1] ? by[2] : by[1]; }
    else if (amt != null) { if (type === 'hole') set.d = String(amt); else if (type === 'rect_hole') set.w = String(amt); else set.length = String(amt); }
    if (!ops.length && !Object.keys(set).length) return null;
    for (const k of Object.keys(set)) set[k] = String(set[k]);
    if (Object.keys(set).length) ops.push({ op: 'update_feature', id: x.id, set });
    const size = Object.entries(set).map(([k, v]) => `${k} ${v}`).join(', ');
    return plan(ops, `${ops[0].op === 'retype_feature' ? `Made it ${HKIND[type]}${size ? ': ' : '.'}` : 'Resized: '}${size}${size ? ' mm.' : ''}`);
  }
  if (!change && /\b(add|put|cut|drill|make)\b/.test(t) && wantsKind && wantsKind !== 'hole' && (wantsKind === 'rect_hole' || /\ba slot\b/.test(t))) {
    const dep = S2(wallOf(project) + 0.8), spec = { name: wantsKind === 'rect_hole' ? 'Rect hole' : 'Slot', body: f.body, op: 'cut', depth: dep, dir: flip(f.face), pos: at(0.2) };
    if (wantsKind === 'rect_hole') { spec.type = 'rect_hole'; spec.w = by ? by[1] : '6'; spec.h = by ? by[2] : '3'; } else { spec.type = 'slot_hole'; spec.length = by ? by[1] : '10'; spec.width = by ? by[2] : '3'; }
    return plan([{ op: 'add_feature', feature: spec }], `Added ${HKIND[wantsKind]} on the ${faceWord(f.face)} of ${f.body}, ${wantsKind === 'rect_hole' ? `${spec.w} by ${spec.h}` : `${spec.length} by ${spec.width}`} mm.`);
  }
  return null;
}

// ───────────────────────── geometry of a row of vents, found by search so the rotation matches the kernels' (X, then Y, then Z) convention
const rot1 = (v, a, deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), [x, y, z] = v; return a === 0 ? [x, y * c - z * s, y * s + z * c] : a === 1 ? [x * c + z * s, y, -x * s + z * c] : [x * c - y * s, x * s + y * c, z]; };
const rotXYZ = (v, d) => rot1(rot1(rot1(v, 0, d[0]), 1, d[1]), 2, d[2]);
const unit = (a) => { const v = [0, 0, 0]; v[AXI[a]] = 1; return v; };
const same = (u, a) => { const w = unit(a); return Math.abs(Math.abs(u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) - 1) < 1e-6; };
/** Rotation (degrees about x, y, z) that puts a slot's extrusion (local z) along `axis` and its long side (local x) along `longAxis`. */
export function slotRotation(axis, longAxis) {
  const A = [0, 90, -90, 180];
  for (const rx of A) for (const ry of A) for (const rz of A) { const d = [rx, ry, rz]; if (same(rotXYZ([0, 0, 1], d), axis) && same(rotXYZ([1, 0, 0], d), longAxis)) return d; }
  throw new Error('no rotation for the slot');
}
const TANGENTS = { y: ['z', 'x'], z: ['y', 'x'], x: ['y', 'z'] }; // [the long side of a vent, the way the row runs]
const bodyBox = (ctx, name) => { const b = ((ctx && ctx.bodies) || []).find((x) => x.name === name); return b ? b.bbox : null; };

function plan(ops, say, extra = {}) { return { handled: true, ops, say, ...extra }; }
const nothing = (why) => ({ handled: true, ops: [], say: `Nothing changed: ${why}`, nochange: true });

/** The part focus of a pcb component (the reverse of componentFor), or null. */
export function partFocusOfComp(project, comp) {
  for (const [asset, a] of Object.entries(project.assets || {})) {
    if (!a || a.kind !== 'assembly') continue;
    for (let i = 0; i < a.parts.length; i++) {
      const f = { kind: 'part', asset, i, name: a.parts[i].name, tag: a.parts[i].tag }, c = componentFor(project, f);
      if (c && c.name === comp.name) { f.label = plainLabel(project, f); return f; }
    }
  }
  return null;
}
const compNamed = (P, name) => ((P.pcb && P.pcb.components) || []).find((c) => c.name === name) || null;

/**
 * "Make this opening bigger" with a spot or the whole case as the focus: resolve it to the opening nearest the spot (or the only
 * opening there is), run the part planner on it, and say which one was chosen and its size before and after.
 */
function viaOpening(t, f, project, ctx, near = 8) {
  const os = openingsOf(project), label = plainLabel(project, f);
  if (noEnclosure(project)) return help(project, f, ctx, label);
  if (!os.length) return nothing('this case has no connector openings (none of the parts reaches an edge of the board).');
  let o = null;
  if (f.kind === 'point') {
    const cand = nearestOpenings(project, f.point, f.face, near); o = cand[0] || null;
    const two = cand[1];
    if (o && two && two.dist - o.dist <= 2.5 && !(o.dist === 0 && two.dist > 0)) { // the spot is between two openings: ask, never pick one quietly
      const mk = (x) => { const c = compNamed(project, x.name), pf = c && partFocusOfComp(project, c); return pf ? { label: `${plainPartName(x.name)} opening`, text: t, focus: pf } : null; };
      const ch = [mk(o), mk(two)].filter(Boolean);
      if (ch.length === 2) return plan([], `Two openings are near ${label}. Which one? ${plainPartName(o.name)} (${sz(o)} mm, ${o.dist} mm away) or ${plainPartName(two.name)} (${sz(two)} mm, ${two.dist} mm away). Nothing changed yet.`, { nochange: true, choices: ch });
    }
    if (!o) return plan([], `No connector opening within ${near} mm of where you pointed on ${label}, so nothing changed. Tap the opening itself, or a spot right next to it (Pick), or the connector's row in Layers, then ask again. The openings are: ${os.map((x) => plainPartName(x.name)).join(', ')}.`, { nochange: true });
  } else if (os.length === 1) o = os[0];
  else return plan([], `${label} has ${os.length} openings (${os.map((x) => plainPartName(x.name)).join(', ')}) and I cannot tell which one "this" is, so nothing changed and the whole case was not touched. Tap the opening you mean (Pick), or a spot right next to it, or its row in Layers; then say "make this opening bigger".`, { nochange: true });
  const comp = compNamed(project, o.name), pf = comp && partFocusOfComp(project, comp);
  if (!pf) return nothing(`I could not find the part behind that opening (${o.name}).`);
  const r = planPart(t, pf, project, ctx), pn = plainPartName(o.name);
  const lead = f.kind === 'point' ? `Nearest opening to where you pointed: ${pn} connector, ${sz(o)} mm, ${o.dist} mm away${o.dist === 0 ? ' (you pointed right at it)' : ''}. ` : `The only opening in ${label}: ${pn} connector, ${sz(o)} mm. `;
  return { ...r, say: lead + r.say, opening: o.name };
}
const sz = (o) => `${o.size[0]} x ${o.size[1]}`;

/** Requests the rules cannot do, answered specifically (never the generic "can't read that"). null when the words are not one of these. */
function topicReply(t, f, project) {
  const lead = `Pointing at ${plainLabel(project, f)}: `;
  if (ROUND.test(t) && CORNER.test(t)) return plan([], `${lead}Nothing changed: no "round one corner" op yet. A Box step has a corner radius; select it and raise it.`, { nochange: true });
  if (/\bheat ?sinks?\b|\bfins?\b/.test(t)) return plan([], `${lead}Nothing changed: a heatsink is a part you import or model. Try "add vents here" or "more room around this".`, { nochange: true });
  return null;
}

/** Replace the earlier feature of this planner at the same spot (same kind), instead of stacking a copy; nothing when it already is that. */
function onceHere(project, f, feat, say) {
  const old = removable(project, f).filter((x) => x.type === feat.type && NAME_RE.test(x.name || '') && String(x.name).split(' (')[0] === feat.name.split(' (')[0]);
  const same = (x) => Object.entries(feat).every(([k, v]) => (Array.isArray(v) ? v.map(String).join() === (x[k] || []).map(String).join() : String(v) === String(x[k])));
  if (old.some(same)) return nothing(`${feat.name.split(' (')[0].toLowerCase()} is already there, exactly like that. Ask for a different size (for example "by 3 mm").`);
  const ops = [...old.map((x) => ({ op: 'remove_feature', id: x.id })), { op: 'add_feature', feature: feat }];
  return plan(ops, old.length ? `${say} (It replaces the earlier "${old[0].name}" at this spot, so nothing is stacked.)` : say);
}

/**
 * Fit a patch of `long` x `row` mm (the long side along the face's first tangent, see TANGENTS) around a point of a face, `margin` mm clear of
 * every edge of the body. The patch shrinks to the face and its centre is nudged inward by at most `slide` mm; null when it cannot fit.
 */
function fitOnFace(bb, pt, face, long, row, { margin = 4, slide = 4, minLong = 6, minRow = 1.2 } = {}) {
  const [longA, rowA] = TANGENTS[face[1]], li = AXI[longA], ri = AXI[rowA], c = [...pt];
  let L = long, W = row, moved = 0;
  if (bb) {
    L = Math.min(L, bb.max[li] - bb.min[li] - 2 * margin); W = Math.min(W, bb.max[ri] - bb.min[ri] - 2 * margin);
    if (L < minLong || W < minRow) return null;
    for (const [k, half] of [[li, L / 2], [ri, W / 2]]) { const v = Math.min(bb.max[k] - margin - half, Math.max(bb.min[k] + margin + half, c[k])); moved = Math.max(moved, Math.abs(v - c[k])); c[k] = v; }
    if (moved > slide) return null;
  }
  return { c, L, W, moved, li, ri };
}
const tooClose = (what, label) => nothing(`there is no room for ${what} there. ${label} is too close to the edge; pick a spot further in.`);
const dedupe = (project, f, r) => (r.ops && r.ops.length === 1 && r.ops[0].op === 'add_feature' ? { ...onceHere(project, f, r.ops[0].feature, r.say), ...(r.warn ? { warn: r.warn } : {}) } : r);
const nearWhere = (moved) => (moved > 0.05 ? 'near' : 'on');

/** Vents centred on a point of a face. `pt` = [x,y,z], `face` = '+y' etc. `slide` = how far (mm) the row may be nudged inward to keep clear of an edge. */
function ventsAt(project, ctx, body, pt, face, count, label, slide = 4) {
  const a = face[1], s = face[0] === '+' ? 1 : -1, wall = wallOf(project), bb = bodyBox(ctx, body), width = 2.4, pitch = 4.6, margin = 3;
  const [longA, rowA] = TANGENTS[a], ai = AXI[a];
  let n = Math.max(1, Math.min(12, count));
  if (bb) n = Math.min(n, Math.max(0, Math.floor((bb.max[AXI[rowA]] - bb.min[AXI[rowA]] - 2 * margin - width) / pitch) + 1));
  const fit = n >= 1 && fitOnFace(bb, pt, face, 16, pitch * (n - 1) + width, { margin, slide, minLong: 6, minRow: width });
  if (!fit) return tooClose('vents', label);
  const { c, L, moved, ri } = fit;
  const pos = [...c]; pos[ai] = pt[ai] - s * wall / 2; pos[ri] = c[ri] - pitch * (n - 1) / 2;
  const d = [0, 0, 0]; d[ri] = pitch;
  const op = { op: 'add_feature', feature: { type: 'slot', name: `${NAMES.vents} (${faceWord(face)})`, body, op: 'cut', length: S2(L), width: String(width), h: S2(wall * 4), anchor: 'center', pos: pos.map(S2), rot: slotRotation(a, longA).map(String), pat: n > 1 ? 'linear' : 'none', patN: String(n), patD: d.map(S2) } };
  const area = Math.round(n * ((L - width) * width + Math.PI * (width / 2) ** 2));
  const fewer = n < count ? ` (fewer than the ${count} asked: narrow face)` : '', nudged = moved > 0.05 ? ` Nudged ${S2(moved)} mm inward, ${margin} mm clear of the edge.` : '';
  return plan([op], `Added ${n} vent slot${n > 1 ? 's' : ''} on the ${faceWord(face)} of ${body}. Each ${S2(L)} x ${width} mm, ${pitch} mm apart, about ${area} mm² open. Centred ${nearWhere(moved)} your spot${fewer}.${nudged}`);
}

// ───────────────────────── resizing and counting the vents that are already there (never a second set)
const DIM_WORDS = /\b(longer|shorter|wider|narrower|taller)\b/;
/** 'resize' | 'count' | null: is this a request to change existing vents (bigger, wider, more) rather than to add a set? */
function ventIntent(t) {
  if (!(VENTY.test(t) || /\bslots?\b/.test(t))) return null;
  if (/\b(fewer|less|more|extra|another|additional)\s+(?:\d+\s+)?(?:vents?|slots?)\b/.test(t) || /\b\d+\s+(?:more|fewer|extra)\s+(?:vents?|slots?)\b/.test(t)) return 'count';
  if (GROW.test(t) || SHRINK.test(t) || DIM_WORDS.test(t)) return 'resize';
  return null;
}
const ventArea = (L, W, n) => Math.round(n * ((L - W) * W + Math.PI * (W / 2) ** 2));
const pitchOf = (x) => { const d = (x.patD || []).map(num); return d.length === 3 && d.every((v) => v != null) ? Math.hypot(...d) : 0; };
const noVents = (what, label) => plan([], `Nothing changed: no vents on ${label} to ${what} yet. Say "add vents here" first.`, { nochange: true, choices: [{ label: 'add vents here', text: 'add vents here' }] });

/** "Make these vents bigger / wider / smaller" on the rows given: update_feature on each, clamped so slots keep 1.2 mm of wall between them and stay on the face. */
function resizeVents(t, rows, project, ctx, label) {
  const amt = mmIn(t), grow = GROW.test(t) || /\blonger\b/.test(t), shrink = SHRINK.test(t) && !/\bless\b/.test(t) || /\b(smaller|narrower|shorter|shrink\w*)\b/.test(t);
  if (grow && shrink) return nothing('bigger or smaller? Say one of them.');
  const sign = shrink ? -1 : 1, onlyW = /\b(wider|narrower)\b/.test(t), onlyL = /\b(longer|shorter|taller)\b/.test(t) && !onlyW;
  const dW = onlyL ? 0 : sign * (amt != null ? amt : 0.6), dL = onlyW ? 0 : sign * (amt != null ? amt : 2);
  const ops = [], lines = [], capped = [];
  for (const x of rows) {
    const L0 = num(x.length) ?? 10, W0 = num(x.width) ?? 2.4, n = Math.max(1, Math.round(num(x.patN) || 1)), pitch = n > 1 ? pitchOf(x) : 0;
    const Wmax = pitch ? pitch - 1.2 : 12; let Lmax = 60;
    const bb = bodyBox(ctx, x.body);
    if (bb) { const v = rotXYZ([1, 0, 0], (x.rot || [0, 0, 0]).map((q) => num(q) || 0)), k = v.map(Math.abs).indexOf(Math.max(...v.map(Math.abs))); Lmax = Math.max(L0, bb.max[k] - bb.min[k] - 6); }
    const W1 = r2(Math.max(1.2, Math.min(Math.max(W0, Wmax), r2(W0 + dW)))), L1 = r2(Math.max(Math.min(6, L0), Math.min(Math.max(L0, Lmax), r2(L0 + dL))));
    if (r2(W0 + dW) !== W1 && dW > 0) capped.push(`slots ${S2(pitch)} mm apart stop at ${S2(W1)} mm wide, keeping 1.2 mm of wall`);
    if (r2(L0 + dL) !== L1 && dL > 0) capped.push(`${S2(L1)} mm is as long as fits the face with a 3 mm margin`);
    if (r2(W1) === r2(W0) && r2(L1) === r2(L0)) continue;
    ops.push({ op: 'update_feature', id: x.id, set: { length: S2(L1), width: S2(W1) } });
    lines.push(`"${x.name}" (${n} slot${n > 1 ? 's' : ''}): ${S2(L0)} x ${S2(W0)} -> ${S2(L1)} x ${S2(W1)} mm each, about ${ventArea(L0, W0, n)} -> ${ventArea(L1, W1, n)} mm² open`);
  }
  if (!ops.length) return nothing(`the vents on ${label} cannot go ${sign > 0 ? 'bigger' : 'smaller'}${capped.length ? ` (${[...new Set(capped)].join('; ')})` : sign < 0 ? ' (smallest: 1.2 x 6 mm)' : ''}.`);
  return plan(ops, `Resized the vents that are there instead of adding more: ${lines.join('; ')}.${capped.length ? ` Capped: ${[...new Set(capped)].join('; ')}.` : ''}`);
}
/** "Add 2 more vents" / "fewer vents": change the count of the row that is there, keeping it centred. */
function countVents(t, rows, project, ctx, label) {
  const m = t.match(/\b(\d+)\s+(?:more|fewer|extra)\b/) || t.match(/\b(?:more|fewer|extra|another|additional)\s+(\d+)\b/), k = m ? +m[1] : 2, fewer = /\b(fewer|less)\b/.test(t);
  const ops = [], lines = [];
  for (const x of rows) {
    const n0 = Math.max(1, Math.round(num(x.patN) || 1)), d = (x.patD || []).map(num), pitch = pitchOf(x) || 4.6, W = num(x.width) ?? 2.4;
    const ax = d.length === 3 && pitchOf(x) ? d.map(Math.abs).indexOf(Math.max(...d.map(Math.abs))) : null;
    const bb = bodyBox(ctx, x.body); let max = 12;
    if (bb && ax != null) max = Math.min(12, Math.floor((bb.max[ax] - bb.min[ax] - 6 - W) / pitch) + 1);
    const n1 = Math.max(1, Math.min(Math.max(n0, max), n0 + (fewer ? -k : k)));
    if (n1 === n0) continue;
    const set = { patN: String(n1), pat: n1 > 1 ? 'linear' : 'none' };
    if (ax != null) { const pos = (x.pos || []).map(num); pos[ax] = r2(pos[ax] - d[ax] * (n1 - n0) / 2); set.pos = pos.map(S2); }
    ops.push({ op: 'update_feature', id: x.id, set }); lines.push(`"${x.name}": ${n0} -> ${n1} slots`);
  }
  if (!ops.length) return nothing(`the row of vents on ${label} ${fewer ? 'is already a single slot' : `is already as long as fits there (${12} slots, or the width of the face)`}.`);
  return plan(ops, `Changed the vents that are there instead of adding a second set: ${lines.join('; ')}, kept centred.`);
}
/** One entry point for the vent words against the rows near a point (or the whole case). */
function ventChange(kind, t, rows, project, ctx, label, what) {
  if (!rows.length) return noVents(kind === 'count' ? 'add to' : 'resize', what || label);
  return kind === 'count' ? countVents(t, rows, project, ctx, label) : resizeVents(t, rows, project, ctx, label);
}

// ───────────────────────── a part itself: hide, delete, rename, move (no case needed)
const PART_DIRS = [[/\b(up|upwards?|higher|raise)\b/, 'dy', 1, 'up'], [/\b(down|downwards?|lower)\b/, 'dy', -1, 'down'], [/\bleft\b/, 'dx', -1, 'left'], [/\bright\b/, 'dx', 1, 'right'], [/\b(forwards?|front|closer)\b/, 'dz', 1, 'forward'], [/\b(back|backwards?|rear|away|further)\b/, 'dz', -1, 'back']];
function partVerbs(t, raw, f, project, label, comp, open) {
  const a = project.assets && project.assets[f.asset]; if (!a || !a.parts[f.i]) return null;
  const base = { asset: f.asset, part: f.i }, nm = a.parts[f.i].name, partWord = /\b(part|component)\b/.test(t), own = partWord || !open;
  if (/\brename\b/.test(t)) {
    const m = /\brename\b.*?\b(?:to|as)\s+["“]?(.+?)["”]?\s*[.!]?$/i.exec(raw || t);
    if (!m) return plan([], `Pointing at ${label}: say the new name, for example "rename this to J1". Nothing changed.`, { nochange: true });
    return plan([{ op: 'rename_part', ...base, name: m[1].trim() }], `Renaming "${nm}" to "${m[1].trim()}".`);
  }
  if (/\b(unhide|show|reveal)\b/.test(t)) return plan([{ op: 'set_part_visible', ...base, visible: true }], `Showing "${nm}".`);
  if (/\bhide\b/.test(t)) return plan([{ op: 'set_part_visible', ...base, visible: false }], `Hiding "${nm}" (it is still in the assembly; say "show it" to bring it back).`);
  if (/\b(delete|remove|get rid of)\b/.test(t) && (/\bdelete\b/.test(t) || own) && !OPENING.test(t) && !ROOM.test(t) && !VENTY.test(t))
    return plan([{ op: 'delete_part', ...base }], `Deleting "${nm}" from the assembly (Undo brings it back).${comp ? ' The case is not redesigned by this: say "redesign the enclosure" if it should follow.' : ''}`);
  if (/\b(move|nudge|shift|slide|push)\b/.test(t) && own && !OPENING.test(t) && !ROOM.test(t)) {
    const d = PART_DIRS.find(([re]) => re.test(t)), amt = mmIn(t) ?? (t.match(/(-?\d+(?:\.\d+)?)/) || [])[1], step = amt != null ? Math.abs(+amt) : 1;
    if (!d) return plan([], `Which way should ${label} move? Tap a direction.`, { nochange: true, choices: ['up', 'down', 'left', 'right', 'forward', 'back'].map((w) => ({ label: w, text: `move this part ${w} ${S2(step)} mm` })) });
    return plan([{ op: 'move_part', ...base, [d[1]]: d[2] * step }], `Moving "${nm}" ${S2(step)} mm ${d[3]}. The case does not follow by itself: say "redesign the enclosure" if it should.`);
  }
  return null;
}
const pickChip = { label: 'Point at the case', pick: true };

// ───────────────────────── planners per kind of focus
function planPart(t, f, project, ctx, raw) {
  const r = planPartOwn(t, f, project, ctx, raw), comp = r.ops && r.ops.some((o) => o.op === 'set_port') && componentFor(project, f);
  const sn = comp ? sizeNote(project, r.ops, comp.name) : '';
  return sn ? { ...r, say: r.say + ' ' + sn } : r;
}
function planPartOwn(t, f, project, ctx, raw) {
  const tr = topicReply(t, f, project); if (tr) return tr;
  const label = plainLabel(project, f), comp = componentFor(project, f);
  const pv = partVerbs(t, raw, f, project, label, comp, comp && openingOf(project, comp)); if (pv) return pv;
  const pm = comp && planMeaning(raw || t, project, { part: comp.name }); // E7: "label this port USB", "add a button here", "tag this as USB-C"
  if (pm) return { handled: true, ops: pm.ops, say: pm.say, ...(pm.ops.length ? {} : { nochange: true }) };
  if (TEXTY.test(t)) return plan([], `Pointing at ${label}: nothing changed. Text and labels go on the case, not on a part. Tap a spot on the shell, then say "add a label recess here" for a blank pocket.`, { nochange: true, choices: [pickChip] });
  if (enc(project) && /\bwalls?\b/.test(t) && (GROW.test(t) || SHRINK.test(t) || /\b(thick\w*|thin\w*|stronger|sturdier)\b/.test(t))) {
    const ch = [...(comp ? [{ label: 'more room', text: 'more room around this' }] : []), { label: 'thicker walls (whole case)', text: 'thicker walls', focus: { kind: 'body', name: enc(project).body || 'Shell' } }, pickChip];
    return plan([], `Pointing at ${label}: nothing changed. A wall is one number for the whole case (${S2(wallOf(project))} mm now). Say "more room around this" for space, or "thicker walls" for the case. To thicken one spot, tap it and say "thicker here".`, { nochange: true, choices: ch });
  }
  if (noEnclosure(project) || !comp) return help(project, f, ctx, label);
  const open = openingOf(project, comp), now = open && openingNow(project, comp), ov = portOverride(project.pcb, comp.name) || {};
  const pad0 = Number.isFinite(+ov.pad) ? +ov.pad : PORT_PAD;
  const extra0 = Number((project.pcb.partClearance || {})[comp.name]) || 0;
  const noOpening = (what) => nothing(`${label} has no opening in the case${open ? '' : ' (it does not reach an edge of the board)'}, so there is nothing to ${what}. I can give it "more room around this" or "add vents over it".`);
  const amt = mmIn(t);

  // vents over this part (the top of the case above it); bigger / wider / more resizes the ones already there
  if (/\bvent|\bgrille|\bventilat|\bairflow holes?\b/.test(t)) {
    const [x0, x1, , , z0, z1] = comp.box, bodyName = (enc(project) && enc(project).body) || 'Shell', shell = bodyBox(ctx, bodyName);
    if (!shell) return nothing('the case is not built yet, so I cannot see where its top is. Wait for the build and ask again.');
    const pt = [(x0 + x1) / 2, shell.max[1], (z0 + z1) / 2], vi = ventIntent(t);
    if (vi) return ventChange(vi, t, ventRows(project, bodyName, pt), project, ctx, label, `the case over ${label}`);
    const n = (t.match(/\b(\d+)\s*(?:vents?|slots?)/) || [])[1];
    return dedupe(project, { body: bodyName, point: pt }, ventsAt(project, ctx, bodyName, pt, '+y', n ? +n : 5, `the ${faceWord('+y')} over ${label}`, 14));
  }
  // restore / remove the opening
  if (/\b(restore|put back|reopen|re-open|bring back|reset)\b/.test(t) && (OPENING.test(t) || /\bit\b|\bthis\b/.test(t))) {
    if (!open) return noOpening('restore');
    if (!now.removed && !ov.shift && ov.pad == null) return nothing(`the opening for ${label} is already the default size and place.`);
    return plan([{ op: 'set_port', part: comp.name, reset: true }], `Opening for ${label} put back to the default size and place.`);
  }
  if (/\b(remove|delete|close|seal|fill|block|get rid of)\b/.test(t) && (OPENING.test(t) || /\b(it|this)\b/.test(t)) && !ROOM.test(t)) {
    if (!open) return noOpening('close');
    if (now.removed) return nothing(`the opening for ${label} is already closed.`);
    return plan([{ op: 'set_port', part: comp.name, remove: true }], `Closed the opening for ${label}. The wall is solid there now; the connector cannot be reached from outside. Say "restore the opening" to bring it back.`);
  }
  // move the opening: no direction given, so ask which way (chips)
  if (/\b(move|shift|nudge|slide|push|offset)\b/.test(t) && !DIRS.some(([, re]) => re.test(t)) && (OPENING.test(t) || OPEN_NOUN.test(t) || /\b(it|this)\b/.test(t)) && !ROOM.test(t)) {
    if (!open) return noOpening('move');
    if (now.removed) return nothing(`the opening for ${label} is closed. Say "restore the opening" first.`);
    const st = amt != null ? amt : 1, ch = ['up', 'down', 'left', 'right'].map((d) => ({ label: d, text: `move the opening ${d} ${S2(st)} mm` }));
    return plan([], `Which way should the opening for ${label} move? Tap a direction (seen in the ${faceWord(open.dir)[0].toUpperCase() + faceWord(open.dir).slice(1)} view).`, { nochange: true, choices: ch });
  }
  // move the opening
  const dir = /\b(move|shift|nudge|slide|push|raise|lower|drop|offset)\b/.test(t) ? DIRS.find(([, re]) => re.test(t)) : null;
  if (dir) {
    if (!open) return noOpening('move');
    if (now.removed) return nothing(`the opening for ${label} is closed. Say "restore the opening" first.`);
    const step = amt != null ? amt : 1, n = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] }[open.dir];
    const upV = open.dir[1] === 'x' ? [0, 0, 1] : [0, 1, 0]; // up as the standard view of that side shows it: the Left view has z up, the Top and Bottom views have y up
    const right = [n[1] * upV[2] - n[2] * upV[1] || 0, n[2] * upV[0] - n[0] * upV[2] || 0, n[0] * upV[1] - n[1] * upV[0] || 0].map((q) => -q); // (-n) x up: to the right looking at the side from outside
    const v = dir[0] === 'up' ? upV : dir[0] === 'down' ? upV.map((q) => -q) : dir[0] === 'right' ? right : right.map((q) => -q);
    const cur = ov.shift || [0, 0, 0], next = cur.map((q, i) => r2(q + v[i] * step));
    if (next.some((q) => Math.abs(q) > PORT_SHIFT_MAX)) return nothing(`the opening is already ${PORT_SHIFT_MAX} mm from the connector, the furthest I allow.`);
    // does the moved opening still cover the connector? (the part does not move, only the hole)
    const b0 = open.box, [x0, x1, y0, y1, z0, z1] = comp.box, cb = [x0, x1, y0, y1, z0, z1], axis = AXI[open.dir[1]], miss = [];
    for (const k of [0, 1, 2]) if (k !== axis) { const lo = b0[k * 2] + next[k] - cb[k * 2], hi = cb[k * 2 + 1] - (b0[k * 2 + 1] + next[k]); if (lo > 0.05) miss.push([k, 'min', lo]); if (hi > 0.05) miss.push([k, 'max', hi]); }
    const word = ([k, side, mm]) => `${S2(mm)} mm on the ${upV[k] ? ((side === 'max') === (upV[k] > 0) ? 'upper' : 'lower') : ((side === 'max') === (right[k] > 0) ? 'right' : 'left')} side`;
    const warn = miss.length ? `The opening no longer covers it: short by ${miss.map(word).join(' and ')}. The connector did not move; ask for "bigger opening", or move it back.` : '';
    return plan([{ op: 'set_port', part: comp.name, shift: next }], `Moved the opening for ${label} ${S2(step)} mm ${dir[0]} (seen in the ${faceWord(open.dir)[0].toUpperCase() + faceWord(open.dir).slice(1)} view).`, { warn });
  }
  // room around the part
  if (ROOM.test(t) && !OPENING.test(t.replace(/\bgap\b/, ''))) {
    const less = SHRINK.test(t) && !GROW.test(t.replace(/\bmore\b/, '')), step = amt != null ? amt : 0.5;
    if (!(GROW.test(t) || SHRINK.test(t) || /\b(give|add|need|want|extra)\b/.test(t))) return help(project, f, ctx, label);
    const next = Math.max(0, Math.min(PART_CLEARANCE_MAX, r2(extra0 + (less ? -step : step))));
    if (next === extra0) return nothing(less ? `${label} has no extra room to take away (the case already uses its base clearance of ${S2(clrOf(project))} mm).` : `${label} already has the most extra room I allow (${PART_CLEARANCE_MAX} mm).`);
    return plan([{ op: 'set_part_clearance', part: comp.name, mm: next }], `Room around ${label}: ${S2(clrOf(project) + extra0)} -> ${S2(clrOf(project) + next)} mm all round. Case ${S2(clrOf(project))} mm plus ${S2(next)} mm for this part. The shell steps out to keep its wall.`);
  }
  // bigger / smaller opening
  const grow = GROW.test(t), shrink = SHRINK.test(t);
  if ((grow || shrink) && !(grow && shrink)) {
    if (!open) return noOpening(grow ? 'enlarge' : 'shrink');
    if (now.removed) return nothing(`the opening for ${label} is closed. Say "restore the opening" first.`);
    const step = amt != null ? amt : 0.5, next = Math.max(0, Math.min(PORT_PAD_MAX, r2(pad0 + (grow ? step : -step))));
    if (next === r2(pad0)) return nothing(grow ? `the opening for ${label} is at its largest (${PORT_PAD_MAX} mm bigger than the part).` : `the opening for ${label} is at its snuggest (${S2(pad0)} mm bigger than the part).`);
    const d = r2(Math.abs(next - pad0));
    return plan([{ op: 'set_port', part: comp.name, pad: next }], `${S2(d)} mm ${grow ? 'bigger' : 'smaller'} on each side: ${S2(d * 2)} mm ${grow ? 'wider' : 'narrower'} and ${S2(d * 2)} mm ${grow ? 'taller' : 'shorter'} in total. Opening for ${label}: ${S2(pad0)} -> ${S2(next)} mm larger than the part, on every side.`);
  }
  return help(project, f, ctx, label);
}

function planPoint(t, f, project, ctx) {
  const tr = topicReply(t, f, project); if (tr) return tr;
  if (OPEN_NOUN.test(t) && !VENTY.test(t)) return viaOpening(t, f, project, ctx); // "make this opening bigger": the opening nearest the spot, not a shell edit
  return dedupe(project, f, planPointOwn(t, f, project, ctx));
}
function planPointOwn(t, f, project, ctx) {
  const label = plainLabel(project, f), body = f.body, face = f.face, near = removable(project, f);
  const amt = mmIn(t), cnt = (t.match(/\b(\d+)\s*(?:vents?|slots?)\b/) || [])[1];
  const remove = /\b(remove|delete|get rid of|undo|take (?:it|this|them) (?:out|away|off))\b/.test(t);
  if (remove) {
    const want = /\bvents?\b|\bslots?\b/.test(t) ? near.filter((x) => x.type === 'slot') : /\bhole\b/.test(t) ? near.filter((x) => x.type === 'hole') : /\b(boss|standoff|post)\b/.test(t) ? near.filter((x) => x.type === 'standoff') : /\b(rib|pad|thick\w*)\b/.test(t) ? near.filter((x) => x.type === 'box') : near;
    if (!want.length) return nothing(`nothing added there to remove on ${label}. I can remove vents, holes, bosses, pads and ribs.`);
    const auto = want.some((x) => /^Vents( low)?$/.test(x.name) && !NAME_RE.test(x.name)) ? ' (the vents the enclosure design made come back if you redesign the enclosure)' : '';
    return plan(want.map((x) => ({ op: 'remove_feature', id: x.id })), `Removed ${want.map((x) => `"${x.name}"`).join(', ')}${auto}.`);
  }
  const vi = !/\b(hole|boss|standoff|post|rib|pad)\b/.test(t.replace(/\bair ?holes?\b/, '')) && ventIntent(t); // "make these vents bigger": the vents that are there, not another set
  if (vi) return ventChange(vi, t, ventRows(project, body, f.point), project, ctx, label, label);
  // make my own hole / boss bigger or smaller
  if ((GROW.test(t) || SHRINK.test(t)) && /\b(hole|boss|standoff|post)\b/.test(t)) {
    const x = near.find((y) => (/\bhole\b/.test(t) ? y.type === 'hole' : y.type === 'standoff'));
    if (!x && /\bhole\b/.test(t) && nearestOpening(project, f.point, f.face, 4)) return viaOpening(t, f, project, ctx, 4); // a hole in the wall that is a connector opening
    if (!x) return nothing(`there is no ${/\bhole\b/.test(t) ? 'hole' : 'boss'} of mine near where you pointed.`);
    const step = amt != null ? amt : 0.5, d0 = num(x.d) ?? 3, d1 = r2(Math.max(1, d0 + (GROW.test(t) ? step : -step)));
    if (d1 === d0) return nothing(`the ${x.type} is already ${d0} mm.`);
    return plan([{ op: 'update_feature', id: x.id, set: { d: String(d1) } }], `${x.type === 'hole' ? 'Hole' : 'Boss'} diameter ${d0} -> ${d1} mm.`);
  }
  const holey = holeWords(t, amt, near, f, project);
  if (holey) return holey;
  if (/\bvent|\bgrille|\bventilat|\bslots?\b|\bair ?holes?\b/.test(t)) return ventsAt(project, ctx, body, f.point, face, cnt ? +cnt : 5, label);
  const ai = AXI[face[1]], s = face[0] === '+' ? 1 : -1, wall = wallOf(project), bb = bodyBox(ctx, body);
  const at = (outward) => { const p = [...f.point]; p[ai] = f.point[ai] + s * outward; return p.map(S2); };
  const bossy = /\b(boss|bosses|standoffs?|posts?|pillars?)\b/.test(t) || (/\bmount\b/.test(t) && !/\bhole\b/.test(t));
  if (TEXTY.test(t) && !bossy) {
    const fit = fitOnFace(bb, f.point, face, 20, 8, { margin: 3, slide: 4, minLong: 8, minRow: 4 }), dep = Math.min(0.6, wall / 2);
    if (!fit) return tooClose('a label recess', label);
    const size = [0, 0, 0]; size[ai] = dep + 0.4; size[fit.li] = fit.L; size[fit.ri] = fit.W;
    const c = [...fit.c]; c[ai] = f.point[ai] - s * (dep / 2 - 0.2);
    return plan([{ op: 'add_feature', feature: { type: 'box', name: NAMES.label, body, op: 'cut', size: size.map(S2), anchor: 'center', pos: c.map(S2) } }], `Cut a blank label recess in the ${faceWord(face)} of ${body}. ${S2(fit.L)} x ${S2(fit.W)} mm, ${S2(dep)} mm deep (wall ${S2(wall)} mm). A flat pocket for a sticker; rules cannot engrave letters.`);
  }
  if (/\bhole\b|\bdrill|\bscrew\b/.test(t) && !bossy) {
    const d = amt != null ? amt : /\bm(\d)\b/.test(t) ? { 2: 2.4, 3: 3.4, 4: 4.5, 5: 5.5 }[+t.match(/\bm(\d)\b/)[1]] || 3.4 : 3.4;
    if (d < 0.8 || d > 30) return nothing(`a ${d} mm hole is outside what I place (0.8 to 30 mm).`);
    return plan([{ op: 'add_feature', feature: { type: 'hole', name: `${NAMES.hole} (${S2(d)} mm)`, body, op: 'cut', d: String(d), depth: S2(wall + 0.8), dir: flip(face), pos: at(0.2) } }], `Added a ${S2(d)} mm hole through the ${faceWord(face)} wall of ${body}. The wall there is ${S2(wall)} mm.`);
  }
  if (bossy) {
    const d = amt != null ? amt : 6, h = 4;
    return plan([{ op: 'add_feature', feature: { type: 'standoff', name: NAMES.boss, body, op: 'add', d: String(d), h: S2(h + 0.4), holeD: '2.5', holeDepth: '4', dir: face, pos: at(-0.4) } }], `Added a ${S2(d)} mm boss on the ${faceWord(face)} of ${body}. ${h} mm tall, 2.5 mm pilot hole, on the outside.`);
  }
  const rib = /\brib\b|\bribs\b|\bridge\b/.test(t), pad = /\b(thick\w*|reinforce\w*|stiffer|stronger|sturdier|pad|beef)\b/.test(t) && !rib;
  if (rib || pad) {
    const t0 = amt != null ? amt : (pad ? 1.2 : 2), fit = fitOnFace(bb, f.point, face, 24, pad ? 24 : 1.6, { margin: 3, slide: 4, minLong: 6, minRow: pad ? 6 : 1.2 });
    if (!fit) return tooClose(pad ? 'a patch' : 'a rib', label);
    const size = [0, 0, 0]; size[ai] = t0 + 0.4; size[fit.li] = fit.L; size[fit.ri] = fit.W;
    const c = [...fit.c]; c[ai] = f.point[ai] + s * (t0 / 2 - 0.2);
    const under = face === '-y' ? ' On the underside it lifts the case.' : '', where = `where you pointed${fit.moved > 0.05 ? ` (nudged ${S2(fit.moved)} mm inward)` : ''}`;
    return plan([{ op: 'add_feature', feature: { type: 'box', name: pad ? NAMES.pad : NAMES.rib, body, op: 'add', size: size.map(S2), anchor: 'center', pos: c.map(S2) } }],
      pad ? `Thickened the ${faceWord(face)} of ${body} by ${S2(t0)} mm. Patch ${S2(fit.L)} x ${S2(fit.W)} mm ${where}, on the outside.${under}`
        : `Added a rib on the ${faceWord(face)} of ${body}. ${S2(fit.W)} mm wide, ${S2(t0)} mm tall, ${S2(fit.L)} mm long ${where}, on the outside.${under}`);
  }
  if ((GROW.test(t) || SHRINK.test(t) || /\b(close|seal|restore|reopen|move|shift|nudge)\b/.test(t)) && nearestOpening(project, f.point, f.face, 4)) return viaOpening(t, f, project, ctx, 4);
  return help(project, f, ctx, label);
}

function planBody(t, f, project, ctx) {
  const label = plainLabel(project, f), e = enc(project), asm = asmOf(project);
  const isCase = e && (f.name === (e.body || 'Shell') || f.name === (e.capBody || 'Cap'));
  if (!isCase || !asm) return help(project, f, ctx, label);
  const tr = topicReply(t, f, project); if (tr) return tr;
  const vi = ventIntent(t); // "make the vents bigger" on the case: every vent row of this body
  if (vi) return ventChange(vi, t, ventRows(project, f.name), project, ctx, label, label);
  if (VENTY.test(t) || /\bslots?\b/.test(t)) return plan([], `Pointing at ${label}: nothing changed. Vents go on a face, so I need a spot. Tap the face, then say "add vents here".`, { nochange: true, choices: [pickChip] });
  if (TEXTY.test(t)) return plan([], `Pointing at ${label}: nothing changed. Text goes on a face, so I need a spot. Tap the face, then say "add a label recess here" for a blank pocket.`, { nochange: true, choices: [pickChip] });
  if (OPEN_NOUN.test(t) && !VENTY.test(t) && !/\b(walls?|room|clearance)\b/.test(t)) return viaOpening(t, f, project, ctx); // one opening, never the whole case
  const amt = mmIn(t), wall0 = wallOf(project), clr0 = clrOf(project);
  if (/\b(wall|walls|thick\w*|thin\w*|sturdier|stronger)\b/.test(t) && !/\b(room|clearance|space)\b/.test(t)) {
    const abs = (t.match(/(\d+(?:\.\d+)?)\s*mm\s*(?:thick\s*)?walls?/) || t.match(/walls?\s*(?:of|at|to|=)?\s*(\d+(?:\.\d+)?)\s*mm/) || [])[1];
    const less = /\b(thin\w*|slimmer|lighter|less|reduce)\b/.test(t) && !/\bthick\w*\b/.test(t), step = amt != null ? amt : 0.4;
    const next = Math.min(6, Math.max(1.2, abs != null ? r2(+abs) : r2(wall0 + (less ? -step : step))));
    if (next === r2(wall0)) return nothing(less ? `the wall is already ${S2(wall0)} mm, the thinnest that passes the wall check (1.2 mm).` : `the wall is already ${S2(wall0)} mm, the thickest I set (6 mm).`);
    return plan([{ op: 'design_enclosure', asset: asm, wall: next, clearance: clr0 }], `Wall ${S2(wall0)} -> ${S2(next)} mm for the whole case. To thicken one spot, tap it and say "thicker here". Openings and extra room are kept.`);
  }
  if (/\b(room|clearance|space|spacing)\b/.test(t)) {
    const less = SHRINK.test(t) && !GROW.test(t.replace(/\bmore\b/, '')), step = amt != null ? amt : 0.5;
    if (!(GROW.test(t) || SHRINK.test(t) || /\b(give|add|extra)\b/.test(t))) return help(project, f, ctx, label);
    const next = Math.min(10, Math.max(0, r2(clr0 + (less ? -step : step))));
    if (next === r2(clr0)) return nothing(`the room around the parts is already ${S2(clr0)} mm${less ? ', the least I set' : ', the most I set (10 mm)'}.`);
    return plan([{ op: 'design_enclosure', asset: asm, wall: wall0, clearance: next }], `Room around every part ${S2(clr0)} -> ${S2(next)} mm. The enclosure was rebuilt around the board; your openings and extra room are kept.`);
  }
  if ((GROW.test(t) || SHRINK.test(t)) && !/\b(room|clearance|space|spacing|walls?|thick\w*|thin\w*)\b/.test(t))
    return plan([], `Pointing at ${label}: nothing changed. "Bigger" is not one number for the case. Try "more room inside", "thicker walls", or tap one thing, then "bigger opening". To scale the case, say "roomy" or "compact".`, { nochange: true, choices: focusActions(f, project, ctx) });
  return help(project, f, ctx, label);
}

/** Is this request about the focus (true), or a global one the ordinary planner should read (false)? */
function aboutFocus(t, f) {
  if (DEIXIS.test(t)) return true;
  if (GLOBAL_SUBJECT.test(t)) return false;
  if (f && f.kind === 'body' && /\b(walls?|thin\w*|thick\w*|room|clearance|space)\b/.test(t)) return !/\b(rugged|compact|roomy|slim|tough|sturdy)\b/.test(t) || /\b(this|here)\b/.test(t); // "rugged, 3 mm walls" is a whole-case style
  return FOCUS_NOUN.test(t);
}

const UNDO_RE = /^(?:please )?(?:undo|revert|take (?:that|it|this) back|go back)(?: (?:that|this|it|the last (?:change|one|thing)|last (?:change|one)))?\s*[.!]*$/;
/** "undo that": the words of a plain undo, with or without a focus. */
export const isUndoText = (text) => UNDO_RE.test(String(text || '').toLowerCase().replace(/[’']/g, '').trim());
const COOL = /\b(cool\w*|hot|hotter|overheat\w*|too warm|warm|heats? up|burning|temperature)\b/;
const HOWHOT = /\bhow (?:hot|warm)\b|\bwhat ?is the temp\w*\b|\bwhats the temp\w*\b/;
const IMPROVE = /\b(improve|enhance|optimi[sz]e|better|fix|tweak|adjust|edit|change|help)\b/;

/** "Make this run cooler": vents over a part or at a spot (more of them when there already are some), then a Heat run to compare. */
function coolPlan(f, project, ctx, label) {
  if (noEnclosure(project)) return help(project, f, ctx, label);
  const done = (r) => (r.ops && r.ops.length ? { ...r, say: `To cool ${label}: ${r.say} Running Heat next, so you can compare.`, run: 'thermal' } : r);
  const grown = (rows, pt, body, add) => { if (rows.length) { const c = countVents('add 2 more vents', rows, project, ctx, label); return c.ops.length ? c : resizeVents('make the vents bigger', rows, project, ctx, label); } return add(); };
  if (f.kind === 'part') {
    const comp = componentFor(project, f); if (!comp) return help(project, f, ctx, label);
    const bodyName = enc(project).body || 'Shell', shell = bodyBox(ctx, bodyName);
    if (!shell) return nothing('the case is not built yet, so I cannot see where its top is. Wait for the build and ask again.');
    const [x0, x1, , , z0, z1] = comp.box, pt = [(x0 + x1) / 2, shell.max[1], (z0 + z1) / 2];
    return done(grown(ventRows(project, bodyName, pt), pt, bodyName, () => ventsAt(project, ctx, bodyName, pt, '+y', 5, `the ${faceWord('+y')} over ${label}`, 14)));
  }
  if (f.kind === 'point') return done(grown(ventRows(project, f.body, f.point), f.point, f.body, () => dedupe(project, f, ventsAt(project, ctx, f.body, f.point, f.face, 5, label))));
  if (f.kind === 'body') {
    const asm = asmOf(project), e = enc(project); if (!asm || !e || !(f.name === (e.body || 'Shell') || f.name === (e.capBody || 'Cap'))) return help(project, f, ctx, label);
    const cur = Math.max(0, ...ventRows(project, e.body || 'Shell').filter((x) => x.auto).map((x) => Math.round(num(x.patN) || 0))), n = Math.min(12, Math.max(5, cur + 3));
    if (n <= cur) return plan([], `Pointing at ${label}: already at the most vents (${cur} slots per row). Run Heat, or say "make these vents bigger".`, { nochange: true, choices: [{ label: 'Heat', text: 'run the heat analysis' }, pickChip] });
    return done(plan([{ op: 'design_enclosure', asset: asm, vents: n }], `${cur ? `${cur} -> ${n}` : n} vent slots in each of the top and bottom rows for the whole case (vents the enclosure design made; to cool one spot, tap it and say "add vents here").`));
  }
  return help(project, f, ctx, label);
}

/**
 * Read a request against a focus. `handled:false` hands it back to the global planner (a request like "compact enclosure" or "run the
 * heat analysis" that is not about the thing pointed at, and that the global planner understands). Everything else is handled here,
 * with ops or with an honest message: never a silent redesign.
 */
export function planFocus(text, focus, project, ctx = {}) {
  const t = inMm(String(text || '').toLowerCase()).replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
  if (!focus || !t) return { handled: false };
  if (isUndoText(t)) return { handled: true, ops: [], say: '', undo: true };
  if (!aboutFocus(t, focus)) {
    if (localPlan(t, project, ctx.nested ? { nested: true } : { bodies: ctx.bodies }).understood) return { handled: false };
    return help(project, focus, ctx);
  }
  const label = plainLabel(project, focus);
  try {
    if (HOWHOT.test(t) && !VENTY.test(t)) return plan([], `Pointing at ${label}: running Heat for the whole design. Nothing changed. Heat 3D shows part by part.`, { nochange: true, run: 'thermal' });
    if (COOL.test(t) && !VENTY.test(t) && !/\b(room|clearance|opening|port)\b/.test(t)) return coolPlan(focus, project, ctx, label);
    let r;
    if (focus.kind === 'part') r = planPart(t, focus, project, ctx, text);
    else if (focus.kind === 'point') r = planPoint(t, focus, project, ctx);
    else if (focus.kind === 'body') { // the body is the case: what the body words cannot do, a whole-case request (rugged, smaller, a pattern) can, so the global planner gets it, but never just an analysis run
      r = planBody(t, focus, project, ctx);
      if (r.help && noEnclosure(project)) return r; // no case yet: "design an enclosure first", never a silent first design from "make it thicker"
      if (r.help && localPlan(t, project, ctx.nested ? { nested: true } : { bodies: ctx.bodies }).ops.length) {
        const style0 = /\b(rugged|compact|tight\w*|roomy|slim|tough|sturdy|loose\w*|smallest|minimal)\b/.test(t);
        if (IMPROVE.test(t) && !GLOBAL_SUBJECT.test(t) && !style0) return help(project, focus, ctx, label, { lead: 'What should change? Tap one of the buttons below, or say it in words.' });
        // a request about this (an opening, a spot, "make this bigger") must never become a whole-case redesign; only an explicit whole-case request may
        const style = /\b(rugged|compact|tight\w*|roomy|slim|tough|sturdy|loose\w*|smallest|minimal)\b/.test(t);
        if (!GLOBAL_SUBJECT.test(t) && (OPEN_NOUN.test(t) || (/\b(this|here|that|it)\b/.test(t) && (GROW.test(t) || SHRINK.test(t)) && !style)))
          return plan([], `Nothing changed: "${text}" is unclear without a model. Tap a spot or connector, or say it about the whole case, like "looser" or "thicker walls".`, { nochange: true, choices: focusActions(focus, project, ctx) });
        return { handled: false };
      }
    } else r = help(project, focus, ctx, label);
    if (r.help && IMPROVE.test(t)) return help(project, focus, ctx, label, { lead: 'What should change? Tap one of the buttons below, or say it in words.' });
    return r;
  } catch (e) { return plan([], 'Could not read that against the focus: ' + (e.message || e), { help: true }); }
}
