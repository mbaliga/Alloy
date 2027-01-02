// "Remove the vents", said right after a hole was made, is about the vents and not about the hole. Which step of the design does a sentence name: a hole, vents, letters, a boss, a rib or a patch,
// by its kind, its shape ("the round hole"), its size ("the 10 mm hole"), its side ("the hole on the front") or its words (the text "ON")? The last thing that was made is meant by "it", by "this"
// and by its own kind; any other noun is the one of that name in the design, and where several fit the person is asked. Pure.
import { N, LEN, inMm, flat } from './read-words.js';
import { frameOfProject, sideOf, sideWord } from '../../packages/core/src/sides.js';
import { boxBodies, isBox } from './box-words.js';

const HOLES = ['hole', 'rect_hole', 'slot_hole'], vents = (f) => f.type === 'slot' && f.op === 'cut' && /vent/i.test(f.name || ''), plate = (re) => (f) => f.type === 'box' && re.test(f.name || '');
/** The screw each hole is for, in mm: how wide a hole for M3 is. */
export const SCREW = { 2: 2.4, 2.5: 2.9, 3: 3.4, 4: 4.5, 5: 5.5, 6: 6.6 };
const KINDS = [ // the words for a kind of step, which steps it means, and what it is called
  ['vents', 'vent slots?|vent rows?|vents?|air ?holes?|grill(?:e)?s?|ventilation', vents], ['hole', 'holes?|bores?|drillings?', (f) => HOLES.includes(f.type)], ['window', 'windows?|cut-?outs?', (f) => f.type === 'rect_hole'],
  ['slot', 'slots?', (f) => f.type === 'slot_hole'], ['boss', 'boss(?:es)?|standoffs?|posts?|pillars?', (f) => f.type === 'standoff'], ['text', 'texts?|letters?|lettering|engravings?|labels?|writing|logos?', (f) => f.type === 'text' || plate(/^Label/)(f)],
  ['rib', 'ribs?', plate(/^Rib/)], ['patch', '(?:thicker |thick )?(?:patch(?:es)?|pads?)', plate(/^Thicker/)],
];
const NOUN = KINDS.map(([, w]) => w).join('|'), SIDE = 'top|bottom|underside|front|back|rear|left|right|lid|cap|base', ONE = `${N}\\s*(?:${LEN}(?![a-z]))?`.replace(/\((?!\?)/g, '(?:'), SIZE = `${ONE}(?:\\s*(?:x|by|×)\\s*${ONE})?`, SHAPE = 'round|circular|rect\\w*|square|oblong|countersunk|counterbored';
const DET = 'the|my|this|that|these|those|all|both|every|each|which', VERB = 'remove|delete|erase|scrap|discard|get rid of|take (?:out|away|off)|make|move|shift|nudge|slide|push|raise|drop|resize|enlarge|widen|shrink|grow|no|without|undo|and|or|,|bigger|larger|smaller|wider|narrower|longer|shorter|taller|deeper|more|fewer|less|extra';
const PHRASE = new RegExp(`(^|[\\s,])((?:${DET})(?:\\s+(?:${DET}|of))*\\s+|(?<=(?:^|[\\s,])(?:${VERB})\\s)|(?<=^))((?:(?:${SHAPE}|${SIDE}|m\\d(?:\\.5)?|${SIZE}|other|["“'][^"”']+["”'])\\s+)*)(${NOUN})(?![\\w-])(\\s+["“'][^"”']+["”'])?(\\s+(?:(?:on|in|at|of|from|through)\\s+)(?:the\\s+|its\\s+)?(${SIDE})(?:\\s+(?:side|face|wall|end))?(?!\\w))?`, 'gi');
const MAKES = /\b(?:add|put|cut|drill|engrave|emboss|write|place|i want|i need)\b|\b(?:make|another|new|give (?:me|it))\s+(?:an?|another|new|\d+)\b(?!\s*(?:mm|%))/i, AFTER = /\b(?:to|over|under|above|below|near|into|as|than|beside|behind|around|round|between|with|for)\s+$/i;
const num = (v) => Number(v), at = (f) => (f.type === 'text' ? f.at : f.pos) || [], placed = (f) => at(f).length === 3 && at(f).every((v) => Number.isFinite(num(v))) && !f.suppressed;
const sizes = (f) => (f.type === 'hole' || f.type === 'standoff' ? [f.d] : f.type === 'rect_hole' ? [f.w, f.h] : f.type === 'slot_hole' ? [f.length, f.width] : f.type === 'text' ? [f.size] : []).map(num), near = (a, b) => Math.abs(a - b) < 0.051;

/** The side of a design a step sits on: what it was put on, the row of vents it is, or the direction it cuts. */
export function sideOfFeature(P, f) {
  if (f.on && f.on.face) return f.on.face; if (f.row) return f.row === 'low' ? '-y' : '+y'; if (f.face) return f.face;
  if (f.dir) return f.op === 'cut' ? (f.dir[0] === '+' ? '-' : '+') + f.dir[1] : f.dir;
  const m = /\((top|bottom|front|back|left|right)\)/.exec(f.name || ''); return m ? sideOf(m[1], frameOfProject(P)) : null;
}
const onSide = (P, f, word) => {
  const w = word.toLowerCase(), plates = isBox(P) ? boxBodies(P) : null; if (/^(?:lid|cap)$/.test(w)) return plates ? f.body === plates[1] : f.body === ((P.features.find((x) => x.type === 'enclosure') || {}).capBody || 'Cap') || sideOfFeature(P, f) === '+y';
  return w === 'base' && plates ? f.body === plates[0] : sideOfFeature(P, f) === sideOf(w, frameOfProject(P));
};
/** What a step is called in a question: "10 mm hole on the front". */
export function stepLabel(P, f) {
  const r = (v) => String(Math.round(num(v) * 100) / 100), k = (KINDS.find(([, , is]) => is(f)) || ['step'])[0], side = sideOfFeature(P, f), where = side ? ` on the ${sideWord(side, frameOfProject(P))}` : '';
  return (f.type === 'text' ? `"${f.text}"` : k === 'vents' ? 'Vents' : k === 'hole' || k === 'window' ? `${sizes(f).map(r).join(' × ')} mm ${f.type === 'slot_hole' ? 'slot' : 'hole'}` : k === 'boss' ? `${r(f.d)} mm boss` : k === 'text' ? 'Label recess' : k === 'rib' ? 'Rib' : 'Thicker patch') + where;
}
/** "There is no hole like that. There is the 10 mm hole on the front." */
export const noneLike = (P, n) => `There ${n.many ? 'are' : 'is'} no ${n.noun.toLowerCase()} like that. There is ${n.all.slice(0, 6).map((f) => `the ${stepLabel(P, f).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`).join(', ').replace(/, (?=[^,]*$)/, ' and ')}.`;
/** Does a step fit the words around its noun: a shape, a size, a side, the letters it holds? */
function fits(P, f, { shape, size, screw, sides, words }) {
  if (shape) { if (/^(?:round|circ)/i.test(shape) ? f.type !== 'hole' : /^countersunk/i.test(shape) ? !num(f.cskD) : /^counterb/i.test(shape) ? !num(f.cboreD) : f.type !== 'rect_hole' || /^square/i.test(shape) && !near(num(f.w), num(f.h))) return false; }
  if (size.length && !size.every((v) => sizes(f).some((s) => near(s, v)))) return false; if (screw && !near(num(f.d), SCREW[screw])) return false;
  return sides.every((s) => onSide(P, f, s)) && (!words || flat(f.text) === flat(words));
}
/**
 * readNamed(text, P) -> null (no step is named) | { mixed } (several kinds at once) | { kind, all, list, many, bare, told, text }. all: the steps of that kind that a person placed or a design made; list: those that fit the words
 * around the noun; many: a plural; told: words around the noun say which one; text: the sentence with the plain noun in place of them, as it is read of one step.
 */
export function readNamed(text, P) {
  const src = String(text || ''), hit = [...src.matchAll(PHRASE)].filter((m) => !AFTER.test(src.slice(0, m.index + m[1].length)) && !/^["“']/.test(m[0].trim())); if (!hit.length) return null;
  const kindOf = (w) => KINDS.find(([, re]) => new RegExp(`^(?:${re})$`, 'i').test(w)), kinds = new Set(hit.map((m) => kindOf(m[4])[0])); if (kinds.size > 1 || hit.length > 1) return { mixed: true };
  const [whole, lead, det, adj0, noun, after, place, sideWordSaid] = hit[0], adj = adj0 || ''; let [kind, , is] = kindOf(noun); const steps = (P.features || []).filter((f) => !f.suppressed);
  if (kind === 'text' && !/^label/i.test(noun) && steps.some((f) => f.type === 'text')) is = (f) => f.type === 'text';
  if (kind === 'slot' && !steps.some(is)) [kind, , is] = KINDS[0]; // "the slots" of a design with vents only
  const q = /["“']([^"”']+)["”']/.exec(adj + (after || '')), plain = inMm(adj.replace(/["“'][^"”']+["”']/g, ' ').toLowerCase()), m = /\bm(\d(?:\.5)?)\b/.exec(plain);
  const how = { shape: (new RegExp(`\\b(?:${SHAPE})\\b`, 'i').exec(plain) || [''])[0], size: [...plain.replace(/\bm\d(?:\.5)?\b/g, ' ').matchAll(new RegExp(N, 'g'))].map((x) => +x[1]), screw: m && m[1], sides: [...(plain.match(new RegExp(`\\b(?:${SIDE})\\b`, 'g')) || []), ...(sideWordSaid ? [sideWordSaid] : [])], words: q && q[1] };
  const all = steps.filter((f) => is(f) && (placed(f) || f.auto)), told = !!(how.shape || how.size.length || how.screw || how.sides.length || how.words), i = hit[0].index + lead.length, next = `${src.slice(0, i)}${/^(?:this|that|these|those)/i.test(det) ? det : det || adj || place ? 'the ' : ''}${noun}${src.slice(i + whole.length - lead.length)}`;
  const fit = all.filter((f) => fits(P, f, how)), exact = how.size.length === 1 ? fit.filter((f) => sizes(f).length === 1) : []; // "the 10 mm hole" is the round one before it is a side of another
  return { kind, noun, all, list: exact.length ? exact : fit, many: /s$/i.test(noun) && !/^(?:boss)$/i.test(noun), told, other: /\bother\b/.test(plain), here: /^(?:this|that|these|those)\b/i.test(det) || /\bhere\b/i.test(src), makes: MAKES.test(src), text: next };
}
const TAKES = /^\s*(?:(?:please|now|then|just|and)\s+)*(?:remove|delete|undo|erase|scrap|discard|get rid|take|no|without)\b/i, MOVES = /\b(?:move|shift|nudge|slide|push|raise|drop)\b/i;
/**
 * The step a sentence means, held against what was made last and what is pointed at: null (read it as before) | { ids, text } | { whole } (the reader of the whole design has it) | { ask, steps, text } | { no }.
 * last: the id of the step made last, while it is still the last thing; opening: what was changed last is the opening of a part; near: ids of the steps at the spot that is pointed at; pointed: the kind of
 * focus that was set since; about(text): is the sentence about one step and nothing else.
 */
export function whichStep(text, P, { last = null, opening = false, near: by = [], pointed = '', about = () => true } = {}) {
  const n = readNamed(text, P); if (!n) return null; const fresh = pointed && last == null && !opening; if (n.mixed) return fresh && (MAKES.test(text) || /\b(?:here|this|these)\b/i.test(text)) ? null : { whole: true };
  if (!about(n.text) || n.makes && (fresh || !/\b(?:more|extra)\b/i.test(text))) return null;
  const all = n.kind !== 'vents' && n.kind !== 'text' && n.many, spot = by.includes(last) || !fresh ? [last] : by, list = n.other ? n.list.filter((f) => !spot.includes(f.id)) : n.list, of = (l) => ({ ids: l.map((f) => f.id), text: n.text }), own = list.find((f) => f.id === last), at = list.filter((f) => by.includes(f.id));
  if (own && !(all && list.length > 1 && !(own.pat && own.pat !== 'none'))) return of([own]);
  if (fresh && (n.here || pointed === 'body' && !TAKES.test(text) && !MOVES.test(text))) return pointed === 'feature' && at.length === 1 ? of(at) : null;
  if (fresh && at.length && !(all && at.length < list.length)) return at.length === 1 && (n.told || pointed === 'feature') && !at[0].auto ? of(at) : null;
  if (!n.all.length) return last == null && /^(?:hole|window|slot)$/.test(n.kind) ? null : { whole: true }; // a hole in a design without one can be the opening that is pointed at, or was changed last; never the letters that were made last
  if (!list.length) return n.kind === 'vents' && n.all.some((f) => f.auto) ? { whole: true } : { no: noneLike(P, n) };
  if (list.some((f) => f.auto)) return n.told && !TAKES.test(text) ? null : { whole: true };
  if (list.length === 1) return of(list); if (at.length === 1 && !all) return of(at);
  if (all || n.many && n.kind === 'vents') return of(list); // "make the holes 5 mm": every one of them
  return { ask: `Which ${{ vents: 'vents', text: 'letters' }[n.kind] || n.noun.toLowerCase()}?`, steps: list, text: n.text };
}
