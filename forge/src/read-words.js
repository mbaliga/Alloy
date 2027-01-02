// The one reader under every rule file of the prompt (local-prompt, direct-words, part-words, role-words, local-tools, local-focus, meaning-words). It answers the questions they
// all have to ask of a sentence, once and in one way:
//   which thing is named     findNamed: exact name, then whole words, then part of a word; every word that says something must fit, and two that fit equally are asked about
//   which numbers are sizes  maskNames sets names with digits aside (U1, J10, "Body 2") first; amountIn, changeIn, sizesIn and dimsIn read what is left
//   to a value or by one     changeIn: "to 3 mm" and "3 mm thick" set it, "3 mm thicker" and "by 3 mm" move it, "twice as" multiplies it
//   take away, or change     REMOVE
//   several things at once   splitRequests
// Pure text functions; nothing here knows the design.
import { N, LEN, TO_MM, inMm } from './word-lengths.js';
import { namedSizes } from './size-grammar.js';
export { N, LEN, TO_MM, inMm };

export const CASE = '(?:enclosure|case|casing|housing|box|shell)';
/** Where the piece of a sentence that holds [from, to) starts and ends: up to a comma, "and", "with", "but". `more(piece)`: a neighbour that still belongs to it ("the usb" of "the usb and hdmi ports"). */
export function clauseAt(t, from, to = from, more = null) {
  const cuts = [...t.matchAll(/\s*[,;]\s*|\s+(?:and|but|then|plus)(?=\s)|\s+(?=with\s)/g)].map((m) => [m.index, m.index + m[0].length]), ends = [[0, 0], ...cuts, [t.length, t.length]], parts = []; for (let i = 1; i < ends.length; i++) if (ends[i][0] >= ends[i - 1][1]) parts.push([ends[i - 1][1], ends[i][0]]);
  let a = parts.findIndex((p) => p[1] > from), b = parts.findIndex((p) => p[1] >= to); if (a < 0) a = 0; if (b < a) b = a;
  if (more) { while (a > 0 && more(t.slice(...parts[a - 1]))) a--; while (b < parts.length - 1 && more(t.slice(...parts[b + 1]))) b++; }
  return [parts[a][0], parts[b][1]];
}

/** A request to take something away, at the start of what is asked. */
export const REMOVE = /^(?:delete|remove|get rid of|scrap|discard|throw away|strip(?: off)?|erase|lose|take (?:away|out|off)|turn off|switch off|disable|no more|do away with)\b\s*/;

// ───────── names
const ARTICLE = new Set(['the', 'a', 'an', 'my', 'our', 'your', 'this', 'that', 'these', 'those', 'of', 'to', 'for', 'from', 'by', 'at', 'in', 'on', 'and', 'with', 'please', 'it', 'its', 'one', 'some', 'any', 'all', 'whole', 'entire', 'called', 'named']);
// what a part is rather than which one: it may be left out of the match once another word has found the part ("the hdmi connector" is MINI_HDMI), never the other way round
const KIND = new Set(['connector', 'port', 'opening', 'socket', 'jack', 'plug', 'receptacle', 'part', 'component', 'chip', 'ic', 'module', 'card', 'slot', 'holder', 'solid', 'cutout', 'hole']);
const one = (w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
export const flat = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const bare = (s) => flat(String(s || '').replace(/\(.*?\)/g, ' ')) || flat(s);
/** True when a phrase says what kind of thing it means and not which one ("the connector"). */
export const kindOnly = (phrase) => { const w = nameWords(phrase); return w.length > 0 && w.every((x) => KIND.has(x)); };
/** The words of a phrase that say which thing is meant. */
export const nameWords = (phrase) => flat(phrase).split(' ').filter((w) => w && !ARTICLE.has(w)).map(one);

/**
 * The thing a phrase names among items [{ name, ... }]: { one: item, how: 'exact' | 'word' | 'part' } | { many: [items] } | { none: true }.
 * Exact name first, then every word a whole word of the name, then the same without the words that only say what kind of thing it is, then inside a word.
 */
const ALSO = [[/\b(?:ethernet|network|lan)\b/i, ['eth', 'rj45', 'lan', 'ethernet']], [/\b(?:headphones?|audio)\b/i, ['audio', 'jack', 'headphone']], [/\bpower\b/i, ['pwr', 'dc', 'barrel']]]; // what people call a part, and how board files shorten it
export function findNamed(items, phrase) {
  let f = byName(items, phrase); if (f.none) for (const [re, l] of ALSO) if (re.test(phrase)) for (const w of l) { const g = byName(items, String(phrase).replace(re, w)); if (!g.none) { f = g; break; } }
  if (!f.none || !items.some((x) => x.what)) return f;
  const said = items.filter((x) => x.what), g = byName(said.map((x) => ({ name: x.what, x })), phrase); // J3 is the HDMI plug: what the board file says it is
  return g.one ? { one: g.one.x, how: 'word' } : g.many ? { many: g.many.map((q) => q.x) } : g;
}
function byName(items, phrase) {
  const want = flat(phrase).split(' ').filter((w) => !/^(?:the|a|an|my|this|that)$/.test(w)).join(''), words = nameWords(phrase); if (!words.length && !want) return { none: true };
  const answer = (m, how) => (m.length === 1 ? { one: m[0], how } : m.length ? { many: m } : null);
  const exact = answer(items.filter((x) => { const n = flat(x.name).replace(/ /g, ''), b = bare(x.name).replace(/ /g, ''); return want && (n === want || b === want); }), 'exact'); if (exact) return exact;
  if (!words.length) return { none: true };
  const tokens = (x) => bare(x.name).split(' ').map(one), whole = (ws) => { const m = items.filter((x) => { const t = tokens(x); return ws.every((w) => t.includes(w)); }); const same = m.filter((x) => tokens(x).length === ws.length); return answer(same.length === 1 ? same : m, 'word'); };
  const which = words.filter((w) => !KIND.has(w)), full = whole(words); if (full && which.length) return full;
  if (!which.length) return full || { none: true };
  return whole(which) || answer(items.filter((x) => { const n = bare(x.name).replace(/ /g, ''); return which.every((w) => w.length > 2 && !/\d/.test(w) && n.includes(w)); }), 'part') || { none: true };
}

/** "move J1 2 mm up" with J1 a name -> { text: 'move qza 2 mm up', back }: the digits of a name are never read as a size. */
export function maskNames(text, names) {
  let t = String(text || ''); const kept = [];
  const put = (m, lead, name) => { kept.push(name); return `${lead}qz${String.fromCharCode(96 + kept.length)}`; };
  for (const n of [...new Set(names)].filter((x) => /\d/.test(x) && flat(x)).sort((a, b) => b.length - a.length)) { if (kept.length > 24) break; t = t.replace(new RegExp(`(^|[^a-z0-9.])(${flat(n).split(' ').join('[^a-z0-9]+')})(?![a-z0-9])`, 'gi'), put); }
  t = t.replace(/(^|[^a-z0-9.])((?!m\d)[a-z]{1,4}\d+[a-z]?)(?![a-z0-9.])/gi, (m, lead, id) => (kept.length > 24 ? m : put(m, lead, id))); // U1, SW1: an id even when nothing is called that
  return { text: t, back: (s) => String(s).replace(/\bqz([a-z])\b/g, (m, c) => kept[c.charCodeAt(0) - 97] ?? m) };
}

// ───────── numbers
const NUM = '(?<![\\w.])' + N, UNIT = '\\s*(?:mm|millimet(?:er|re)s?)\\b', MMO = `(?:${UNIT})?(?![\\w%/]|\\.\\d|\\s*(?:%|per ?cent\\b|°|deg(?:rees?)?\\b|times\\b|p(?:oin)?ts?\\b|px\\b|pixels?\\b))`; // a number with another unit is no length
/** The first length in mm that stands by itself (after inMm and maskNames): { mm, text, index } | null. A number with a unit goes before one without. */
export function amountIn(t) {
  const m = new RegExp(NUM + UNIT).exec(t) || new RegExp(NUM + MMO).exec(t);
  return m ? { mm: parseFloat(m[1]), text: m[0], index: m.index } : null;
}
export const MORE = /\b(?:thicker|thicken|longer|lengthen|wider|widen|taller|higher|raise|deeper|bigger|larger|greater|more|extra|increase|enlarge|grow|expand|extend|add|looser|roomier|another|further|stretch)\b/;
export const LESS = /\b(?:thinner|slimmer|shorter|shorten|narrower|narrow|lower|shallower|flatter|smaller|tighter|less|fewer|decrease|reduce|shrink|cut|trim|take)\b/;
const TIMES = [[/\b(?:twice|double[ds]?|two times|2 ?x(?= as| the))\b/, 2], [/\b(?:three times|triple|3 ?x(?= as| the))\b/, 3], [/\b(?:half as|half the|halve[ds]?|by half|in half)\b/, 0.5]];
/** A share or a factor as it is said: "10 %", "20 percent", "3 times bigger". */
export const FACTOR = new RegExp(`${NUM}\\s*(%|per ?cent\\b|(?:times|x)(?=\\s+(?:as|bigger|larger|wider|longer|taller|higher|deeper|thicker|the size|its size)\\b))(?:\\s+of (?:the |its )?(?:size|current size|original size))?`);
/** "10 % bigger", "to 80 %", "3 times as wide": { how: 'times', k, text } | null. A share is added or taken off, unless it is said of the whole ("to 80 %", "80 % of its size"). */
function factorIn(t) {
  const m = FACTOR.exec(t); if (!m) return null; const v = +m[1], on = (k) => ({ how: 'times', k, text: m[0] }); if (!/^(?:%|per)/.test(m[2])) return on(v);
  const whole = /\b(?:to|at)\s*(?:about |around |exactly )?$/.test(t.slice(0, m.index)) || /\bof\b/.test(m[0]), more = MORE.test(t), less = LESS.test(t); if (whole || !more && !less) return on(v / 100);
  return on(less && !/\b(?:more|thicker|longer|wider|taller|higher|deeper|bigger|larger)\b/.test(t) ? Math.max(0.05, 1 - v / 100) : 1 + v / 100);
}
/**
 * What a phrase does to a value: { how: 'set' | 'by' | 'times', mm | k, text, bound: 'least' | 'most' | null } | { how: 'dir', sign } (thicker, with no number) | null.
 * "to 3 mm", "of 3 mm", "= 3", "3 mm thick" set it; "3 mm thicker", "by 3 mm", "increase it 3 mm" move it, down on a word of less.
 */
export function changeIn(t) {
  const f = factorIn(t); if (f) return f; const k = TIMES.find(([re]) => re.test(t)); if (k) return { how: 'times', k: k[1], text: k[0].exec(t)[0] };
  const a = amountIn(t), more = MORE.test(t), less = LESS.test(t), sign = less && !/\b(?:more|thicker|longer|wider|taller|higher|deeper|bigger|larger)\b/.test(t) ? -1 : 1;
  if (!a) return more || less ? { how: 'dir', sign } : null;
  const before = t.slice(0, a.index), bound = /\b(?:at least|no less than|not less than|minimum(?: of)?|min)\s*$/.test(before) ? 'least' : /\b(?:at most|no more than|not more than|up to|maximum(?: of)?|max|under|below)\s*$/.test(before) || /\bmax(?:imum)?\b/.test(before) ? 'most' : null;
  const set = !!bound || /(?:\b(?:to|is|are|at|of|be|exactly|now)|[=:])\s*(?:about |around |exactly )?$/.test(before) && !/\badd(?:ing)?\b[^,;]*\bof\s*$/.test(before), by = /\bby\s*(?:about |around |another )?$/.test(before);
  return by || !set && (more || less) ? { how: 'by', mm: sign * a.mm, text: a.text, bound: null } : { how: 'set', mm: a.mm, text: a.text, bound };
}
/** The value a change ends at. */
export const applyChange = (c, now, step) => (c.how === 'set' ? (c.bound === 'least' ? Math.max(now, c.mm) : c.bound === 'most' ? Math.min(now, c.mm) : c.mm) : c.how === 'by' ? now + c.mm : c.how === 'times' ? now * c.k : now + c.sign * step);

// ───────── outer sizes
export const AXES = [['length', /^(?:long|longer|length|short|shorter|lengthen|shorten)$/], ['width', /^(?:wide|wider|width|narrow|narrower|widen)$/], ['height', /^(?:tall|taller|high|higher|height|low|lower|deep|deeper|depth|flatter)$/]];
const axisOf = (w) => AXES.find(([, re]) => re.test(w))[0];
const COMP = 'longer|shorter|wider|narrower|taller|higher|lower|deeper|flatter', NOUN = 'length|width|height|depth';
const M = NUM + MMO, bnd = (w) => (!w ? null : /least|less|min/.test(w) ? 'least' : 'most');
const DOWN = /^(?:shorter|narrower|lower|flatter)$/;
/** Every outer size a request asks for: [{ axis, how: 'set' | 'by', mm, bound, text }], in the order they are said. The sizes it sets are read in size-grammar.js; here are the ones it changes by. */
export function sizesIn(text) {
  let t = text; const out = []; let m;
  const rules = [
    [`\\b(add|take|cut|trim|remove)\\s+(?:another\\s+|an extra\\s+)?${M}\\s+(?:more\\s+)?(?:to|from|off|on)\\s+(?:the\\s+|its\\s+)?(?:overall\\s+|total\\s+)?(${NOUN})\\b`, (q) => ({ axis: axisOf(q[3]), how: 'by', mm: (q[1] === 'add' ? 1 : -1) * q[2] })],
    [`\\b(increase|raise|grow|extend|stretch|decrease|reduce|lower|shrink|cut|shorten|lengthen|widen)\\s+(?:the\\s+|its\\s+)?(?:overall\\s+|total\\s+)?(${NOUN})(?:\\s+of\\s+(?:it|the\\s+\\w+))?\\s*(by|to)?\\s*${M}`, (q) => ({ axis: axisOf(q[2]), how: q[3] === 'to' ? 'set' : 'by', mm: q[3] === 'to' ? +q[4] : (/^(?:de|re|lo|sh|cu)/.test(q[1]) ? -1 : 1) * q[4] })],
    [`\\b(lengthen|widen|shorten|narrow|extend|stretch)\\s+(?:it|this|the\\s+${CASE})\\s*(by|to)?\\s*${M}`, (q) => ({ axis: /widen|narrow/.test(q[1]) ? 'width' : 'length', how: q[2] === 'to' ? 'set' : 'by', mm: q[2] === 'to' ? +q[3] : (/shorten|narrow/.test(q[1]) ? -1 : 1) * q[3] })],
    [`(?<![\\w)])\\+\\s*${M}\\s*(?:in\\s+)?(${NOUN})\\b`, (q) => ({ axis: axisOf(q[2]), how: 'by', mm: +q[1] })],
    [`(?:by\\s+)?${M}\\s*(${COMP})\\b`, (q) => ({ axis: axisOf(q[2]), how: 'by', mm: (DOWN.test(q[2]) ? -1 : 1) * q[1] })],
    [`\\b(${COMP})\\s+by\\s+${M}`, (q) => ({ axis: axisOf(q[1]), how: 'by', mm: (DOWN.test(q[1]) ? -1 : 1) * q[2] })],
  ];
  for (const [src, make] of rules) for (let k = 0; k < 4 && (m = new RegExp(src).exec(t)); k++) { out.push({ bound: null, ...make(m), text: m[0], index: m.index }); t = `${t.slice(0, m.index)}${';'.padEnd(m[0].length)}${t.slice(m.index + m[0].length)}`; }
  out.push(...namedSizes(t)); out.sort((a, b) => a.index - b.index);
  // "at most 100 mm long, 60 mm wide and 30 mm high": a limit holds for every size of the list it opens
  for (let i = 1; i < out.length; i++) { const a = out[i - 1], b = out[i]; if (a.bound && !b.bound && b.how === 'set' && !b.row && !a.row && /^\s*(?:,|and|by|x|×|&|\+)*\s*(?:and\s*)?$/.test(text.slice(a.index + a.text.length, b.index))) b.bound = a.bound; }
  return out;
}

/** A space that has to hold a thing ("at most 100 x 60 x 30 mm") says no side of it: its largest number is for the longest side, and so on down. The list of sizesIn with the axes given out that way. */
export function fitRow(list, size) {
  const row = list.filter((q) => q.row && q.bound === 'most'); if (row.length < 2 || !size) return list;
  const axes = row.map((q) => q.axis).sort((a, b) => size[b] - size[a]), mm = row.map((q) => q.mm).sort((a, b) => b - a);
  return list.map((q) => (row.includes(q) ? { ...q, mm: mm[axes.indexOf(q.axis)] } : q));
}
/** "at most 90 mm" with no side named: { bound, mm, text } | null. It holds for the longest side. */
export function limitAlone(t) { const m = new RegExp(`^\\s*(?:(?:(?:make|keep|get)\\s+)?(?:it|this|the ${CASE}|all|everything|the whole thing)\\s+)?(at most|at least)\\s+${M}\\s*(?:in (?:any direction|total)|overall|across|big|large)?\\s*$`).exec(t); return m ? { bound: bnd(m[1]), mm: +m[2], text: m[0] } : null; }

/** The sizes said of one feature (a hole, a slot, a boss, a recess), each with what it is: { pair: [a, b], wide, long, tall, thick, deep, dia, any }. `any` is a size with no word. */
export function dimsIn(text) {
  let t = text; const out = {}, cut = (m) => { t = t.replace(m[0], ' '); }; let m;
  if ((m = new RegExp(`${M}\\s*(?:x|by|×)\\s*${M}(?:\\s*(?:x|by|×)\\s*${M})?`).exec(t))) { out.pair = [+m[1], +m[2]]; if (m[3]) out.deep = +m[3]; cut(m); }
  const KIND = 'deep|depth|tall|high|height|thick|thickness|long|length|wide|width|across|diameter|dia|bore', count = (re) => (t.match(new RegExp(re, 'g')) || []).length, nameFirst = count(`\\b(?:${KIND})\\s*(?:of|is|to|=|:)?\\s*${M}`) > count(`${M}\\s*(?:in\\s+)?(?:${KIND})(?![a-z])`); // "length 20 width 10 depth 5" as well as "20 long 10 wide 5 deep"
  for (const [k, w] of [['deep', 'deep|depth'], ['tall', 'tall|high|height'], ['thick', 'thick|thickness'], ['long', 'long|length'], ['wide', 'wide|width|across'], ['dia', 'diameter|dia|round|ø|bore']]) {
    const ways = [`${M}\\s*(?:in\\s+)?(?:${w})(?![a-z])`, `\\b(?:${w})\\s*(?:of|is|to|=|:)?\\s*${M}`], [a, b] = nameFirst ? ways.reverse() : ways; m = new RegExp(a).exec(t) || new RegExp(b).exec(t); if (m) { out[k] = +m[1]; cut(m); }
  }
  if ((m = new RegExp(`\\bradius\\s*(?:of|=|:)?\\s*${M}|${M}\\s*radius\\b`).exec(t))) { out.dia = 2 * (m[1] || m[2]); cut(m); }
  const a = amountIn(t); if (a) out.any = a.mm;
  return out;
}

// ───────── words in quotes, and the words a label is to hold
/**
 * The texts in quotes in a sentence: [{ text, whole, at, double }]. An apostrophe is no quote: not inside a word ("Madhav's lamp"), and not at the end of one ('the boys' room') while a later
 * quote closes the text.
 */
export function quotesIn(text) {
  const s = String(text || ''), out = []; for (const m of s.matchAll(/["“”]([^"“”]+)["“”]/g)) out.push({ text: m[1], whole: m[0], at: m.index, double: true });
  const inside = (i) => out.some((q) => q.double && i >= q.at && i < q.at + q.whole.length), marks = [...s.matchAll(/['‘’]/g)].map(({ index: i }) => ({ i, opens: !/[^\s("“,:;]/.test(s[i - 1] || ' ') && /\S/.test(s[i + 1] || ''), closes: /\S/.test(s[i - 1] || '') && !/[\p{L}\d]/u.test(s[i + 1] || ' ') })).filter((m) => !inside(m.i));
  for (let k = 0; k < marks.length; k++) {
    if (!marks[k].opens) continue; let depth = 1, end = -1;
    for (let n = k + 1; n < marks.length; n++) { if (marks[n].closes) { depth = Math.max(0, depth - 1); if (!depth) end = n; } else if (marks[n].opens) { if (end >= 0) break; depth++; } }
    if (end < 0) continue; const a = marks[k].i, b = marks[end].i; out.push({ text: s.slice(a + 1, b), whole: s.slice(a, b + 1), at: a, double: false }); k = end;
  }
  return out.filter((q) => q.text.trim()).sort((p, q) => p.at - q.at);
}
/** The sentence with each text in quotes put through fn(whole, index). */
export function mapQuotes(text, fn) { let out = '', from = 0; quotesIn(text).forEach((q, i) => { out += text.slice(from, q.at) + fn(q.whole, i); from = q.at + q.whole.length; }); return out + text.slice(from); }
const SAYS = '(?:\\s*[:,=]\\s*|\\s+(?:as|is|says?|saying|reads?|reading|that (?:says|reads)|which is|called)\\s+|\\s+|$)';
const MINE = new RegExp(`^(?:the|a|an|my|our|your|his|her|their)\\s+(?:(?:company|brand|port|connector|product|project|device|team|studio|shop|club|family|client|owner|room|first|last|full|serial|model|part|version|[a-z]+(?=['’]s))(?:['’]s)?\\s+){0,2}(?:texts?|labels?|words?|names?|initials|titles?|letters?|lettering|logo|number|message)(?![\\w'’-])${SAYS}`, 'i'), BARE = new RegExp(`^(?:text|label|words?|name)\\s*(?::\\s*|\\s(?:(?:as|says?|saying|reads?|reading)\\s+)?)(?=\\S)`, 'i');
/** The words a label is to hold, from what was said of them: "my name MADHAV" is MADHAV, 'the text "ON"' is ON. '' when they were only spoken of ("my name") and not given. */
export function labelWords(phrase) {
  const t = String(phrase || '').trim(), qs = quotesIn(t), q = qs.find((x) => x.double) || qs.find((x) => x.at + x.whole.length === t.length || !t.slice(0, x.at).trim() || /(?:^|\s)(?:as|with|says?|saying|reads?|reading|called|is)$|[:,=]$/i.test(t.slice(0, x.at).trim()) || !t.slice(0, x.at).replace(MINE, '').replace(BARE, '').trim());
  if (q) return q.text.trim();
  if (/^(?:the |today'?s |a |my )?(?:current )?(?:date|time|day|year|date of today)$/i.test(t)) return ''; // spoken of, and not given
  return t.replace(MINE, '').replace(BARE, '').replace(/^\((.*)\)$/, '$1').replace(/[,;:]+$/, '').trim();
}

// ───────── several requests in one sentence
const START = '(?:delete|remove|get rid of|leave out|skip|ignore|omit|rename|move|nudge|shift|hide|show|unhide|add|put|cut|drill|engrave|emboss|write|label|tag|mark|paint|colou?r|make|design|build|create|generate|round|fillet|chamfer|bevel|close|open|seal|reopen|restore|set|increase|decrease|reduce|raise|lower|widen|turn off|turn on|run|check|test|simulate|analy[sz]e|print|use|give|keep|stop|change|redesign|wrap|hollow|mirror|extrude|revolve|sketch|draw)';
const SPLIT = new RegExp(`\\s*(?:[,;]\\s*(?:and\\s+then\\s+|and\\s+|then\\s+|also\\s+)*|\\s(?:and\\s+then|and\\s+also|and|then|plus)\\s+(?:then\\s+|also\\s+)?)(?=(?:please\\s+)?${START}\\b|(?:the|my)\\s+[\\w-]+(?:\\s+[\\w-]+){0,2}\\s+(?:draws?|uses?|consumes?|dissipates?|is|gives?)\\b)`, 'i');
/** True when a piece of a sentence starts as a request of its own ("add ...", "please make ..."). */
export const asksAt = (t) => new RegExp(`^\\s*(?:please\\s+|and\\s+|then\\s+|also\\s+)*${START}\\b`, 'i').test(t);
/** The requests in a sentence, split where the next words start one of their own. Text in quotes is never split. */
export function splitRequests(text) {
  const kept = [], t = mapQuotes(String(text || ''), (q) => { kept.push(q); return `\u0001${kept.length - 1}\u0002`; });
  return t.split(SPLIT).map((x) => x.trim().replace(/\u0001(\d+)\u0002/g, (m, i) => kept[+i])).filter(Boolean);
}

// ───────── the sides of a design, in one place for the prompt, the pointer card, the view buttons, the reports and the verdicts
// A case made round a board stands in its own frame: x is its length (the front is where x is least), y is up, z is its width. Everything else is drawn z up.
export { SIDE_AXES, sideOf, sideWord, frameOfProject, faceWordIn } from '../../packages/core/src/sides.js';
