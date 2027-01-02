// The walls, the space round the parts, and the colours of a case, as a sentence says them. Each reader answers with what it read, the text without it, or why it cannot be done:
// a number that belongs to one part, one wall or the lid is never put on the whole case. Pure functions over the shared reader (read-words.js).
import { N, amountIn, changeIn, applyChange, CASE } from './read-words.js';
import { findPartIn, manyParts } from './part-words.js';
import { canBeName } from './everyday-asks.js';

const WALL = /\b(?:wall thickness(?:es)?|walls?(?![- ]?(?:mount|bracket|hook|plate|hang)))\b/, CMP = '(?:thicker|thinner|thick|thin|more|less|heavier)';
const SIDE = /\b(top|bottom|front|back|rear|left|right|side|one|inner|outer|this|that|lid|cap|base)\s+walls?\b|\bwalls?\s+(?:at|on|around|round|near|of|by|under|over|behind)\s+(?:the\s+)?(?!(?:case|enclosure|housing|box|shell|most|least|about|exactly|it|this|that|them|all|a|an|half)\b|\d)([a-z][\w-]*(?:\s+(?!(?:thick\w*|thin\w*|to|by|be|is|are|and|with|more|less|at)\b|\d)[\w-]+)?)/;
/** The piece of a sentence round `re` that holds its number: up to a comma, "with", "and". */
function piece(t, re) {
  let at = 0, best = null;
  for (const p of t.split(/(\s*[,;]\s*|\s+(?:and|with|plus|but)\s+)/)) { if (re.test(p) && (!best || !amountIn(best.text) && amountIn(p))) best = { text: p, index: at }; at += p.length; }
  return best;
}
/** A limit that the case keeps already: nothing changes, and the reply says why. */
export const heldText = (what, now, c) => `${what} ${+(+now).toFixed(2)} mm, ${c.bound === 'most' ? 'within' : 'at least'} the ${c.mm} mm asked, so ${/are$/.test(what) ? 'they stay' : 'it stays'}.`;
const without = (t, m) => `${t.slice(0, m.index)} ${t.slice(m.index + m.text.length)}`;

/**
 * The wall a sentence asks for: { wall, text, rest } | { no: why, rest } | null. `now` is the wall there is (null without a case). "walls 2 mm" sets it, "0.5 mm thicker" moves it.
 */
export function readWall(t, now) {
  let p = piece(t, WALL);
  if (p) { // the words of the wall and its number only: "a compact case with 2 mm walls" keeps its other words
    const w = WALL.exec(p.text), close = new RegExp(`${N}\\s*mm\\s+(?:(?:thick|thin|outer|strong)\\s+)*$`).exec(p.text.slice(0, w.index)), a = close ? { mm: +close[1], text: close[0], index: close.index } : amountIn(p.text), k = /\b(?:twice|double|half|three times|triple|two times)\b/.exec(p.text);
    if (!a && !k) return null; // "thicker walls" with no number is a step, read elsewhere
    const from = Math.min(w.index, a ? a.index : w.index, k ? k.index : w.index), to = Math.max(w.index + w[0].length, a ? a.index + a.text.length : 0, k ? k.index + k[0].length : 0);
    const lead = /(?:\b(?:increase|decrease|reduce|thicken|raise|lower|add|set|make|change|use|give it|to|by|at least|at most|up to|about)\s+)*(?:(?:the|its|all|my|outer|case)\s+)*$/.exec(p.text.slice(0, from)), tail = new RegExp(`^\\s*(?:as\\s+)?${CMP}?(?:\\s+(?:in|as)\\s+(?:thickness|now|before))?`).exec(p.text.slice(to));
    p = { text: p.text.slice(from - lead[0].length, to + tail[0].length), index: p.index + from - lead[0].length };
    const s = SIDE.exec(t); if (s && !/^(?:outer)$/.test(s[1] || '')) return { no: `${s[1] ? `The ${s[1]} wall` : `The wall by the ${s[2]}`} was not changed on its own. The wall is one number for the whole case${now != null ? ` (${+now.toFixed(2)} mm)` : ''}. To thicken one spot, tap it and say "thicker here".`, rest: without(t, p) };
  } else { // "make it 0.5 mm thicker", "make the case half as thick"
    const m = new RegExp(`\\b(?:(?:make|get)\\s+)?(?:it|this|the ${CASE}|${CASE})\\b[^,;]*?(?:\\d[^,;]*?\\bmm\\s*(?:thicker|thinner|thick)\\b|\\b(?:thicker|thinner|thicken\\w*)\\s+by\\s+[^,;]*?\\bmm\\b|\\b(?:twice|half|two times|three times) as (?:thick|thin)\\b)|^\\s*(?:by\\s+|at (?:most|least)\\s+)?[\\d.]+\\s*mm\\s*(?:thicker|thinner|thick)\\s*$`).exec(t); if (!m) return null;
    p = { text: m[0], index: m.index };
    const a = amountIn(m[0]), noun = new RegExp(`^.*?\\b(?:it|this|the (?:${CASE})|(?:${CASE}))\\b`).exec(m[0]), mid = a && noun ? m[0].slice(noun[0].length, a.index).replace(/\b(?:to be|should be|is|be|a bit|about|around|by|at least|at most|up to|just|only|walls?|with|much|thicker|thinner|thick|thin)\b/g, ' ').trim() : '';
    if (mid) p.between = mid; // "an enclosure out of petg 2 mm thick": the words between the case and its number are another request
    if (/\b(?:lid|cap|cover|base|board|pcb)\b/.test(m[0])) return null;
  }
  const c = changeIn(p.text.replace(/\bas thin\b/, 'as thick')); if (!c || c.how === 'dir') return null;
  if (now != null && c.bound && applyChange(c, now, 0) === now) return { no: heldText('The walls are', now, c), held: true, rest: without(t, p) };
  const from = now ?? 1.6; if (now == null && c.how !== 'set') return { no: 'There is no case yet, so no wall to change. Say the thickness, like "2 mm walls".', rest: without(t, p) };
  const to = applyChange(c, from, 0.4); // "2 mm thinner" said of a 1.6 mm wall is no wall at all: the outside may be meant, so it is asked about
  if (c.how === 'by' && to < from && (to < 0.4 || to < 1.2 - 1e-6 && !WALL.test(p.text))) return { no: `The walls are ${+from.toFixed(2)} mm, so they cannot get ${+(from - to).toFixed(2)} mm thinner. The thinnest that prints is 1.2 mm: say "1.2 mm walls". For a flatter case, say "${+(from - to).toFixed(2)} mm lower".`, rest: without(t, p) };
  return { wall: +to.toFixed(2), text: p.text, rest: p.between ? `${t.slice(0, p.index)} ${p.between} ${t.slice(p.index + p.text.length)}` : without(t, p) };
}

const GAP = /\b(?:clearance|gap|space|spacing|room|headroom|breathing room)\b/;
const ALL = /^(?:the |all |every |each |all the |its |any )*(?:parts?|components?|board|pcb|electronics|everything|it|them|inside|circuit|device|sides?)\b(?:\s+(?:inside|everywhere|in the \w+))?$/;
const SIZED = /\b\d+(?:\.\d+)?\s*(?:mm)?(?:\s*(?:x|×|by)\s*\d+(?:\.\d+)?\s*(?:mm)?)*\s*/g;
/** Why no space was made round something the board does not hold. `said` as typed ("a 50 mm x 30 mm x 8 mm battery"): an article or a size is never part of a name. */
export function noSuchPart(said) {
  const s = String(said).trim().replace(/\s+(?:that|which)\s+(?:is|are|has|have)\b.*$/i, ''), some = /^(?:an?|another|some|\d+|two|three|four)\b/i.test(s), name = s.replace(/^(?:an?|another|some|the|my|its|two|three|four)\s+/i, '').replace(SIZED, '').trim() || 'part', sizes = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number), high = some && /\bmm\b/.test(s) && sizes.length ? Math.min(...sizes) : 10;
  return some ? `The board has no ${name}, so there is nothing to leave space round. For room over the board, say "add ${high} mm space above the board".` : `There is no part called "${name}", so the space was not changed.`;
}
/**
 * The space round the parts a sentence asks for: { gap } for all of them, { part, gap | by } for the one it names, { above: mm } for the room over the board, { no: why }; each with
 * `rest`, the text without it. null when no number is said of a space.
 */
export function readGap(t, now, project) {
  let p = piece(t, GAP); if (!p) return null;
  const wish = /\b(?:space|room)\s+for\s+((?:an?|another|some|\d+|two|three|four)\s+(?!(?:mm|cm)\b)[a-z\d][\w .-]*?)\s*$/.exec(p.text); if (wish && !/\b(?:more|extra|less)\s+(?:space|room)\b/.test(p.text) && !/^\d+(?:\.\d+)?\s*(?:mm|cm)/.test(wish[1]) && findPartIn(project, wish[1]).none) return { no: noSuchPart(wish[1]), rest: without(t, p) }; // "leave room for a battery"
  const a = amountIn(p.text); if (!a && !/\b(?:twice|double|half)\b/.test(p.text)) return null;
  const g = GAP.exec(p.text), whereRe = /\b(?!(?:by|about|around|round|at|on)\s+(?:about\s+|around\s+)?\d)(around|round|about|on|for|near|at(?!\s+(?:most|least))|by|beside|behind|next to|above|over|below|under|underneath|between)\s+(.+)$/.exec(p.text.slice(g.index)) || /\b(around|round|above|over|below|under|underneath|on|for)\s+(.+?)\s*(?=$)/.exec(p.text.slice(Math.max(g.index, a ? a.index + a.text.length : 0)));
  const from = Math.min(g.index, a ? a.index : g.index), lead = /(?:\b(?:increase|decrease|reduce|raise|lower|add|set|make|change|use|leave|give(?: it)?|have|want|keep|another|extra|at least|at most|up to|about)\s+)*(?:(?:the|its|a|an)\s+)*$/.exec(p.text.slice(0, from))[0].length;
  const where = whereRe && whereRe[2].trim(), named = where && where.replace(/\s+(?:(?:to|of|is|by|at (?:most|least))\s+)?[\d.]+\s*mm\b.*$/, ''), put = /^(?:the|an?|my|its)$/.test(named) ? where : named, all = !put || ALL.test(put.replace(/\b(?:again|please)\b/g, '').trim()) && !/^(?:above|over|below|under|underneath)$/.test(whereRe[1]);
  const to = put ? p.text.length : Math.max(g.index + g[0].length, a ? a.index + a.text.length : 0) + (/^\s*(?:(?:more|less|extra)\b)?(?:\s*(?:inside|within|in (?:it|there))\b)?/.exec(p.text.slice(Math.max(g.index + g[0].length, a ? a.index + a.text.length : 0))) || [''])[0].length;
  p = { text: p.text.slice(from - lead, to), index: p.index + from - lead }; const rest = without(t, p), said = put ? p.text.slice(0, p.text.lastIndexOf(whereRe[0])) : p.text;
  const c = changeIn(said) || changeIn(p.text); if (!c) return null;
  if (all) {
    if (now != null && c.bound && applyChange(c, now, 0) === now) return { no: heldText('The space round the parts is', now, c), held: true, rest };
    if (now == null && c.how !== 'set' && !/\badd|leave|with\b/.test(t)) return { no: 'There is no case yet, so no space to change. Say it as a size, like "0.5 mm clearance".', rest };
    return { gap: +Math.max(0, applyChange(c, now ?? 0, 0.5)).toFixed(2), text: p.text, rest };
  }
  const name = put.replace(/\b(?:again|please)\b/g, '').trim();
  if (/^(?:above|over)$/.test(whereRe[1]) && ALL.test(name) || /\bheadroom\b/.test(g[0]) && ALL.test(name)) return { above: c, text: p.text, rest };
  if (/^(?:below|under|underneath)$/.test(whereRe[1]) && ALL.test(name)) return { no: 'The space under the board was not changed. It is the same as round the other parts.', rest };
  const f = findPartIn(project, name);
  if (f.i == null) return { no: f.many ? `Space round which part? ${manyParts(name, f.many)}. Nothing was changed for it.` : canBeName(name) ? noSuchPart(name) : 'The space was not changed. Say a part by its name, like "1 mm more room around J1", or "0.5 mm clearance" for all of them.', rest };
  return { part: f, change: c, text: p.text, rest };
}

// ───────── corners
const CORNERS = /\b(?:(?:with|and|make|give it|set|have|want)\s+)*(?:the |its |a |an )?(?:(?:(top|bottom|upper|lower) )?(?:corner|edge) radius(?:es)?(?: (?:of|to|=|:|is|at (?:most|least)))?(?: \d+(?:\.\d+)?(?: ?mm)?)?|(?:more |much )?(?:round(?:ed|er)?|fillet(?:ed)?|soft(?:er|ened)?|sharp(?:er)?|square)(?: off)?\s+(?:the |its |all |all the )*(?:(top|bottom|upper|lower|outer|outside)\s+)?(?:corners?|edges?)|(?:the |its )?(?:(top|bottom) )?(?:corners?|edges?)\s+(?:more |to be |are |a (?:bit|little) )*(?:round(?:ed|er)?|soft(?:er)?|sharp(?:er)?|square))(?:\s+(?:of|on) (?:the (?:enclosure|case|housing|box|shell)|it))?(?:\s*(?:by|to|of|with|at (?:most|least)|at|a radius of|,)*\s*\d+(?:\.\d+)?(?![\d.])(?: ?mm)?(?!\s*(?:mm\s*)?(?:x|by|×|long(?:er)?|short(?:er)?|wide(?:r)?|narrow(?:er)?|high(?:er)?|tall(?:er)?|low(?:er)?|deep(?:er)?)\b)(?: radius)?)?/;
/** The words about the corners or edges of a case, with their number: { text, rest, at: 'top' | 'bottom' .., less: sharper, round: no exact radius asked } | null. A chamfer and a body's own edges stay with the edge tools. */
export function cornerWords(t) {
  const m = CORNERS.exec(t); if (!m || /\bchamfer|\bbevel/.test(t)) return null;
  const less = /\b(?:sharp(?:er)?|square)\b/.test(m[0]); return { text: m[0], index: m.index, rest: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.replace(/\b(?:and|with)\s*(?=$|,)/g, ' '), at: m[1] || m[2] || m[3], less, round: !less && !/\bradius\b/.test(m[0]) };
}

// ───────── words for how a case round a board is made: they name no body and no part, so a colour or a material beside them is said of the case
const TALK = /\b(?:clam\s*shell|(?:two|2|one|single)[- ](?:part|piece)|snap[- ]?fit(?:ted|s)?|snap[- ]on|clip[- ](?:on|together)|tool[- ]?(?:free|less)|push[- ]?fit|slid(?:e|ing)[- ](?:lid|top|cover)|pencil[- ]box|sleeve|(?:honeycomb|hex(?:agonal)?|cell|voronoi|lattice|mesh)(?: pattern| texture)?|pattern(?:ed)?|textur(?:e|ed)|(?:organic|flowing|blobby|curvy|sculpted|streamlin\w*|aerodynamic|bullet|tapered|boxy|monolith)(?:[- ](?:body|nose|shape|form|look|style))?|snout|vents?|vent slots?|ventilation|air holes?|(?:super |ultra )?compact|slim|tiny|rugged|sturdy|robust|tough|heavy[- ]duty|roomy|spacious|airy|(?:m\d(?:\.\d)? )?screws|screwed|bolted)\b/g;
/** { list: those words as they were said, rest: the text without them }. */
export function caseTalk(t) { const list = [...new Set((String(t).match(TALK) || []).map((x) => x.trim()))]; return { list, rest: list.length ? t.replace(TALK, ' ') : t }; }

// ───────── colours: each one goes to the noun it is said of
const COLOURS = { red: 'c0392b', orange: 'e67e22', yellow: 'f1c40f', green: '2e9e5b', blue: '2f6fd0', navy: '1f3a68', teal: '1a8f8a', cyan: '25b5c8', turquoise: '2ec4b6', purple: '7d4bc4', violet: '8e5bd6', pink: 'e77fa6', magenta: 'c2388b', brown: '7a5236', beige: 'd8c8a4', cream: 'ece2c6', white: 'f2f2f0', black: '1d1f21', gray: '8a8f94', grey: '8a8f94', silver: 'b9bec4', gold: 'c9a227', olive: '7d7a2e', lime: '9bd32f', maroon: '7b2230' };
const COLOUR = `(?:(light|pale|dark|deep)\\s+)?\\b(${Object.keys(COLOURS).join('|')})\\b|#([0-9a-f]{6})\\b`;
export const COLOUR_SAID = new RegExp(COLOUR);
const shade = (hex, how) => (!how ? hex : [0, 2, 4].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16), to = /light|pale/.test(how) ? 255 : 0; return Math.round(v + (to - v) * 0.4).toString(16).padStart(2, '0'); }).join(''));
const LINK = '(?:is|are|be|to be|in|to|as|should be|must be|a|an|nice|matte?|glossy|bright|plain|solid|all|completely)';
/**
 * The words of one kind in a sentence (colours, materials) and what each is said of: [{ m, noun, index, end }]. `noun` is the words it belongs to ('' when it names nothing: "make it red", "red").
 * bodyRe: the words that name a body here. "black case, white lid", "the lid blue", "black with a white lid", "paint the usb port red", "PETG for the case and PLA for the lid".
 */
export function saidOf(t, bodyRe, word, link = LINK) {
  const re = new RegExp(word, 'g'), out = []; let m;
  while ((m = re.exec(t)) && out.length < 6) {
    const end = m.index + m[0].length, after = t.slice(end), before = t.slice(0, m.index);
    let noun = null, q;
    if ((q = /^\s+(screws?|bolts?|nuts?|inserts?|washers?|feet|foot|gaskets?|seals?)\b/.exec(after))) noun = q[1]; // "a PETG case with nylon screws"
    else if ((q = new RegExp(`^\\s+((?:(?!(?:and|with|but|for|on|in|to|the|a)\\b|[,;])[\\w-]+\\s+){0,4}?)(${bodyRe})(?![\\w-])`).exec(after))) noun = q[2]; // "a red snap fit case", "white lid"
    else if ((q = new RegExp(`(?:^|[^\\w-])(${bodyRe})\\s+(?:${link}\\s+)*$`).exec(before))) noun = q[1]; // "the lid is to be blue"
    else if ((q = new RegExp(`^\\s+(?:for|on)\\s+(?:the |my |its |a )?(${bodyRe})(?![\\w-])`).exec(after))) noun = q[1]; // "petg for the case"
    else if ((q = /(?:^\s*|[,;]\s*|\b(?:and|but|then|keep|make|paint|colou?r|print|turn|dye|have|want|leave)\s+)(?:the |my |its |a |an )?((?:(?!(?:and|with|but|make|paint|colou?r|print|turn|dye|have|want|keep|leave|it|this|that|everything|all|both|the)\b)[\w-]+\s+){1,3})$/.exec(before.replace(new RegExp(`\\s(?:${link}\\s+)+$`), ' ')))) noun = q[1].trim(); // "paint the usb port red": not a body, and named so
    else if ((q = /^\s+(?!(?:and|with|but|for|on|in|to|please|now|again|colou?r|plastic|filament|too|or|then|run|power)\b)([\w-]+)/.exec(after)) && !new RegExp(`\\b(?:${LINK})\\s*$`).test(before)) noun = q[1];
    if (q && noun && !new RegExp(`^(?:${bodyRe})$`).test(noun) && !/^(?:screws?|bolts?|nuts?)$/.test(noun) && !(/\bvents?$/.test(noun) && !/\bin\s+$/.test(before))) noun = caseTalk(noun).rest.replace(/\b(?:style|look|design|finish|body|walls?|mm|no|without|any|\d[\d.]*)\b/g, ' ').replace(/\s+/g, ' ').trim(); // "snap fit in black": a way to close, not a thing to paint
    out.push({ m, noun: noun || '', index: m.index, end });
  }
  return out;
}
/** The colours in a sentence and what each is said of: [{ word, hex, noun, index, end }]. */
export const coloursIn = (t, bodyRe) => saidOf(t, bodyRe, COLOUR).map(({ m, ...o }) => ({ word: m[0].trim(), hex: '#' + (m[3] || shade(COLOURS[m[2]], m[1])), ...o }));
