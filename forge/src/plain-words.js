// The first reader of a request: it puts the many ways to say one thing into the one way the other readers know, before any of them looks at the sentence.
//   a limit          "no thicker than 2 mm", "max wall 2 mm", "2 mm or less", "must fit in a 100 x 60 x 30 mm box", "less than" -> "at most 2 mm", "at most 100 x 60 x 30 mm"; the same for "at least"
//   sizes in a row   "10cm x 6cm x 3cm", "100x60x30", "100*60 mm" -> "100 x 60 x 30 mm"
//   spoken numbers   "one and a half mm", "two millimetres", "three quarters of an inch" -> 1.5 mm, 2 mm, 0.75 inch
//   on each side     "5 mm wider on each side" -> "10 mm wider"
// Words in quotes stay as they are. What is said back to the person is always in their own words: typed(). Pure text functions; nothing here knows the design.
import { N, LEN, TO_MM, rulerInches } from './word-lengths.js';

const WORD = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
const MM = '(?:mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|in(?:ch(?:es)?)?(?=\\s*(?:$|[,;.!?x×*]|by\\b|or\\b|and\\b|max|min|wide|high|tall|long|deep|thick|space|box|walls?|clearance))|inch(?:es)?|"|ft|feet|foot)', SMALL = '(?:mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|inch(?:es)?|feet|foot)';
const Q = `(?<![\\w.])${N}`, X = '\\s*(?:x|×|\\*|by)\\s*', AXIS = '(?:wide|high|tall|long|deep|thick)', NAMES = Object.keys(WORD).slice(1).join('|');
const DIMS = `${Q}(?:\\s*${MM})?(?:${X}${N}(?:\\s*${MM})?){1,2}`, ONE = `${Q}(?:\\s*${MM})?`, SIZE = `(?:${DIMS}|${ONE})`;
const dec = (v) => String(+(+v).toFixed(4));

const COMP = { wider: [1, 'wide'], broader: [1, 'wide'], narrower: [-1, 'wide'], longer: [1, 'long'], shorter: [-1, 'long'], taller: [1, 'high'], higher: [1, 'high'], deeper: [1, 'high'], lower: [-1, 'high'], flatter: [-1, 'high'], shallower: [-1, 'high'], thicker: [1, 'thick'], thinner: [-1, 'thick'], slimmer: [-1, 'thick'], bigger: [1, ''], larger: [1, ''], greater: [1, ''], more: [1, ''], over: [1, ''], smaller: [-1, ''], less: [-1, ''], fewer: [-1, ''], tighter: [-1, ''] };
const MUST = '(?:must|should|shall|may|can|could|will|would|has to|have to|needs? to|ought to|do|does|is|are|wo|ca)';
const NOUN = '(?:(?:the|its)\\s+)?(?:(?:outer|outside|overall|total|corner|case)\\s+)?(?:wall thickness|walls?|thickness|clearance|gap|radius|length|width|height|depth)', ALLSIZE = '(?:(?:the|its)\\s+)?(?:(?:outer|outside|overall|total|case)\\s+)?(?:sizes?|dimensions?|measurements?|envelope|footprint)';
const ROOM = '(?:space|box|area|volume|envelope|footprint|drawer|bag|pocket|hole|slot|gap|opening|compartment)';
const QUESTION = /^\s*(?:(?:so|and|but|ok|hey|hi|please)[, ]+)*(?:what|how|why|which|who|where|when|is|are|does|did|has|do (?!not)|(?:should|shall|can|could|would|will|may) (?:it|i|we|the|this|that|there|they))\b/;

/** Sizes in a row, each in its own unit or in the last one that was said, written once: "10cm x 6cm x 3cm" -> "100 x 60 x 30 mm". Two bare numbers can be a grid ("3x2 holes"), so those stay. */
function rows(t) {
  return t.replace(new RegExp(DIMS, 'g'), (m, ...rest) => {
    const at = rest[rest.length - 2], parts = [...m.matchAll(new RegExp(`${N}\\s*(${MM})?`, 'g'))].map((q) => [q[1], q[2]]), units = parts.filter((p) => p[1]).length, tight = /\d(?:x|×|\*)\d/.test(m) || /\*/.test(m), after = t.slice(at + m.length);
    if (units < 2 && !(tight && (parts.length > 2 || units || parts.every((p) => +p[0] >= 10) && !/^\s*(?:grid|array|holes?|pixels?|px|pattern|cells?|slots?|vents?|pins?)\b/.test(after)))) return m;
    if (units === 1 && !tight) return m;
    let unit = null; const mm = parts.slice().reverse().map(([n, u]) => { unit = u || unit || 'mm'; return dec(TO_MM(n, unit)); }).reverse(); return `${mm.join(' x ')} mm`;
  });
}
/** "one and a half mm" -> "1.5 mm", "two millimetres" -> "2 millimetres": a number in words counts as one only in front of a length. */
function spoken(t) {
  const n = (w) => (WORD[w] ?? +w);
  return t.replace(new RegExp(`\\b(${NAMES}|a|\\d+)\\s+(?:and\\s+)?(?:a\\s+|one\\s+)?(half|quarter)\\s*(?=${SMALL}\\b)`, 'g'), (m, w, f) => (/^a$/.test(w) ? m : `${n(w) + (f === 'half' ? 0.5 : 0.25)} `))
    .replace(new RegExp(`\\b(${NAMES}|an?|\\d+)\\s+(${SMALL})\\s+and\\s+a\\s+(half|quarter)\\b`, 'g'), (m, w, u, f) => `${(/^an?$/.test(w) ? 1 : n(w)) + (f === 'half' ? 0.5 : 0.25)} ${u}`)
    .replace(new RegExp(`\\b(${NAMES}|\\d+)\\s+point\\s+(${NAMES}|\\d+)\\s*(?=${SMALL}\\b)`, 'g'), (m, w, f) => `${n(w)}.${n(f)} `)
    .replace(new RegExp(`\\bthree[ -]quarters? of an?\\s+(?=${SMALL}\\b)`, 'g'), '0.75 ')
    .replace(new RegExp(`\\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\\s+(?=${SMALL}\\b)`, 'g'), (m, a, b) => `${n(a) + n(b)} `)
    .replace(new RegExp(`\\b(?:(${NAMES})\\s+)?hundred\\s+(?=${SMALL}\\b)`, 'g'), (m, a) => `${(a ? n(a) : 1) * 100} `)
    .replace(new RegExp(`\\b(${NAMES})\\s+(?=${SMALL}\\b)`, 'g'), (m, w) => `${n(w)} `);
}
/** Every way to say a limit, as "at most" or "at least" in front of the size it is said of. */
function limits(t0) {
  let t = t0.replace(new RegExp(`\\b(?:i|we)\\s+(?:do not|don'?t|dont|never)\\s+(?:want|need)\\s+(it|this|that|the (?:enclosure|case|casing|housing|box|shell))\\s+(?:to (?:be|get)\\s+)?(?=(?:any\\s+)?(?:${Object.keys(COMP).join('|')})\\s+than\\b|over\\b|above\\b|under\\b|below\\b)`, 'g'), '$1 not '); const M = 'at most', L = 'at least', END = `(?!\\s*(?:%|°|c\\b|f\\b|deg|w\\b|watts?|kg|g\\b|grams?|n\\b|newtons?|v\\b|volts?|a\\b|amps?|m\\b|met(?:er|re)|hours?|h\\b|min|sec|s\\b|days?|times|/))(?![\\w.]*\\d)`;
  t = t.replace(new RegExp(`\\b${MUST}(?:\\s+not|n'?t|not)\\s+(?:ever\\s+)?(?:be|get|go|become|measure|come out)?\\s*(?=(?:any\\s+)?(?:${Object.keys(COMP).join('|')})\\b|exceed|over|above|under|below)`, 'g'), 'not ').replace(/\bnever\s+(?:be\s+|get\s+)?/g, (m, at) => (new RegExp(`^(?:any\\s+)?(?:${Object.keys(COMP).join('|')})\\s+than\\b|^exceed`).test(t.slice(at + m.length)) ? 'not ' : m));
  // "no thicker than 2 mm", "less than 15 mm high", "smaller than 100 x 60 x 30 mm", "fewer than 6 vents"
  t = t.replace(new RegExp(`(?:\\b(no|not|nothing)\\s+(?:be\\s+|any\\s+|to be\\s+|much\\s+)?)?\\b(${Object.keys(COMP).join('|')})\\s+than\\s+(?:about\\s+|around\\s+|a\\s+)?(${SIZE})${END}(?:\\s+(?:in\\s+)?(${AXIS})\\b)?`, 'g'), (m, no, w, size, ...r) => {
    const axis = r.slice(0, -2).reverse().find((x) => typeof x === 'string' && new RegExp(`^${AXIS}$`).test(x)), [up, own] = COMP[w], most = (up > 0) === !!no, count = !no && /^\d+$/.test(size) && /^\s+(?:vent|slot|hole|screw|row)/.test(t.slice(r[r.length - 2] + m.length));
    return `${most ? M : L} ${count ? +size + (most ? -1 : 1) : size}${axis || own ? ` ${axis || own}` : ''}`;
  });
  t = t.replace(new RegExp(`\\b(?:not|to not|not to|don'?t|do not|without)\\s+(?:exceed|exceeding|over|above|(?:go(?:ing)? (?:over|above|past)))\\s+(?=${SIZE}${END})`, 'g'), `${M} `).replace(new RegExp(`\\bnot (?:under|below)\\s+(?=${SIZE}${END})`, 'g'), `${L} `);
  // it fits in, within, inside a space
  t = t.replace(new RegExp(`(?:\\b(?:(?:must|should|shall|has to|have to|needs? to|will|would|can|to|that|which|so it|so that it|it)\\s+)*)\\b(?:fit(?:s|ting)?|go(?:es)?)\\s+(?:in|into|inside|within|through)(?:\\s+of)?\\s+(?:an?\\s+|the\\s+|my\\s+)?(?:${ROOM}\\s+)?(?:of\\s+)?(${DIMS})(?:\\s+${ROOM}\\b)?`, 'g'), (m, d) => `${/\bit\s/.test(m) ? 'it ' : ''}${M} ${d}`);
  // "make it fit a 100 x 80 x 40 mm space", "I only have 100 mm of space": a space it has to go into, and no gap round the parts
  const SPOT = '(?:space|room|area|volume|envelope|footprint|drawer|bag|pocket|compartment|shelf|slot|gap|opening|hole)', INTO = `(?:\\b(?:(?:must|should|shall|has to|have to|needs? to|will|would|can|to|that|which|so it|so that it|it)\\s+)*)`, NEAR = '(?!\\s+(?:around|round|above|over|below|under|underneath|between|beside|behind|next|near|left|inside|more|at (?:each|both|the)|on (?:each|both|either))\\b)';
  t = t.replace(new RegExp(`${INTO}\\bfit(?:s|ting)?\\s+(?:an?\\s+|the\\s+|my\\s+|this\\s+)?(${DIMS})\\s+(?:of\\s+)?${SPOT}\\b`, 'g'), (m, d) => `${/\bit\s/.test(m) ? 'it ' : ''}${M} ${d}`);
  t = t.replace(new RegExp(`\\b(?:(?:i|we)(?:'ve)?\\s+(?:(?:only|just)\\s+)?(?:have|got|have got|had)|there(?:'s|\\s+is|\\s+are)|(?:the\\s+)?${SPOT}\\s+(?:is|measures))\\s+(?:(?:only|just|about|around|exactly|a)\\s+)*(${DIMS}|${Q}\\s*${MM})(?:\\s+(?:of\\s+)?${SPOT}\\b${NEAR}|(?<=\\b(?:space|room|drawer|shelf|compartment|pocket|bag)\\s+(?:is|measures)\\s+[^,;]*)(?!\\s*\\S*\\s*${SPOT}))(?:\\s+(?:free|available|spare|left))?(?:\\s+(?:for (?:it|this|the (?:case|box|enclosure))|there|(?:in|on|under|behind) (?:the|my) \\w+))*`, 'g'), (m, d) => `${M} ${d}`).replace(new RegExp(`^\\s*(?:the\\s+)?${SPOT}\\s*[:=]?\\s*(${DIMS})`), (m, d) => `${M} ${d}`);
  t = t.replace(new RegExp(`(?<!\\b(?:with|the|its|an?|has|have|be|is)\\s+)\\b(?:within|inside)\\s+(?:of\\s+)?(?:an?\\s+|the\\s+)?(?:${ROOM}\\s+)?(?:of\\s+)?(${DIMS})(?:\\s+${ROOM}\\b)?`, 'g'), (m, d, ...r) => (/^inside\s+(?:of\s+)?\d/.test(m) && !new RegExp(`${ROOM}$`).test(m) && !/\b(?:be|is|are|stays?|remains?|goes?|sits?|lies|kept|keep it)\s*$/.test(t.slice(0, r.find((x) => typeof x === 'number'))) ? m : `${M} ${d}`)); // "inside 90 x 50 x 20 mm" is the size of the inside
  // the limit said before what it limits, or after the size
  t = t.replace(new RegExp(`\\b(?:an?\\s+)?(max(?:imum|imal)?|min(?:imum|imal)?)\\.?\\s+(${NOUN})\\s*(?:is|of|=|:|to|at)?\\s*(?=${SIZE}${END})`, 'g'), (m, w, noun) => `${noun} ${/^max/.test(w) ? M : L} `);
  t = t.replace(new RegExp(`\\b(?:an?\\s+)?(?:(max(?:imum|imal)?|min(?:imum|imal)?)\\.?\\s+${ALLSIZE}|${ALLSIZE}\\s+(max(?:imum)?|min(?:imum)?)\\.?)\\s*(?:is|of|=|:|to|at)?\\s*(?=${SIZE}${END})`, 'g'), (m, a, b) => `${/^max/.test(a || b) ? M : L} `);
  t = t.replace(new RegExp(`\\b(?:limit|restrict|cap)\\s+(${NOUN})\\s+(?:to|at)\\s+(?=${SIZE}${END})`, 'g'), (m, noun) => `${noun} ${M} `).replace(new RegExp(`\\b(?:limit|restrict)\\s+(?:it|the case)?\\s*(?:to|at)\\s+(?=${SIZE}${END})`, 'g'), `${M} `);
  t = t.replace(new RegExp(`(?<!\\bat (?:most|least) )(${DIMS}|${Q}\\s*${MM})(\\s+${AXIS})?\\s*(?:\\(?\\s*(?:max(?:imum)?|at (?:the )?most|tops|or less|or (?:smaller|under|below|thinner|shorter))\\b\\.?\\)?)`, 'g'), (m, size, ...r) => `${M} ${size}${r.find((x) => typeof x === 'string' && new RegExp(`^\\s+${AXIS}$`).test(x)) || ''}`)
    .replace(new RegExp(`(?<!\\bat (?:most|least) )(${DIMS}|${Q}\\s*${MM})(\\s+${AXIS})?\\s*(?:\\(?\\s*(?:min(?:imum)?|at (?:the )?least|or (?:more|bigger|larger|over|above|thicker|longer))\\b\\.?\\)?)`, 'g'), (m, size, ...r) => `${L} ${size}${r.find((x) => typeof x === 'string' && new RegExp(`^\\s+${AXIS}$`).test(x)) || ''}`);
  t = t.replace(new RegExp(`(${Q}\\s*${MM})\\s+(${NOUN})\\s+(max|min)(?:imum)?\\b`, 'g'), (m, size, n, noun, w) => `${noun} ${w === 'max' ? M : L} ${size}`);
  t = t.replace(new RegExp(`\\b(?:(?:an?\\s+)?max(?:imum)?(?: of)?\\.?|up to(?: a)?(?: max(?:imum)?(?: of)?)?|at the most|under|below|not over)\\s+(?=${SIZE}${END})`, 'g'), `${M} `).replace(new RegExp(`\\b(?:(?:an?\\s+)?min(?:imum)?(?: of)?\\.?|at the least|not under)\\s+(?=${SIZE}${END})`, 'g'), `${L} `);
  if (t === t0) return t;
  return t.replace(new RegExp(`\\b(?:(?:must|should|shall|has to|have to|needs? to|ought to|may|can)\\s+)?(?:be|is|are|stay|remain|measure)?\\s*(at (?:most|least)) (?:\\1 )?`, 'g'), (m, w) => ` ${w} `).replace(/ {2,}/g, ' ').trim();
}
/** "5 mm wider on each side" is 10 mm in all, of a case and of an opening alike. */
function eachSide(t) {
  const ON = '(?:on|at|to)\\s+(?:each|both|either|every)\\s+(?:sides?|ends?)\\b';
  return t.replace(new RegExp(`${Q}\\s*${LEN}\\s+(wider|narrower|longer|shorter|taller|more|less)\\s+${ON}|${Q}\\s*${LEN}\\s+${ON}\\s+(wider|narrower|longer|shorter|taller)\\b`, 'g'), (m, a, ua, wa, b, ub, wb) => {
    const n = a ?? b, u = ua ?? ub, w = wa ?? wb, end = /end/.test(m);
    return `${dec(2 * TO_MM(n, u))} mm ${w === 'more' ? (end ? 'longer' : 'wider') : w === 'less' ? (end ? 'shorter' : 'narrower') : w}`;
  });
}

const LESS_OF = { tall: 'lower', high: 'lower', deep: 'lower', long: 'shorter', wide: 'narrower', thick: 'thinner' }, MORE_OF = { tall: 'taller', high: 'taller', deep: 'taller', long: 'longer', wide: 'wider', thick: 'thicker' };
/** "5 mm less tall" is 5 mm lower. */
const lessOf = (t) => t.replace(new RegExp(`(${Q}\\s*${MM})\\s+(less|more)\\s+(tall|high|deep|long|wide|thick)\\b`, 'g'), (m, size, ...r) => `${size} ${(r.includes('less') ? LESS_OF : MORE_OF)[r.find((x) => typeof x === 'string' && LESS_OF[x])]}`);

/** plainWords(text) -> the request in the words the other readers know. A question is left alone, apart from its numbers. */
export function plainWords(text) {
  const kept = [], src = String(text ?? ''); let t = src.replace(/(?<!\d)"[^"]*"|“[^”]*”/g, (q) => { kept.push(q); return `\u0001${kept.length - 1}\u0002`; }); // 4" is a length, "HELLO" is a text
  if (/\b(?:engrave|emboss|write|letter|label|rename|call)\w*\b/i.test(t)) return src; // the words to put on a case, or a new name, are nobody's to rewrite
  if (/\d/.test(t) || new RegExp(`\\b(?:${NAMES}|half|quarters?|hundred)\\b`, 'i').test(t)) {
    const low = t.toLowerCase(); let u = rows(spoken(rulerInches(low))); if (!QUESTION.test(u)) u = eachSide(limits(lessOf(u)));
    if (u !== low) t = u; // a sentence that needed none of this keeps its capitals
  }
  return t.replace(/\u0001(\d+)\u0002/g, (m, i) => kept[+i]);
}

/** A reply with the words it quotes as not understood put back the way the person typed them: "10cm" and not "100". One they never typed is left out. */
export function typed(say, text) {
  const src = String(text || ''), low = src.toLowerCase(), sizes = [...low.matchAll(new RegExp(`${Q}\\s*${LEN}?(?![a-z])`, 'g'))].map((m) => ({ said: src.slice(m.index, m.index + m[0].length).trim(), mm: TO_MM(m[1], m[2]) })), words = low.match(/[a-z][\w'-]*/g) || [];
  const back = (w) => {
    if (low.includes(w.toLowerCase())) return w; const n = parseFloat(w); if (Number.isFinite(n) && /^[\d.]+(?:\s*mm)?$/.test(w)) return (sizes.find((s) => Math.abs(s.mm - n) < 1e-3) || {}).said || null;
    const near = /^[a-z]{4,}$/i.test(w) && words.find((x) => x.startsWith(w.slice(0, 4).toLowerCase())); return near || null;
  };
  return String(say).replace(/ yet for "([^"]*)"/g, (m, w) => (low.includes(w.toLowerCase()) ? m : ' yet to give a size')).replace(/(Not used: |nothing to do with |what to do with )((?:"[^"]*"(?:, )?)+)(: rules only read what to change)?(\.?)/g, (m, lead, list, tail, dot) => {
    const out = [...new Set([...list.matchAll(/"([^"]*)"/g)].map((q) => back(q[1])).filter(Boolean))], got = out.map((w) => `"${w}"`).join(', ');
    return got ? `${lead}${got}${tail || ''}${dot}` : /^Not used/.test(lead) ? '' : `${lead.replace(/ with $/, '')}${dot}`;
  }).replace(/ {2,}/g, ' ');
}
