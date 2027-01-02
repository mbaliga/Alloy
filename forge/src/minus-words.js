// A number with a minus sign in front: "increase the walls by -1 mm" takes 1 mm away, "make it -10 mm taller" makes it lower, and a size that is set to less than nothing
// ("walls -2 mm") is no size. Read before every other rule, which would see the number without its sign. Pure text functions.
const SIGN = /(^|(?<!\d\s*(?:mm|cm|in)?\s*)[\s(])[-−–]\s?(?=\d|\.\d)/, NUM = '\\d*\\.?\\d+';
const PAIRS = [['increase', 'decrease'], ['raise', 'lower'], ['thicken', 'thin'], ['lengthen', 'shorten'], ['widen', 'narrow'], ['add', 'remove'], ['grow', 'shrink'], ['extend', 'shorten'], ['longer', 'shorter'], ['taller', 'lower'], ['higher', 'lower'], ['wider', 'narrower'], ['thicker', 'thinner'], ['deeper', 'shallower'], ['bigger', 'smaller'], ['larger', 'smaller'], ['rounder', 'sharper'], ['more', 'less'], ['up', 'down']];
const OTHER = new Map(); for (const [a, b] of PAIRS) { if (!OTHER.has(a)) OTHER.set(a, b); if (!OTHER.has(b)) OTHER.set(b, a); } OTHER.set('reduce', 'increase'); OTHER.set('lower', 'raise');
const COMPARE = /\b(?:longer|shorter|taller|lower|higher|wider|narrower|thicker|thinner|deeper|shallower|bigger|smaller|larger|rounder|sharper|more|less)\b/i;
// places, turns, temperatures, dates and names may well be negative
const PLACE = new RegExp(`\\b(?:move|shift|nudge|offset|rotate|turn|tilt|slide|position|place|at|to)\\b[^,;]*[-−–]\\s?${NUM}|[-−–]\\s?${NUM}\\s*(?:°|deg|degrees?|[cfk]\\b|celsius|fahrenheit|%)|\\b[xyz]\\s*[=:]?\\s*[-−–]|["“”]`, 'i');
const SIZE = /\b(?:walls?|thick(?:ness)?|clearance|gap|space|room|corners?|edges?|radius|round(?:ed|ing)?|fillet|chamfer|lid|floor|height|width|length|depth|size|long|wide|high|tall|deep|box|case|enclosure|hole|boss|slot|vents?|rib|it)\b/i;

const LESS = [[/\b(?:walls?|thick\w*|lid|floor)\b/i, (n) => `${n} thinner`], [/\b(?:clearance|gap|space|room)\b/i, (n) => `${n} less clearance`], [/\b(?:corners?|edges?|radius|round\w*|fillet)\b/i, () => 'sharper corners'], [/./, (n) => `${n} smaller`]];

/** { text, no }: the sentence with every sign read into its words, without the requests that ask for a negative size; `no` says why those were not done (null when there were none). */
export function readMinus(text0) {
  const text = String(text0 || ''); if (!SIGN.test(text) || PLACE.test(text) && !/\bby\s+[-−–]/.test(text) && !/\bto\s+[-−–]/.test(text)) return { text: text0, no: null };
  let no = null; const out = [];
  for (const part of text.split(/(\s*[,;]\s*|\s+(?:and|but|then)\s+)/)) {
    if (!SIGN.test(part) || /\b(?:move|shift|nudge|offset|rotate|turn|tilt|slide|position|place)\b|\b[xyz]\b|°|["“”]/i.test(part) || !SIZE.test(part) && !COMPARE.test(part)) { out.push(part); continue; }
    const plus = new RegExp(`\\badd\\s+[-−–]\\s?(${NUM}\\s*\\w*)\\s+(?:to|on)\\s+(.+)$`, 'i').exec(part); if (plus) { out.push(`decrease ${plus[2]} by ${plus[1]}`); continue; }
    const bare = part.replace(new RegExp(SIGN.source, 'g'), '$1'), by = /\bby\s+[-−–]/i.test(part), cmp = COMPARE.exec(part), verb = /\b(?:increase|decrease|reduce|raise|lower|thicken|thin|lengthen|shorten|widen|narrow|grow|shrink|extend|add|remove)\b/i.exec(part);
    const word = cmp && !(by && verb) ? cmp : by && verb ? verb : verb && /^add$/i.test(verb[0]) ? verb : null, to = word && (COMPARE.test(word[0]) && word[0].toLowerCase() === 'lower' && cmp === word ? 'taller' : OTHER.get(word[0].toLowerCase()));
    if (to) { out.push(bare.replace(new RegExp(`\\b${word[0]}\\b`, 'i'), to)); continue; }
    const n = new RegExp(`[-−–]\\s?(${NUM}\\s*(?:mm|cm|in(?:ch(?:es)?)?)?)`).exec(part)[1].trim(); no = `${no ? no + ' ' : ''}A size can't be below zero, so "-${n}" was not used. To take some off, say "${LESS.find(([re]) => re.test(part))[1](/[a-z]/i.test(n) ? n : n + ' mm')}".`;
    if (out.length) out.pop();
  }
  return { text: out.join('').replace(/^[\s,;]+|[\s,;]+$/g, '').replace(/^(?:and|but|then)\s+/i, ''), no };
}
