// What a person types for a size, in one plain spelling, so every place that takes a size reads it the same way: the marks a phone or a word processor
// puts in become ' and ", feet and inches and fractions of a unit become mm, and a comma becomes a point or goes. Pure.
const MM = { mm: 1, cm: 10, m: 1000, ft: 304.8, "'": 304.8, in: 25.4, '"': 25.4 }, FT = `(?:'|ft(?![a-z_]))`, IN = `(?:"|in(?![a-z_]))`, N = String.raw`(?:\d+\.?\d*|\.\d+)`, FRAC = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const INCHES = String.raw`(?:(\d+)(?:\s+|-)(\d+)/(\d+)|(\d+)/(\d+)|(${N}))`;
const BARE = String.raw`(?![\d.])(?!\s*(?:[*/^%('"]|(?!x[\s\d.(])[a-z_]))`; // a number with no mark of its own, and nothing after it that makes it part of something else
/** 12'6", 12' 6 1/2", 12'-6", 12' - 6", 5 ft 3. */
const FEET = new RegExp(String.raw`(?<![\w.])(${N})\s*${FT}(\s*-\s*|\s*)${INCHES}(?:\s*(${IN})|${BARE})`, 'gi');
/** 1/2", 6 1/2", 6-1/2", and the same of any unit: 3/4 m. */
const PART = new RegExp(String.raw`(?<![\w./])(?:(\d+)(\s+|-))?(\d+)/(\d+)\s*(mm(?![a-z_])|cm(?![a-z_])|m(?![a-z_])|${FT}|${IN})`, 'gi');
const COMMAS = /(?<![\w.,])(\d+(?:,\d+)+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+,\d+)(?:\s*(mm|cm|m|ft|in)(?![A-Za-z_])|\s*(['"]))?/gi;
const mm = (v, next) => `${Number(v.toPrecision(12))}mm${/[A-Za-z_\d]/.test(next || '') ? ' ' : ''}`;

/** Marks, dashes, one-character fractions and unit words in their plain form. */
export const marks = (s) => String(s).trim().replace(/[’‘′ʹʼ´`＇]/g, "'").replace(/[”“″ʺ„＂]/g, '"').replace(/''/g, '"').replace(/[−–—‐‑]/g, '-').replace(/⁄/g, '/').replace(/(\d?)\s*([½⅓⅔¼¾⅛⅜⅝⅞])/g, (_, d, f) => (d ? d + ' ' : '') + FRAC[f])
  .replace(/(\d\s*)(inch(?:es)?|foot|feet|(?:milli|centi)?met(?:re|er)s?)(?![A-Za-z_0-9])/gi, (_, n, w) => n + (/^i/i.test(w) ? 'in' : /^f/i.test(w) ? 'ft' : /^mi/i.test(w) ? 'mm' : /^c/i.test(w) ? 'cm' : 'm'))
  .replace(/(\d|['"]|\d\s?(?:mm|cm|m|ft|in))\s+by\s+(?=[\d.(])/gi, '$1 x ');

/**
 * { s, unsure }: the text in its plain spelling; unsure when it can be read in two ways, so that the reading is shown. A comma is a decimal one, except in
 * groups of thousands: 1,234,567 and 3,600.5 always, 3,600 where the number is in mm, feet or inches. Feet, a hyphen and less than 12 inches are one
 * size, with spaces round the hyphen too; 10' - 18" and 10.5' - 6" take away.
 */
export function plain(text, units = 'm') {
  let unsure = false, s = marks(text);
  if (!/[A-Za-z_]\w*\s*\(/.test(s)) s = s.replace(COMMAS, (all, n, word, mark) => { // in a function a comma parts its values
    const u = (word || mark || units).toLowerCase(), rest = all.slice(n.length); if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(n)) return n.replace(/\./g, '').replace(',', '.') + rest;
    if (/^[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/.test(n)) { if (/,.*,|\./.test(n)) return n.replace(/,/g, '') + rest; unsure = true; return n.replace(',', u === 'm' || u === 'cm' ? '.' : '') + rest; }
    if (!/^\d+,\d+$/.test(n)) return all; if (u === 'mm' && n[0] !== '0') unsure = true; return n.replace(',', '.') + rest;
  });
  s = s.replace(FEET, (all, ft, gap, w, a, b, a1, b1, n, mark, at, str) => {
    const inch = n != null ? Number(n) : w != null ? Number(w) + a / b : a1 / b1, minus = gap.includes('-'); if (!Number.isFinite(inch)) return all; if (minus) { if (!/^\d+$/.test(ft) || inch >= 12) { if (!/\s/.test(gap)) unsure = true; return all; } if (/\s/.test(gap) || !mark) unsure = true; }
    return mm(ft * MM.ft + inch * MM.in, str[at + all.length]);
  });
  s = s.replace(PART, (all, w, gap, a, b, u, at, str) => { u = u.toLowerCase(); if (!Number(b)) return all; const v = a / b * MM[u], end = str[at + all.length]; if (w == null) return mm(v, end); if (gap.trim() !== '-') return mm(w * MM[u] + v, end);
    if (MM[u] === MM.in || MM[u] === MM.ft) { unsure = true; if (Number(a) < Number(b) && !/[*/^%]\s*$/.test(str.slice(0, at))) return mm(w * MM[u] + v, end); } return `${w}-${mm(v, end)}`; });
  if (units === 'ft' && /^\d+\s*-\s*\d+(\.\d+)?\s*("|in)$/i.test(s)) unsure = true; // 12-6": twelve feet less six inches, as it stands
  return { s, unsure };
}
/** A size with no unit before an x and one that has it: 12 x 10 ft is twelve feet by ten. */
const PAIR = new RegExp(String.raw`(?<![\w./])(${N}(?:\s+\d+/\d+)?)\s*[x×]\s*(?=(${N}(?:\s+\d+/\d+)?)(\s*(?:${FT}|${IN})))`, 'gi');
/** The feet, inches and fractions written in a sentence, each with its size: [[text, mm]]. For the model, which is told what the app reads. */
export function sizesIn(text) {
  const s = marks(text).replace(PAIR, '$1$3 x '), out = [], one = new RegExp(String.raw`(?<![\w./])(?:\d+(?:\.\d+)?\s*${FT}(?:\s*-?\s*(?:\d+(?:\s+|-))?\d+(?:[./]\d+)?\s*${IN})?|(?:\d+(?:\s+|-))?\d+/\d+\s*${IN}|\d+(?:\.\d+)?\s*")(?![A-Za-z_])`, 'gi');
  for (const [t] of s.matchAll(one)) { const p = plain(t, 'mm').s, m = /^([\d.]+)(mm|'|"|ft|in)$/i.exec(p.replace(/\s/g, '')); if (m && !out.some((x) => x[0] === t)) out.push([t, Math.round(m[1] * MM[m[2].toLowerCase()] * 100) / 100]); }
  return out;
}
