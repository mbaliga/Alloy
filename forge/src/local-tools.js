// Plain-sentence entry to the F8 modelling tools for the no-model rules planner (local-prompt.js): "sketch a 40 by 20 rectangle and
// extrude it 10 mm", "round the top edges 2 mm", "hollow it 2 mm open top", "subtract Hole from Body", "mirror it across x".
// It returns typed ops (the same ones the copilot writes) or null when the words are not about these tools. It never invents geometry
// it was not told: a missing size takes the default said in the reply.
import { toolGap, heldTo } from '../../packages/core/src/kernel-tools.js';
import { FACE_UV, dot3 } from '../../packages/kernel/src/profile.js';
import { inMm, SIDE_AXES, frameOfProject, findNamed, sideOf, sideWord } from './read-words.js';
import { bodyCalled, caseBodies } from './direct-words.js';
import { isBox, isBoxLid, boxBodies } from './box-words.js';

const encOf = (P) => ((P && P.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed);
const NUM = '(\\d+(?:\\.\\d+)?)';
const r2 = (v) => +(+v).toFixed(3);
const SIDES = { triangle: 3, square: 4, pentagon: 5, hexagon: 6, heptagon: 7, octagon: 8, nonagon: 9, decagon: 10 };

function bodyNames(P) { return [...new Set(P.features.filter((f) => f.op !== 'ref' && f.body && f.body !== '*').map((f) => f.body))]; }
function findBody(P, t, word) { const f = findNamed(bodyNames(P).map((name) => ({ name })), word); return f.one ? f.one.name : bodyCalled(P, word); }
function uniq(P, taken, base) { const all = new Set([...P.features.map((f) => f.name), ...taken]); if (!all.has(base)) return base; for (let i = 2; ; i++) if (!all.has(`${base} ${i}`)) return `${base} ${i}`; }

// words for a body that name none, and words round a tool that are no body at all
const ANY = /^(?:it|its|this|that|them|these|those|the|a|an|my|our|body|bodies|part|model|shape|solid|thing|object|piece|design|selection|everything|all|both|each|every|case|box|enclosure|housing|shell|edges?|corners?|sides?|faces?|walls?|top|bottom|upper|lower|vertical|horizontal|outer|inner|outside|inside|front|back|rear|left|right|sharp|rounded|round|open|closed|out|by|with|to|at|in|on|of|across|about|over|and|copy|copies|times|hole|holes|x|y|z|[xyz][xyz]|plane|axis|centre|center|origin|sketch|profile|circle|rect\w*|square|slot|polygon|symmetrically|again|please|now|then|mm)$/;

// The words each tool reads, and no others: a word that only another tool reads ("a circle on the lid" for the extrusion, "inner" for the edges) is asked about, so a request is never half done without a word.
const PLAIN = /^(?:an?|the|this|that|these|those|it|its|it's|my|our|please|and|then|now|also|just|make|do|use|using|to|of|by|with|at|in|on|for|from|is|be|so|as|me|us|i|we|you|want|need|can|could|would|like|will|let|mm|kernel|b-?rep)$/;
const BODY_WORDS = 'bod(?:y|ies)|parts?|model|shape|solid|thing|object|piece|design|selection|everything|whole|entire|all|both|each|every|case|enclosure|housing|box|shell|lid|cap|cover|base';
const READS = Object.fromEntries(Object.entries({
  sketch: 'sketch|draw|rounded|rect(?:angle)?|square|circle|ellipse|slot|triangle|(?:penta|hexa|hepta|octa|nona|deca|poly)gon|radius|r|dia(?:meter)?|wide|x|xy|xz|yz|plane|sides?|sided|gon|\\d+-?(?:gon|sided)|middle|cent(?:er|re)d?',
  extrude: 'extrude|cut|through|subtract|remove|pocket|symmetric(?:ally)?|both|ways|sides|directions?|mid|midplane|mid-plane|plane|blind|taper(?:ed)?|draft|tall|high|height|thick|thickness|deep|depth|distance|long|profile|sketch|circle|rectangle|out|up|upwards?|outwards?|solid|shape',
  revolve: 'revolve|lathe|spin|horizontal|vertical|u|v|axis|sketch|profile|circle|rectangle|around|round|about|full|fully',
  sweep: 'sweep|along|path|profile|sketch|follow(?:ing)?', loft: 'loft|smooth|smoothly|ruled|straight|sketch(?:es)?|profiles?|between|through|all|both',
  edges: `fillet|round|rounded|chamfer|bevel|edges?|corners?|vertical|sharp|radius|r|off|${BODY_WORDS}`,
  hollow: `hollow|shell|out|walls?|thick|thickness|open|closed|inside|${BODY_WORDS}`,
  combine: `combine|union|merge|join|subtract|cut|remove|intersect|into|together|${BODY_WORDS}`,
  mirror: `mirror|across|about|over|x|y|z|xy|xz|yz|plane|axis|offset|symmetrically|${BODY_WORDS}`,
  array: `array|pattern|repeat|cop(?:y|ies)|times|instances|apart|spacing|between|pitch|linear|linearly|evenly|spaced|direction|x|y|z|along|axis|line|row|${BODY_WORDS}`,
  align: `align|stack|top|onto|above|cent(?:er|re)d?|${BODY_WORDS}`,
}).map(([k, w]) => [k, new RegExp(`^(?:${w})$`)]));
const SIDE = 'top|bottom|underside|front|back|rear|left|right|upper|lower', FACE_OF = '(?:\\s+(?:side|face|end|wall|surface))?';

/** planTools(text, project, { bodies }) -> { ops, say } | null. bodies: the built ones [{ name, bbox }], so a sketch lands in the middle of a face and copies clear each other. */
export function planTools(text, project, { bodies: built = [] } = {}) {
  const t = inMm(String(text || '').toLowerCase().replace(new RegExp(`\\b(?!it's)([a-z]+)'s (${SIDE})\\b`, 'g'), '$2 of the $1'), { metres: true }); // "the lid's top"
  const P = project || { features: [], settings: {} }, sides = SIDE_AXES[frameOfProject(P)], upAxis = sides.top[1]; // the top of a case is +y, of anything else +z
  const verbs = /\b(sketch|draw|extrude|revolve|lathe|loft|sweep|fillet|chamfer|bevel|hollow|combine|union|merge|subtract|intersect|mirror|array|align|stack)\b|\b(round|rounded)\b.*\b(edges?|corners?)\b|\bshell out\b|\bpattern (?:the|it|this|that)\b/;
  if (!verbs.test(t)) return null;
  const ops = [], said = [], taken = [], tools = new Set(), read = []; // read: the pieces of the sentence a reader used whole, like "on the lid"
  const used = []; // where in the text a number was read: one that nothing read is asked about, not left out
  const see = (re) => { const m = new RegExp(re.source || re, 'd').exec(t); if (m) m.indices.slice(1).forEach((x) => { if (x) used.push(x); }); return m; };
  const n1 = (_, re) => { const m = see(re); return m ? parseFloat(m[1]) : null; };
  const sketches = () => [...P.features, ...ops.filter((o) => o.op === 'add_feature').map((o) => o.feature)].filter((f) => f.type === 'sketch');
  const isOpen = (s) => ['points', 'spline'].includes(s.shape) && s.closed === 'open';
  const lastClosed = () => sketches().filter((s) => !isOpen(s)).pop();
  const lastOpen = () => sketches().filter(isOpen).pop();
  const bodies = () => [...new Set([...bodyNames(P), ...ops.filter((o) => o.op === 'add_feature').map((o) => o.feature.body).filter((b) => b && b !== 'Sketches' && b !== '*')])];
  const take = (re) => { const m = re.exec(t); if (m) read.push([m.index, m.index + m[0].length]); return m; }, boxOf = (n) => { const b = built.find((q) => q.name === n && q.bbox); return b ? b.bbox : null; }, midOf = (n) => { const b = boxOf(n); return b ? [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) : null; };
  const newBody = () => { const m = take(/\b(?:as |into |to |in |for )?(?:an? |its )?(?:new|separate|own|second|different)(?: (?:own|separate|new))? (?:body|part|solid|object|piece)\b|\bas (?:a |its )?(?:own|separate) one\b/); if (!m) return null; const all = every(); let n = 'Body'; for (let i = 2; all.includes(n); i++) n = `Body ${i}`; return n; };
  const every = () => [...new Set([...bodies(), ...caseBodies(P)])];
  const refuse = (say) => ({ ops: [], say, understood: false });
  // the bodies the words mean: each one named, else the last one made. A name nothing has is asked about: another body is never changed in its place
  const word = (n) => new RegExp(`(?<![a-z0-9])${n.toLowerCase().replace(/[^a-z0-9]+/g, '[^a-z0-9]+')}(?![a-z0-9])`), spoken = () => {
    const all = bodies(), got = all.filter((n) => word(n).test(t)); if (got.length) return { names: got };
    const lid = /\b(lid|cap|cover)\b/.exec(t), cap = lid && bodyCalled(P, lid[1]); if (cap) return { names: [cap] };
    const own = encOf(P) && /\b(case|enclosure|housing|box|shell(?! out))\b/.exec(t), shell = own && !(caseBodies(P).length > 1 && /\b(?:mirror|array|pattern|repeat)\b/.test(t)) && bodyCalled(P, own[1]); if (shell) return { names: [shell] };
    for (const re of [/\b(?:of|on|from) (?:the |my |this )?([a-z][\w-]*)/g, /\b(?:hollow|shell|mirror|pattern|array|repeat|fillet|chamfer|bevel|round)(?: out)? (?:the |my |this )?(?:(?:top|bottom|vertical|outer|sharp) )?([a-z][\w-]*)/g]) for (const m of t.matchAll(re)) if (!ANY.test(m[1])) return { missing: m[1] };
    if (encOf(P) && !ops.length && caseBodies(P).length > 1 && /\b(?:mirror|array|pattern|repeat)\b/.test(t) && all.every((n) => caseBodies(P).includes(n))) return { names: caseBodies(P) };
    if (isBoxLid(P) && !ops.length) { // a box and its lid are one thing in two bodies: neither is changed alone unless it is named
      if (/\b(?:mirror|array|pattern|repeat)\b/.test(t)) return { names: boxBodies(P) };
      const one = /\b(?:fillet|round|rounded|chamfer|bevel)\b/.test(t) && /\b(top|bottom)\b/.exec(t); return one ? { names: [boxBodies(P)[one[1] === 'top' ? 1 : 0]] } : { ask: true };
    }
    return { names: [all.slice(-1)[0] || 'Body'] };
  };
  const unknown = (w) => refuse(w ? `There is no body called "${w}": there is ${every().join(', ') || 'none yet'}. Nothing was changed.` : 'Which part, the base or the lid? Say it like "round the edges of the lid 1 mm". Nothing was changed.');
  const noExact = (type) => { // the step that stands in the way is named, with the way round it
    if (!(toolGap(P, type) || {}).why) return ''; const held = heldTo(P, 'occt'), file = held.find((f) => f.type === 'import'), did = type === 'hollow' ? 'hollowed' : 'given round or bevelled edges';
    return `${file ? `An imported STL can't be ${did}. Import it as STEP.` : held.length ? `The body can't be ${did} while "${held[0].name || held[0].type}" is in the design: that step only works without exact curves. Hide it in Layers and try again.` : `The body can't be ${did} here: that needs exact curves.`} Nothing was changed.`;
  };
  const needBrep = () => { if (P.settings?.kernel !== 'occt' && !ops.some((o) => o.op === 'set_setting')) { ops.unshift({ op: 'set_setting', key: 'kernel', value: 'occt' }); said.push('switched to exact curves (needed for this)'); } };

  /** Where a sketch goes: { plane } a work plane, { body, dir } a face of a body ("on the lid", "on top", "on the left side of the base"), or { ask }. */
  const hints = [], cb = caseBodies(P), enc = encOf(P), lidDir = cb.length > 1 ? (enc && !/^(?:clamshell|snap|slide)$/.test(enc.architecture || '') ? '+x' : sides.top) : null, frame = frameOfProject(P);
  function whereTo() {
    const work = take(/\b(?:on |in |at )?(?:the )?(?:(xy|xz|yz)(?: plane)?|(top|front|right|side) plane)\b/); if (work) return { plane: work[1] || { top: 'xy', front: 'xz', right: 'yz', side: 'yz' }[work[2]], said: true };
    const some = bodies().length > 0, m = take(new RegExp(`\\b(?:on|onto|at|in)(?: the)? (?:(?:outside|surface|middle|cent(?:er|re)) of (?:the )?)?(${SIDE})${FACE_OF}(?: (?:of|on) (?:the |my |its )?([a-z][\\w-]*(?: \\d+)?))?\\b`)) || take(/\b(?:(?:on|onto)(?: the)? (?:(?:outside|surface|face|middle|cent(?:er|re)) of (?:the )?)?|(?:in|at) the (?:middle|cent(?:er|re)) of (?:the )?)()(?:the |my )?([a-z][\w-]*(?: \d+)?)\b/);
    const past = !m && /\bcut\b[^.;]*?\bthrough (?:the |my )([a-z][\w-]*)\b/.exec(t), cutIn = past && findBody(P, t, past[1]); if (cutIn) { read.push([past.index + past[0].length - past[1].length, past.index + past[0].length]); return { body: cutIn, dir: cutIn === cb[1] ? lidDir : sides.top }; } // "cut it through the lid"
    if (!m) return { plane: 'xy' };
    const side = m[1] && sideOf(m[1], frame), who = m[2] && !/^(?:body|part|model|solid|block|thing|object|shape|it|this|that|design)$/.test(m[2]) ? m[2] : null;
    if (!some) return who && !side ? { ask: `There is no body called "${who}" yet. Nothing was changed.` } : { plane: { x: 'yz', y: 'xz', z: 'xy' }[(side || '+z')[1]], said: true };
    if (!m[1] && /^sides?$/.test(who || '')) return { ask: 'Which side: left, right, front or back? Nothing was changed.' };
    const whole = who && cb.length > 1 && /^(?:case|enclosure|housing|box)$/.test(who), body = who && !whole ? findBody(P, t, who) : null; if (who && !whole && !body) return { ask: `There is no body called "${who}": there is ${every().join(', ')}. Nothing was changed.` };
    if (body) return { body, dir: side || (body === cb[1] ? lidDir : sides.top) };
    const dir = side || sides.top; return { body: cb.length ? (cb.length > 1 && dir === lidDir ? cb[1] : cb[0]) : spokenLast(), dir };
  }
  function spokenLast() { const all = bodies().filter((n) => P.features.some((f) => f.body === n && f.type !== 'sketch')); return all.slice(-1)[0] || 'Body'; }
  /** The sketch in the middle of its face, with its first size across the face as you look at it. */
  function lie(f, at) {
    const [u, v] = FACE_UV[at.dir], up = 'xyz'.indexOf(upAxis), flatFace = at.dir[1] === upAxis, turned = flatFace ? !u[0] : !!u[up], mid = midOf(at.body); // on a side the first size runs level, on the top it runs along x
    if (turned && f.h) { if (f.shape === 'slot') { f.shape = 'rounded_rect'; f.r = String(r2(+f.h / 2)); } [f.w, f.h] = [f.h, f.w]; }
    const board = !mid && enc ? (((P.pcb || {}).components) || []).find((c) => c.role === 'board' && c.box) : null, c = mid || (board ? [0, 2, 4].map((i) => (board.box[i] + board.box[i + 1]) / 2) : null);
    if (c) { const cx = r2(dot3(c, u)), cy = r2(dot3(c, v)); if (cx) f.cx = String(cx); if (cy) f.cy = String(cy); }
  }

  // sketch ("sketch a 40 by 20 rectangle", "draw a circle 25 mm", "hexagon 30 mm")
  const shp = t.match(/\b(rounded rect(?:angle)?|rect(?:angle)?|square|circle|ellipse|slot|triangle|pentagon|hexagon|heptagon|octagon|nonagon|decagon|polygon)\b/);
  if (/\b(sketch|draw)\b/.test(t) && shp) {
    const kind = shp[1], by = see(new RegExp(NUM + '(?:\\s*mm)?\\s*(?:x|by|×)\\s*' + NUM)), round = /rounded/.test(kind);
    const r = round ? null : n1(t, new RegExp('radius\\s*(?:of\\s*)?' + NUM)) ?? n1(t, new RegExp(NUM + '(?:\\s*mm)?\\s*radius')), d = by || r != null ? null : n1(t, new RegExp('(?:diameter|dia)\\s*(?:of\\s*)?' + NUM)) ?? n1(t, new RegExp(`\\b${kind}\\b(?:\\s+of)?\\s*` + NUM)) ?? n1(t, new RegExp(NUM + `(?:\\s*mm)?\\s*(?:wide\\s*)?\\b${kind}\\b`)) ?? (/\bextrude\b/.test(t) ? null : n1(t, new RegExp(NUM + '\\s*mm')));
    tools.add('sketch'); const at = whereTo(); if (at.ask) return refuse(at.ask); const plane = at.plane || 'xy';
    const f = { type: 'sketch', name: uniq(P, taken, 'Sketch'), ...(at.dir ? { onBody: at.body, onFace: at.dir } : { plane }) };
    if (/rounded/.test(kind)) { take(/\b(?:rounded )?corners?\b|\brounding\b/); f.shape = 'rounded_rect'; f.w = String(by ? by[1] : d ?? 40); f.h = String(by ? by[2] : (d ?? 40) / 2); f.r = String(n1(t, new RegExp('\\b(?:corners?|radius|rounded|r)(?:\\s*(?:of|by|at))?\\s*' + NUM + '(?!\\d|\\.\\d|(?:\\s*mm)?\\s*(?:x|by|×))')) ?? n1(t, new RegExp(NUM + '(?:\\s*mm)?\\s*(?:corners?|radius|rounded corners?|rounding)\\b')) ?? 3); }
    else if (/^(rect|square)/.test(kind)) { f.shape = 'rect'; const w = by ? +by[1] : d ?? 40; f.w = String(w); f.h = String(kind === 'square' ? w : by ? +by[2] : w / 2); }
    else if (kind === 'circle') { f.shape = 'circle'; f.w = String(r != null ? r * 2 : d ?? 20); }
    else if (kind === 'ellipse') { f.shape = 'ellipse'; f.w = String(by ? by[1] : d ?? 40); f.h = String(by ? by[2] : (d ?? 40) / 2); }
    else if (kind === 'slot') { const w = +(by ? by[1] : d ?? 30), h = +(by ? by[2] : Math.min(8, w / 2)); f.shape = 'slot'; f.w = String(Math.max(w, h)); f.h = String(Math.min(w, h)); }
    else { f.shape = 'polygon'; f.n = String(SIDES[kind] || n1(t, new RegExp(NUM + '[- ]?(?:sides|gon)')) || 6); f.w = String(d ?? 30); }
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f });
    const size = `${r2(f.w)}${f.h ? ` x ${r2(f.h)}` : ''} mm`, shape = f.shape.replace('_', ' ');
    if (at.dir) lie(f, at);
    said.push(`sketched ${shape === 'ellipse' ? 'an' : 'a'} ${shape} (${size}) on ${at.dir ? `the ${sideWord(at.dir, frameOfProject(P))} of ${at.body}` : plane}`);
    if (!at.dir && !at.said && bodies().length) hints.push(`The sketch lies on ${plane} through the origin${enc || isBox(P) ? ', inside the case. For a face of the case, say "on the lid"' : '. For a face of a body, say "on top"'} or "on the left side".`);
  }

  // extrude
  const cutting = tools.has('sketch') && !/\bextrude\b/.test(t) && /\b(?:cut|pocket)\b/.test(t); // "sketch a circle on the lid and cut it 3 mm deep"
  if (/\bextrude\b/.test(t) || cutting) {
    const sk = lastClosed();
    if (!sk) return { ops: [], say: 'Extrude needs a sketch. Say "sketch a 40 by 20 rectangle and extrude it 10 mm", or add a sketch first (Add, Sketch).', understood: false };
    tools.add('extrude'); const num = n1(t, new RegExp('\\b(?:extrude|cut|pocket)\\b(?:(?!\\b(?:taper|draft)).)*?' + NUM + '(?!\\s*(?:°|deg)|\\d|\\.\\d)')), taper = n1(t, new RegExp('(?:taper|draft)(?:ed)?(?:\\s*(?:of|by|at))?\\s*' + NUM)) ?? n1(t, new RegExp(NUM + '\\s*(?:°|deg\\w*)?\\s*(?:of\\s*)?(?:taper|draft)\\b')) ?? 0;
    const own = newBody(), dist = num ?? 10, face = sk.onBody && every().includes(sk.onBody) ? sk.onBody : null, cut = /\b(cut|through|subtract|remove|pocket)\b/.test(t), w = cut && !face ? spoken() : null; if (w && (w.missing || w.ask)) return unknown(w.missing); if (w && w.names.length > 1) return refuse(`Which body should it cut: ${w.names.join(' or ')}? Nothing was changed.`);
    const mode = /\b(symmetric(?:ally)?|both (?:ways|sides|directions)|mid[- ]?plane)\b/.test(t) ? 'symmetric' : /\bthrough\b/.test(t) || cutting && num == null ? 'through' : 'blind', back = !!take(/\b(?:down|downwards?|backwards?|inwards?|the other way|the opposite way)\b/), deep = r2(dist);
    // the solid that is there already is made longer or shorter; a second one inside it would add nothing
    const was = !ops.length && !cut && !own && mode === 'blind' && !back ? [...P.features].reverse().find((f) => f.type === 'extrude' && f.profile === sk.name && f.op === 'add' && f.mode === 'blind' && !f.suppressed) : null, have = was && Number(was.dist), grow = take(/\b(?:more|further|longer|taller|higher|thicker|deeper)\b/), less = grow ? null : take(/\b(?:less|shorter|lower|thinner)\b/), to = /\bto(?: be)? \d/.test(t) && !grow && !less;
    if ((grow || less) && !(have > 0)) return refuse(was ? `"${was.name}" takes its length from "${was.dist}". Change it there. Nothing was changed.` : `There is no extrusion of "${sk.name}" to make ${grow ? 'longer' : 'shorter'}. Say "extrude it 10 mm". Nothing was changed.`);
    if ((grow || less || to || num > have) && have > 0 && !taper) {
      if (num == null) return refuse(`How much ${(grow || less)[0]}? Say it like "extrude it 5 mm more". Nothing was changed.`);
      const next = r2(!grow && !less ? dist : have + (grow ? dist : -dist)); if (!(next > 0)) return refuse(`"${was.name}" is ${r2(have)} mm long, so it cannot be made ${deep} mm shorter. Nothing was changed.`); if (next === r2(have)) return refuse(`"${was.name}" is ${next} mm already. Nothing was changed.`);
      ops.push({ op: 'update_feature', id: was.id, set: { dist: String(next) } }); said.push(`"${was.name}" is now ${next} mm (was ${r2(have)} mm)`);
    } else if (have > 0 && dist <= have && !taper) return refuse(`"${sk.name}" is extruded ${r2(have)} mm already, so ${deep} mm more of it from the same place adds nothing. Say "extrude it to ${deep} mm", or "extrude it ${deep} mm more". Nothing was changed.`);
    else {
      const f = { type: 'extrude', name: uniq(P, taken, 'Extrude'), profile: sk.name, dist: String(mode === 'blind' && (cut && face) !== back ? -dist : dist), mode, taper: String(taper), body: cut ? face || w.names[0] : own || face || 'Body', op: cut ? 'cut' : 'add' };
      taken.push(f.name); ops.push({ op: 'add_feature', feature: f });
      said.push(`extruded "${sk.name}" ${mode === 'through' ? 'through' : deep + ' mm'}${mode === 'symmetric' ? ' both ways' : back ? (face ? ' inwards' : ' the other way') : ''}${taper ? `, ${taper} degree draft` : ''}${cut ? ` as a cut in ${f.body}` : own ? ` as the new body ${own}` : ''}`);
      if (cut && mode === 'through' && encOf(P) && face && face === caseBodies(P)[0]) hints.push('It goes all the way through, the far wall too. For one wall, say a depth, like "cut it 3 mm deep".');
    }
  }
  // revolve
  if (/\b(revolve|lathe|spin)\b/.test(t)) {
    const sk = lastClosed();
    if (!sk) return { ops: [], say: 'Revolve needs a sketch on one side of an axis. Add a sketch first.', understood: false };
    tools.add('revolve'); const ang = n1(t, new RegExp(NUM + '\\s*(?:°|deg)')) ?? 360, round = take(/\b(?:around|round|about|on) (?:the |its )?([xyz])(?: axis)?\b/), lies = sk.onBody ? '' : sk.plane || 'xy', turn = round ? { [lies[0]]: 'u', [lies[1]]: 'v' }[round[1]] : /\b(horizontal|u axis)\b/.test(t) ? 'u' : 'v';
    if (!turn) return refuse(lies ? `"${sk.name}" lies on ${lies}, so it can turn round ${lies[0]} or ${lies[1]}, not ${round[1]}. Nothing was changed.` : 'A sketch on a face turns round its own upright or level line. Say "revolve it", or "revolve it around the horizontal axis". Nothing was changed.');
    const f = { type: 'revolve', name: uniq(P, taken, 'Revolve'), profile: sk.name, angle: String(ang), axis: turn, body: newBody() || 'Body', op: 'add' };
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f }); said.push(`revolved "${sk.name}" ${ang} degrees${f.body === 'Body' ? '' : ` as the new body ${f.body}`}`);
  }
  if (/\bsweep\b/.test(t)) { tools.add('sweep');
    const pr = lastClosed(), pa = lastOpen();
    if (!pr || !pa) return { ops: [], say: 'Sweep needs a closed sketch and an open sketch to follow. Make the path with shape points or spline, closed set to open.', understood: false };
    ops.push({ op: 'add_feature', feature: { type: 'sweep', name: uniq(P, taken, 'Sweep'), profile: pr.name, path: pa.name, body: newBody() || 'Body', op: 'add' } }); said.push(`swept "${pr.name}" along "${pa.name}"`);
  }
  if (/\bloft\b/.test(t)) { tools.add('loft');
    const list = sketches().filter((s) => !isOpen(s));
    if (list.length < 2) return { ops: [], say: 'Loft needs two or more closed sketches on different planes. Add them first.', understood: false };
    ops.push({ op: 'add_feature', feature: { type: 'loft', name: uniq(P, taken, 'Loft'), profiles: list.map((s) => s.name).join('|'), style: /\bsmooth\b/.test(t) ? 'smooth' : 'ruled', body: newBody() || 'Body', op: 'add' } }); said.push(`lofted ${list.length} sketches`);
  }

  // fillet / chamfer ("round the top edges 2 mm", "chamfer the bottom edges 1 mm")
  const fil = /\b(fillet|round|rounded)\b/.test(t) && /\b(edges?|corners?)\b/.test(t) && !/\brounded rect/.test(t), cha = /\b(chamfer|bevel)\b/.test(t);
  if (fil || cha) {
    tools.add('edges'); const way = /\bvertical\b/.test(t) ? null : take(new RegExp(`\\b(${SIDE})${FACE_OF}\\b`)), one = way && sideWord(sideOf(way[1], frameOfProject(P)), frameOfProject(P)), edges = /\bvertical\b/.test(t) ? 'vertical' : !one ? 'all' : /^(?:top|bottom)$/.test(one) ? one : 'face';
    const r = n1(t, new RegExp('\\b(?:edges?|corners?)\\b[^,;]*?' + NUM + '\\s*mm')) ?? n1(t, new RegExp(NUM + '\\s*mm')) ?? n1(t, new RegExp('(?:by|to|radius|of|edges?|corners?)\\s*' + NUM)) ?? 1;
    const w = spoken(); if (w.missing || w.ask) return unknown(w.missing);
    if (!bodies().length) return { ops: [], say: 'There is no body to round yet.', understood: false };
    if (noExact('fillet')) return refuse(noExact('fillet')); needBrep();
    for (const body of w.names) { const name = uniq(P, taken, cha && !fil ? 'Chamfer' : 'Fillet'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'fillet', name, body, edges, ...(upAxis !== 'z' && /^(?:vertical|top|bottom)$/.test(edges) ? { up: upAxis } : {}), ...(edges === 'face' ? { face: sides[one] } : {}), radius: String(r), mode: cha && !fil ? 'chamfer' : 'fillet' } }); }
    said.push(`${cha && !fil ? 'chamfered' : 'rounded'} ${edges === 'all' ? 'all' : `the ${edges === 'face' ? one : edges}`} edges of ${w.names.join(' and ')} by ${r2(r)} mm`);
  }
  if (/\b(hollow|shell out)\b/.test(t)) {
    const wall = n1(t, new RegExp(NUM + '\\s*mm')) ?? n1(t, new RegExp('\\b(?:to|by|with|walls?|out|it)\\s*' + NUM)) ?? 2, w = spoken(); if (w.missing || w.ask) return unknown(w.missing);
    tools.add('hollow'); const opened = take(new RegExp(`\\bopen (?:at |on |to )?(?:the )?(${SIDE})${FACE_OF}\\b|\\b(${SIDE})${FACE_OF} (?:is )?open\\b`)), open = opened && sideOf(opened[1] || opened[2], frameOfProject(P));
    if (encOf(P) && w.names.includes(caseBodies(P)[0])) return refuse('The case is hollow already. Say "2 mm walls" to set how thick they are. Nothing was changed.');
    if (noExact('hollow')) return refuse(noExact('hollow')); needBrep();
    for (const body of w.names) { const name = uniq(P, taken, 'Hollow'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'hollow', name, body, wall: String(wall), open: open ? open : /\bclosed\b/.test(t) ? 'none' : sides.top } }); }
    said.push(`hollowed ${w.names.join(' and ')} with ${r2(wall)} mm walls${open ? `, open at the ${sideWord(open, frameOfProject(P))}` : ''}`);
  }

  // combine ("subtract Tool from Body", "union A and B", "intersect A with B")
  let m;
  if ((m = t.match(/\bsubtract\s+(?:the\s+)?([\w-]+)\s+from\s+(?:the\s+)?([\w-]+)/)) || (m = t.match(/\b(?:cut|remove)\s+(?:the\s+)?([\w-]+)\s+from\s+(?:the\s+)?([\w-]+)/))) {
    tools.add('combine'); const tool = findBody(P, t, m[1]), tg = findBody(P, t, m[2]);
    if (!tool || !tg) return { ops, say: `I could not find ${!tool ? m[1] : m[2]} among the bodies (${every().join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    ops.push({ op: 'add_feature', feature: { type: 'combine', name: uniq(P, taken, 'Subtract'), body: tg, tool, mode: 'subtract' } }); said.push(`subtracted ${tool} from ${tg}`);
  } else if ((m = t.match(/\b(combine|union|merge|join|intersect)\s+(?:the\s+)?([\w-]+)\s+(?:and|with|into|to)\s+(?:the\s+)?([\w-]+)/))) {
    tools.add('combine'); const a = findBody(P, t, m[2]), b = findBody(P, t, m[3]);
    if (!a || !b) return { ops, say: `I could not find ${!a ? m[2] : m[3]} among the bodies (${every().join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    const mode = m[1] === 'intersect' ? 'intersect' : 'union';
    ops.push({ op: 'add_feature', feature: { type: 'combine', name: uniq(P, taken, mode === 'union' ? 'Union' : 'Intersect'), body: a, tool: b, mode } }); said.push(`${mode === 'union' ? 'joined' : 'intersected'} ${a} and ${b}`);
  }
  // mirror, pattern, align
  if (/\bmirror\b/.test(t)) {
    tools.add('mirror'); const at = /\bmirror\b[^.]*?\b(?:across|about|over|in|on|along)\s+(?:the\s+)?(xy|xz|yz|yx|zx|zy|[xyz])\b/.exec(t), plane = !at ? 'x' : at[1].length === 1 ? at[1] : 'xyz'.split('').find((c) => !at[1].includes(c)); // the yz plane is the one across x
    const off = n1(t, new RegExp('(?:at|offset|=)\\s*(?:by\\s*|[xyz]\\s*=?\\s*)?' + NUM)) ?? 0, w = spoken(), own = newBody(); if (w.missing || w.ask) return unknown(w.missing); if (own && w.names.length > 1) return refuse('Mirror one body at a time into a new one. Nothing was changed.');
    for (const body of w.names) { const name = uniq(P, taken, 'Mirror'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'mirror_body', name, body, plane, offset: String(off), ...(own ? { into: own } : {}) } }); } said.push(`mirrored ${w.names.join(' and ')} across ${plane}${off ? ' at ' + off : ''}${own ? ` into the new body ${own}` : ''}`);
  }
  if ((m = see(new RegExp('\\b(?:array|pattern|repeat)\\b[^.]*?' + NUM + '(?!\\s*mm|\\d|\\.\\d)\\s*(?:copies|times|instances)?')))) {
    tools.add('array'); const n = Math.round(parseFloat(m[1])), w = spoken(); if (w.missing || w.ask) return unknown(w.missing);
    const grid = see(new RegExp(NUM + '\\s*(?:x|by|×)\\s*' + NUM + '\\s*(?:grid|array|pattern)?(?!\\s*mm)')); take(/\bgrid\b/);
    const round = take(/\b(?:in|on|along|round|around) (?:a |the )?(?:full )?(?:\d+(?:\.\d+)? ?(?:mm )?)?(?:wide )?(?:circle|ring)\b|\b(?:circular|circularly|polar|radial|radially)\b/), about = take(/\b(?:around|round|about) (?:the )?(?:([xyz])(?: axis)?|origin)\b/), polar = !!(round || about), ax = about && about[1] || upAxis, turn = polar ? n1(t, new RegExp(NUM + '\\s*(?:°|deg)')) : null;
    const rad = polar ? n1(t, new RegExp('\\bradius\\s*(?:of\\s*)?' + NUM)) ?? n1(t, new RegExp(NUM + '(?:\\s*mm)?\\s*radius')) : null, dia = polar && rad == null ? n1(t, new RegExp('\\b(?:diameter|dia|circle|ring)\\s*(?:of\\s*)?' + NUM)) ?? n1(t, new RegExp(NUM + '(?:\\s*mm)?\\s*(?:diameter|dia|wide|circle|ring)\\b')) : null, R = rad ?? (dia != null ? dia / 2 : null); if (polar) { take(/\b(?:radius|diameter|dia|wide)\b/); if (turn) take(/\bover(?= \d)/); }
    const dir = polar ? null : take(new RegExp(`\\b(?:to|towards?|going|along) (?:the )?(left|right|front|back|rear|top|bottom)\\b|\\b(up|down|upwards?|downwards?)\\b`)), ways = dir && sideOf({ up: 'top', down: 'bottom' }[(dir[2] || '').replace(/wards?$/, '')] || dir[1], frameOfProject(P));
    const axis = /\b(?:in|along) (?:the )?y\b/.test(t) ? 1 : /\b(?:in|along) (?:the )?z\b/.test(t) ? 2 : ways ? 'xyz'.indexOf(ways[1]) : 0, sign = ways && ways[0] === '-' ? -1 : 1, span = (i) => Math.max(0, ...w.names.map((b) => (boxOf(b) ? boxOf(b).max[i] - boxOf(b).min[i] : 0))), said15 = n1(t, new RegExp(NUM + '\\s*mm\\s*(?:apart|spacing|between|pitch)?')), step = (i) => said15 ?? Math.max(15, Math.ceil(span(i) + 5)), vec = (i, v) => [0, 1, 2].map((k) => String(k === i ? v : 0));
    if (grid && polar) return refuse('A grid or a circle, not both. Nothing was changed.');
    if (n < 2 && !(grid && +grid[2] > 1) || n > 200) return refuse(`Copies can be 2 to 200, not ${n}. Nothing was changed.`);
    if (polar) {
      const others = [0, 1, 2].filter((i) => i !== 'xyz'.indexOf(ax)), mid = midOf(w.names[0]), away = mid && Math.hypot(...others.map((i) => mid[i])) > 1;
      if (R == null && !about && !away) return refuse(`How big is the circle? Say it like "array it ${n} times in a circle of 30 mm radius". Nothing was changed.`);
      const c = [0, 1, 2].map((i) => (R == null ? 0 : (mid ? mid[i] : 0) - (i === others[0] ? R : 0)));
      for (const body of w.names) { const name = uniq(P, taken, 'Pattern'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'pattern_body', name, body, kind: 'polar', count: String(n), axis: ax, angle: String(turn ?? 360), center: c.map((v) => String(r2(v))) } }); }
      said.push(`repeated ${w.names.join(' and ')} ${n} times around ${ax}${turn ? ` over ${turn} degrees` : ''}${R != null ? `, in a circle of ${r2(R)} mm radius` : ', round the origin'}`);
    } else {
      const flatAxes = [0, 1, 2].filter((i) => 'xyz'[i] !== upAxis), a0 = grid ? flatAxes[0] : axis, a1 = flatAxes[1];
      for (const body of w.names) { const name = uniq(P, taken, 'Pattern'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'pattern_body', name, body, kind: grid ? 'grid' : 'linear', count: String(grid ? +grid[1] : n), step: vec(a0, sign * step(a0)), ...(grid ? { count2: String(+grid[2]), step2: vec(a1, step(a1)) } : {}) } }); }
      said.push(`repeated ${w.names.join(' and ')} ${grid ? `${grid[1]} by ${grid[2]}` : n} times, ${r2(step(a0))} mm apart${ways ? ` to the ${sideWord(ways, frameOfProject(P))}` : ''}`);
    }
  }
  if ((m = t.match(/\bstack\s+(?:the\s+)?([\w-]+)\s+(?:on top of|on|onto|above)\s+(?:the\s+)?([\w-]+)/)) || (m = t.match(/\balign\s+(?:the\s+)?([\w-]+)\s+(?:to|with)\s+(?:the\s+)?([\w-]+)/))) {
    tools.add('align'); const a = findBody(P, t, m[1]), b = findBody(P, t, m[2]);
    if (!a || !b) return { ops, say: `I could not find ${!a ? m[1] : m[2]} among the bodies (${every().join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    const stack = /\bstack\b/.test(t);
    ops.push({ op: 'add_feature', feature: { type: 'align', name: uniq(P, taken, stack ? 'Stack' : 'Align'), body: a, to: b, axes: stack ? upAxis : 'xyz'.replace(upAxis, ''), mode: stack ? 'stack' : 'center' } }); said.push(`${stack ? 'stacked' : 'aligned'} ${a} ${stack ? 'on' : 'with'} ${b}`);
  }

  if (!ops.length) return null;
  const onBodies = ['edges', 'hollow', 'combine', 'mirror', 'array', 'align'].some((k) => tools.has(k)) || ops.some((o) => o.feature && o.feature.op === 'cut'); // a sketch reads its body from "on the lid" alone
  const named = [...(onBodies ? bodies() : []), ...sketches().map((x) => x.name)].flatMap((n) => { const x = word(n).exec(t); return x ? [[x.index, x.index + x[0].length]] : []; }); // "Body 2" is a name, not a size
  const left = [...t.matchAll(/(?<![\w.-])\d+(?:\.\d+)?(?!\w)(?:\s*(?:mm|°|deg\w*))?/g)].filter((x) => ![...used, ...named].some(([a, b]) => x.index >= a && x.index < b)).map((x) => x[0].trim());
  // every word that says something was used, or is asked about: "near the hinge" is not something these tools can do
  let words = t; for (const [a, b] of named) words = words.slice(0, a) + ' '.repeat(b - a) + words.slice(b);
  for (const [a, b] of read) words = words.slice(0, a) + ' '.repeat(b - a) + words.slice(b);
  const known = [...tools].map((k) => READS[k]);
  for (const w of words.replace(/(?<![\w.-])\d+(?:\.\d+)?\s*(?:mm\b|°|deg\w*)?/g, ' ').replace(/["“”()?!,;:×*]/g, ' ').split(/\s+/).map((x) => x.replace(/^['.\-]+|['.\-]+$/g, ''))) if (w && !PLAIN.test(w) && !known.some((re) => re.test(w)) && !left.includes(w)) left.push(w);
  if (left.length) return refuse(`I could not tell what ${left.map((x) => `"${x}"`).join(' and ')} ${left.length > 1 ? 'are' : 'is'} for, so nothing was changed. Say one thing at a time, like "round the top edges 2 mm".`);
  return { ops, say: [`${said[0][0].toUpperCase()}${said.join(', ').slice(1)}.`, ...hints].join(' '), understood: true };
}
