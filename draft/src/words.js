// How much room words take on paper. A text layer carries the box its words had when they were typed, measured in the font of that screen; a file
// is read in another font, so what an export holds is the wider of that box and the words in the fonts every PDF has. No DOM.
import { textWidth } from './pdf-fonts.js';
import { boxOf, union, EMPTY } from './scene.js';

const FONT = { sans: ['Helvetica', 'Helvetica-Bold'], serif: ['Times-Roman', 'Times-Bold'], mono: ['Courier', 'Courier-Bold'] };
export const pdfFont = (n) => (FONT[n.font] || FONT.sans)[n.weight === 700 ? 1 : 0];
/** How wide a line is in the PDF's own font, in millimetres: wordsIn(n)(line). */
export const wordsIn = (n) => (line) => textWidth(line, pdfFont(n)) * n.size;
/** The same for the longest line of a text. */
export const wordsWidth = (n) => Math.max(...String(n.text).split('\n').map(wordsIn(n)));
/** The box of a layer with all of its words in it, and without what is hidden. */
export function inkBox(n) {
  if (n.type === 'group') return (n.children || []).filter((c) => !c.hidden).reduce((b, c) => union(b, inkBox(c)), EMPTY); const b = boxOf(n); if (n.type !== 'text') return b;
  const more = Math.max(0, wordsWidth(n) - n.w); return { ...b, x0: b.x0 - (n.align === 'center' ? more / 2 : n.align === 'right' ? more : 0), x1: b.x1 + (n.align === 'center' ? more / 2 : n.align === 'right' ? 0 : more) };
}
/** The box of a list of layers, hidden ones left out. */
export const inkBoxes = (nodes) => nodes.filter((n) => !n.hidden).reduce((b, n) => union(b, inkBox(n)), EMPTY);
/**
 * Texts that came in with a file, as add_shape inputs, given the room their words take in this screen's font: measure(n)(line) in millimetres.
 * Centred words keep their middle and right-hand ones their right edge.
 */
export const fitWords = (nodes, measure) => nodes.map((n) => { if (n.children) return { ...n, children: fitWords(n.children, measure) }; if (n.kind !== 'text') return n; const w = Math.max(n.size * 0.3, ...String(n.text).split('\n').map(measure(n))), more = w - n.w; return { ...n, w, x: n.x - (n.align === 'center' ? more / 2 : n.align === 'right' ? more : 0) }; });
