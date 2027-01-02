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
import { plainPartName } from '../../packages/core/src/labels.js';
import { plainPlan } from './plain-reply.js';
import { an } from '../../packages/core/src/article.js';
import { sentenceNumbers } from '../../packages/core/src/numbers.js';
import { plainWords } from './plain-words.js'; // limits, sizes and spoken numbers in one form
import { splitRequests, asksAt, findNamed, flat, N, inMm, dimsIn, sizesIn, changeIn, applyChange, amountIn, maskNames, quotesIn, labelWords } from './read-words.js';
import { unreadWords, readSentence, asksToKeep } from './direct-words.js';
import { turned, unheard } from './turned-words.js';
import { applyOps, WIZARD_DEFAULTS } from '../../packages/core/src/model.js';
import { depthText } from '../../packages/core/src/connector-depth.js';
import { coveredText, beforeCuts } from '../../packages/core/src/vents.js';
import { FACE_AXES, textExtent, cleanText } from '../../packages/core/src/stroke-font.js';
import { faceWordIn, frameOfProject, sideOf, moveIn } from '../../packages/core/src/sides.js';
import { fieldValue } from '../../packages/core/src/expr.js';
import { localPlan } from './local-prompt.js';
import { planMeaning, letterSize } from './meaning-words.js'; // E7
import { portCutouts } from '../../packages/core/src/assembly-design.js';
import { readWall, heldText } from './case-words.js';
import { caseFaces } from '../../packages/core/src/on-face.js';
import { onBoard } from '../../packages/core/src/part-ops.js';
import { kindOfPart } from '../../packages/core/src/device.js';
import { materialUnder } from '../../packages/core/src/material-under.js';
import { headDepth, headCone } from '../../packages/core/src/hole-types.js';
import { topBody } from '../../packages/core/src/meaning-types.js';
import { openingsOf, nearestOpening, nearestOpenings, sizeNote, boxSize } from './focus-open.js';
import { PORT_PAD_MAX, PORT_SHIFT_MAX, PART_CLEARANCE_MAX, portOverride, portPads, portWide } from '../../packages/core/src/part-overrides.js';
import { isBox, boxBodies } from './box-words.js';
import { wholeOf } from './it-or-whole.js';
import { readSpread, placeSpread } from './hole-spread.js';
import { SCREW } from './named-step.js';

import { askedHow, buttonFor, inPickedUnit, sayInUnit, unitOfProject } from './wish-words.js';
const WHOLE_ASK = /^(?:please )?(?:(?:rotate|turn|flip|spin|tilt|mirror) (?:it|the (?:case|box|lid|model|design|whole thing))(?: (?:over|round|around|upside down))?|make (?:it|the (?:case|box|whole thing)) (?:a (?:bit|little) |much )?(?:bigger|larger|smaller))[.! ]*$/;
const AXI = { x: 0, y: 1, z: 2 };
const r2 = (v) => Math.round(v * 100) / 100;
const S2 = (v) => String(r2(v));
const enc = (P) => (P.features || []).find((f) => f.type === 'enclosure');
const asmOf = (P) => Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly');
const wallOf = (P) => { const f = enc(P); return f ? fieldValue(P, f.wall, 1.6) : 1.6; };
const clrOf = (P) => { const f = enc(P); return f ? fieldValue(P, f.clearance, 0.3) : 0.3; };
const caseBody = (P, name) => { const f = enc(P); return !!f && (name === (f.body || 'Shell') || name === (f.capBody || 'Cap')); };
/** The size of a cut as it lies on a face across axis a: w along axis a + 1, h along axis a + 2 (the cutter's own X lies along x, and along z on a face across x). */
const cutBox = (kind, x, a) => { const [X, Y] = (kind === 'hole' ? [x.d, x.d] : kind === 'rect_hole' ? [x.w, x.h] : [x.length, x.width]).map(Number); return a === 2 ? { w: X, h: Y } : { w: Y, h: X }; };
/** What is under the spot of a focus: { thick, through } mm as it is built, the wall number of a case that is not built yet, or null when nobody can say. `size`: { w, h } of the cut. */
function underSpot(project, ctx, body, point, face, size) {
  const b = ((ctx && ctx.bodies) || []).find((x) => x.name === body), m = materialUnder(b, point, face, size); if (m) return { thick: r2(m.thick), through: r2(m.through) };
  return caseBody(project, body) ? { thick: wallOf(project), through: wallOf(project) } : null;
}
const mmIn = (t) => { const m = t.match(/(\d+(?:\.\d+)?)\s*(?:mm|millimet\w+)\b/); return m ? parseFloat(m[1]) : null; };
const faceOf = (n) => { const a = n.map(Math.abs), i = a.indexOf(Math.max(...a)); return (n[i] >= 0 ? '+' : '-') + 'xyz'[i]; };
const flip = (d) => (d[0] === '+' ? '-' : '+') + d[1];

// ───────────────────────── plain words for the chip and the replies
export { plainPartName };
/** The word for a side as the view buttons name it: with the project, so that a case is named in its own frame (+y is its top). */
export const faceWord = (face, project) => faceWordIn(face, project);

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
/** "USB" is the USB connector; "Camera connector" is called that already; a button and an LED that reach the wall are none. */
const asConnector = (n, c) => (/\bconnectors?\b/i.test(n) || c && /^(?:switch|led|pin)$/.test(kindOfPart({ name: c.name, what: c.what, bbox: { min: [c.box[0], c.box[2], c.box[4]], max: [c.box[1], c.box[3], c.box[5]] } })) ? n : `${n} connector`);
/** The label of a focus in plain words, for the chip. */
export function plainLabel(project, f) {
  if (!f) return '';
  if (f.label) return f.label;
  if (f.kind === 'point') return `${f.body}, ${faceWord(f.face, project)} face`;
  if (f.kind === 'part') { const c = componentFor(project, f), o = c && openingOf(project, c), n = plainPartName(f.name); return o ? asConnector(n, c) : n; }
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
const FOCUS_NOUN = /\b(opening|window|cut-?out|port|connector|plug|socket|cut-?out|vents?|slots?|holes?|boss|standoff|post|pillar|rib|ribs|clearance|room|thicker|thicken|thick|reinforce\w*|stiffer|stronger)\b/;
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
  return `${lead} Try "make it 2 mm wider", "move it 2 mm left" or "remove it". Its other sizes are in the Inspector.`;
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
const NAME_RE = /^(Vents|Hole|Boss|Thicker|Rib|Label) here|^Hole pattern \(|^(Hole|Hole pattern|Rect hole|Slot|Counterbore|Countersink|Boss|Rib|Vents|Label recess)( \d+)?$|^Text /; // this planner's names and the Feature tool's
const num = (s) => { const n = Number(s); return Number.isFinite(n) ? n : null; };
/** Where a feature of this planner (or an auto vent row) sits: the points it covers, as [x,y,z] lists, and a reach in mm. */
function footprint(f) {
  const p = ((f.type === 'text' ? f.at : f.pos) || []).map(num); if (p.length !== 3 || p.some((v) => v == null)) return null;
  const pts = [p];
  if (f.pat === 'linear') { const d = (f.patD || []).map(num), n = Math.max(1, Math.round(num(f.patN) || 1)); if (d.length === 3 && d.every((v) => v != null)) for (let i = 1; i < n; i++) pts.push(p.map((v, k) => v + d[k] * i)); }
  if (f.pat === 'grid') { const [d, e] = [f.patD, f.patD2].map((l) => (l || []).map((v) => num(v) ?? 0)), [n, m] = [f.patN, f.patN2].map((v) => Math.max(1, Math.round(num(v) || 1))); for (let i = 1; i < n * m; i++) pts.push(p.map((v, k) => v + (d[k] || 0) * (i % n) + (e[k] || 0) * Math.floor(i / n))); }
  const reach = f.type === 'text' ? String(f.text || '').length * (num(f.size) || 4) * 0.45 : f.type === 'slot_hole' ? (num(f.length) || 10) / 2 : f.type === 'rect_hole' ? Math.max(num(f.w) || 6, num(f.h) || 3) / 2 : f.type === 'slot' ? (num(f.length) || 10) / 2 : f.type === 'hole' || f.type === 'standoff' ? (num(f.d) || 4) / 2 : f.type === 'box' ? Math.max(...(f.size || []).map(num).filter((v) => v != null), 4) / 2 : 4;
  return { pts, reach };
}
function nearFeature(x, pt) {
  const fp = footprint(x); if (!fp) return false;
  return fp.pts.some((p) => Math.hypot(p[0] - pt[0], p[1] - pt[1], p[2] - pt[2]) <= fp.reach + 2.5);
}
/** Vents (slot rows), holes and bosses of the focused body near the point, including the auto vents of design_enclosure. */
function removable(project, f) {
  return project.features.filter((x) => x.body === f.body && ['slot', 'hole', 'rect_hole', 'slot_hole', 'standoff', 'box', 'text'].includes(x.type) && (NAME_RE.test(x.name || '') || /^Vents/.test(x.name || '')) && nearFeature(x, f.point));
}
/** The ids of the steps at what is pointed at: the step itself, or what sits near the spot. */
export const stepsNear = (project, f) => (!f ? [] : f.kind === 'feature' ? [f.id] : f.kind === 'point' ? project.features.filter((x) => x.body === f.body && nearFeature(x, f.point)).map((x) => x.id) : []);

// ───────────────────────── one feature at the spot, as a sentence says it (src/hole-types.js for the kinds of hole)
const HKIND = { hole: 'a round hole', rect_hole: 'a rectangular hole', slot_hole: 'a slot' };
const HEAD = { 2: 4, 2.5: 5, 3: 6, 4: 8, 5: 10, 6: 12 }; // mm: the head of a metric screw
const COUNTS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const FAMILY = ['hole', 'rect_hole', 'slot_hole'];
/** The sizes and the kind of the one feature a sentence is about: { d (dimsIn), screw, pilot, count, apart, away, kind, left }. `left` is the sentence without what was read. */
export function readSpot(t0) {
  const mask = maskNames(t0, []), spread = readSpread(mask.text); let t = spread ? spread.rest : mask.text; const out = { t, ...(spread ? { spread } : {}) }, cut = (m) => { t = t.replace(m[0], ' '); return m; }; let m;
  if ((m = /\b(?:an? )?m(\d(?:\.5)?)\b(?! ?mm)/.exec(t)) && SCREW[m[1]]) out.screw = +cut(m)[1];
  if ((m = new RegExp(`${N}\\s*mm\\s+(?:(?:in|away|up|down|left|right|further|back|over)\\s+)?(?:from|off)\\s+(?:the |this |that |its |an? )?[\\w-]+(?: (?:edge|side|corner|end|wall))?|${N}\\s*mm\\s+(?:to the )?(?:left|right|above|below|under|up|down|higher|lower|behind)\\b(?: of(?: the| this| here)?(?: [\\w-]+)?| (?:here|this|it))?`).exec(t))) out.away = cut(m)[0].trim();
  if ((m = new RegExp(`${N}\\s*(?:mm\\s*)?(?:apart|between(?: them)?|spacing|pitch)\\b|\\b(?:spaced|spacing(?: of)?|pitch(?: of)?)\\s+(?:by |at )?${N}\\s*(?:mm\\b)?`).exec(t))) { cut(m); out.apart = +(m[1] || m[2]); }
  if (/\b(?:boss|standoff|post|pillar)/.test(t) && (m = new RegExp(`(?:with|and|for|having)?\\s*(?:an?\\s+)?${N}\\s*mm\\s+(?:wide\\s+)?(?:pilot|screw|cent(?:re|er)|inner)?\\s*(?:holes?|pilot|bore)\\b|(?:pilot|screw)?\\s*(?:holes?|bore)\\s+(?:of\\s+)?${N}\\s*mm`).exec(t))) { cut(m); out.pilot = +(m[1] || m[2]); }
  if ((m = new RegExp(`(?<![\\w.])(\\d+|${Object.keys(COUNTS).join('|')})\\s+(?=${N}\\s*(?:mm)?(?:\\s*(?:x|by|×)\\s*${N}\\s*(?:mm)?)?\\s+(?:[a-z-]+\\s+){0,2}?(?:holes|slots|ribs|openings|windows)\\b)`).exec(t))) { out.count = COUNTS[m[1]] || +m[1]; cut(m); } // "two 3.5 mm holes"
  else if ((m = /\b(\d+|two|three|four|five|six|seven|eight)\s+(?:(?!mm\b)[a-z-]+\s+){0,2}?(vents?|slots?|holes?|bosses|standoffs|posts|ribs)\b/.exec(t)) && !/\bmm\b/.test(m[0]) && !(/^\d+$/.test(m[1]) && !/s$/.test(m[2]))) { out.count = COUNTS[m[1]] || +m[1]; t = t.replace(m[0], m[0].replace(m[1], ' ')); }
  out.d = dimsIn(t); out.kind = /\b(?:rect(?:angular|angle)?|square|oblong|windows?|cut-?outs?)\b/.test(t) || out.d.pair && /\bholes?\b/.test(t) ? 'rect_hole' : /\bslot\b/.test(t) && !/\bvent/.test(t) ? 'slot_hole' : /\b(?:round|circular)\b/.test(t) ? 'hole' : null;
  out.square = /\bsquare\b/.test(t); out.left = mask.back(t);
  return out;
}
const TOLD = /^(?:shallower|lower|holes?|slots?|vents?|vented|ventilation|grilles?|grills?|air|airholes?|boss|bosses|standoffs?|posts?|pillars?|ribs?|ridge|pads?|patch|label|recess|text|lettering|pocket|blank|flat|round|circular|rect(?:angular|angle)?|square|oblong|windows?|cut-?outs?|spot|place|point|pointed|tapped|face|side|top|bottom|front|back|left|right|walls?|through|drill|drilled|bore|cut|hollow|size|sized|wide|wider|width|long|longer|length|tall|taller|high|higher|height|deep|deeper|depth|thick|thicker|thicken|thickness|thinner|narrower|shorter|smaller|bigger|larger|enlarge|widen|grow|shrink|increase|decrease|reduce|expand|diameter|dia|radius|across|screws?|bolts?|mount|mounting|clearance|countersinks?|countersunk|counterbores?|counterbored|pilot|led|x|row|line|of|extra|additional|another|reinforced?|reinforcement|stiffer|stronger|sturdier|beef|turn|convert|resize|stick|sticker|apart|shape|shaped|by|to|exactly|centred|centered|(?:for|with|here))$/;
/** The words and the numbers of a request that the plan did not use, so the reply can say so. `used`: the numbers it did. */
function spare(left, used, also) {
  const nums = [...left.matchAll(new RegExp(`(?<![\\w.])${N}(?:\\s*mm\\b)?`, 'g'))].filter((q) => !used.some((u) => Math.abs(u - q[1]) < 1e-6)).map((q) => q[0].trim());
  return [...nums, ...unreadWords(left.replace(new RegExp(`(?<![\\w.])${N}(?:\\s*mm\\b)?`, 'g'), ' '), TOLD).filter((w) => !also || !also.test(w))];
}
const TOLD_PART = /^(?:at|leave|keep|give|most|least|openings?|ports?|connectors?|sockets?|plugs?|room|clearance|space|spacing|gap|breathing|roomier|looser|tighter|snug|snugger|fit|bigger|restore|reopen|re-open|bring|back|reset|remove|delete|close|seal|fill|block|get|rid|no|without|move|shift|nudge|slide|push|raise|lower|drop|offset|down|above|hide|unhide|reveal|rename|component|chip|pcb|everything|inside|sturdier|slimmer|lighter|heavier|by|fewer|cool\w*|hot\w*|warm|run|runs|gets|overheat\w*|fix|temperature|heats?|further|away|forward\w*|backward\w*|upward\w*|downward\w*|rear|snugly|undo|open|less|total|default)$/;
const quoted = (l) => l.map((w) => `"${w}"`).join(', ');
/** A plan with what it did not use said after it. */
const withSpare = (r, left) => (left.length && r && r.ops && r.ops.length ? { ...r, say: `${r.say} Not used: ${quoted(left)}.` } : r);
const usedOf = (d, keys) => keys.flatMap((k) => (k === 'pair' ? d.pair || [] : d[k] != null ? [d[k], ...(k === 'dia' ? [d[k] / 2] : [])] : []));

const FIELD = { hole: { dia: 'd', wide: 'd', deep: 'depth' }, rect_hole: { wide: 'w', long: 'w', tall: 'h', deep: 'depth' }, slot_hole: { long: 'length', wide: 'width', deep: 'depth' }, standoff: { dia: 'd', wide: 'd', tall: 'h', long: 'h' } };
const DIM = [['deep', /\b(?:deep|deeper|depth|shallower)\b/], ['wide', /\b(?:wide|wider|width|narrow|narrower|widen)\b/], ['long', /\b(?:long|longer|length|shorter)\b/], ['tall', /\b(?:tall|taller|high|higher|height|lower)\b/], ['dia', /\b(?:diameter|dia|radius)\b/]];
/** "make this hole 5 mm", "make the slot 2 mm longer", "make it a slot": the sizes and the kind of a hole or a boss that is there. */
function resizeNear(t, q, x) {
  const ops = [], set = {}, d = q.d; let type = x.type;
  const to = FAMILY.includes(type) && (q.kind && q.kind !== type ? q.kind : d.pair && type === 'hole' ? 'rect_hole' : null);
  if (to) { type = to; ops.push({ op: 'retype_feature', id: x.id, type }); }
  const F = FIELD[type], low = (k) => (k === 'depth' ? 0.2 : 1), put = (k, v) => { set[k] = S2(Math.max(low(k), v) + (type === 'standoff' && k === 'h' ? 0.4 : 0)); }, now = (k) => (num(x[k]) ?? ({ d: 3, w: 6, h: type === 'standoff' ? 4.4 : 3, length: 10, width: 3, depth: 0 })[k]) - (type === 'standoff' && k === 'h' ? 0.4 : 0);
  const word = DIM.find(([, re]) => re.test(t)), used = [];
  if (d.pair) { if (type === 'slot_hole') { put('length', d.pair[0]); put('width', d.pair[1]); } else { put('w', d.pair[0]); put('h', d.pair[1]); } used.push(...d.pair); }
  else {
    const c = changeIn(q.left), stated = Object.keys(d).filter((k) => k !== 'any' && F[k]);
    if (c && c.how !== 'dir' && c.how !== 'by' && stated.length > 1) for (const k of stated) { put(F[k], d[k]); used.push(d[k]); }
    else if (c) {
      const keys = word ? [F[word[0]]] : type === 'rect_hole' && (c.how === 'dir' || c.how === 'times') ? ['w', 'h'] : type === 'slot_hole' && (c.how === 'dir' || c.how === 'times') ? ['length', 'width'] : [{ hole: 'd', standoff: 'd', rect_hole: 'w', slot_hole: 'length' }[type]];
      if (!keys[0]) return nothing(`${HKIND[type] || 'a boss'} has no ${word[0] === 'tall' ? 'height' : word[0] === 'long' ? 'length' : word[0]} to change.`);
      if (q.square && c.how === 'set') keys.splice(0, 9, 'w', 'h');
      for (const k of keys) put(k, applyChange(c, now(k), 0.5));
      if (c.mm != null) used.push(Math.abs(c.mm), ...(d.dia != null ? [d.dia / 2] : []));
      if (d.dia != null && c.how === 'set' && !c.bound) { put(F.dia || keys[0], d.dia); used.push(d.dia, d.dia / 2); }
    }
  }
  for (const k of Object.keys(set)) if (+set[k] === num(x[k]) && !to) delete set[k];
  if (!ops.length && !Object.keys(set).length) return nothing(`the ${type === 'standoff' ? 'boss' : 'hole'} is already ${type === 'hole' || type === 'standoff' ? `${S2(now('d'))} mm` : `${x.w || x.length} by ${x.h || x.width} mm`}.`);
  if (Object.keys(set).length) ops.push({ op: 'update_feature', id: x.id, set });
  const SAY = { d: 'diameter', w: 'width', h: 'height' }, size = Object.entries(set).map(([k, v]) => `${SAY[k] || k} ${type === 'standoff' && k === 'h' ? S2(v - 0.4) : v} mm`).join(', '), one = Object.keys(set).length === 1 && set.d != null && !to;
  const said = changeIn(q.left); return withSpare(plan(ops, one ? `${type === 'standoff' ? 'Boss' : 'Hole'} diameter ${S2(now('d'))} -> ${set.d} mm.` : `${to ? `Made it ${HKIND[type]}${size ? ': ' : '.'}` : 'Resized: '}${size}${size ? '.' : ''}`), spare(said && said.how === 'times' ? q.left.replace(said.text, ' ') : q.left, used, q.screw ? null : said && said.how === 'times' ? /^(?:it|as|big|large|wide|long|tall|high|deep)$/ : /^it$/));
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
/** The way a row of holes or slots runs on a face: round holes along its longer tangent, and on an upright wall always level, unless it is to stand upright. */
const rowAxis = (kind, face, t, project) => { const [longA, rowA] = TANGENTS[face[1]], up = frameOfProject(project) === 'case' ? 'y' : 'z'; return AXI[kind === 'hole' && (longA !== up || /\bvertical\w*\b|\babove (?:each|one|the) other\b/.test(t)) ? longA : rowA]; };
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

const NO_NAME = /^(?:make|set|get|the|an?|my|this|that|these|those|all|every|each|both|it|its|to|of|for|by|in|at|on|and|or|so|please|now|then|just|a bit|bit|little|much|more|less|no|mm|cm|is|are|be|has|open|close|seal|restore|reopen|move|shift|nudge|remove|delete|resize|connector|case|board|wall|here|there|[\d.]+(?:mm)?|(?:bigg|larg|wid|narrow|tall|short|high|low|small|long|deep|tight|loos)er)$/;
/** The openings a sentence calls by the name of their part ("the usb power opening", "the opening for the hdmi"), or null when it names none of them. */
function openingsCalled(t, project) {
  const os = openingsOf(project), m = OPEN_NOUN.exec(t); if (!os.length || !m) return null;
  const words = (s, end) => { const w = s.trim().split(/[\s,;]+/), out = []; for (const x of end ? w.reverse() : w) { if (!x || NO_NAME.test(x)) { if (out.length) break; if (end) break; continue; } out.push(x); } return (end ? out.reverse() : out).join(' '); };
  const comps = ((project.pcb || {}).components) || [], items = os.map((o) => ({ name: o.name, what: (comps.find((c) => c.name === o.name) || {}).what })), after = /^\s*(?:for|of)\s+(?:the |my )?(.+)$/.exec(t.slice(m.index + m[0].length));
  for (const q of [words(t.slice(0, m.index), true), after ? words(after[1], false) : '']) { if (!q) continue; const f = findNamed(items, q), l = f.one ? [f.one] : f.many; if (l) return l.map((x) => x.name); }
  return null;
}

/**
 * "Make this opening bigger" with a spot or the whole case as the focus: resolve it to the opening nearest the spot (or the only
 * opening there is), run the part planner on it, and say which one was chosen and its size before and after.
 */
function viaOpening(t, f, project, ctx, near = 8) {
  const os = openingsOf(project), label = plainLabel(project, f);
  if (noEnclosure(project)) return help(project, f, ctx, label);
  if (!os.length) return nothing('this case has no connector openings (none of the parts reaches an edge of the board).');
  let o = null; const called = openingsCalled(t, project); // an opening that is named is that one, wherever was pointed at last
  if (f.kind === 'point') {
    const cand = nearestOpenings(project, f.point, f.face, near).filter((x) => !called || called.includes(x.name)); o = cand[0] || null; if (!o && called) return { handled: false };
    const two = cand[1];
    if (o && two && two.dist - o.dist <= 2.5 && !(o.dist === 0 && two.dist > 0)) { // the spot is between two openings: ask, never pick one quietly
      const mk = (x) => { const c = compNamed(project, x.name), pf = c && partFocusOfComp(project, c); return pf ? { label: `${plainPartName(x.name)} opening`, text: t, focus: pf } : null; };
      const ch = [mk(o), mk(two)].filter(Boolean);
      if (ch.length === 2) return plan([], `Two openings are near ${label}. Which one? ${plainPartName(o.name)} (${sz(o)} mm, ${o.dist} mm away) or ${plainPartName(two.name)} (${sz(two)} mm, ${two.dist} mm away). Nothing changed yet.`, { nochange: true, choices: ch });
    }
    if (!o) return plan([], `No connector opening within ${near} mm of where you pointed on ${label}, so nothing changed. Tap the opening itself, or a spot right next to it (Pick), or the connector's row in Layers, then ask again. The openings are: ${os.map((x) => plainPartName(x.name)).join(', ')}.`, { nochange: true });
  } else if (called) return { handled: false };
  else if (os.length === 1) o = os[0];
  else return plan([], `${label} has ${os.length} openings (${os.map((x) => plainPartName(x.name)).join(', ')}) and I cannot tell which one "this" is, so nothing changed and the whole case was not touched. Tap the opening you mean (Pick), or a spot right next to it, or its row in Layers; then say "make this opening bigger".`, { nochange: true });
  const comp = compNamed(project, o.name), pf = comp && partFocusOfComp(project, comp);
  if (!pf) return nothing(`I could not find the part behind that opening (${o.name}).`);
  const r = planPart(t, pf, project, ctx), pn = plainPartName(o.name);
  const lead = f.kind === 'point' ? `Nearest opening to where you pointed: ${asConnector(pn, ((project.pcb || {}).components || []).find((x) => x.name === o.name))}, ${sz(o)} mm, ${o.dist} mm away${o.dist === 0 ? ' (you pointed right at it)' : ''}. ` : `The only opening in ${label}: ${asConnector(pn, ((project.pcb || {}).components || []).find((x) => x.name === o.name))}, ${sz(o)} mm. `;
  return { ...r, say: lead + r.say, opening: o.name };
}
const sz = (o) => `${o.size[0]} x ${o.size[1]}`;

/** Requests the rules cannot do, answered specifically (never the generic "can't read that"). null when the words are not one of these. */
function topicReply(t, f, project) {
  const lead = `Pointing at ${plainLabel(project, f)}: `;
  if (ROUND.test(t) && CORNER.test(t)) return plan([], `${lead}Nothing changed: one corner is not rounded by itself in words. For all of them, say "round corners 4 mm", or select the body and choose Fillet in the Modify menu.`, { nochange: true });
  if (/\bheat ?sinks?\b|\bfins?\b/.test(t)) return plan([], `${lead}Nothing changed: a heatsink is a part you import or model. Try "add vents here" or "more room around this".`, { nochange: true });
  return null;
}

/** Replace the earlier feature of this planner at the same spot (same kind), instead of stacking a copy; nothing when it already is that. */
function onceHere(project, f, feat, say, index = null) {
  const mid = (x) => { const fp = x.pat === 'grid' && x.dir === feat.dir && x.body === feat.body && footprint(x); return fp && [0, 1, 2].map((k) => fp.pts.reduce((a, q) => a + q[k], 0) / fp.pts.length); }, own = feat.pat === 'grid' ? mid(feat) : null;
  const old = (own ? project.features.filter((x) => { const c = mid(x); return c && x.patN === feat.patN && x.patN2 === feat.patN2 && Math.hypot(...c.map((v, k) => v - own[k])) < 10; }) : removable(project, f)).filter((x) => x.type === feat.type && NAME_RE.test(x.name || '') && String(x.name).split(' (')[0] === feat.name.split(' (')[0]);
  const same = (x) => Object.entries(feat).every(([k, v]) => (Array.isArray(v) ? v.map(String).join() === (x[k] || []).map(String).join() : String(v) === String(x[k])));
  if (old.some(same)) return nothing(`${feat.name.split(' (')[0].toLowerCase()} is already there, exactly like that. Ask for a different size (for example "by 3 mm").`);
  const ops = [...old.map((x) => ({ op: 'remove_feature', id: x.id })), { op: 'add_feature', feature: feat, ...(index != null ? { index: index - old.filter((x) => project.features.indexOf(x) < index).length } : {}) }];
  return plan(ops, old.length ? `${say} It replaces the earlier "${old[0].name}" at this spot, so nothing is stacked.` : say);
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
/** The flat of a body in the plane of a face through a point: [min, max] on each axis, or null. A rounded edge ends it before the body ends. */
function flatOf(body, pt, a) {
  const m = body && body.mesh; if (!m || !m.pos || !m.idx) return null; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], on = (v) => Math.abs(m.pos[v * 3 + a] - pt[a]) < 0.02;
  for (let t = 0; t < m.idx.length; t += 3) { const v = [m.idx[t], m.idx[t + 1], m.idx[t + 2]]; if (v.every(on)) for (const q of v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[q * 3 + k]); hi[k] = Math.max(hi[k], m.pos[q * 3 + k]); } }
  return lo[0] < hi[0] || lo[1] < hi[1] ? { lo, hi } : null;
}
/**
 * Room for a cut of `size` { w, h } mm (cutBox) round a point of a face, EDGE mm of plastic left to every side of the body and clear of a rounded edge where the face is long enough:
 * { c: where it goes, moved: how far it was nudged in } or { no: why not }. A cut over the edge opens the rim, and one as large as the face saws the body in two.
 */
const EDGE = 1.2;
function roomForCut(body, pt, face, size, what, where) {
  const bb = body.bbox, a = AXI[face[1]], c = [...pt], k = [(a + 1) % 3, (a + 2) % 3], full = k.map((i) => bb.max[i] - bb.min[i]), most = full.map((v) => r2(v - 2 * EDGE)), need = [size.w, size.h], said = (l) => (a === 2 ? l : [l[1], l[0]]).map(S2).join(' by '); let moved = 0;
  if (need.some((v, i) => v > most[i] + 1e-6)) return { no: Math.min(...most) < 1 ? `there is no room for ${what} on the ${where}.` : `${what} does not fit on the ${where}, which is ${said(full)} mm. The largest that leaves an edge is ${said(most)} mm.` };
  const flat = flatOf(body, pt, a);
  k.forEach((i, j) => {
    let lo = bb.min[i] + EDGE, hi = bb.max[i] - EDGE; if (flat && flat.hi[i] - flat.lo[i] >= need[j]) { lo = Math.max(lo, flat.lo[i]); hi = Math.min(hi, flat.hi[i]); if (hi - lo < need[j]) { lo = bb.min[i] + EDGE; hi = bb.max[i] - EDGE; } }
    c[i] = Math.min(hi - need[j] / 2, Math.max(lo + need[j] / 2, pt[i])); moved = Math.max(moved, Math.abs(c[i] - pt[i]));
  });
  return moved > 4 ? { no: `${what} would run over the edge of the ${where}. Tap ${S2(Math.ceil(moved * 2) / 2)} mm further in, or ask for a smaller one.` } : { c, moved };
}
const dedupe = (project, f, r) => (r.ops && r.ops.length === 1 && r.ops[0].op === 'add_feature' ? { ...onceHere(project, f, r.ops[0].feature, r.say, r.ops[0].index), ...(r.warn ? { warn: r.warn } : {}) } : r);
const nearWhere = (moved) => (moved > 0.05 ? 'near' : 'on');

/** Vents centred on a point of a face. `pt` = [x,y,z], `face` = '+y' etc. `slide` = how far (mm) the row may be nudged inward to keep clear of an edge. */
function ventsAt(project, ctx, body, pt, face, count, label, slide = 4, want = {}) {
  const a = face[1], s = face[0] === '+' ? 1 : -1, under = underSpot(project, ctx, body, pt, face), bb = bodyBox(ctx, body), width = r2(Math.min(12, Math.max(1.2, want.width ?? 2.4))), pitch = r2(Math.max(width + 1.2, want.pitch ?? Math.max(4.6, width + 2.2))), margin = 3;
  const [longA, rowA] = TANGENTS[a], ai = AXI[a];
  let n = Math.max(1, Math.min(12, count));
  if (bb) n = Math.min(n, Math.max(0, Math.floor((bb.max[AXI[rowA]] - bb.min[AXI[rowA]] - 2 * margin - width) / pitch) + 1));
  const fit = n >= 1 && fitOnFace(bb, pt, face, Math.max(width, want.length ?? 16), pitch * (n - 1) + width, { margin, slide, minLong: Math.min(6, want.length ?? 6), minRow: width });
  if (!fit) return tooClose('vents', label);
  const { c, L, moved, ri } = fit;
  const wall = under ? under.thick : 0, all = bb ? 2 * (bb.max[ai] - bb.min[ai]) + 2 : 1000, tall = under ? wall + 2 * Math.min(1.5 * wall, caseBody(project, body) ? 9 : 3) : all; // past the wall on both sides, and no further than that
  const pos = [...c]; pos[ai] = pt[ai] - s * wall / 2; pos[ri] = c[ri] - pitch * (n - 1) / 2;
  const d = [0, 0, 0]; d[ri] = pitch;
  const op = { op: 'add_feature', feature: { type: 'slot', name: `${NAMES.vents} (${faceWord(face, project)})`, body, op: 'cut', length: S2(L), width: String(width), h: S2(tall), anchor: 'center', pos: pos.map(S2), rot: slotRotation(a, longA).map(String), pat: n > 1 ? 'linear' : 'none', patN: String(n), patD: d.map(S2) } };
  const area = Math.round(n * ((L - width) * width + Math.PI * (width / 2) ** 2));
  const fewer = n < count ? ` (fewer than the ${count} asked: narrow face)` : '', nudged = moved > 0.05 ? ` Nudged ${S2(moved)} mm inward, ${margin} mm clear of the edge.` : '';
  return plan([op], `Added ${n} vent slot${n > 1 ? 's' : ''} on the ${faceWord(face, project)} of ${body}. Each ${S2(L)} x ${width} mm, ${pitch} mm apart, about ${area} mm² open. Centred ${nearWhere(moved)} your spot${fewer}.${nudged}`);
}

// ───────────────────────── resizing and counting the vents that are already there (never a second set)
const DIM_WORDS = /\b(longer|shorter|wider|narrower|taller)\b/;
/** 'resize' | 'count' | null: is this a request to change existing vents (bigger, wider, more) rather than to add a set? */
function ventIntent(t) {
  if (!(VENTY.test(t) || /\bslots?\b/.test(t))) return null;
  if (/\b(fewer|less|more|extra|another|additional)\s+(?:\d+\s+)?(?:vents?|slots?)\b/.test(t) || /\b\d+\s+(?:more|fewer|extra)\s+(?:vents?|slots?)\b/.test(t)) return 'count';
  if (GROW.test(t) || SHRINK.test(t) || DIM_WORDS.test(t) || (changeIn(t) || {}).how === 'times' && !/\b(?:many|open|area|add)\b/.test(t)) return 'resize';
  return null;
}
const ventArea = (L, W, n) => Math.round(n * ((L - W) * W + Math.PI * (W / 2) ** 2));
const pitchOf = (x) => { const d = (x.patD || []).map(num); return d.length === 3 && d.every((v) => v != null) ? Math.hypot(...d) : 0; };
const noVents = (what, label) => plan([], `Nothing changed: no vents on ${label} to ${what} yet. Say "add vents here" first.`, { nochange: true, choices: [{ label: 'add vents here', text: 'add vents here' }] });

/** "Make these vents bigger / wider / smaller" on the rows given: update_feature on each, clamped so slots keep 1.2 mm of wall between them and stay on the face. */
function resizeVents(t, rows, project, ctx, label) {
  const amt = mmIn(t), grow = GROW.test(t) || /\blonger\b/.test(t), shrink = SHRINK.test(t) && !/\bless\b/.test(t) || /\b(smaller|narrower|shorter|shrink\w*)\b/.test(t);
  if (grow && shrink) return nothing('bigger or smaller? Say one of them.');
  const onlyW = /\b(wider|narrower)\b/.test(t), onlyL = /\b(longer|shorter|taller)\b/.test(t) && !onlyW;
  const ops = [], lines = [], capped = [], part = changeIn(t), share = part && part.how === 'times' ? part.k - 1 : null, sign = shrink || share < 0 ? -1 : 1;
  for (const x of rows) {
    const L0 = num(x.length) ?? 10, W0 = num(x.width) ?? 2.4, dW = onlyL ? 0 : share != null ? W0 * share : sign * (amt ?? 0.6), dL = onlyW ? 0 : share != null ? L0 * share : sign * (amt ?? 2), n = Math.max(1, Math.round(num(x.patN) || 1)), pitch = n > 1 ? pitchOf(x) : 0;
    const Wmax = pitch ? pitch - 1.2 : 12; let Lmax = 60;
    const bb = bodyBox(ctx, x.body);
    if (bb) { const v = rotXYZ([1, 0, 0], (x.rot || [0, 0, 0]).map((q) => num(q) || 0)), k = v.map(Math.abs).indexOf(Math.max(...v.map(Math.abs))); Lmax = Math.max(L0, bb.max[k] - bb.min[k] - 6); }
    const W1 = r2(Math.max(1.2, Math.min(Math.max(W0, Wmax), r2(W0 + dW)))), L1 = r2(Math.max(Math.min(6, L0), Math.min(Math.max(L0, Lmax), r2(L0 + dL))));
    if (r2(W0 + dW) !== W1 && dW > 0) capped.push(`slots ${S2(pitch)} mm apart stop at ${S2(W1)} mm wide, keeping 1.2 mm of wall`);
    if (r2(L0 + dL) !== L1 && dL > 0) capped.push(`${S2(L1)} mm is as long as fits the face with a 3 mm margin`);
    if (r2(W0 + dW) < W1 - 0.005 && dW < 0) capped.push(`${S2(W1)} mm is the narrowest slot that prints open`);
    if (r2(L0 + dL) < L1 - 0.005 && dL < 0) capped.push(`${S2(L1)} mm is the shortest`);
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
function partVerbs(t, raw, f, project, label, comp, open) {
  const a = project.assets && project.assets[f.asset]; if (!a || !a.parts[f.i]) return null;
  const base = { asset: f.asset, part: f.i }, nm = a.parts[f.i].name, partWord = /\b(part|component)\b/.test(t), own = partWord || !open;
  if (/\brename\b/.test(t)) {
    const m = /\brename\b.*?\b(?:to|as)\s+["“]?(.+?)["”]?\s*[.!]?$/i.exec(raw || t);
    const lead = unreadWords(t.slice(0, t.search(/\brename\b/)), /^$/); // the words before it: what comes after is the name
    if (!m) return plan([], `Pointing at ${label}: say the new name, for example "rename this to J1". Nothing changed.`, { nochange: true });
    return withSpare(plan([{ op: 'rename_part', ...base, name: m[1].trim() }], `Renaming "${nm}" to "${m[1].trim()}".`), lead);
  }
  if (/\b(unhide|show|reveal)\b/.test(t)) return plan([{ op: 'set_part_visible', ...base, visible: true }], `Showing "${nm}".`);
  if (/\bhide\b/.test(t)) return plan([{ op: 'set_part_visible', ...base, visible: false }], `Hiding "${nm}" (it is still in the assembly; say "show it" to bring it back).`);
  if (/\b(delete|remove|get rid of)\b/.test(t) && (/\bdelete\b/.test(t) || own) && !OPENING.test(t) && !ROOM.test(t) && !VENTY.test(t))
    return plan([{ op: 'delete_part', ...base }], `Deleting "${nm}" from the assembly (Undo brings it back).`);
  if (/\b(move|nudge|shift|slide|push)\b/.test(t) && own && !OPENING.test(t) && !ROOM.test(t)) {
    const d = moveIn(t, 'case'), amt = amountIn(maskNames(t, []).text), step = amt ? amt.mm : 1, on = onBoard(a, f.i).length;
    if (!d) return plan([], `Which way should ${label} move? Tap a direction.`, { nochange: true, choices: ['up', 'down', 'left', 'right', 'forward', 'back'].map((w) => ({ label: w, text: `move this part ${w} ${S2(step)} mm` })) });
    const ways = movesIn(t, (p) => moveIn(p, 'case')).map((q) => ({ ...q.dir, mm: q.mm ?? step })), by = {}; for (const q of ways) by[q.key] = r2((by[q.key] || 0) + q.sign * q.mm);
    return plan([{ op: 'move_part', ...base, ...by }], `Moving ${on ? `the board and ${on === 1 ? 'the part' : `the ${on} parts`} on it` : `"${nm}"`} ${wayWords(ways)}.`);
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
/** "this uses 2 W", "make it stick out", "this is a USB-C port": the same sentence with the part's own name, read by the whole-design rules, when every step it gives is about this part. */
function byName(raw, f, comp, project, ctx) {
  const said = String(raw).replace(/\b(?:this|it|that)\b(?:\s+(?:part|component|connector|port|socket|chip|one|opening)\b)?/i, comp.name); if (said === String(raw)) return null;
  let r; try { r = localPlan(said, project, { nested: true, bodies: ctx.bodies }); } catch (_) { return null; }
  const mine = (o) => o.part === comp.name || o.asset === f.asset && o.part === f.i || o.name === comp.name || !!(o.item && o.item.target && o.item.target.pcb === comp.name) || !!(o.component && o.component.name === comp.name);
  return r.ops.length && r.ops.every(mine) && !/Not used:/.test(r.say) ? { handled: true, ops: r.ops, say: r.say } : null;
}
/** The sizes a sentence gives an opening: [{ k: 'w' | 'h', how: 'set' | 'by', mm }]. "14 by 6 mm", "14 mm wide", "2 mm wider", and "wider" alone, which is 1 mm. "Bigger" is every side and is not here. */
function openingSizes(t, amt) {
  const part = changeIn(t); if (part && part.how === 'times') { const w = /\b(?:wide|wider|width|narrow\w*)\b/.test(t), h = /\b(?:tall|taller|high|higher|height|shorter|lower)\b/.test(t); return (w === h ? ['w', 'h'] : [w ? 'w' : 'h']).map((k) => ({ k, how: 'times', f: part.k })); }
  const d = dimsIn(t), { bound } = sizesIn(t).find((s) => s.row) || {}; if (d.pair) return [{ k: 'w', how: 'set', mm: d.pair[0], bound }, { k: 'h', how: 'set', mm: d.pair[1], bound }];
  const side = (axis, text) => (axis === 'height' || /\bshort/.test(text) ? 'h' : 'w'), l = sizesIn(t).map((s) => ({ k: side(s.axis, s.text), how: s.how, mm: s.mm, bound: s.bound })); if (l.length) return l;
  const noun = /\bwidth\b/.test(t) !== /\bheight\b/.test(t) && (/\bwidth\b/.test(t) ? 'w' : 'h'); if (noun && (GROW.test(t) || SHRINK.test(t))) return [{ k: noun, how: 'by', mm: (SHRINK.test(t) ? -1 : 1) * (amt ?? 1) }];
  if (/\b(?:bigger|larger|smaller|enlarge\w*|expand|shrink\w*|snugger|tighter|increase|decrease|reduce|grow)\b/.test(t)) return [];
  const one = (k, up, down) => (up.test(t) ? [{ k, how: 'by', mm: amt ?? 1 }] : down.test(t) ? [{ k, how: 'by', mm: -(amt ?? 1) }] : []);
  return [...one('w', /\b(?:wider|widen\w*)\b/, /\bnarrow(?:er)?\b/), ...one('h', /\btaller\b/, /\bshorter\b/)];
}
function planPartOwn(t, f, project, ctx, raw) {
  const tr = topicReply(t, f, project); if (tr) return tr;
  const label = plainLabel(project, f), comp = componentFor(project, f);
  const pv = partVerbs(t, raw, f, project, label, comp, comp && openingOf(project, comp)); if (pv) return pv;
  const pm = comp && planMeaning(raw || t, project, { part: comp.name }); // E7: "label this port USB", "add a button here", "tag this as USB-C"
  if (pm) return { handled: true, ops: pm.ops, say: pm.say, ...(pm.ops.length ? {} : { nochange: true }) };
  // something in the top of the case above this part: a hole, a window, letters
  if (comp && enc(project) && /\b(?:over|above|on top of)\s+(?:this|it|that|the (?:part|chip|connector|component))\b/.test(t) && !VENTY.test(t) && !/\bslots?\b/.test(t) && /\b(?:holes?|windows?|cut-?outs?|openings?|label|text|engrave|emboss|write|rib|boss|thick\w*)\b/.test(t) && !/\b(?:rib|boss|thick)\w*\b.*\bopening/.test(t)) {
    const body = topBody(enc(project)), shell = bodyBox(ctx, body); if (!shell) return nothing('the case is not built yet, so I cannot see where its top is. Wait for the build and ask again.');
    const [x0, x1, , , z0, z1] = comp.box, u = t.replace(/\b(?:over|above|on top of)\s+(?:this|it|that|the \w+)\b/, 'here').replace(/\bopenings?\b/, 'window'), q0 = { kind: 'point', body, point: [(x0 + x1) / 2, shell.max[1], (z0 + z1) / 2], normal: [0, 1, 0], face: '+y' };
    const p = dedupe(project, q0, planPointOwn(u, q0, project, ctx, String(raw || t).replace(/\b(?:over|above|on top of)\s+(?:this|it|that|the \w+)\b/i, 'here'))); if (!p.help) return p;
  }
  if (TEXTY.test(t)) return plan([], `Pointing at ${label}: nothing changed. Text and labels go on the case, not on a part. Tap a spot on the shell, then say "add a label recess here" for a blank pocket.`, { nochange: true, choices: [pickChip] });
  if (enc(project) && /\bwalls?\b/.test(t) && (GROW.test(t) || SHRINK.test(t) || /\b(thick\w*|thin\w*|stronger|sturdier)\b/.test(t))) {
    const ch = [...(comp ? [{ label: 'more room', text: 'more room around this' }] : []), { label: 'thicker walls (whole case)', text: 'thicker walls', focus: { kind: 'body', name: enc(project).body || 'Shell' } }, pickChip];
    return plan([], `Pointing at ${label}: nothing changed. A wall is one number for the whole case (${S2(wallOf(project))} mm now). Say "more room around this" for space, or "thicker walls" for the case. To thicken one spot, tap it and say "thicker here".`, { nochange: true, choices: ch });
  }
  if (noEnclosure(project) || !comp) return help(project, f, ctx, label);
  const open = openingOf(project, comp), now = open && openingNow(project, comp), ov = portOverride(project.pcb, comp.name) || {};
  const pads0 = portPads(ov);
  const extra0 = Number((project.pcb.partClearance || {})[comp.name]) || 0;
  const noOpening = (what) => nothing(`${label} has no opening in the case${open ? '' : ' (it does not reach an edge of the board)'}, so there is nothing to ${what}. I can give it "more room around this" or "add vents over it".`);
  const amt = mmIn(t);

  // vents over this part (the top of the case above it); bigger / wider / more resizes the ones already there
  if (/\bvent|\bgrille|\bventilat|\bairflow holes?\b/.test(t)) {
    const [x0, x1, , , z0, z1] = comp.box, bodyName = enc(project) ? topBody(enc(project)) : 'Shell', shell = bodyBox(ctx, bodyName);
    if (!shell) return nothing('the case is not built yet, so I cannot see where its top is. Wait for the build and ask again.');
    const pt = [(x0 + x1) / 2, shell.max[1], (z0 + z1) / 2], vi = ventIntent(t);
    if (vi) return ventChange(vi, t, ventRows(project, bodyName, pt), project, ctx, label, `the case over ${label}`);
    const n = (t.match(/\b(\d+)\s*(?:vents?|slots?)/) || [])[1];
    return dedupe(project, { body: bodyName, point: pt }, ventsAt(project, ctx, bodyName, pt, '+y', n ? +n : 5, `the ${faceWord('+y', project)} over ${label}`, 14));
  }
  // restore / remove the opening
  if (/\b(restore|put back|reopen|re-open|bring back|reset)\b/.test(t) && (OPENING.test(t) || /\bit\b|\bthis\b/.test(t)) || now && now.removed && /^(?:please |now |no,? )*(?:open|uncover|unblock)\b(?: (?:it|this|that|the (?:opening|hole|port|connector)))?(?: (?:up|again|back))*(?: please)?$/.test(t)) {
    if (!open) return noOpening('restore');
    if (!now.removed && !ov.shift && ov.pad == null && ov.padW == null && ov.padH == null) return nothing(`the opening for ${label} is already the default size and place.`);
    return plan([{ op: 'set_port', part: comp.name, reset: true }], `Opening for ${label} put back to the default size and place.`);
  }
  if (/\b(remove|delete|close|seal|fill|block|get rid of|no|without)\b/.test(t) && (OPENING.test(t) || /\b(it|this)\b/.test(t)) && !ROOM.test(t)) {
    if (!open) return noOpening('close');
    if (now.removed) return nothing(`the opening for ${label} is already closed.`);
    return plan([{ op: 'set_port', part: comp.name, remove: true }], `Closed the opening for ${label}. The wall is solid there now; the connector cannot be reached from outside. Say "restore the opening" to bring it back.`);
  }
  // move the opening: no direction given, so ask which way (chips)
  if (/\b(move|shift|nudge|slide|push|offset)\b/.test(t) && !DIRS.some(([, re]) => re.test(t)) && (OPENING.test(t) || OPEN_NOUN.test(t) || /\b(it|this)\b/.test(t)) && !ROOM.test(t)) {
    if (!open) return noOpening('move');
    if (now.removed) return nothing(`the opening for ${label} is closed. Say "restore the opening" first.`);
    const st = amt != null ? amt : 1, ch = ['up', 'down', 'left', 'right'].map((d) => ({ label: d, text: `move the opening ${d} ${S2(st)} mm` }));
    return plan([], `Which way should the opening for ${label} move? Tap a direction (seen in the ${faceWord(open.dir, project)[0].toUpperCase() + faceWord(open.dir, project).slice(1)} view).`, { nochange: true, choices: ch });
  }
  // move the opening
  const dir = /\b(move|shift|nudge|slide|push|raise|lower|drop|offset)\b/.test(t) ? DIRS.find(([, re]) => re.test(t)) : null;
  if (dir) {
    if (!open) return noOpening('move');
    if (now.removed) return nothing(`the opening for ${label} is closed. Say "restore the opening" first.`);
    const step = amt != null ? amt : 1, n = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] }[open.dir];
    const upV = [0, 1, 0]; // a case stands with y up, so up is up in the view of every wall
    const right = [n[1] * upV[2] - n[2] * upV[1] || 0, n[2] * upV[0] - n[0] * upV[2] || 0, n[0] * upV[1] - n[1] * upV[0] || 0].map((q) => -q); // (-n) x up: to the right looking at the side from outside
    const way = (w) => (w === 'up' ? upV : w === 'down' ? upV.map((q) => -q) : w === 'right' ? right : right.map((q) => -q)), ways = movesIn(t, (p) => (DIRS.find(([, re]) => re.test(p)) || [null])[0]).map((q) => ({ word: q.dir, mm: q.mm ?? step }));
    const cur = ov.shift || [0, 0, 0], next = cur.map((q, i) => r2(q + ways.reduce((a, w) => a + way(w.word)[i] * w.mm, 0)));
    if (next.some((q) => Math.abs(q) > PORT_SHIFT_MAX)) return nothing(`the opening is already ${PORT_SHIFT_MAX} mm from the connector, the furthest I allow.`);
    // does the moved opening still cover the connector? (the part does not move, only the hole)
    const b0 = open.box, [x0, x1, y0, y1, z0, z1] = comp.box, cb = [x0, x1, y0, y1, z0, z1], axis = AXI[open.dir[1]], miss = [];
    for (const k of [0, 1, 2]) if (k !== axis) { const lo = b0[k * 2] + next[k] - cb[k * 2], hi = cb[k * 2 + 1] - (b0[k * 2 + 1] + next[k]); if (lo > 0.05) miss.push([k, 'min', lo]); if (hi > 0.05) miss.push([k, 'max', hi]); }
    const word = ([k, side, mm]) => `${S2(mm)} mm on the ${upV[k] ? ((side === 'max') === (upV[k] > 0) ? 'upper' : 'lower') : ((side === 'max') === (right[k] > 0) ? 'right' : 'left')} side`;
    const warn = miss.length ? `The opening no longer covers it: short by ${miss.map(word).join(' and ')}. The connector did not move; ask for "bigger opening", or move it back.` : '';
    return plan([{ op: 'set_port', part: comp.name, shift: next }], `Moved the opening for ${label} ${wayWords(ways)} (seen in the ${faceWord(open.dir, project)[0].toUpperCase() + faceWord(open.dir, project).slice(1)} view).`, { warn });
  }
  // room around the part
  if (ROOM.test(t) && !OPENING.test(t.replace(/\bgap\b/, ''))) {
    const c = changeIn(t); if (!(c || GROW.test(t) || SHRINK.test(t) || /\b(give|add|need|want|extra)\b/.test(t))) return help(project, f, ctx, label);
    const have = clrOf(project) + extra0; if (c && c.bound && applyChange(c, have, 0) === have) return nothing(heldText(`the room around ${label} is`, have, c));
    const less = c && c.how !== 'set' && applyChange(c, have, 0.5) < have || c && c.how === 'set' && c.mm < have; // "1 mm clearance" is what it ends at, "1 mm more room" is added
    const next = Math.max(0, Math.min(PART_CLEARANCE_MAX, r2((c ? applyChange(c, have, 0.5) : have + 0.5) - clrOf(project))));
    if (next === extra0) return nothing(less ? `${label} has no extra room to take away (the case already uses its base clearance of ${S2(clrOf(project))} mm).` : `${label} already has the most extra room I allow (${PART_CLEARANCE_MAX} mm).`);
    return plan([{ op: 'set_part_clearance', part: comp.name, mm: next }], `Room around ${label}: ${S2(clrOf(project) + extra0)} -> ${S2(clrOf(project) + next)} mm all round. Case ${S2(clrOf(project))} mm plus ${S2(next)} mm for this part. The shell steps out to keep its wall.`);
  }
  // bigger / smaller opening
  const grow = GROW.test(t), shrink = SHRINK.test(t), sized = openingSizes(t, amt);
  if (sized.length && open && !now.removed && (OPENING.test(t) || OPEN_NOUN.test(t) || /\b(?:it|this)\b/.test(t) || sized.every((q) => q.how !== 'set'))) {
    const wide = portWide(open.dir), a = AXI[open.dir[1]], at = { w: wide, h: [0, 1, 2].find((k) => k !== a && k !== wide) }, op = { op: 'set_port', part: comp.name }, said = [], short = [];
    for (const q of sized) {
      const k = at[q.k], part = r2(comp.box[2 * k + 1] - comp.box[2 * k]), is = r2(now.box[2 * k + 1] - now.box[2 * k]), want = q.bound ? (q.bound === 'least' ? Math.max(is, q.mm) : Math.min(is, q.mm)) : q.how === 'set' ? q.mm : q.how === 'times' ? r2(is * q.f) : r2(is + q.mm), next = r2(Math.max(0, Math.min(PORT_PAD_MAX, (want - part) / 2))), word = q.k === 'w' ? ['wide', 'wider', 'narrower'] : ['tall', 'taller', 'shorter']; if (q.bound && want === is) { short.push(`the opening for ${label} is ${S2(is)} mm ${word[0]}, ${q.bound === 'most' ? 'within' : 'at least'} the ${S2(q.mm)} mm asked, so it stays`); continue; }
      if (r2(part + 2 * next) < want - 0.02) short.push(`${S2(r2(part + 2 * next))} mm ${word[0]} is the most I allow (${PORT_PAD_MAX} mm past the connector on each side), not ${S2(want)} mm`); else if (part > want + 0.02) short.push(`the connector itself is ${S2(part)} mm ${word[0]}, so its opening cannot be ${S2(want)} mm`);
      const by = r2(part + 2 * next - is); if (Math.abs(by) < 0.02) continue;
      op[q.k === 'w' ? 'pad_w' : 'pad_h'] = next; said.push(`${S2(Math.abs(by))} mm ${by > 0 ? word[1] : word[2]}`);
    }
    if (!said.length) return nothing(short.length ? `${short.join(' and ')}.` : `the opening for ${label} is already that size.`);
    return plan([op], `Opening for ${label}: ${said.join(' and ')} in total, half on each side.${short.length ? ` ${short.map((q) => q[0].toUpperCase() + q.slice(1)).join('. ')}.` : ''}`);
  }
  const oc = !sized.length && amt != null && changeIn(t);
  if (oc && oc.how === 'set' && open && !now.removed && (OPENING.test(t) || OPEN_NOUN.test(t))) { const k = AXI[open.dir[1]], w = portWide(open.dir), size = (q) => S2(r2(now.box[2 * q + 1] - now.box[2 * q])); return nothing(`the opening for ${label} is ${size(w)} mm wide and ${size([0, 1, 2].find((q) => q !== k && q !== w))} mm tall. Say which one to set, like "make the opening ${S2(amt)} mm wide".`); }
  if ((grow || shrink) && !(grow && shrink)) {
    if (!open) return noOpening(grow ? 'enlarge' : 'shrink');
    if (now.removed) return nothing(`the opening for ${label} is closed. Say "restore the opening" first.`);
    const step = amt != null ? amt : 0.5, to = (p) => Math.max(0, Math.min(PORT_PAD_MAX, r2(p + (grow ? step : -step)))), next = { w: to(pads0.w), h: to(pads0.h) };
    if (next.w === r2(pads0.w) && next.h === r2(pads0.h)) return nothing(grow ? `the opening for ${label} is at its largest (${PORT_PAD_MAX} mm bigger than the part).` : `the opening for ${label} is at its snuggest (${S2(pads0.w)} mm bigger than the part).`);
    const d = r2(Math.abs(next.w - pads0.w)), dh = r2(Math.abs(next.h - pads0.h)), one = next.w === next.h;
    return plan([one ? { op: 'set_port', part: comp.name, pad: next.w } : { op: 'set_port', part: comp.name, pad_w: next.w, pad_h: next.h }], `${S2(d)} mm ${grow ? 'bigger' : 'smaller'} on each side: ${S2(d * 2)} mm ${grow ? 'wider' : 'narrower'} and ${S2(dh * 2)} mm ${grow ? 'taller' : 'shorter'} in total.${one && pads0.w === pads0.h ? ` Opening for ${label}: ${S2(pads0.w)} -> ${S2(next.w)} mm larger than the part, on every side.` : ''}${amt != null && Math.max(d, dh) < amt - 0.01 ? ` That is as far as it goes, not the ${S2(amt)} mm asked for.` : ''}`);
  }
  return byName(raw || t, f, comp, project, ctx) || help(project, f, ctx, label);
}

function planPoint(t, f, project, ctx, raw) {
  const tr = topicReply(t, f, project); if (tr) return tr;
  if (OPEN_NOUN.test(t) && !VENTY.test(t) && !/\bcut-?outs?\b/.test(t)) {
    const adds = /\b(?:add|put|cut|new|create|place|drill|make (?:an?|another))\b/.test(t) && !/\b(?:room|space|mm (?:to|on))\b/.test(t), cutIt = adds && t.replace(/\b(?:openings?|apertures?)\b/, 'hole'); // an opening at a spot is a hole of a size
    if (adds && !/\b(?:holes?|windows?)\b/.test(cutIt)) return nothing('how large should it be? Say the size, like "cut a 14 by 7 mm hole here".');
    if (adds && !/\d\s*(?:mm|x|by|×)|\bm\d\b/.test(cutIt) && !FOR_THING.test(cutIt) && !PORT_HOLE.test(cutIt)) return nothing('how large should the opening be? Say the size, like "cut a 14 by 7 mm hole here".');
    if (adds) { const r = dedupe(project, f, planPointOwn(cutIt, f, project, ctx, raw)), a = r.ops && r.ops.find((o) => o.op === 'add_feature'); return a ? withSpare(r, othersIn(t, a.feature)) : r; }
    return viaOpening(t, f, project, ctx); // "make this opening bigger": the opening nearest the spot, not a shell edit
  }
  const r = dedupe(project, f, planPointOwn(t, f, project, ctx, raw)), a = r.ops && r.ops.find((o) => o.op === 'add_feature'); return a ? withSpare(r, othersIn(t, a.feature)) : r;
}
const GONE = [ // what can be taken away at a spot: the words for it, and the steps they mean
  [/\b(?:vents?|grilles?|slots?|air ?holes?)\b/, (x) => x.type === 'slot' || x.type === 'slot_hole', 'vents'], [/\b(?:holes?|bores?|drillings?)\b/, (x) => FAMILY.includes(x.type), 'hole'], [/\b(?:windows?|cut-?outs?)\b/, (x) => x.type === 'rect_hole', 'window'],
  [/\b(?:boss(?:es)?|standoffs?|posts?|pillars?)\b/, (x) => x.type === 'standoff', 'boss'], [/\bribs?\b|\bridge\b/, (x) => x.type === 'box' && /^Rib/.test(x.name), 'rib'], [/\b(?:pads?|patch(?:es)?|thick\w*|reinforce\w*)\b/, (x) => x.type === 'box' && /^Thicker/.test(x.name), 'thicker patch'],
  [/\b(?:labels?|recess(?:es)?|pockets?|text|lettering|writing|engraving)\b/, (x) => x.type === 'text' || x.type === 'box' && /^Label/.test(x.name), 'label'],
];
const TAKE = /\b(?:remove|delete|get rid of|scrap|erase|undo|fill(?: in)?|take (?:it|this|them|that|the \w+) (?:out|away|off)|take (?:out|away|off))\b/;
function removeAt(t, f, project, near, label) {
  const can = 'I can remove vents, holes, windows, bosses, ribs, thicker patches and labels that sit there', g = GONE.filter(([re]) => re.test(t));
  const other = [...(t.match(/\b(?:lid|cap|cover|base|board|pcb|case|shell|body|enclosure|housing|box|parts?)\b/g) || []), ...unreadWords(t.replace(TAKE, ' '), /^(?:vents?|slots?|grilles?|air|holes?|airholes?|bores?|drillings?|windows?|cut-?outs?|boss|bosses|standoffs?|posts?|pillars?|ribs?|ridge|pads?|patch|patches|thick\w*|reinforce\w*|labels?|recess\w*|pockets?|text|lettering|writing|engraving|undo|feature|step|spot|row|round|rect\w*|square|screw|last|of)$/)];
  if (other.length) return nothing(`${quoted(other)} at ${label} is not something I can take away. ${can}.`);
  const want = g.length ? near.filter((x) => g.some(([, is]) => is(x))) : near;
  if (!want.length) return nothing(`nothing added there to remove on ${label}. ${can}.`);
  const kinds = [...new Set(want.map((x) => (GONE.find(([, is]) => is(x)) || [0, 0, 'step'])[2]))];
  if (!g.length && kinds.length > 1) return plan([], `Pointing at ${label}: which one should go, the ${kinds.join(' or the ')}? Nothing changed yet.`, { nochange: true, choices: kinds.map((k) => ({ label: `remove the ${k}`, text: `remove the ${k} here` })) });
  const auto = want.some((x) => /^Vents( low)?$/.test(x.name) && !NAME_RE.test(x.name)) ? ' (the vents the enclosure design made come back if you redesign the enclosure)' : '';
  return plan(want.map((x) => ({ op: 'remove_feature', id: x.id })), `Removed ${want.map((x) => `"${x.name}"`).join(', ')}${auto}.`);
}
const kindOf = (x) => (x.type === 'text' || /^Label/.test(x.name) ? 'label' : x.type === 'slot' ? 'vents' : FAMILY.includes(x.type) ? 'hole' : x.type === 'standoff' ? 'boss' : /^Rib/.test(x.name) ? 'rib' : 'pad');
/** The other things a sentence names beside the one that was made ("a boss with a rib"), so the reply can say they were not. */
const othersIn = (t, x) => [['vents', /\b(?:vents?|grilles?)\b/], ['hole', /\b(?:holes?|windows?)\b/], ['boss', /\b(?:boss(?:es)?|standoffs?)\b/], ['rib', /\bribs?\b/], ['label', /\b(?:label|lettering|text)\b/]].filter(([k, re]) => k !== kindOf(x) && re.test(t) && !(k === 'hole' && (kindOf(x) === 'boss' || /\bair ?hole/.test(t)))).map(([, re]) => re.exec(t)[0]);
/** Real letters on the tapped face: 'engrave "ON" here', "label this POWER", "write HELLO here". null when the sentence says no words to write. */
const LETTERS = /^(?:engrave\w*|emboss\w*|write|letters?|lettering|label|print|text|words?|name|says?|saying|reads?|reading|as|sign|tall|high|size|place|spot|point|face|wall|top|bottom|side|front|back|rear|left|right|center(?:ed)?|centre(?:d)?)$/;
const MY_NAME = /^\s*(?:please\s+)?(?:put|add|place|engrave|emboss|write|print)\s+(?:my|our|the|a|his|her|their)\s+(?:\w+\s+){0,2}?(?:names?|initials|title|words?|text)\s+(?:here|there|(?:on|onto|in|into|at)\s+(?:it|this|that|here|the\s+\w+))\s*[.!]?$/i;
function lettersAt(t, raw, f, project, ctx, label) {
  const src0 = String(raw || t).trim(); if (MY_NAME.test(src0)) return nothing('say the words to put here, like engrave "ACME" here.');
  const L = quotesIn(src0).length ? {} : letterSize(inMm(src0)), src = L.size ? L.rest.replace(/\s*,\s*$/, '') : src0; if (L.size && /^(?:please\s+)?(?:engrave|emboss|write|print|letter)(?:\s+(?:this|it|that|here|there))*$/i.test(src)) return nothing('say the words to put here, like engrave "ACME" here.');
  const q0 = quotesIn(src)[0], q = q0 && [q0.whole, q0.text];
  const m = q || /^\s*(?:please\s+)?(?:engrave|emboss|write|letter|label|print)\s+(?:(?:this|here|it|that|the (?:spot|face|wall))\s+)?(?:as\s+|with\s+|saying\s+)?(?!recess|pocket)(\S.*?)(?:\s+(?:on|in|into|onto|at)\s+(?:this|it|that|here|the \w+))?(?:\s+(?:here|there|in letters|in text))*\s*[.!]?$/i.exec(src) || /\b(?:text|label|lettering|sign)\s+(?:(?:here|there)\s+)?(?:that\s+)?(?:says?|saying|reads?|reading)\s+(\S.*?)(?:\s+(?:here|there))?\s*[.!]?$/i.exec(src);
  let words = m && (q ? q[1].trim() : labelWords(m[1])); if (m && !words) return nothing('say the words to put here, like engrave "ACME" here.'); if (!words) return null;
  let size = L.size || null; if (!q && !size) { const h = new RegExp(`(?:\\s+(?:here|there))?(?:\\s+(?:in|at|with))?\\s+${N}\\s*mm(?:\\s+(?:tall|high|letters|text))*$`, 'i').exec(words); if (h) { size = +h[1]; words = words.slice(0, h.index).trim(); } } else if (q) { const a = amountIn(inMm(src.replace(q[0], ' ').toLowerCase())); if (a) size = a.mm; }
  const other = src.replace(m[0], ' ').replace(/[^\w\s."']+/g, ' ').toLowerCase(), more = other.match(/\b(?:holes?|slots?|vents?|boss(?:es)?|standoffs?|posts?|ribs?|pads?|windows?|recess|pocket)\b/); if (more) return nothing(`two things at once here (the letters and the ${more[0]}): say one of them first.`);
  if (!words || /^(?:this|it|that|here|there|text|a label|something|recess|label|logo|a logo|the logo)$/i.test(words)) return null;
  const ax = FACE_AXES[f.face], u = ax && ax.u.findIndex((v) => v), v = ax && ax.v.findIndex((w) => w), bb = bodyBox(ctx, f.body); let sz = null, at = null; if (!ax) return null;
  let clean; try { clean = cleanText(words); } catch (e) { return nothing(`${e.message}.`); }
  for (const h of size ? [size] : [5, 4, 3]) {
    const e = textExtent(clean, h, 0.6), c = [...f.point]; let ok = true;
    if (bb) for (const [k, w] of [[u, e.w], [v, e.h]]) { const lo = bb.min[k] + 2 + w / 2, hi = bb.max[k] - 2 - w / 2; if (lo > hi) { ok = false; break; } const x = Math.min(hi, Math.max(lo, c[k])); if (Math.abs(x - c[k]) > 6) { ok = false; break; } c[k] = x; }
    if (ok) { sz = h; at = c; break; }
  }
  if (!at) return nothing(`"${words}" does not fit at ${label}${size ? ` in ${S2(size)} mm letters` : ''}. Pick a spot with more room, or fewer letters.`);
  const mode = /\bemboss/i.test(src) ? 'emboss' : 'engrave';
  const left = unreadWords(q ? other.replace(new RegExp(`${N}\\s*mm\\b`, 'g'), ' ') : other, LETTERS); return withSpare(plan([{ op: 'add_text', text: words, face: f.face, at: at.map(r2), body: f.body, mode, size: sz }], `${mode === 'emboss' ? 'Embossed' : 'Engraved'} "${clean}" on the ${faceWord(f.face, project)} of ${f.body}, ${S2(sz)} mm tall, where you pointed.`), left);
}

/** The rear of a sleeve is the cap's plate in a thin rim of the shell: what is put on the plate goes into the cap, or it cuts nothing. null when the point is not over it. A row of vents never fits on the rim. */
function capUnder(project, f, row = false) {
  const e = enc(project), C = f.face === '+x' && e && f.body === (e.body || 'Shell') ? caseFaces(project) : null; if (!C || C.arch !== 'sleeve') return null;
  const [x, y, z] = f.point, w = C.wall, cap = C.bodyOf('+x', f.point);
  return cap && cap !== f.body && (row || [[-w, -w], [-w, w], [w, -w], [w, w]].every(([a, b]) => C.holds('+x', [x, y + a, z + b]))) ? cap : null;
}
const PORTS = '(usb[- ]?c|usb[- ]?a|(?:micro|mini)[- ]?usb|usb|hdmi|button|switch|led|jack|power|ethernet|cable|plug|connector|antenna|speaker|camera|display|screen)(?:\\s+(?:port|connector|socket|plug|jack|cable))?', PORT_HOLE = new RegExp(`\\b(?:an?|the|one)\\s+${PORTS}\\s+(?:hole|opening|cut-?out)\\b|\\b(?:an?|the|one)\\s+(?:hole|opening|cut-?out)\\s+for\\s+(?:an?|the|my)\\s+${PORTS}\\b`);
const FOR_THING = /\bhole\b[^,;]*?\bfor\s+(?:an?|the|my|some)\s+([a-z][\w -]*?)(?:\s+(?:here|there))?\s*$|\b(?:an?|the|one)\s+((?:[a-z][\w-]*\s+)?(?:knob|gland|grommet|pot|potentiometer|encoder|fuse|rocker|toggle|joystick|buzzer|dial|lock|rod|pipe|tube|hose|wire|strap|sensor|lens|lamp|socket))\s+hole\s+here\b/, PLAIN_THING = /\b(?:screws?|bolts?|air|cooling|vent\w*|round|square|rect\w*|small|big|through|plain|drill\w*|mount\w*|countersunk|counterbored|blind|m\d)\b/;
function planPointOwn(t0, f, project, ctx, raw) {
  const port = PORT_HOLE.exec(t0), what = port && !/\d\s*(?:mm|x|by)|\bm\d\b/.test(t0.replace(port[0], ' ')) && !/\b(?:make|bigger|smaller|wider|this|that)\b/.test(t0) ? (port[1] || port[2]).replace(/[- ]+/g, ' ') : '';
  if (what && /^usb c$/.test(what)) { const [u] = WIZARD_DEFAULTS.ports, r = planPointOwn(t0.replace(port[0], `a ${u.w} by ${u.h} mm hole`), f, project, ctx, raw); return r.ops && r.ops.length ? { ...r, say: `${r.say} That is the size for a USB-C plug to reach the socket.` } : r; }
  if (what) return nothing(`how large should the ${/usb|hdmi|led/.test(what) ? what.replace(/usb|hdmi|led/g, (w) => w.toUpperCase()) : what} ${/opening/.test(t0) ? 'opening' : 'hole'} be? Say the size, like "add a 12 mm hole here" or "cut a 14 by 7 mm hole here".`);
  const use = FOR_THING.exec(t0), thing = use && (use[1] || use[2]); if (thing && !/\d\s*(?:mm|x|by|×)|\bm\d\b/.test(t0) && !PLAIN_THING.test(thing) && !/\b(?:make|bigger|smaller|wider|this|that)\b/.test(t0)) return nothing(`how large should the hole for the ${thing.replace(/\b(pg) ?(\d+)\b/, (m, a, b) => `PG${b}`)} be? Say the size, like "add a 12 mm hole here" or "cut a 14 by 7 mm hole here".`);
  const t = /\b(?:label|text|recess|sticker|blank)\b/.test(t0) ? t0 : t0.replace(/\b(?:slit|channel|groove|notch)\b/g, 'slot').replace(/\bpocket\b/g, 'hole'), pocket = t !== t0 && /\bpocket\b/.test(t0); // other words for a slot, and for a hole that stops
  const label = plainLabel(project, f), body = f.body, face = f.face, near = removable(project, f), side = faceWord(face, project);
  if (TAKE.test(t)) return removeAt(t, f, project, near, label);
  const vi = !/\b(hole|boss|standoff|post|rib|pad)\b/.test(t.replace(/\bair ?holes?\b/, '')) && ventIntent(t); // "make these vents bigger": the vents that are there, not another set
  if (vi && !(/\bslot\b/.test(t) && near.some((x) => x.type === 'slot_hole'))) return ventChange(vi, t, ventRows(project, body, f.point), project, ctx, label, label);
  const q = readSpot(t), d = q.d;
  const on = /\b(?:on|in|into|through|at|to)\s+the\s+(top|bottom|underside|front|back|rear|left|right)\b/.exec(t) || /\bthe\s+(top|bottom|underside|front|back|rear|left|right)(?:\s+(?:side|face|wall|end))?\s+(?:\w+\s+){0,3}(?:thick\w*|strong\w*|stiff\w*|sturd\w*|smooth\w*|round\w*)\b/.exec(t), e = enc(project), cap = e && (e.capBody || 'Cap');
  if (on && sideOf(on[1], frameOfProject(project)) !== face) return nothing(`you pointed at the ${side} of ${body}, not the ${on[1]}. Tap the ${on[1]} and say it again.`);
  if (e && (/\b(?:lid|cap|cover)\b/.test(t) && body !== cap && face !== '+y' || /\bbase\b/.test(t) && body === cap)) return nothing(`you pointed at ${body}. Tap the ${body === cap ? 'base' : 'lid'} and say it again.`);
  if (pocket && q.d.deep == null && !TAKE.test(t) && !/\bthis (?:hole|pocket)\b/.test(t)) return nothing(`a pocket needs a depth. Say it like "cut a ${q.d.pair ? `${S2(q.d.pair[0])} by ${S2(q.d.pair[1])}` : '20 by 10'} mm pocket here, 2 mm deep".`);
  const sign = /^\s*(?:put|add|place)\s+([A-Z][A-Z0-9][A-Z0-9 .-]*?)\s+(?:here|on (?:this|it))\s*[.!]?\s*$/.exec(String(raw || '')); if (sign) return nothing(`to write on it, say engrave "${sign[1]}" here.`);
  const adds = /\b(?:add|put|cut|drill|place|new|want|need|bore|punch)\b/.test(t), makes = /\b(?:make|turn|change|convert|set|resize|enlarge|widen|increase|decrease|reduce|shrink)\b/.test(t) || GROW.test(t) || SHRINK.test(t);
  // a hole or a boss that is there: bigger, smaller, another kind
  const noun = /\b(?:boss(?:es)?|standoffs?|posts?|pillars?)\b/.test(t) ? 'standoff' : /\b(?:holes?|slot|windows?|cut-?outs?|bore)\b/.test(t.replace(/\bair ?holes?\b/, '')) ? 'hole' : null;
  if (makes && !adds && !/\b(?:make|cut)\s+(?:an?|another|\d+|two|three|four)\b(?!\s*mm)/.test(t) && (noun || q.kind && near.some((y) => FAMILY.includes(y.type)) && /\b(?:it|this)\b/.test(t))) {
    const fam = near.filter((y) => (noun === 'standoff' ? y.type === 'standoff' : FAMILY.includes(y.type))), x = fam.find((y) => q.kind && y.type === q.kind) || fam[0];
    if (!x && noun === 'hole' && nearestOpening(project, f.point, f.face, 4)) return viaOpening(t, f, project, ctx, 4); // a hole in the wall that is a connector opening
    if (!x) return nothing(`there is no ${noun === 'standoff' ? 'boss' : 'hole'} near where you pointed.`);
    return resizeNear(t, q, x);
  }
  if (isBox(project) && /\b(?:lid|cap|cover)\b/.test(t) && body !== boxBodies(project)[1] && q.spread) return nothing(`you pointed at ${body}. Tap the lid and say it again.`);
  if (q.spread && q.spread.ask) return nothing(q.spread.ask);
  const plate = capUnder(project, f, VENTY.test(t)); if (plate) return planPointOwn(t0, { ...f, body: plate }, project, ctx, raw);
  if (q.away && !/\b(?:move|shift|nudge)\b/.test(t)) return nothing(`things go where you point on ${label}, and I cannot measure "${q.away}" from there. Tap the spot itself, or add it here and then change its position in its fields.`);
  const ai = AXI[face[1]], s = face[0] === '+' ? 1 : -1, under = underSpot(project, ctx, body, f.point, face), wall = under ? under.thick : null, bb = bodyBox(ctx, body); // null: nobody can say how thick it is there
  const at = (outward, p0 = f.point) => { const p = [...p0]; p[ai] = p0[ai] + s * outward; return p.map(S2); };
  const bossy = /\b(boss|bosses|standoffs?|posts?|pillars?)\b/.test(t) || (/\bmount\b/.test(t) && !/\bhole\b/.test(t));
  if (/\bvent|\bgrille|\bventilat|\bslots\b|\bair ?holes?\b/.test(t) || /\bslots?\b/.test(t) && !q.kind) return withSpare(ventsAt(project, ctx, body, f.point, face, q.count || 5, label, 4, { width: d.wide ?? (d.pair ? Math.min(...d.pair) : undefined), length: d.long ?? (d.pair ? Math.max(...d.pair) : undefined), pitch: q.apart }), spare(q.left, usedOf(d, ['pair', 'wide', 'long'])));
  if ((TEXTY.test(t) || MY_NAME.test(t)) && !bossy) {
    if (!adds && /\b(?:text|letters?|lettering|writing)\b/.test(t) && /\b(?:make|change|resize|set|move)\b/.test(t) && !/\b(?:recess|pocket|blank|label)\b/.test(t) && !quotesIn(String(raw || t)).length) return nothing(near.some((x) => x.type === 'text') ? 'letters are changed by their height, like "make the text 6 mm high".' : 'there is no text there. Say engrave "ON" here.');
    if (!/\b(?:recess|pocket|blank)\b/.test(t)) { const r = lettersAt(t, raw, f, project, ctx, label); if (r) return r; }
    const L0 = d.pair ? Math.max(...d.pair) : d.long ?? d.wide ?? 20, W0 = d.pair ? Math.min(...d.pair) : d.tall ?? 8, dep0 = d.deep ?? 0.6, dep = wall == null ? dep0 : Math.min(dep0, r2(wall / 2));
    const fit = fitOnFace(bb, f.point, face, L0, W0, { margin: 3, slide: 4, minLong: Math.min(8, L0), minRow: Math.min(4, W0) });
    if (!fit) return tooClose('a label recess', label);
    const size = [0, 0, 0]; size[ai] = dep + 0.4; size[fit.li] = fit.L; size[fit.ri] = fit.W;
    const c = [...fit.c]; c[ai] = f.point[ai] - s * (dep / 2 - 0.2);
    const less = [...(fit.L < L0 - 0.05 || fit.W < W0 - 0.05 ? [`${S2(L0)} x ${S2(W0)} mm does not fit there, so it is as large as the face allows`] : []), ...(dep < dep0 && d.deep != null ? [`no deeper than half the wall`] : [])];
    return withSpare(plan([{ op: 'add_feature', feature: { type: 'box', name: NAMES.label, body, op: 'cut', size: size.map(S2), anchor: 'center', pos: c.map(S2) } }], `Cut a blank label recess in the ${side} of ${body}. ${S2(fit.L)} x ${S2(fit.W)} mm, ${S2(dep)} mm deep${wall == null ? '' : ` (wall ${S2(wall)} mm)`}${less.length ? `; ${less.join('; ')}` : ''}. A flat pocket for a sticker; a recess cannot engrave letters: say what to write, like engrave "ON" here.`), spare(q.left, usedOf(d, d.pair ? ['pair', 'deep'] : ['long', d.long == null ? 'wide' : '', 'tall', 'deep'])));
  }
  if ((/\bhole|\bdrill|\bscrew\b|\bwindow|\bcut-?out|\bcountersink/.test(t) || q.kind === 'slot_hole' || q.spread) && !bossy) {
    const kind = q.spread ? 'hole' : q.kind || 'hole', n = q.spread ? 1 : Math.min(12, q.count || 1), spec = { type: kind, name: '', body, op: 'cut' }; let keys, wide, row, what;
    if (kind === 'hole') {
      const dia = d.dia ?? d.wide ?? d.any ?? (q.screw ? SCREW[q.screw] : /\bvesa\b/.test(t) ? 4.5 : 3.4); keys = [d.dia != null ? 'dia' : d.wide != null ? 'wide' : 'any', 'deep'];
      if (dia < 0.8 || dia > 30) return nothing(`${an(S2(dia))} mm hole is outside what I place (0.8 to 30 mm).`);
      spec.d = S2(dia); spec.name = `${NAMES.hole} (${S2(dia)} mm)`; wide = row = dia; what = `${S2(dia)} mm hole`;
      if (/\bcountersink|\bcountersunk/.test(t)) { const head = q.screw ? HEAD[q.screw] : dia * 1.8; spec.cskD = S2(headCone(wall ?? 100, dia, head)); what = `countersunk ${what} (${spec.cskD} mm at the surface${+spec.cskD < head - 0.05 ? `, not the ${S2(head)} mm of the head, which would go right through this wall` : ''})`; }
      else if (/\bcounterbore/.test(t)) { spec.cboreD = S2(q.screw ? HEAD[q.screw] + 0.5 : dia * 1.9); spec.cboreDepth = S2(wall == null ? (q.screw ?? dia) : headDepth(wall, Math.max(0.4, Math.min(wall / 2, Math.max(2, dia))))); what = `counterbored ${what} (${spec.cboreD} mm at the surface)`; }
    } else if (kind === 'rect_hole') {
      const w = d.pair ? d.pair[0] : d.wide ?? d.long ?? d.any ?? 6, h = q.square ? w : d.pair ? d.pair[1] : d.tall ?? (d.wide != null ? d.long : null) ?? 3; keys = d.pair ? ['pair', 'deep'] : ['wide', 'long', 'tall', 'deep', ...(d.wide == null && d.long == null ? ['any'] : [])];
      spec.w = S2(w); spec.h = S2(h); spec.name = 'Rect hole'; wide = w; row = h; what = `${S2(w)} by ${S2(h)} mm rectangular hole`;
    } else {
      const L = d.pair ? d.pair[0] : d.long ?? d.any ?? 10, w = d.pair ? d.pair[1] : d.wide ?? d.dia ?? 3; keys = d.pair ? ['pair', 'deep'] : ['long', 'wide', 'dia', 'deep', ...(d.long == null ? ['any'] : [])];
      spec.length = S2(Math.max(L, w)); spec.width = S2(Math.min(L, w)); spec.name = 'Slot'; wide = Math.max(L, w); row = Math.min(L, w); what = `${spec.length} by ${spec.width} mm slot`;
    }
    const deep = d.deep, blind = deep != null && (wall == null || deep < wall), cutAt = (p) => underSpot(project, ctx, body, p, face, cutBox(kind, spec, AXI[face[1]])), reach = (p) => (cutAt(p) || { through: null }).through;
    const RIGHT = /,?\s*\b(?:right through(?: (?:everything|both|all)\b(?: (?:walls|sides|of it))?)?|through (?:everything|both (?:walls|sides)|all of it)|to the other side)\b/, meshed = ((ctx.bodies || []).find((b) => b.name === body) || {}).mesh;
    if (deep == null && RIGHT.test(t0)) { const r = planPointOwn(t0.replace(RIGHT, ' '), f, project, ctx, raw), x = r.ops && r.ops.find((o) => o.op === 'add_feature'); return x ? { ...r, ops: r.ops.map((o) => (o === x ? { ...o, feature: { ...o.feature, depth: '0' } } : o)), say: `${r.say.replace(/ The wall there is [\d.]+ mm\./, '')} It goes on through everything behind it.` } : r; }
    if (deep == null && wall == null && meshed) return nothing(`there is no wall where you pointed. Tap the wall beside it, or say how deep, like "${/\bhole\b/.test(t) ? 'hole' : 'slot'} 3 mm deep".`);
    if (q.spread) {
      const B = ctx.bodies && ctx.bodies.find((b) => b.name === body), up = frameOfProject(project) === 'case' ? 1 : 2, i = ai === 0 ? 3 - up : 0, along = [i, 3 - ai - i], big = Math.max(+spec.d, +spec.cskD || 0, +spec.cboreD || 0); if (!B || !B.bbox) return nothing('the case is still being built. Say it again in a moment.');
      const where = placeSpread(q.spread, { along, face: flatOf(B, f.point, ai) || { lo: B.bbox.min, hi: B.bbox.max }, body: B.bbox, at: f.point, dia: big, name: `${side} of ${body}` }); if (where.no) return nothing(where.no);
      const walls = where.spots.map(reach); if (!blind && walls.some((v) => v == null)) return nothing(`one of these holes would miss the ${side} of ${body}. Ask for a smaller pattern, or tap another spot.`);
      const count = where.cols * where.rows, hole = what.replace(/^(countersunk |counterbored )?([\d.]+ mm) hole/, '$1holes of $2'), W = (v) => S2(v);
      Object.assign(spec, { name: `Hole pattern (${S2(+spec.d)} mm)`, dir: flip(face), pos: at(0.2, where.first), depth: S2(blind ? deep + 0.2 : Math.max(...walls) + 0.8), pat: 'grid', patN: String(where.cols), patD: where.d1.map(S2), patN2: String(where.rows), patD2: where.d2.map(S2) });
      const place = q.spread.corners ? ` in the corners of the ${side} of ${body}, ${W(where.inset)} mm in from its edges` : ` ${blind ? `${S2(deep)} mm deep into` : 'through'} the ${side} of ${body}, ${count === 4 || where.dx !== where.dy ? `${W(where.dx)} by ${W(where.dy)} mm` : `${W(where.dx)} mm`} apart`;
      return onceHere(project, f, spec, withSpare(plan([{}], `Added ${count} ${hole}${place}.${where.turned && where.dx !== where.dy ? ' They are turned a quarter, which is how they fit.' : ''}${where.moved > 4 ? ` They stand ${W(Math.round(where.moved))} mm from your spot, where all of them are on the face.` : ''}${wall == null ? '' : ` The wall there is ${S2(wall)} mm.`}`), spare(q.left, usedOf(d, keys), q.spread.corners ? /^edges?$/ : null)).say);
    }
    const box = cutBox(kind, kind === 'hole' ? { d: Math.max(+spec.d, +spec.cskD || 0, +spec.cboreD || 0) } : spec, ai), rowAt = n > 1 ? rowAxis(kind, face, t, project) : -1; if (rowAt === (ai + 1) % 3) box.w = 0; else if (rowAt >= 0) box.h = 0; // a row has a room check of its own along its length
    const own = ctx.bodies && ctx.bodies.find((b) => b.name === body), fit = own && own.bbox ? roomForCut(own, f.point, face, box, an(what.replace(/ \(.*\)$/, '')), `${side} of ${body}`) : { c: f.point, moved: 0 }; if (fit.no) return nothing(fit.no);
    const spot = fit.c; let go = reach(spot); Object.assign(spec, { dir: flip(face), pos: at(0.2, spot) });
    let many = '', nudged = fit.moved > 0.05 ? ` Nudged ${S2(fit.moved)} mm inward, clear of the edge.` : '';
    if (n > 1) {
      const pitch = q.apart ?? r2(Math.max(row, kind === 'hole' ? wide : row) * 2.5), along = rowAxis(kind, face, t, project), span = pitch * (n - 1), c = [...spot], half = span / 2 + row / 2 + 1.5;
      if (bb) { const lo = bb.min[along] + half, hi = bb.max[along] - half; if (lo > hi) return tooClose(`${n} holes ${S2(pitch)} mm apart`, label); c[along] = Math.min(hi, Math.max(lo, c[along])); if (Math.abs(c[along] - f.point[along]) > 6) return tooClose(`${n} holes ${S2(pitch)} mm apart`, label); }
      c[along] -= span / 2; for (let i = 0; go != null && i < n; i++) { const p = [...c]; p[along] += pitch * i; const g = reach(p); if (g != null) go = Math.max(go, g); } const pd = [0, 0, 0]; pd[along] = pitch; Object.assign(spec, { pos: at(0.2, c), pat: 'linear', patN: String(n), patD: pd.map(S2) }); many = `They stand in a row, ${S2(pitch)} mm apart. `;
    }
    spec.depth = S2(deep != null ? deep + 0.2 : go == null ? 0 : go + 0.8); // 0: right through everything, when how thick it is cannot be read
    const block = wall != null && wall > 6, there = wall == null ? (blind ? '' : `How thick ${body} is there could not be measured, so it goes through everything behind that spot.`) : block ? `${body} is ${S2(wall)} mm thick there.` : `The wall there is ${S2(wall)} mm.`;
    return withSpare(plan([{ op: 'add_feature', feature: spec }], `${kind === 'hole' ? `Added ${n > 1 ? `${n} ${what.replace(/^(countersunk |counterbored )?([\d.]+ mm) hole/, '$1holes of $2')}` : an(what)} ${blind ? `${S2(deep)} mm deep into` : 'through'} the ${side}${block || wall == null ? '' : ' wall'} of ${body}.` : `Added ${n > 1 ? `${n} ${kind === 'rect_hole' ? 'openings' : 'slots'}` : HKIND[kind]} on the ${side} of ${body}, ${what.replace(/ mm .*$/, '')} mm${n > 1 ? ' each' : ''}${blind ? `, ${S2(deep)} mm deep` : ', right through'}.`} ${many}${there}${nudged}`.trim()), spare(q.left, usedOf(d, keys), q.apart != null ? /^apart$/ : null));
  }
  if (bossy) {
    const dia = d.dia ?? d.wide ?? d.any ?? 6, h = d.tall ?? d.long ?? 4, pilot = q.pilot ?? (/\b(?:no hole|solid|without a hole)\b/.test(t) ? 0 : q.screw ? r2(q.screw * 0.83) : 2.5);
    if (pilot >= dia) return nothing(`${an(S2(pilot))} mm hole does not fit in ${an(S2(dia))} mm boss.`);
    if (q.count > 1) return nothing('I add one boss at a time: tap each spot.');
    return withSpare(plan([{ op: 'add_feature', feature: { type: 'standoff', name: NAMES.boss, body, op: 'add', d: S2(dia), h: S2(h + 0.4), holeD: S2(pilot), holeDepth: S2(Math.min(d.deep ?? 4, h + 0.4)), dir: face, pos: at(-0.4) } }], `Added ${an(S2(dia))} mm boss on the ${side} of ${body}. ${S2(h)} mm tall, ${pilot ? `${S2(pilot)} mm pilot hole` : 'no hole'}, on the outside.`), spare(q.left, usedOf(d, [d.dia != null ? 'dia' : d.wide != null ? 'wide' : 'any', d.tall != null ? 'tall' : 'long', 'deep']), /^(?:solid|without)$/));
  }
  const rib = /\brib\b|\bribs\b|\bridge\b/.test(t), pad = /\b(thick\w*|reinforce\w*|stiffer|stronger|sturdier|pad|beef)\b|\bwall\b[^,]*\d/.test(t) && !rib;
  if (rib || pad) {
    let t0 = rib ? d.tall ?? d.any ?? 2 : 1.2; const c0 = pad && changeIn(q.left.replace(new RegExp(`${N}\\s*(?:mm\\s*)?(?:x|by)\\s*${N}\\s*(?:mm)?`), ' '));
    if (c0 && c0.how !== 'dir') { if (wall == null && c0.how !== 'by') return nothing(`how thick ${body} is there could not be measured. Say how much to add, like "2 mm thicker here".`); t0 = r2(applyChange(c0, wall ?? 0, 1.2) - (wall ?? 0)); } // "3 mm thick" is what the wall ends at there; "3 mm thicker" is what is added
    if (/\b(?:thinner|thin)\b/.test(t) || t0 <= 0.05) return nothing(`${wall == null ? 'it' : `the wall there is ${S2(wall)} mm and`} one spot cannot go ${t0 < -0.05 || /\bthin/.test(t) ? 'thinner' : 'to what it already is'}.${e && wall != null ? ` For the whole case say "${S2(Math.max(1.2, c0 && c0.how === 'set' ? c0.mm : wall - 0.4))} mm walls".` : ''}`);
    const LW = pad ? (d.pair ? [Math.max(...d.pair), Math.min(...d.pair)] : [24, 24]) : [d.long ?? 24, d.wide ?? d.thick ?? 1.6], fit = fitOnFace(bb, f.point, face, LW[0], LW[1], { margin: 3, slide: 4, minLong: 6, minRow: pad ? 6 : Math.min(1.2, LW[1]) });
    if (!fit) return tooClose(pad ? 'a patch' : 'a rib', label);
    const size = [0, 0, 0]; size[ai] = t0 + 0.4; size[fit.li] = fit.L; size[fit.ri] = fit.W;
    const c = [...fit.c]; c[ai] = f.point[ai] + s * (t0 / 2 - 0.2);
    const under = face === (frameOfProject(project) === 'case' ? '-y' : '-z') ? ' On the underside it lifts the case.' : '', where = `where you pointed${fit.moved > 0.05 ? ` (nudged ${S2(fit.moved)} mm inward)` : ''}`;
    const feature = { type: 'box', name: pad ? NAMES.pad : NAMES.rib, body, op: 'add', size: size.map(S2), anchor: 'center', pos: c.map(S2) }, first = pad ? beforeCuts(project, feature) : null; // under the openings it lies over, so they go through it too
    return withSpare(plan([{ op: 'add_feature', feature, ...(first != null ? { index: first } : {}) }],
      pad ? `Thickened the ${side} of ${body} by ${S2(t0)} mm${c0 && c0.how === 'set' ? `, to ${S2(wall + t0)} mm there` : ''}. Patch ${S2(fit.L)} x ${S2(fit.W)} mm ${where}, on the outside.${under}`
        : `Added a rib on the ${side} of ${body}. ${S2(fit.W)} mm wide, ${S2(t0)} mm tall, ${S2(fit.L)} mm long ${where}, on the outside.${under}`),
    spare(q.left, [...(c0 && c0.mm != null ? [Math.abs(c0.mm)] : []), ...usedOf(d, pad ? ['pair'] : ['tall', d.tall == null ? 'any' : '', 'long', 'wide', 'thick'])]));
  }
  if ((GROW.test(t) || SHRINK.test(t) || /\b(close|seal|restore|reopen|move|shift|nudge)\b/.test(t)) && nearestOpening(project, f.point, f.face, 4)) return viaOpening(t, f, project, ctx, 4);
  return help(project, f, ctx, label);
}

// ───────────────────────── one step: the one chosen in Layers, or the one the last request made ("it")
const STEP_ONLY = /^(?:please|now|then|and|but|just|it|its|this|that|them|these|those|the|a|an|bit|little|much|more|less|by|to|of|on|each|both|every|sides?|ends?|all|round|circular|square|rect\w*|mm|make|get|set|change|resize|be|should|must|needs?|is|was|too|so|even|slightly|at|most|least|again|max|min|maximum|minimum|holes?|slots?|windows?|boss|post|step|one|vents?|ribs?|text|letters?|label|size|sized|bigger|larger|smaller|grow|shrink|enlarge|reduce|increase|decrease|wide|wider|widen|width|narrow|narrower|long|longer|length|short|shorter|tall|taller|high|higher|height|low|lower|deep|deeper|depth|shallower|thick|thicker|thin|thinner|diameter|dia|radius|twice|double|half|as|big|large|small|times|x|remove|delete|undo|erase|scrap|discard|get|rid|take|out|away|off|fewer|extra|another|move|shift|nudge|slide|push|raise|drop|up|down|left|right|front|back|rear|forward|backward|upwards?|downwards?|towards?|over|m\d(?:\.5)?|countersunk|counterbored|through|percent|per|cent|pts?|points?)$/;
/** Is a request only about a step that was made or chosen ("make it 15 mm wide", "2 mm narrower", "remove it", "move it 3 mm left")? Any word for something else makes it a request about the design. */
export function aboutStep(text) {
  const t = inMm(turned(String(text || ''), { hole: true }).text.toLowerCase()).replace(/[’']/g, '').trim(), words = t.replace(/(?<![a-z])\d+(?:\.\d+)?/g, ' ').split(/[^a-z\d.]+/).filter((w) => /[a-z]/.test(w)); if (/^(?:no|without)\b/.test(t) && GONE_ASK.test(t) || MORE_OF.test(t)) return true; if (!words.length || !words.every((w) => STEP_ONLY.test(w))) return false;
  return /\b(?:remove|delete|undo|erase|scrap|discard|get rid|take|move|shift|nudge|slide|push|raise|drop|fewer|more|extra|another|twice|double|half)\b/.test(t) || GROW.test(t) || SHRINK.test(t) || DIM.some(([, re]) => re.test(t)) || /\d/.test(t);
}
const MORE_OF = /^(?:please |now |then |and )*(?:add|make|put|give (?:me|it)|i want)\s+(?:(\d+|an?|one|two|three|four|a few|some)\s+)?(?:more|another|extra)(?: one)?[\s.!]*$|^(?:please |now |then |and )*(?:another|one more)(?: one)?[\s.!]*$/; // "add 2 more": of what was just made
const GONE_ASK = /^(?:please |now |then |just )*(?:(?:remove|delete|undo|erase|scrap|discard|get rid of|take (?:(?:it|this|that|them|these|the \w+) )?(?:out|away|off))\b|(?:no|without)\s+(?:any |the )?(?:it|this|that|these|them|vents?|holes?|slots?|boss|text|letters?)(?: here)?[\s.!]*$)/, KINDS_OF = { text: 'text', standoff: 'boss', slot: 'vents', hole: 'hole', rect_hole: 'hole', slot_hole: 'slot' };
/** The words that make the same hole or boss at another spot: "a 10 mm hole here". */
export const spotAsk = (x) => (x.type === 'hole' ? `${an(S2(num(x.d) ?? 3))} mm hole here` : x.type === 'rect_hole' ? `a ${S2(num(x.w) ?? 6)} by ${S2(num(x.h) ?? 3)} mm hole here` : x.type === 'slot_hole' ? `a ${S2(num(x.length) ?? 10)} by ${S2(num(x.width) ?? 3)} mm slot here` : x.type === 'standoff' ? `${an(S2(num(x.d) ?? 6))} mm boss here` : 'a hole here');
/** Every way a sentence moves something: "5 mm up and 20 mm left" is two. read(piece): the direction in it, or null. [{ dir, mm }], mm null where none is said. */
function movesIn(t, read) { const all = t.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).map((p) => ({ dir: read(p), mm: mmIn(p) })).filter((q) => q.dir); return all.map((q) => ({ ...q, mm: q.mm ?? mmIn(t) })); }
const wayWords = (list) => list.map((q) => `${S2(q.mm)} mm ${q.word}`).join(' and ');
/** "make it 15 mm wide", "remove it", "move it 3 mm left" of one step. null when the words are not only about it. */
function planStep(t, f, project, ctx) {
  const x = project.features.find((y) => y.id === f.id); if (!x || !aboutStep(t)) return null; const who = KINDS_OF[x.type] || `step "${x.name}"`, key = x.type === 'text' ? 'at' : 'pos', at = (x[key] || []).map((v) => num(v)), placed = at.length === 3 && at.every((v) => v != null), b = ((ctx && ctx.bodies) || []).find((y) => y.name === x.body);
  const again = MORE_OF.exec(t); if (again && x.type !== 'slot') return nothing(`tap the place for the next one, then say what goes there, like ${x.type === 'text' ? 'engrave "ON" here' : `"add ${spotAsk(x)}"`}.`);
  if (GONE_ASK.test(t)) return plan([{ op: 'remove_feature', id: x.id }], `Removed "${x.name}".`);
  const face = x.type === 'text' ? x.face : FAMILY.includes(x.type) && x.dir ? flip(x.dir) : x.dir || '', on = face ? AXI[face[1]] : x.type === 'box' && Array.isArray(x.size) ? x.size.map((v) => num(v) ?? 99).reduce((m, v, i, l) => (v < l[m] ? i : m), 0) : -1;
  const roomFor = (y, c) => { if (!FAMILY.includes(y.type) || !face || !b || !b.bbox) return null; const r = roomForCut(b, c, face, cutBox(y.type, { d: Math.max(num(y.d) || 0, num(y.cskD) || 0, num(y.cboreD) || 0), w: num(y.w), h: num(y.h), length: num(y.length), width: num(y.width) }, on), `${an(y.type === 'hole' ? `${S2(num(y.d))} mm` : `${S2(num(y.w ?? y.length))} by ${S2(num(y.h ?? y.width))} mm`)} ${who}`, `${faceWord(face, project)} of ${x.body}`); return r.no || (r.moved > 0.05 ? 'it would run over the edge of that face.' : null); };
  const dir = moveIn(t, frameOfProject(project)), c0 = changeIn(t); // "3 mm to the left", "move it up"
  if (/\b(?:move|shift|nudge|slide|push|raise|drop)\b/.test(t) || dir && !DIM.some(([, re]) => re.test(t)) && !GROW.test(t) && !SHRINK.test(t)) {
    if (!dir) return plan([], `Which way should it move? Say it like "move it 2 mm left".`, { nochange: true }); if (!placed) return nothing('its place follows the sizes of the design, so it is not moved on its own.');
    const ways = movesIn(t, (p) => moveIn(p, frameOfProject(project))).map((q) => ({ word: q.dir.word, mm: q.mm ?? 1, k: 'xyz'.indexOf(q.dir.key[1]), sign: q.dir.sign })), off = ways.find((q) => q.k === on), to = [...at]; if (off) return nothing(`it is on the ${face ? faceWord(face, project) : 'face'}, so it cannot move ${off.word} there.`);
    for (const q of ways) to[q.k] = r2(to[q.k] + q.sign * q.mm); const no = roomFor(x, to); if (no) return nothing(no);
    if (b && b.bbox && ways.some(({ k }) => to[k] < b.bbox.min[k] || to[k] > b.bbox.max[k])) return nothing('it would be past the edge of that face.');
    return plan([{ op: 'update_feature', id: x.id, set: { [key]: to.map(S2) } }], `Moved the ${who} ${wayWords(ways)}.`);
  }
  if (FAMILY.includes(x.type) || x.type === 'standoff') {
    const r = resizeNear(t, readSpot(t), x), set = Object.assign({}, ...(r.ops || []).filter((o) => o.op === 'update_feature').map((o) => o.set)), y = { ...x, ...Object.assign({}, ...(r.ops || []).filter((o) => o.op === 'retype_feature').map((o) => ({ type: o.type }))), ...set };
    const no = (r.ops || []).length && placed ? roomFor(y, at) : null; return no ? nothing(no) : r;
  }
  if (x.type === 'slot') {
    const W = num(x.width) ?? 2.4, L = num(x.length) ?? 10, long = /\b(?:long|length|tall|high|height)\b/.test(t); let u = again ? `${{ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 }[again[1]] || (/^\d+$/.test(again[1] || '') ? again[1] : /another|one more/.test(t) ? 1 : '')} more`.trim() : t;
    if (c0 && c0.how === 'set' && (long || /\b(?:wide|width)\b/.test(t))) { const by = r2(applyChange(c0, long ? L : W, 0) - (long ? L : W)); if (!by) return nothing(`the vents are ${S2(long ? L : W)} mm ${long ? 'long' : 'wide'} already.`); u = `${S2(Math.abs(by))} mm ${long ? (by > 0 ? 'longer' : 'shorter') : by > 0 ? 'wider' : 'narrower'}`; }
    const v = `${u} vents`, kind = /\b(?:more|fewer|extra|another)\b/.test(u) && !DIM.some(([, re]) => re.test(u)) ? 'count' : ventIntent(v); return kind ? ventChange(kind, kind === 'count' ? u.replace(/\b(more|fewer|extra)\b(?! vents)/, '$1 vents') : v, [x], project, ctx, f.name, f.name) : null;
  }
  if (x.type === 'text') {
    const h0 = num(x.size) ?? 5; if (!c0 || dimsIn(t).pair || DIM.some(([k, re]) => k !== 'tall' && re.test(t))) return nothing('letters are changed by their height, like "make it 6 mm high".'); const h = r2(Math.min(50, Math.max(2, applyChange(c0, h0, 1)))); if (h === h0) return nothing(`the letters are ${S2(h0)} mm high already.`);
    return plan([{ op: 'update_feature', id: x.id, set: { size: S2(h) } }], `The letters are ${S2(h)} mm high (were ${S2(h0)} mm).`);
  }
  return nothing(`the sizes of "${x.name}" are in the Inspector: choose it in Layers.`);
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
  const wall0 = wallOf(project), clr0 = clrOf(project);
  if (/\b(wall|walls|thick\w*|thin\w*|sturdier|stronger)\b/.test(t) && !/\b(room|clearance|space)\b/.test(t)) {
    const spot = /\b(?:the|this|that|one)\s+(front|back|rear|top|bottom|floor|left|right|(?:left |right |front |back )?sides?|corners?|edges?)\b/.exec(t); if (spot) return plan([], `Pointing at ${label}: nothing changed. Every wall has the same thickness. To thicken the ${spot[1]}, tap it and say "thicker here". For all walls, say "thicker walls".`, { nochange: true, choices: [pickChip] });
    const w = readWall(t, wall0); if (w && w.no) return nothing(w.no[0].toLowerCase() + w.no.slice(1));
    const c = changeIn(t), aim = r2(w ? w.wall : c ? applyChange(c, wall0, 0.4) : wall0 + 0.4), next = Math.min(6, Math.max(1.2, aim)), less = aim < wall0; // "2.5 mm walls" is where it ends, "0.5 mm thicker" is added
    if (next === r2(wall0)) return nothing(less ? `the wall is already ${S2(wall0)} mm, the thinnest that passes the wall check (1.2 mm).` : `the wall is already ${S2(wall0)} mm, the thickest I set (6 mm).`);
    return plan([{ op: 'design_enclosure', asset: asm, wall: next, clearance: clr0 }], `Wall ${S2(wall0)} -> ${S2(next)} mm for the whole case${next !== aim ? ` (${S2(aim)} mm is outside the 1.2 to 6 mm I set)` : ''}. To thicken one spot, tap it and say "thicker here". Openings and extra room are kept.`);
  }
  if (/\b(room|clearance|space|spacing)\b/.test(t)) {
    const c = changeIn(t); if (!(c || GROW.test(t) || SHRINK.test(t) || /\b(give|add|extra)\b/.test(t))) return help(project, f, ctx, label);
    if (c && c.bound && applyChange(c, clr0, 0) === clr0) return nothing(heldText('the room around the parts is', clr0, c));
    const goal = r2(c && c.how === 'dir' && c.sign < 0 ? (clr0 > 0.7 ? clr0 - 0.5 : Math.min(clr0, 0.2)) : c ? applyChange(c, clr0, 0.5) : clr0 + 0.5), next = Math.min(10, Math.max(0, goal)), less = c && next <= clr0 && !(c.how === 'by' && c.mm > 0);
    if (next === r2(clr0)) return nothing(`the room around the parts is already ${S2(clr0)} mm${less ? ', the least I set' : ', the most I set (10 mm)'}.`);
    return plan([{ op: 'design_enclosure', asset: asm, wall: wall0, clearance: next }], `Room around every part ${S2(clr0)} -> ${S2(next)} mm${next !== goal ? ` (${S2(goal)} mm is outside the 0 to 10 mm I set)` : ''}. The enclosure was rebuilt around the board; your openings and extra room are kept.`);
  }
  if (sizesIn(t).length) { // "make this 3 mm wider", said of the case
    const g = localPlan(t.replace(/\b(?:this|it|that)\b/, 'the case'), project, { nested: true, bodies: ctx.bodies }); if (g.ops.length && !/Not used:/.test(g.say)) return { handled: true, ops: g.ops, say: g.say };
  }
  if ((GROW.test(t) || SHRINK.test(t)) && !/\b(room|clearance|space|spacing|walls?|thick\w*|thin\w*)\b/.test(t))
    return plan([], `Pointing at ${label}: nothing changed. "Bigger" is not one number for the case. Try "more room inside", "thicker walls", or tap one thing, then "bigger opening". To scale the case, say "roomy" or "compact".`, { nochange: true, choices: focusActions(f, project, ctx) });
  return help(project, f, ctx, label);
}

/** Is this request about the focus (true), or a global one the ordinary planner should read (false)? */
function aboutFocus(t, f) {
  if (DEIXIS.test(t)) return true;
  if (f && f.kind === 'part' && /\bbuttons?\b|\blight[\s-]?pipes?\b/.test(t) && !/\b(?:remove|delete|drop|no|without|bigger|smaller|larger|buttons|pipes)\b/.test(t)) return true; // a cap or a light pipe goes over the part that is pointed at
  if (GLOBAL_SUBJECT.test(t)) return false;
  if (f && f.kind === 'body' && /\b(walls?|thin\w*|thick\w*|room|clearance|space)\b/.test(t)) return !/\b(rugged|compact|roomy|slim|tough|sturdy)\b/.test(t) || /\b(this|here)\b/.test(t); // "rugged, 3 mm walls" is a whole-case style
  return FOCUS_NOUN.test(t);
}

const REDO_RE = /^(?:please )?(?:redo(?: (?:it|that|this|the last (?:change|step|one)|what i undid))?|undo (?:the|that|my) undo|un-?undo)(?: please)?\s*[.!]*$/;
/** "redo" alone: forward again after an undo. "redo the case" asks for a design. */
export const isRedoText = (text) => REDO_RE.test(String(text || '').toLowerCase().trim());
const UNDO_RE = /^(?:please )?(?:undo|revert|take (?:that|it|this) back|go back)(?: (?:that|this|it|the last (?:change|one|thing)|last (?:change|one)))?(?: please)?\s*[.!]*$/;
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
    const bodyName = topBody(enc(project)), shell = bodyBox(ctx, bodyName);
    if (!shell) return nothing('the case is not built yet, so I cannot see where its top is. Wait for the build and ask again.');
    const [x0, x1, , , z0, z1] = comp.box, pt = [(x0 + x1) / 2, shell.max[1], (z0 + z1) / 2];
    return done(grown(ventRows(project, bodyName, pt), pt, bodyName, () => ventsAt(project, ctx, bodyName, pt, '+y', 5, `the ${faceWord('+y', project)} over ${label}`, 14)));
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
/** A size that one step cannot take, said with how to give it to the whole box or case. */
function forWhole(r, t, f, P, ctx) {
  if (!f || f.kind !== 'feature' || !r || !r.nochange || r.choices || !/\b(?:it|this|that)\b/i.test(t) || !/\d/.test(t) || !aboutStep(t) || !sizesIn(inMm(plainWords(t).toLowerCase())).length) return r;
  const w = wholeOf(P, (ctx && ctx.bodies) || []); return w ? { ...r, say: `${r.say} For ${w.name}, say "${t.trim().replace(/[.!\s]+$/, '').replace(/\b(?:it|this|that)\b/i, w.name)}".` } : r;
}
const THICKER = /\b(?:thick\w*|thinn?\w*|stronger|sturdier)\b/, SPOT = /\b(?:here|there|this|that|these|those|spot|place|patch|pad|face|side|front|back|rear|left|right|top|under|over|above|around|where|by|near)\b/;
/**
 * "Make the lid 3 mm thick", with a spot of the lid pointed at, is about the lid, as it is with nothing pointed at; "thicker here" is the spot. The words to read without the pointer, or null. On a
 * plain box "make it thicker" is the plate that was tapped.
 */
export function plateAsked(text, P, f) {
  const t = String(text || '').toLowerCase(); if (!f || f.kind !== 'point' || !THICKER.test(t) || SPOT.test(t) || /\b(?:holes?|slots?|boss|ribs?|letters?|text|vents?)\b/.test(t)) return null;
  const box = isBox(P); if (new RegExp(`\\b(?:lid|cap|cover|floor|walls?${box ? '|base|bottom' : ''})\\b`).test(t)) return text; if (!box || !/\bit\b/.test(t)) return null;
  const upright = f.face[1] !== 'z', lid = f.body !== boxBodies(P)[0]; return String(text).replace(/\bit\b/i, upright && !lid ? 'the walls' : lid ? 'the lid' : 'the floor');
}
export function planFocus(text, focus, project, ctx = {}) {
  if (focus && focus.more && focus.more.length) { // "make the holes 5 mm": the same for each of them, or for none
    const rs = [focus.id, ...focus.more].map((id) => planFocus(text, { kind: 'feature', id, name: (project.features.find((f) => f.id === id) || {}).name, body: focus.body }, project, ctx)), no = rs.find((r) => !(r.ops || []).length && !/already/.test(r.say || '')) || (rs.some((r) => (r.ops || []).length) ? null : rs[0]);
    return no || { handled: true, ops: rs.flatMap((r) => r.ops || []), say: [...new Set(rs.filter((r) => (r.ops || []).length).map((r) => r.say))].join(' ') };
  }
  if (ctx.nested) return planWords(text, focus, project, ctx);
  const told = focus ? turned(inPickedUnit(text, unitOfProject(project)), { hole: focus.kind === 'feature' ? 'step' : focus.kind === 'part' }) : { text: inPickedUnit(text, unitOfProject(project)), no: '' }; if (told.no) return plan([], `Nothing changed. ${told.no}`, { nochange: true });
  const read = (x) => forWhole(planWords(x, focus, project, ctx), x, focus, project, ctx), first = read(told.text), deaf = first && first.ops && first.ops.length ? unheard(told.text, read) : [], r = plainPlan(deaf.length ? plan([], `Nothing changed. ${deaf.map((c) => `"${c.t}"`).join(' and ')} was not done: say what you want in its place.`, { nochange: true }) : first); return r && r.say ? { ...r, say: sayInUnit(r.say, ((project || {}).settings || {}).units) } : r;
} // src/plain-reply.js
function planWords(text, focus, project, ctx) {
  const num = sentenceNumbers(text); if (num.ask) return plan([], `${num.ask} Nothing changed.`, { nochange: true }); text = ctx.nested ? num.text : plainWords(num.text); // 2,5 mm is 2.5 mm
  const kept = ctx.nested || !focus ? null : readSentence(text), others = kept && !kept.question && kept.text && kept.dropped.length && kept.dropped.every(asksToKeep); // "smaller but keep the vents": the second half asks for no change
  if (others) { const r = planFocus(kept.text, focus, project, { ...ctx, nested: true }); return r.handled && r.say ? { ...r, say: `${r.say} Not used: ${kept.dropped.map((x) => `"${x}"`).join(', ')}: rules only read what to change.` } : r; }
  const parts = focus ? splitRequests(String(text || '').replace(/(\b(?:add|put|cut|place)\b[^,;]*?)(?:\s+and|,)\s+(?=(?:an?|some|\d+|two|three|four|five|six)\s+(?:[\w.-]+\s+){0,3}?(?:holes?|vents?|boss(?:es)?|standoffs?|ribs?|windows?|slots?|label|recess)\b)/gi, '$1 and add ')) : [];
  if (parts.length < 2) return overVents(planOne(text, focus, project, ctx), project);
  const rs = parts.map((p) => planOne(p, focus, project, ctx)); if (rs.every((x) => !x.handled)) return { handled: false };
  if (rs.some((x) => x.undo) || !asksAt(parts[0])) return planOne(text, focus, project, ctx); // "these are too small, make them larger": the first words only say why
  let P = project; const ops = [], says = [], choices = []; let run, warn;
  for (const p of parts) { // each request in turn, on the design the one before it leaves
    let one = planOne(p, focus, P, ctx); if (!one.handled) { const g = localPlan(p, P, ctx.nested ? { nested: true } : { bodies: ctx.bodies }); one = { ops: g.ops, say: g.say, run: g.run }; }
    if (one.ops && one.ops.length) { try { P = applyOps(P, one.ops, { actor: 'user' }).project; ops.push(...one.ops); } catch (e) { says.push(`"${p}" was not done: ${e.message}.`); continue; } }
    says.push((one.ops || []).length || one.run ? one.say : `Not done: "${p}". ${String(one.say).replace(/\bNothing changed[:.]\s*/i, '')}`); if (one.run) run = one.run; if (one.warn) warn = one.warn; if (one.choices && !(one.ops || []).length) choices.push(...one.choices);
  }
  return overVents({ handled: true, ops, say: says.join(' '), ...(run ? { run } : {}), ...(warn ? { warn } : {}), ...(ops.length ? {} : { nochange: true }), ...(choices.length ? { choices } : {}) }, project);
}
/** A step added on top of vents is said with what it does to them, and a new size of the case with what it does to the connectors. */
function overVents(r, project) {
  const adds = (r.ops || []).some((o) => o.op === 'add_feature' && o.feature && o.feature.op === 'add'); if (!r.handled || !(adds || (r.ops || []).some((o) => /^(?:set_enclosure_stations|design_enclosure|update_feature|set_pcb_component)$/.test(o.op)))) return r;
  let note = ''; try { const after = applyOps(project, r.ops, { actor: 'user' }).project; note = (adds && coveredText(project, after)) || depthText(project, after); } catch (_) { /* the op says why itself */ }
  return note && !r.say.includes(note) ? { ...r, say: /Not used: /.test(r.say) ? r.say.replace(/(?=Not used: )/, `${note} `) : `${r.say} ${note}` } : r;
}
function planOne(text, focus, project, ctx = {}) {
  const t = inMm(String(text || '').toLowerCase()).replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
  if (!focus || !t) return { handled: false };
  if (isUndoText(t)) return { handled: true, ops: [], say: '', undo: true };
  if (!ctx.nested && buttonFor(text)) return { handled: false }; // done with a button, whatever is pointed at
  if (focus.kind === 'feature') { const r = planStep(t, focus, project, ctx); if (r) return r; }
  if (focus.kind === 'part' && VENTY.test(t) && /^(?:please |now |then |just )*(?:remove|delete|get rid of|take (?:away|off|out)|close|no|without|move|shift)\b/.test(t)) return { handled: false }; // the vents are on the case: nothing is added over the part
  if (focus.kind === 'part' && OPEN_NOUN.test(t) && (GROW.test(t) || SHRINK.test(t) || /\b(?:close|seal|restore|reopen|move|shift|nudge)\b/.test(t)) && !/\b(?:room|space|clearance|gap|next to|beside|near|like|as)\b/.test(t)) { const l = openingsCalled(t, project), c = l && componentFor(project, focus); if (c && !l.includes(c.name)) return { handled: false }; } // the opening of another part
  if (!aboutFocus(t, focus)) {
    if (localPlan(t, project, ctx.nested ? { nested: true } : { bodies: ctx.bodies }).understood) return { handled: false };
  }
  const label = plainLabel(project, focus), asked = readSentence(text); // a question is answered and changes nothing
  if (asked.question && !HOWHOT.test(t) && !COOL.test(t)) {
    if (/^(?:what|which)(?: part| thing| body)?(?:s| is)? (?:this|that|it)(?: (?:part|thing|body|called))?\??$/.test(t)) return plan([], `That is ${label}.`, { nochange: true, answer: true });
    if (/\bhow thick\b|\bthickness\b/.test(t) && focus.kind === 'point') { const u = underSpot(project, ctx, focus.body, focus.point, focus.face); return plan([], u ? `${focus.body} is ${S2(u.thick)} mm thick there.` : `How thick ${focus.body} is there could not be measured.`, { nochange: true, answer: true }); }
    const how = askedHow(text); if (how) { const r = planOne(how, focus, project, ctx); if (r.handled && r.ops.length) return plan([], `Say "${how}" and Forge does it.`, { nochange: true, answer: true }); }
    return { handled: false };
  }
  try {
    if (HOWHOT.test(t) && !VENTY.test(t)) return plan([], `Pointing at ${label}: running Heat for the whole design. Nothing changed. Heat 3D shows part by part.`, { nochange: true, run: 'thermal' });
    if (COOL.test(t) && !VENTY.test(t) && !/\b(room|clearance|opening|port)\b/.test(t)) return coolPlan(focus, project, ctx, label);
    const plain = (q, raw) => (focus.kind === 'part' ? planPart(q, focus, project, ctx, raw) : focus.kind === 'point' ? planPoint(q, focus, project, ctx, raw) : planBody(q, focus, project, ctx));
    // a number that changes nothing when it is another number was not used
    const idle = (r) => (r.ops || []).some((o) => o.op === 'rename_part' || o.op === 'add_text') ? [] : [...maskNames(t, [focus.name]).text.matchAll(new RegExp(`(?<![\\w.])${N}(?:\\s*mm\\b)?`, 'g'))].filter((q) => { return [1.37, 0.61].every((k) => { const u = t.slice(0, q.index) + q[0].replace(q[1], String(+(q[1] * k + 0.11).toFixed(2))) + t.slice(q.index + q[0].length); try { const w = plain(u, u); return JSON.stringify([w.ops, w.say]) === JSON.stringify([r.ops, r.say]); } catch (_) { return false; } }); }).map((q) => q[0].trim());
    let r;
    if (focus.kind === 'part') r = planPart(t, focus, project, ctx, text);
    else if (focus.kind === 'point') { r = planPoint(t, focus, project, ctx, text); if (r.ops && r.ops.length) { const l = idle(r).filter((x) => !r.say.includes(`"${x}"`)); if (l.length) r = /Not used: /.test(r.say) ? { ...r, say: r.say.replace('Not used: ', `Not used: ${quoted(l)}, `) } : withSpare(r, l); } }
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
    if (r.help && !ctx.nested && focus.kind !== 'part' && WHOLE_ASK.test(t)) return { handled: false }; // nothing at the spot is turned or made bigger: it is said of the whole design
    // a colour, a material or a whole size said while something is pointed at is about the design, and the whole-design reader has it
    if (r.help && focus.kind === 'point' && !/\b(?:here|there|(?:this|that) (?:spot|point|place|face|side|wall|edge|corner))\b/.test(t)) { const g = localPlan(t, project, ctx.nested ? { nested: true } : { bodies: ctx.bodies }); if (g.ops.length && g.ops.every((o) => /^(?:set_body_color|set_body_material|set_enclosure_stations|set_param|update_feature|set_ambient|set_use)$/.test(o.op))) return { handled: false }; }
    const beside = focus.kind !== 'point' && r.ops && r.ops.some((o) => o.op === 'move_part' || o.shift) && /\b(?:left|right|above|below|behind|in front|front|back|up|down) of (?!(?:this|here|it|the (?:case|board))\b)(?:the |my )?([\w-]+)/.exec(text || t);
    if (beside) return plan([], `Pointing at ${label}: nothing changed. I can move it by a distance, like "2 mm left", not to a place beside "${beside[1]}".`, { nochange: true });
    if (focus.kind !== 'point' && r.ops && r.ops.length && !/Read by rules/.test(r.say)) { const q = readSpot(t); const own = new Set(flat(focus.name).split(' ')), l = r.ops.some((o) => o.op === 'rename_part') ? [] : [...idle(r), ...spare(q.left.replace(new RegExp(`(?<![\\w.])${N}(?:\\s*mm\\b)?`, 'g'), ' '), [], TOLD_PART)].filter((w) => !own.has(flat(w)) && ![...own].some((o) => flat(w).split(' ').includes(o)));
      const g = l.length && focus.kind === 'body' ? localPlan(t.replace(/\b(?:this|it|that)\b/, 'the case'), project, ctx.nested ? { nested: true } : { bodies: ctx.bodies }) : null; // two things said of the case at once
      r = g && g.ops.length && !/Not used:/.test(g.say) ? { handled: true, ops: g.ops, say: g.say, ...(g.run ? { run: g.run } : {}) } : withSpare(r, l); }
    if (r.help && IMPROVE.test(t)) return help(project, focus, ctx, label, { lead: 'What should change? Tap one of the buttons below, or say it in words.' });
    return r;
  } catch (e) { return plan([], 'Could not read that against the focus: ' + (e.message || e), { help: true }); }
}
