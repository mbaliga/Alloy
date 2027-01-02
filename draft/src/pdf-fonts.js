// What a PDF's built-in fonts need: how wide each letter is (Adobe's published metrics, in thousandths of the size), so that centred and
// right-hand text lands where it belongs, and which byte stands for each letter in the WinAnsi encoding. No DOM.
const spread = (s) => s.split(' ').flatMap((t) => { const [w, n] = t.split('*'); return Array(Number(n || 1)).fill(Number(w)); });
/** Widths of the 95 printable ASCII letters, from the space on. */
const ASCII = {
  Helvetica: spread('278*2 355 556*2 889 667 191 333*2 389 584 278 333 278*2 556*10 278*2 584*3 556 1015 667*2 722*2 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667*2 611 278*3 469 556 333 556*2 500 556*2 278 556*2 222*2 500 222 833 556*4 333 500 278 556 500 722 500*3 334 260 334 584'),
  'Helvetica-Bold': spread('278 333 474 556*2 889 722 238 333*2 389 584 278 333 278*2 556*10 333*2 584*3 611 975 722*4 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667*2 611 333 278 333 584 556 333 556 611 556 611 556 333 611*2 278*2 556 278 889 611*4 389 556 333 611 556 778 556*2 500 389 280 389 584'),
  'Times-Roman': spread('250 333 408 500*2 833 778 180 333*2 500 564 250 333 250 278 500*10 278*2 564*3 444 921 722 667*2 722 611 556 722*2 333 389 722 611 889 722*2 556 722 667 556 611 722*2 944 722*2 611 333 278 333 469 500 333 444 500 444 500 444 333 500*2 278*2 500 278 778 500*4 333 389 278 500*2 722 500*2 444 480 200 480 541'),
  'Times-Bold': spread('250 333 555 500*2 1000 833 278 333*2 500 570 250 333 250 278 500*10 333*2 570*3 500 930 722 667 722*2 667 611 778*2 389 500 778 667 944 722 778 611 778 722 556 667 722*2 1000 722*2 667 333 278 333 581 500 333 500 556 444 556 444 333 500 556 278 333 556 278 833 556 500 556*2 444 389 333 556 500 722 500*2 444 394 220 394 520'),
};
const serif = (f) => f.startsWith('Times');
/** Marks outside ASCII that are not a letter with an accent: [sans, serif]. */
const MARKS = { '€': [556, 500], '‚': [222, 333], '„': [333, 444], '…': [1000, 1000], '‰': [1000, 1000], '‹': [333, 333], '›': [333, 333], '‘': [222, 333], '’': [222, 333], '“': [333, 444], '”': [333, 444], '•': [350, 350], '–': [556, 500], '—': [1000, 1000], '™': [1000, 980], '°': [400, 400], '±': [584, 564], '²': [333, 300], '³': [333, 300], '¹': [333, 300], '×': [584, 564], '÷': [584, 564], 'µ': [556, 500], '·': [278, 250], '«': [556, 500], '»': [556, 500], '©': [737, 760], '®': [737, 760], '½': [834, 750], '¼': [834, 750], '¾': [834, 750], 'Ø': [778, 722], 'ø': [611, 500], 'Æ': [1000, 889], 'æ': [889, 667], 'Œ': [1000, 889], 'œ': [944, 722], 'ß': [611, 500], '£': [556, 500], '¥': [556, 500], '§': [556, 500], '\u00a0': [278, 250] };
const HIGH = new Map([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'].map((c, i) => [c, [128, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 142, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 158, 159][i]]));
/** Letters a drawing uses that have a near twin in the encoding: the diameter sign, a true minus, thin and narrow spaces. */
const TWIN = { '⌀': 'Ø', '∅': 'Ø', '−': '-', '‐': '-', '‑': '-', '\u2009': ' ', '\u202f': ' ', '\u2002': ' ', '\u2003': ' ', '′': "'", '″': '"' };
/** The WinAnsi byte of a letter, or 0 when the built-in fonts do not have it. */
export function winAnsi(c) { const d = TWIN[c] || c, k = d.codePointAt(0); return k >= 32 && k < 127 ? k : k >= 160 && k <= 255 ? k : HIGH.get(d) || 0; }
/** How wide a line is, in ems (multiply by the size). `font` is a base font name. */
export function textWidth(text, font) {
  if (font.startsWith('Courier')) return [...String(text)].length * 0.6; const w = ASCII[font] || ASCII.Helvetica; let sum = 0;
  for (const c0 of String(text)) { const c = TWIN[c0] || c0, k = c.charCodeAt(0); if (k >= 32 && k < 127) { sum += w[k - 32]; continue; } if (own(MARKS, c)) { sum += MARKS[c][serif(font) ? 1 : 0]; continue; } const b = c.normalize('NFD').charCodeAt(0); sum += winAnsi(c) && b >= 32 && b < 127 ? w[b - 32] : w[31]; }
  return sum / 1000;
}
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export const _ascii = ASCII;
