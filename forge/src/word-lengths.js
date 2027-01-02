// Lengths in a sentence, whatever unit they are said in. The rules read millimetres; these put every length in them. Pure text functions.
export const N = '(\\d+(?:\\.\\d+)?|\\.\\d+)', LEN = '(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|m|met(?:er|re)s?|in|inch(?:es)?|ft|feet|foot|"|\')';
export const TO_MM = (n, u) => { const s = String(u || 'mm').toLowerCase(); return +n * (/^mm|^milli/.test(s) ? 1 : /^c/.test(s) ? 10 : /^i|"/.test(s) ? 25.4 : /^f|'/.test(s) ? 304.8 : 1000); };
const END = `(?![a-z/])(?!(?<=m)\\d)(?!\\s+(?:the|a|an|x(?!\\s*\\.?\\d)|y|z|it|this|that|each|every|all|my|total|rows?|pet-?g|pla|abs|asa|nylon|tpu|plastic|alumini?um|steel|polycarbonate|front|both|one|two|case|(?:light |dark |pale |deep |matte? )?(?:red|orange|yellow|green|blue|navy|teal|cyan|turquoise|purple|violet|pink|magenta|brown|beige|cream|white|black|gr[ae]y|silver|gold|olive|lime|maroon))\\b)`; // "4 in y", "2 in the lid", "20 in red", "2 m/s" and "4 m3 screws" are no lengths
const UNIT = `(?:${LEN}${END})`, dec = (v) => String(+(+v).toFixed(4));
/** Inches as they are written on a ruler, in a row too: "4 1/2 x 3 x 2 inches" -> "4.5 x 3 x 2 inches". Only where inches are said. */
export const rulerInches = (text) => { const t = String(text || '').replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4'); return !/\d\s*"|\bin(?:ch(?:es)?)?\b/i.test(t) ? String(text || '') : t.replace(/(?<![\w./])(?:(\d+)[ -]+)?(\d{1,2})\s*\/\s*(2|4|8|16|32|64)(?=\s*(?:"|-?\s*in(?:ch(?:es)?)?\b|(?:x|by|×|\*)\s*[\d.]))/gi, (m, w, a, b) => dec(+(w || 0) + a / b)); };
const PARTS = { half: 0.5, quarter: 0.25, eighth: 0.125 };
/** "2 by 1 inch" -> "50.8 mm by 25.4 mm", "1/4 in" -> "6.35 mm", "half an inch" -> "12.7 mm". metres: also "0.1 m" (a drop height is left as it was said). */
export function inMm(text, { metres = false } = {}) {
  let t = rulerInches(text).replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4');
  t = t.replace(new RegExp(`\\b(?:a |an )?(half|quarter|eighth)(?: of)?(?: an?)? (inch|in|foot|ft|mm|cm|millimet(?:er|re)|centimet(?:er|re))\\b`, 'g'), (_, f, u) => `${PARTS[f]} ${u}`);
  t = t.replace(new RegExp(`(?:\\b(\\d+)[ -]+)?\\b(\\d+)\\s*/\\s*(\\d+)(?=[ -]*${UNIT})`, 'g'), (m, w, a, b) => (+b ? ' ' + dec(+(w || 0) + a / b) : m));
  const times = '\\s*(?:x|by|×)\\s*';
  t = t.replace(new RegExp(`(?<![\\w.])${N}((?:${times}${N})+)\\s*${UNIT}`, 'g'), (m) => { const u = new RegExp(`${UNIT}$`).exec(m)[1] || 'mm'; return `${m.slice(0, m.length - u.length).trim().replace(new RegExp(N, 'g'), (n) => ` ${dec(TO_MM(n, u))} mm `)}`.replace(/ $/, ''); });
  return t.replace(new RegExp(`(?<![\\w.])${N}[ -]*${UNIT}`, 'g'), (m, n, u) => (/^m(?:$|et)/.test(u) && !metres ? m : `${dec(TO_MM(n, u))} mm`)).replace(/ {2,}/g, ' ');
}
