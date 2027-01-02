// "Make it 30 mm high", said right after a change to an opening, a hole or some letters: the size of that thing, or of the whole case? It is the thing's only where the thing has such a size and
// could be that large. Three sizes in a row, a side the thing does not have, or a size far past it are the whole. Where both could be meant, the person is asked. Pure.
import { fieldValue } from '../../packages/core/src/expr.js';
import { madeBodies } from '../../packages/core/src/bodies.js';
import { caseSize } from '../../packages/core/src/enclosure-stations.js';
import { PORT_PAD_MAX, portWide } from '../../packages/core/src/part-overrides.js';
import { inMm, sizesIn } from './read-words.js';
import { plainWords } from './plain-words.js';
import { inPickedUnit, unitOfProject } from './wish-words.js';
import { isBox, boxSizes } from './box-words.js';
import { openingsOf } from './focus-open.js';

const KEYS = { hole: { width: 'd' }, rect_hole: { width: 'w', length: 'w', height: 'h' }, slot_hole: { length: 'length', width: 'width' }, slot: { length: 'length', width: 'width', height: 'length' }, standoff: { width: 'd', height: 'h', length: 'h' }, text: { height: 'size' } };
const CALLED = { text: 'the letters', standoff: 'the boss', slot: 'the vents', hole: 'the hole', rect_hole: 'the hole', slot_hole: 'the slot' };
const THEIRS = /\b(?:them|these|those|holes?|slots?|windows?|boss|post|step|vents?|ribs?|text|letters?|label|openings?|deep|deeper|depth|shallower|diameter|dia|radius)\b/; // words for the thing itself
const SIDES = { length: /\b(?:longer|length|lengthen)\b/, width: /\b(?:wider|widen|width|narrow|narrower)\b/, height: /\b(?:taller|higher|height|lower)\b/ };
const LETTERS_MOST = 50, FAR = 3, NEAR = 1.5; // mm; how many times its own size is never, and is plainly, the thing's

/** The outside of the whole design and what it is called: { size: { length, width, height }, name } | null. */
export function wholeOf(P, bodies = []) {
  if (isBox(P)) return { size: boxSizes(P), name: 'the box' }; const c = caseSize(P); if (c) return { size: c, name: 'the case' };
  const made = [...madeBodies(P)], b = made.length === 1 && bodies.find((x) => x.name === made[0]); return b && b.bbox ? { size: { length: b.bbox.max[0] - b.bbox.min[0], width: b.bbox.max[1] - b.bbox.min[1], height: b.bbox.max[2] - b.bbox.min[2] }, name: 'the whole part' } : null;
}
/** The sizes a thing has: { length?, width?, height?, most: {...} } with the largest each can be, and its name. */
function thingOf(P, it) {
  if (it.kind === 'part') { const c = P.assets[it.asset].parts[it.i], o = openingsOf(P).find((x) => x.name === it.name || c && x.name === c.name); if (!o) return null; const at = 'xyz'.indexOf(o.dir[1]), w = portWide(o.dir), h = [0, 1, 2].find((k) => k !== at && k !== w), mm = (b, k) => b[2 * k + 1] - b[2 * k], most = (k, p) => mm(o.box, k) + 2 * (PORT_PAD_MAX - p); return { width: mm(o.box, w), height: mm(o.box, h), most: { width: most(w, o.pads.w), height: most(h, o.pads.h) }, name: 'the opening' }; }
  const f = P.features.find((x) => x.id === it.id); if (!f) return null; const K = KEYS[f.type], out = { most: {}, name: CALLED[f.type] || `"${f.name}"` };
  if (K) for (const k in K) { const v = Number(fieldValue(P, f[K[k]], NaN)); if (v > 0) out[k] = v; } else if (Array.isArray(f.size)) { out.plate = true; ['length', 'width', 'height'].forEach((k, i) => { out[k] = Number(fieldValue(P, f.size[i], NaN)) || undefined; }); }
  if (f.type === 'text') out.most.height = LETTERS_MOST; return out;
}
/**
 * itOrWhole(text, P, it, bodies) -> { means: 'it' | 'whole' | 'ask', thing, whole }. `it`: what the last change made or changed (ask.js madeBy). thing, whole: what the two are called.
 */
export function itOrWhole(text, P, it, bodies = []) {
  const all = wholeOf(P, bodies), thing = thingOf(P, it); if (!all || !thing) return { means: 'it' };
  const t = inMm(plainWords(inPickedUnit(String(text), unitOfProject(P))).toLowerCase()), is = (means) => ({ means, thing: thing.name, whole: all.name }), sizes = sizesIn(t); if (THEIRS.test(t)) return is('it'); if (/\b(?:thick\w*|thinn?\w*)\b/.test(t) && !thing.plate) return is('whole'); // how thick a wall or a lid is
  if (sizes.filter((q) => q.row).length > 2) return is('whole');
  if (!sizes.length) { const k = Object.keys(SIDES).filter((s) => SIDES[s].test(t)); return is(k.length && !/\d/.test(t) && k.every((s) => thing[s] === undefined) ? 'whole' : 'it'); }
  const votes = sizes.map((q) => {
    const k = q.row ? (q.axis === 'length' ? 'width' : 'height') : q.axis, now = thing[k] ?? (q.row ? thing[q.axis] : undefined), most = thing.most[k] ?? Infinity, side = all.size[q.axis], large = q.mm >= side / 2;
    if (now === undefined) return q.how === 'by' || large ? 'whole' : 'it';
    if (q.how === 'by') return now + q.mm > most + 0.05 || now + q.mm <= 0 ? 'whole' : q.mm >= 0.9 * now ? 'ask' : 'it';
    return !large || q.mm <= NEAR * now ? 'it' : q.mm > most + 0.05 || q.mm > FAR * now ? 'whole' : 'ask';
  });
  return is(votes.every((v) => v === votes[0]) ? votes[0] : votes.includes('ask') || votes.includes('it') ? 'ask' : 'whole');
}
/** The question when both could be meant. */
export const whichOne = (r) => `Which should be changed, ${r.thing} or ${r.whole}?`;
