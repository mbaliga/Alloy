// The words that turn a wish round ("no", "without", "less", "not so", "don't", "no longer"), read once and before every rule: each rule looks for the word it knows ("rounded", "thick", "hdmi") and
// would do the opposite of what was said. turned() writes such a wish as its opposite in the words the readers know ("no rounded corners" -> "sharp corners", "less wide" -> "narrower", "no hdmi opening"
// -> "close the hdmi opening"), or says that it knows none. unheard() is the net under the rules: a turn that changes nothing of what a clause does was not heard, so that clause is not done. Pure.
import { CASE, asksAt } from './read-words.js';

const LABEL = /\b(?:engrave|emboss|write|letter|label|rename|call)\w*\b/i, QUOTED = /["“”]/;
const QUESTION = /^\s*(?:(?:so|and|but|ok|hey|hi|please)[, ]+)*(?:what|how|why|which|who|where|when|is|are|does|did|has|have i)\b/;
const HOLE = /\b(?:openings?|cut-?outs?|ports?|slots?|holes?|windows?|vents?|connectors?|sockets?|jacks?)\b/, CORNER = /\b(?:corners?|edges?)\b/, WALL = /\b(?:walls?|lid|cap|cover|floor|base|bottom)\b/;

// ───────── "less wide", "not so thick", "not as tall as now"
const LEAN = 'less room around the parts', WHOLE = /\b(?:walls|corners|parts)$/; // these say what they are about: "make it less rugged" -> "thinner walls"
const OTHER = {
  wide: 'narrower', broad: 'narrower', narrow: 'wider', thick: 'thinner', chunky: 'thinner', thin: 'thicker', long: 'shorter', short: 'longer', tall: 'lower', high: 'lower', low: 'taller', flat: 'taller', deep: 'lower',
  big: 'smaller', large: 'smaller', huge: 'smaller', bulky: 'smaller', fat: 'smaller', massive: 'smaller', small: 'bigger', tiny: 'bigger', slim: 'bigger', little: 'bigger', tight: 'looser', snug: 'looser', cramped: 'looser', loose: 'tighter', roomy: LEAN, spacious: LEAN, airy: LEAN, generous: LEAN,
  heavy: 'lighter', warm: 'cooler', round: 'sharper', rounded: 'sharper', rounder: 'sharper', soft: 'sharper', sharp: 'rounder', square: 'rounder', boxy: 'rounder', angular: 'rounder', hard: 'rounder',
  rugged: 'thinner', sturdy: 'thinner', tough: 'thinner', robust: 'thinner', strong: 'thinner', stiff: 'thinner', flimsy: 'thicker', weak: 'thicker', fragile: 'thicker', dense: 'coarser', fine: 'coarser', coarse: 'finer',
};
const PLAIN = /^(?:organic|smooth|curvy|flowing|blobby|sculpted|streamlined|tapered|aerodynamic|patterned|textured)$/; // a look a case has or has not: less of it is the plain body
const NOUNS = { height: 'lower', width: 'narrower', length: 'shorter', depth: 'lower', thickness: 'thinner', rounding: 'sharper corners', roundness: 'sharper corners', radius: 'sharper corners' };
// "less" in front of these is read by the readers themselves, or is no turn of a wish
const LEFT = /^(?:than|of|or|is|compact|hot|heat|vents?|slots?|(?:air )?holes?|ventilation|clearance|space|room|gap|spacing|plastic|material|filament|weight|air|airflow)$/;
const AS = '(?:\\s+as\\s+(?:(?:it|this|that|they)(?:\\s+(?:is|was|are|were))?(?:\\s+now)?|now|before|currently|at present))?', BUT = '(?!\\s+(?:enough|than)\\b)';
const LESS = new RegExp(`\\b(?:(much|even|slightly|far|somewhat|a (?:bit|little|lot))\\s+)?(less|not (?:be |to be )?(?:so|as|that|very|quite so|quite as|really))\\s+([a-z]+)(?![\\w-])${BUT}${AS}`, 'g');

/** The opposite of one word in a clause, in the words that go there, or null. */
function opposite(word, clause, hole) {
  const w = word.replace(/^(?:corner|edge)$/, 'rounding'), down = (o) => (o === 'lower' && !/\d|\b(?:make|get|keep|be|want|need)\b/.test(clause) ? 'make it lower' : o); if (NOUNS[w]) return down(NOUNS[w]); if (PLAIN.test(w)) return 'plain';
  const o = Object.hasOwn(OTHER, w) ? OTHER[w] : null; if (!o) return null;
  if (/^(?:sharper|rounder)$/.test(o)) return CORNER.test(clause) ? o : `${o} corners`;
  if (o === 'lower' && (hole || HOLE.test(clause))) return w === 'deep' ? 'shallower' : hole === 'step' ? 'lower' : 'shorter'; // lower is a place for an opening
  if (/^(?:rugged|sturdy|tough|robust|strong|stiff|flimsy|weak|fragile)$/.test(w) && !WALL.test(clause)) return `${o} walls`;
  return down(o); // "lower" alone is a move
}

// ───────── "no rounded corners", "without thick walls", "no hdmi opening"
const NO = '(?:with no|without|no|not)(?:\\s+(?:any|the|a|an|my|its|more|such))*\\s+', DONT = "(?:do not|don'?t|dont|never)\\s+(?:make|have|use|want|need|give (?:it|me)|put)?\\s*(?:(?:any|the|a|an|it|with)\\s+)*", TAKE = '(?:remove|delete|drop|lose|get rid of|take (?:off|away|out))\\s+(?:the\\s+|all\\s+|its\\s+)*';
const ROUND = '(?:(?:more|very|so)\\s+)?(?:round(?:ed)?|curved|soft(?:ened)?|smooth|fillet(?:ed)?)', SHARP = '(?:sharp|square|hard|pointy|pointed|angular|boxy)', BE = '(?:\\s+(?:are|is|be|should be|must be|that are|to be|being))?';
const ITS = `(?:\\b(?:make|keep|get|want|have)\\s+(?:it|this|that|the (?:${CASE}))\\s+)?\\b`;
const SWAPS = [
  [new RegExp(`\\b(?:${NO}|${DONT}|${TAKE})${ROUND}\\s+((?:(?:top|bottom|outer|outside)\\s+)?(?:corners?|edges?))`, 'g'), 'sharp $1'],
  [new RegExp(`\\b(?:(?:${NO}|${DONT}|${TAKE})(?:corner radius(?:es)?|edge radius(?:es)?|corner rounding|rounding (?:of|on) the corners|radius(?:es)? on the (?:corners|edges)|corner fillets?)|(?:${NO}|${DONT})roundings?\\b)`, 'g'), 'sharp corners'],
  [new RegExp(`\\b(?:do not|don'?t|dont|never|without)\\s+round(?:ing)?(?:\\s+off)?\\s+(?:any\\s+|the\\s+|its\\s+|all\\s+)*((?:(?:top|bottom|outer|outside)\\s+)?(?:corners?|edges?))`, 'g'), 'sharp $1'],
  [new RegExp(`\\b((?:(?:top|bottom|outer|outside)\\s+)?(?:corners?|edges?))${BE}\\s+(?:not|never)\\s+(?:be\\s+)?${ROUND}(?![\\w-])${BUT}`, 'g'), 'sharp $1'],
  [new RegExp(`\\b(?:${NO}|${DONT})${SHARP}\\s+((?:(?:top|bottom|outer|outside)\\s+)?(?:corners?|edges?))`, 'g'), 'rounded $1'],
  [new RegExp(`\\b((?:(?:top|bottom|outer|outside)\\s+)?(?:corners?|edges?))${BE}\\s+(?:not|never)\\s+(?:be\\s+)?${SHARP}(?![\\w-])${BUT}`, 'g'), 'rounded $1'],
  [new RegExp(`\\b(?:${NO}|${DONT})(?:thick|heavy|chunky|strong)(?:er)?\\s+walls?`, 'g'), 'thinner walls'], [new RegExp(`\\b(?:${NO}|${DONT})(?:thin|flimsy|weak)(?:ner)?\\s+walls?`, 'g'), 'thicker walls'],
  [new RegExp(`\\b(?:${NO}|${DONT})(?:${ROUND}|curvy|organic|flowing|blobby|sculpted|tapered|streamlined)\\s+(?:body|shape|form|look|style|outline)`, 'g'), 'plain body'],
  [new RegExp(`${ITS}not (?:be )?(?:round|rounded)(?![\\w-])${BUT}`, 'g'), 'sharp corners'], [new RegExp(`${ITS}not (?:be )?(?:square|boxy|angular)(?![\\w-])${BUT}`, 'g'), 'rounded corners'],
];
// what stands before "opening" in "no ... opening" and names no part of the board
const KIND = /^(?:connectors?|ports?|parts?|boards?|air|cooling|vent|vents|ventilation|screw|screws|bolt|mounting|mount|cable|wire|strap|lid|top|bottom|front|back|rear|left|right|side|sides|extra|other|another|new|more|big|bigger|large|small|round|square|visible|at|for|in|on|of|\d.*)$/;
const PORT = '(?:openings?|cut-?outs?|holes?|slots?|ports?|sockets?|windows?)', CLOSED = new RegExp(`\\b(?:with no|without|no|and no|or)(?:\\s+(?:any|the|a|an|my|its))*\\s+((?:(?!(?:no|without|with|and|or|but|opening|${CASE})\\b)[\\w-]+\\s+){1,4}?)${PORT}\\b(?!\\s+(?:cover|lid|size|smaller|bigger|larger|wider|narrower))`, 'g');
const CLOSED_FOR = new RegExp(`\\b(?:with no|without)(?:\\s+(?:any|an?|the))?\\s+(?:openings?|cut-?outs?|holes?) (?:for|at|over|around) (?:the |my |its |an? )?((?:(?!(?:and|or|but|with|without|no|in|on)\\b)[\\w-]+\\s?){1,4})`, 'g');

// "I don't want an opening for the camera", "we no longer need the usb port": that opening is closed
const WANT_NONE = "(?:(?:please|so|and|but)\\s+)*(?:(?:i|we|you|it)\\s+)?(?:do not|does not|don'?t|dont|doesn'?t|no longer|never)\\s+(?:(?:want|need|needs|have|make|cut|leave|put|give|add|use)\\s+)(?:(?:in|me)\\s+)?", WHO = "((?:(?!(?:opening|holes?|and|or|but|with|without|no|in|on|for)\\b)[\\w-]+\\s+){1,4}?)", STOP = '(?=\\s*(?:$|[,.;!]|(?:and|but|please|any ?more|there)\\b))';
const UNWANTED = [new RegExp(`(^|[,;]\\s*|\\b(?:and|but)\\s+)${WANT_NONE}(?:an?|any|the)\\s+(?:openings?|cut-?outs?|holes?|slots?)\\s+(?:for|at|over|around)\\s+(?:the |my |its |an? )?((?:(?!(?:and|or|but|with|without|no|in|on)\\b)[\\w-]+\\s?){1,4}?)${STOP}`, 'g'), new RegExp(`(^|[,;]\\s*|\\b(?:and|but)\\s+)${WANT_NONE}(?:an?|any|the|my)\\s+${WHO}${PORT}${STOP}`, 'g')];
const GONE = new RegExp(`\\b(?:remove|delete|drop|lose|get rid of)\\s+(?:the\\s+|my\\s+|its\\s+)?${WHO}(?:openings?|cut-?outs?)\\b`, 'g'); // "remove the hdmi opening": the hole in the wall, and never the connector
const PAIR = "(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)", NAMED = "(?:the\\s+|my\\s+)?(?:(?!(?:and|or|but|with|without|no|from|openings?|for)\\b)[\\w-]+)(?:\\s+(?!(?:and|or|but|with|without|no|from|openings?|cut-?outs?|for)\\b)[\\w-]+){0,2}";
const LIST = new RegExp(`\\b(?:with no|without|no|remove|delete|drop|lose|get rid of|close|cover|seal)\\s+(?:(?:the\\s+)?(?:openings|cut-?outs)\\s+(?:for|of|over|at)\\s+(${NAMED}(?:${PAIR}${NAMED})+)|(${NAMED}(?:${PAIR}${NAMED})+)\\s+(?:openings?|cut-?outs?)\\b)`, 'g'); // "remove the hdmi, camera and sd openings": three openings, and no part

/**
 * A request with every turned wish written as the wish it is: { text, no }. no: what was asked less of, or denied, and has no opposite here, as sentences ('' when all is known); those words are out of
 * text. hole: an opening or a hole is what the request is about. Words to put on a case, names and questions are left alone.
 */
export function turned(text0, { hole = false } = {}) {
  const src = String(text0 ?? ''); if (QUOTED.test(src) || LABEL.test(src) || QUESTION.test(src.toLowerCase()) || !/\b(?:no|not|without|less|never|don'?t|dont|remove|delete|drop|lose|get rid|take|close|cover|seal)\b/i.test(src)) return { text: src, no: '' };
  let t = src.toLowerCase().replace(/[’‘]/g, "'"); const was = t, no = [];
  t = t.replace(/\b(i|we) no longer (want|need|like|use)\b/g, "$1 don't $2").replace(/^(\s*)no longer (want|need|like|use)\b/, "$1i don't $2").replace(/\bno longer(?=\s+(?!than\b)[a-z])/g, 'not');
  t = t.replace(/^\s*(?:with(?:out| no)|no) (?:more|extra|added) (?:clearance|room|space|gap)(?: (?:around|round|inside|in)\b.*)?[\s.!]*$/, "don't make it roomier").replace(/^\s*(?:(?:please|make|keep|get)\s+(?:it\s+)?)*no (longer|shorter|wider|narrower|taller|higher|lower|deeper|bigger|larger|smaller|thicker|thinner)(?:\s+(?:please|than (?:it is|now|this|before)))*[\s.!]*$/, "don't make it $1").replace(/\bnot (?:so|as|that|too) many\b/g, 'fewer').replace(/\bnot (?:so|as|that) much\b/g, 'less').replace(/\bless (?:wall thickness|thickness (?:of|in|for) (?:the )?walls?)\b/g, 'thinner walls');
  for (const [re, to] of SWAPS) t = t.replace(re, to);
  t = t.replace(LIST, (m, a, b) => { const names = (a || b).split(new RegExp(PAIR)).map((x) => x.trim().replace(/^(?:the|my)\s+/, '')); return names.some((x) => asksAt(x) || x.split(/\s+/).some((w) => KIND.test(w) || /^(?:ribs?|boss(?:es)?|posts?|standoffs?|text|labels?|logo|pattern|texture|letters?|fillets?|steps?|walls?|corners?)$/.test(w))) ? m : `${/^(?:with|no)/.test(m) ? ', ' : ''}${names.map((x) => `close the ${x} opening`).join(', ')}`; });
  t = t.replace(GONE, (m, name) => (/^(?:all|every|any|each)(?: (?:of )?(?:the|its))?$/.test(name.trim()) ? 'close all openings' : name.trim().split(/\s+/).some((w) => KIND.test(w)) ? m : `close the ${name.trim()} opening`));
  for (const re of UNWANTED) t = t.replace(re, (m, lead, name) => (name.trim().split(/\s+/).some((w) => KIND.test(w)) ? m : `${lead}close the ${name.trim()} opening`));
  t = t.replace(new RegExp(`\\b(with no|without|no)((?:\\s+(?:any|the))?)\\s+((?:[\\w-]+\\s+){1,2}?)(and|or)\\s+((?:[\\w-]+\\s+){1,2}?)(?=${PORT}\\b)`, 'g'), (m, n, a, x, and, y) => (KIND.test(x.trim().split(' ')[0]) ? m : `${n} ${x}opening, no ${y.replace(/^(?:no|without) /, '')}`)).replace(CLOSED_FOR, (m, name) => (KIND.test(name.trim().split(' ')[0]) ? m : `, close the ${name.trim()} opening `)).replace(CLOSED, (m, name, at, all) => {
    const w = name.trim().split(/\s+/); if (w.every((x) => KIND.test(x)) || /^(?:screws?|bolts?|vents?|air|cooling)$/.test(w[0]) || /\b(?:add|cut|drill|needs?|need|put)\s*$/.test(all.slice(0, at))) return m;
    if (/^or\b/.test(m) && !/\b(?:no|without)\b[^,;]*$/.test(all.slice(0, at))) return m;
    return `, close the ${w.filter((x) => !/^(?:card|memory)$/.test(x) || w.length === 1).join(' ')} opening`;
  });
  t = t.split(/(\s*[,;]\s*|\s+(?:and|but)\s+)/).map((c) => c.replace(LESS, (m, much, turn, word, at) => {
    if (turn === 'less' ? LEFT.test(word) : /^(?:too|sure|much|many|good|important|necessary|needed|really|sure)$/.test(word)) return m;
    const o = opposite(word, c, hole); if (o) return `${/ be /.test(` ${turn} `) ? 'be ' : ''}${WHOLE.test(o) && /\b(?:make|keep|get|have|want)\s+(?:it|this|that|the [a-z]+)\s*$/.test(c.slice(0, at)) ? '\u0003' : ''}${much && !WHOLE.test(o) && !/^plain$|^make /.test(o) ? `${much} ` : ''}${o}`;
    no.push(`"${m.trim()}"`); return ' ';
  }).replace(/^(.*)\u0003(.*)$/, (m, a, b) => `${a.replace(/\b(?:please\s+)?(?:make|keep|get|have|want)\s+(?:it|this|that|the [a-z]+)\s*$/, '')}${b}`)).join('');
  if (t === was && !no.length) return { text: src, no: '' };
  t = t.replace(/\s*,(?:\s*,)+/g, ',').replace(/\s+,/g, ',').replace(/^[\s,]+|[\s,]+$/g, '').replace(/\s{2,}/g, ' ');
  return { text: t, no: no.length ? `${no.join(' and ')} was not done: say what it should be instead, like "narrower" or "2 mm walls".` : '' };
}

// ───────── the net under the rules
const CUT = /(\s*[,;]\s*|\.\s+|\s+(?:and|but|then|plus)\s+|\s+(?=(?:without|with no|instead of|rather than|except(?: for)?)\s))/;
const TURN = /\b(?:with no|without|no more|no|not(?: so| as| that| very| really)?|never|less|do not|don'?t|dont|does ?n.?t|should ?n.?t|must ?n.?t|avoid|stop|neither|nor|hardly|barely|instead of|rather than|except(?: for)?|anything but)\b\s*/;
/** The clauses of a request with a turn in them: [{ t, bare: the same without the turn }]. */
export function turns(text) {
  const t = String(text || '').toLowerCase().replace(/[’‘]/g, "'"); if (QUOTED.test(t) || LABEL.test(t) || QUESTION.test(t)) return [];
  return t.split(CUT).filter((c, i) => i % 2 === 0 && c && TURN.test(c)).map((c) => ({ t: c.trim(), bare: c.replace(TURN, ' ').replace(/\s{2,}/g, ' ').trim() })).filter((c) => /[a-z]/.test(c.bare));
}
/** The clauses whose turn nobody heard: they do the same with it as without it. plan(text) -> { ops, run }. */
export function unheard(text, plan) {
  const does = (x) => { try { const r = plan(x) || {}; return (r.ops || []).length || r.run ? JSON.stringify([r.ops, r.run || null], (k, v) => (k === 'id' ? undefined : v)) : ''; } catch (_) { return ''; } };
  return turns(text).filter((c) => { const a = does(c.t); return a && a === does(c.bare); });
}
/** A request without one of its clauses. */
export const leaveOut = (text, clause) => { const p = String(text).toLowerCase().replace(/[’‘]/g, "'").split(CUT), i = p.findIndex((c, k) => k % 2 === 0 && c && c.trim() === clause); if (i < 0) return ''; p.splice(i ? i - 1 : 0, 2); return p.join('').trim(); };
